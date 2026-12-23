import {
  BACKEND_BUDGETS,
  SIM_PARAMS,
  computeSimDimensions,
  createInitialAgents,
  getAgentCount,
} from '../config.js';

const WORKGROUP_AGENTS = 256;
const WORKGROUP_DIFFUSE = 16;
const UNIFORM_FLOATS = 68; // 272 bytes, strictly 16-byte aligned
const UNIFORM_BYTES = UNIFORM_FLOATS * 4;
const DEPOSIT_FIXED_SCALE = 1024.0;

const SIM_WGSL = /* wgsl */ `
struct SimUniforms {
  dims: vec4<f32>,                        // simW, simH, viewW, viewH
  physics: vec4<f32>,                     // sensorAngle, turnAngle, sensorDist, moveSpeed
  trail: vec4<f32>,                       // decayFactor, diffuseWeight, depositAmount, exposure
  extra: vec4<f32>,                       // time, randomSteer, agentCount, fixedScale
  palette: array<vec4<f32>, 5>,           // r, g, b, stopPos
  attractors: array<vec4<f32>, 8>,        // simX, simY, strength, radiusPx
};

@group(0) @binding(0) var<uniform> u: SimUniforms;
@group(0) @binding(1) var<storage, read_write> agents: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> trailIn: array<f32>;
@group(0) @binding(3) var<storage, read_write> trailOut: array<f32>;
@group(0) @binding(4) var<storage, read_write> depositBuf: array<atomic<u32>>;

fn hash11(p: f32) -> f32 {
  var x = fract(p * 0.1031);
  x = x * (x + 33.33);
  x = x * (x + x);
  return fract(x);
}

fn hash31(x: f32, y: f32, z: f32) -> f32 {
  var p = vec3<f32>(x, y, z) * vec3<f32>(0.1031, 0.1030, 0.0973);
  p = fract(p);
  p = p + dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

fn wrapCoord(v: f32, limit: f32) -> f32 {
  var r = v % limit;
  if (r < 0.0) {
    r = r + limit;
  }
  return r;
}

fn sampleTrail(x: f32, y: f32, w: i32, h: i32) -> f32 {
  let fw = f32(w);
  let fh = f32(h);
  let ix = i32(wrapCoord(x, fw));
  let iy = i32(wrapCoord(y, fh));
  return trailIn[iy * w + ix];
}

fn sense(x: f32, y: f32, angle: f32, dist: f32, w: i32, h: i32) -> f32 {
  let sx = x + cos(angle) * dist;
  let sy = y + sin(angle) * dist;
  // Tiny 3-tap cross footprint makes steering noticeably smoother at high density.
  return (
    sampleTrail(sx, sy, w, h) * 2.0 +
    sampleTrail(sx + 1.0, sy, w, h) +
    sampleTrail(sx - 1.0, sy, w, h) +
    sampleTrail(sx, sy + 1.0, w, h) +
    sampleTrail(sx, sy - 1.0, w, h)
  ) / 6.0;
}

fn wrapAngleDelta(desired: f32, current: f32) -> f32 {
  var d = (desired - current) % 6.2831853;
  if (d > 3.14159265) {
    d = d - 6.2831853;
  } else if (d < -3.14159265) {
    d = d + 6.2831853;
  }
  return d;
}

@compute @workgroup_size(${WORKGROUP_AGENTS})
fn agentMain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let count = u32(u.extra.z);
  if (idx >= count) {
    return;
  }

  let w = i32(u.dims.x);
  let h = i32(u.dims.y);
  let fw = u.dims.x;
  let fh = u.dims.y;

  var agent = agents[idx];
  var x = agent.x;
  var y = agent.y;
  var angle = agent.z;
  let seed = agent.w;

  let sensorAngle = u.physics.x;
  let turnAngle = u.physics.y;
  let sensorDist = u.physics.z;
  let moveSpeed = u.physics.w;
  let time = u.extra.x;
  let randomSteer = u.extra.y;

  let left = sense(x, y, angle - sensorAngle, sensorDist, w, h);
  let center = sense(x, y, angle, sensorDist, w, h);
  let right = sense(x, y, angle + sensorAngle, sensorDist, w, h);

  let rnd = hash31(x + seed * 0.17, y + time * 19.3, f32(idx) * 0.013 + time * 7.1);

  if (center > left && center > right) {
    angle = angle + (rnd - 0.5) * randomSteer * 0.45;
  } else if (center < left && center < right) {
    angle = angle + (rnd - 0.5) * 2.0 * turnAngle;
  } else if (left > right) {
    angle = angle - turnAngle * (0.72 + rnd * 0.52);
  } else if (right > left) {
    angle = angle + turnAngle * (0.72 + rnd * 0.52);
  } else {
    angle = angle + (rnd - 0.5) * randomSteer;
  }

  // Apply cursor & click food attractors.
  for (var i = 0; i < 8; i = i + 1) {
    let attr = u.attractors[i];
    if (attr.z > 0.001 && attr.w > 1.0) {
      let dx = attr.x - x;
      let dy = attr.y - y;
      let distSq = dx * dx + dy * dy;
      let rSq = attr.w * attr.w;
      if (distSq > 4.0 && distSq < rSq) {
        let dist = sqrt(distSq);
        let falloff = 1.0 - dist / attr.w;
        let pull = attr.z * pow(falloff, 1.5);
        let targetAngle = atan2(dy, dx);
        angle = angle + wrapAngleDelta(targetAngle, angle) * clamp(pull * 0.22, 0.0, 0.52);
      }
    }
  }

  let stepScale = 0.85 + hash11(seed + f32(idx) * 0.001) * 0.3;
  x = wrapCoord(x + cos(angle) * moveSpeed * stepScale, fw);
  y = wrapCoord(y + sin(angle) * moveSpeed * stepScale, fh);

  agents[idx] = vec4<f32>(x, y, angle, seed);

  let px = clamp(i32(x), 0, w - 1);
  let py = clamp(i32(y), 0, h - 1);
  let pIdx = u32(py * w + px);
  let depUnits = u32(max(1.0, u.trail.z * u.extra.w));
  atomicAdd(&depositBuf[pIdx], depUnits);
}

@compute @workgroup_size(${WORKGROUP_DIFFUSE}, ${WORKGROUP_DIFFUSE})
fn diffuseMain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let w = i32(u.dims.x);
  let h = i32(u.dims.y);
  let gx = i32(gid.x);
  let gy = i32(gid.y);

  if (gx >= w || gy >= h) {
    return;
  }

  var sum = 0.0;
  for (var oy = -1; oy <= 1; oy = oy + 1) {
    var sy = gy + oy;
    if (sy < 0) {
      sy = sy + h;
    } else if (sy >= h) {
      sy = sy - h;
    }
    for (var ox = -1; ox <= 1; ox = ox + 1) {
      var sx = gx + ox;
      if (sx < 0) {
        sx = sx + w;
      } else if (sx >= w) {
        sx = sx - w;
      }
      sum = sum + trailIn[sy * w + sx];
    }
  }

  let idx = gy * w + gx;
  let original = trailIn[idx];
  let blurred = sum / 9.0;
  var value = mix(original, blurred, u.trail.y);

  let deposited = f32(atomicExchange(&depositBuf[u32(idx)], 0u)) / u.extra.w;
  value = value + deposited;

  // Gentle food-scent bloom on click/tap attractors (slots 1..7).
  let fx = f32(gx) + 0.5;
  let fy = f32(gy) + 0.5;
  for (var i = 1; i < 8; i = i + 1) {
    let attr = u.attractors[i];
    if (attr.z > 0.001 && attr.w > 1.0) {
      let dx = fx - attr.x;
      let dy = fy - attr.y;
      let bloomR = attr.w * 0.22;
      let d2 = dx * dx + dy * dy;
      if (d2 < bloomR * bloomR) {
        let falloff = 1.0 - sqrt(d2) / bloomR;
        value = value + falloff * falloff * attr.z * 0.022;
      }
    }
  }

  value = clamp(value * u.trail.x, 0.0, 3.5);
  trailOut[idx] = value;
}
`;

const RENDER_WGSL = /* wgsl */ `
struct SimUniforms {
  dims: vec4<f32>,
  physics: vec4<f32>,
  trail: vec4<f32>,
  extra: vec4<f32>,
  palette: array<vec4<f32>, 5>,
  attractors: array<vec4<f32>, 8>,
};

@group(0) @binding(0) var<uniform> u: SimUniforms;
@group(0) @binding(1) var<storage, read> trailBuf: array<f32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VsOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  var out: VsOut;
  let p = positions[vid];
  out.pos = vec4<f32>(p, 0.0, 1.0);
  // Flip Y so UV (0,0) aligns with top-left screen coordinates.
  out.uv = vec2<f32>((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  return out;
}

fn sampleTrailBilinear(uv: vec2<f32>) -> f32 {
  let fw = u.dims.x;
  let fh = u.dims.y;
  let w = i32(fw);
  let h = i32(fh);

  let fx = clamp(uv.x, 0.0, 0.9999) * fw - 0.5;
  let fy = clamp(uv.y, 0.0, 0.9999) * fh - 0.5;

  let x0 = i32(floor(fx));
  let y0 = i32(floor(fy));
  let tx = fract(fx);
  let ty = fract(fy);

  let sx0 = clamp(x0, 0, w - 1);
  let sy0 = clamp(y0, 0, h - 1);
  let sx1 = clamp(x0 + 1, 0, w - 1);
  let sy1 = clamp(y0 + 1, 0, h - 1);

  let a = trailBuf[sy0 * w + sx0];
  let b = trailBuf[sy0 * w + sx1];
  let c = trailBuf[sy1 * w + sx0];
  let d = trailBuf[sy1 * w + sx1];

  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

fn mapPalette(tIn: f32) -> vec3<f32> {
  let t = clamp(tIn, 0.0, 1.0);
  let s0 = u.palette[0];
  let s1 = u.palette[1];
  let s2 = u.palette[2];
  let s3 = u.palette[3];
  let s4 = u.palette[4];

  if (t <= s1.w) {
    return mix(s0.rgb, s1.rgb, smoothstep(s0.w, s1.w, t));
  }
  if (t <= s2.w) {
    return mix(s1.rgb, s2.rgb, smoothstep(s1.w, s2.w, t));
  }
  if (t <= s3.w) {
    return mix(s2.rgb, s3.rgb, smoothstep(s2.w, s3.w, t));
  }
  return mix(s3.rgb, s4.rgb, smoothstep(s3.w, s4.w, t));
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let raw = sampleTrailBilinear(in.uv);
  let intensity = clamp(1.0 - exp(-raw * u.trail.w), 0.0, 1.0);
  let toned = pow(intensity, 0.88);
  var col = mapPalette(toned);

  // Subtle luminous boost in dark mode, or crisp ink deepening in light mode.
  let highlight = smoothstep(0.68, 1.0, toned);
  let bgLuma = dot(u.palette[0].rgb, vec3<f32>(0.299, 0.587, 0.114));
  if (bgLuma > 0.5) {
    col = mix(col, u.palette[4].rgb * 0.82, highlight * 0.28);
  } else {
    col = col + u.palette[4].rgb * highlight * 0.22;
  }

  // Soft radial vignette so foreground glass reads crisply.
  let centered = (in.uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.15, 1.0);
  let vig = 1.0 - smoothstep(0.35, 1.05, length(centered)) * 0.28;
  col = mix(u.palette[0].rgb, col, vig);

  return vec4<f32>(col, 1.0);
}
`;

export async function createWebGPUBackend(canvas, options = {}) {
  if (!('gpu' in navigator) || !navigator.gpu) {
    throw new Error('WebGPU is not supported in this browser.');
  }

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    throw new Error('No WebGPU adapter available.');
  }

  const device = await adapter.requestDevice();
  if (!device) {
    throw new Error('Failed to acquire WebGPU device.');
  }

  const format = navigator.gpu.getPreferredCanvasFormat();
  const budget = BACKEND_BUDGETS.webgpu;

  let activePalette = options.palette;
  let dpr = Math.min(window.devicePixelRatio || 1, SIM_PARAMS.maxDpr);
  let viewWidth = canvas.clientWidth || window.innerWidth;
  let viewHeight = canvas.clientHeight || window.innerHeight;
  let dims = computeSimDimensions(viewWidth, viewHeight, dpr, budget);
  let agentCount = getAgentCount(budget, viewWidth);
  let readIndex = 0;
  let destroyed = false;

  const uniformData = new Float32Array(UNIFORM_FLOATS);
  let uniformBuf = null;
  let agentsBuf = null;
  let trailBufA = null;
  let trailBufB = null;
  let depositBuf = null;
  let simBindGroupLayout = null;
  let renderBindGroupLayout = null;
  let agentPipeline = null;
  let diffusePipeline = null;
  let renderPipeline = null;
  let simBindGroups = [null, null];
  let renderBindGroups = [null, null];

  function createSimBuffersAndBindGroups() {
    if (agentsBuf) agentsBuf.destroy();
    if (trailBufA) trailBufA.destroy();
    if (trailBufB) trailBufB.destroy();
    if (depositBuf) depositBuf.destroy();

    const pixelCount = dims.simW * dims.simH;
    const trailBytes = pixelCount * 4;
    const initAgents = createInitialAgents(agentCount, dims.simW, dims.simH);

    agentsBuf = device.createBuffer({
      label: 'physarum-agents',
      size: initAgents.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(agentsBuf, 0, initAgents);

    trailBufA = device.createBuffer({
      label: 'physarum-trail-a',
      size: trailBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    trailBufB = device.createBuffer({
      label: 'physarum-trail-b',
      size: trailBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    depositBuf = device.createBuffer({
      label: 'physarum-deposit',
      size: trailBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const zeros = new Uint32Array(pixelCount);
    device.queue.writeBuffer(trailBufA, 0, zeros);
    device.queue.writeBuffer(trailBufB, 0, zeros);
    device.queue.writeBuffer(depositBuf, 0, zeros);

    simBindGroups = [
      device.createBindGroup({
        layout: simBindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: uniformBuf } },
          { binding: 1, resource: { buffer: agentsBuf } },
          { binding: 2, resource: { buffer: trailBufA } },
          { binding: 3, resource: { buffer: trailBufB } },
          { binding: 4, resource: { buffer: depositBuf } },
        ],
      }),
      device.createBindGroup({
        layout: simBindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: uniformBuf } },
          { binding: 1, resource: { buffer: agentsBuf } },
          { binding: 2, resource: { buffer: trailBufB } },
          { binding: 3, resource: { buffer: trailBufA } },
          { binding: 4, resource: { buffer: depositBuf } },
        ],
      }),
    ];

    renderBindGroups = [
      device.createBindGroup({
        layout: renderBindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: uniformBuf } },
          { binding: 1, resource: { buffer: trailBufA } },
        ],
      }),
      device.createBindGroup({
        layout: renderBindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: uniformBuf } },
          { binding: 1, resource: { buffer: trailBufB } },
        ],
      }),
    ];

    readIndex = 0;
  }

  function writeUniforms(attractors = [], time = 0) {
    uniformData[0] = dims.simW;
    uniformData[1] = dims.simH;
    uniformData[2] = dims.canvasW;
    uniformData[3] = dims.canvasH;

    uniformData[4] = SIM_PARAMS.sensorAngle;
    uniformData[5] = SIM_PARAMS.turnAngle;
    uniformData[6] = SIM_PARAMS.sensorDistance;
    uniformData[7] = SIM_PARAMS.moveSpeed;

    uniformData[8] = SIM_PARAMS.decayFactor;
    uniformData[9] = SIM_PARAMS.diffuseWeight;
    uniformData[10] = budget.depositAmount;
    uniformData[11] = budget.exposure;

    uniformData[12] = time;
    uniformData[13] = SIM_PARAMS.randomSteer;
    uniformData[14] = agentCount;
    uniformData[15] = DEPOSIT_FIXED_SCALE;

    for (let i = 0; i < 5; i++) {
      const stop = activePalette.stops[i];
      const base = 16 + i * 4;
      uniformData[base] = stop[0];
      uniformData[base + 1] = stop[1];
      uniformData[base + 2] = stop[2];
      uniformData[base + 3] = stop[3];
    }

    const minSim = Math.min(dims.simW, dims.simH);
    for (let i = 0; i < SIM_PARAMS.maxAttractors; i++) {
      const base = 36 + i * 4;
      const a = attractors[i];
      if (a && a.strength > 0.001) {
        uniformData[base] = a.nx * dims.simW;
        uniformData[base + 1] = a.ny * dims.simH;
        uniformData[base + 2] = a.strength;
        uniformData[base + 3] = a.radiusFraction * minSim;
      } else {
        uniformData[base] = 0;
        uniformData[base + 1] = 0;
        uniformData[base + 2] = 0;
        uniformData[base + 3] = 0;
      }
    }

    device.queue.writeBuffer(uniformBuf, 0, uniformData);
  }

  // Build and validate ALL buffers, shaders, pipelines, and bind groups
  // BEFORE calling canvas.getContext('webgpu') so fallback never locks the canvas.
  device.pushErrorScope('validation');
  try {
    const simModule = device.createShaderModule({ label: 'physarum-sim', code: SIM_WGSL });
    const renderModule = device.createShaderModule({ label: 'physarum-render', code: RENDER_WGSL });

    uniformBuf = device.createBuffer({
      label: 'physarum-uniforms',
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    simBindGroupLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });

    renderBindGroupLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      ],
    });

    const simPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [simBindGroupLayout] });
    const renderPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [renderBindGroupLayout] });

    agentPipeline = await device.createComputePipelineAsync({
      label: 'physarum-agent-pipeline',
      layout: simPipelineLayout,
      compute: { module: simModule, entryPoint: 'agentMain' },
    });

    diffusePipeline = await device.createComputePipelineAsync({
      label: 'physarum-diffuse-pipeline',
      layout: simPipelineLayout,
      compute: { module: simModule, entryPoint: 'diffuseMain' },
    });

    renderPipeline = await device.createRenderPipelineAsync({
      label: 'physarum-render-pipeline',
      layout: renderPipelineLayout,
      vertex: { module: renderModule, entryPoint: 'vsMain' },
      fragment: { module: renderModule, entryPoint: 'fsMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });

    createSimBuffersAndBindGroups();
    writeUniforms([], 0);
  } catch (err) {
    await device.popErrorScope().catch(() => {});
    device.destroy();
    throw err;
  }

  const validationError = await device.popErrorScope();
  if (validationError) {
    device.destroy();
    throw new Error(`WebGPU validation failed: ${validationError.message}`);
  }

  // Only lock the canvas to WebGPU now that every resource and pipeline succeeded.
  const context = canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    throw new Error('Could not acquire WebGPU canvas context.');
  }

  canvas.width = dims.canvasW;
  canvas.height = dims.canvasH;
  context.configure({ device, format, alphaMode: 'opaque' });

  device.lost.then((info) => {
    if (!destroyed && info.reason !== 'destroyed') {
      options.onDeviceLost?.(info);
    }
  });

  function step(attractors, time) {
    if (destroyed) return;
    writeUniforms(attractors, time);

    const encoder = device.createCommandEncoder();
    const bindGroup = simBindGroups[readIndex];

    const agentPass = encoder.beginComputePass();
    agentPass.setPipeline(agentPipeline);
    agentPass.setBindGroup(0, bindGroup);
    agentPass.dispatchWorkgroups(Math.ceil(agentCount / WORKGROUP_AGENTS));
    agentPass.end();

    const diffusePass = encoder.beginComputePass();
    diffusePass.setPipeline(diffusePipeline);
    diffusePass.setBindGroup(0, bindGroup);
    diffusePass.dispatchWorkgroups(
      Math.ceil(dims.simW / WORKGROUP_DIFFUSE),
      Math.ceil(dims.simH / WORKGROUP_DIFFUSE)
    );
    diffusePass.end();

    device.queue.submit([encoder.finish()]);
    readIndex = 1 - readIndex;
  }

  function render() {
    if (destroyed) return;
    let textureView;
    try {
      textureView = context.getCurrentTexture().createView();
    } catch {
      return;
    }

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.02, g: 0.031, b: 0.078, a: 1.0 },
        },
      ],
    });
    pass.setPipeline(renderPipeline);
    pass.setBindGroup(0, renderBindGroups[readIndex]);
    pass.draw(3, 1, 0, 0);
    pass.end();

    device.queue.submit([encoder.finish()]);
  }

  function resize(newWidth, newHeight, newDpr) {
    if (destroyed) return;
    viewWidth = newWidth;
    viewHeight = newHeight;
    dpr = newDpr;
    const nextDims = computeSimDimensions(viewWidth, viewHeight, dpr, budget);
    const nextAgents = getAgentCount(budget, viewWidth);

    canvas.width = nextDims.canvasW;
    canvas.height = nextDims.canvasH;
    context.configure({ device, format, alphaMode: 'opaque' });

    const sizeChanged = nextDims.simW !== dims.simW || nextDims.simH !== dims.simH;
    const agentsChanged = nextAgents !== agentCount;
    dims = nextDims;
    agentCount = nextAgents;

    if (sizeChanged || agentsChanged) {
      createSimBuffersAndBindGroups();
    }
    writeUniforms([], 0);
  }

  function setPalette(palette) {
    activePalette = palette;
    if (!destroyed) {
      writeUniforms([], 0);
    }
  }

  function reset() {
    if (destroyed) return;
    createSimBuffersAndBindGroups();
    writeUniforms([], 0);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    agentsBuf?.destroy();
    trailBufA?.destroy();
    trailBufB?.destroy();
    depositBuf?.destroy();
    uniformBuf?.destroy();
    try {
      context.unconfigure();
    } catch {
      // Ignore if context already lost
    }
    device.destroy();
  }

  return {
    name: 'WebGPU',
    getAgentCount: () => agentCount,
    step,
    render,
    resize,
    setPalette,
    reset,
    destroy,
  };
}
