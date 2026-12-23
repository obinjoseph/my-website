import {
  BACKEND_BUDGETS,
  SIM_PARAMS,
  computeSimDimensions,
  createInitialAgents,
  getAgentCount,
} from '../config.js';

const UPDATE_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec4 a_agent; // x, y, angle, seed

uniform sampler2D u_trail;
uniform vec2 u_simSize;
uniform vec4 u_physics;               // sensorAngle, turnAngle, sensorDist, moveSpeed
uniform float u_time;
uniform float u_randomSteer;
uniform vec4 u_attractors[8];         // simX, simY, strength, radiusPx

out vec4 v_agent;

float hash11(float p) {
  float x = fract(p * 0.1031);
  x *= x + 33.33;
  x *= x + x;
  return fract(x);
}

float hash31(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 wrapPos(vec2 p, vec2 size) {
  return mod(mod(p, size) + size, size);
}

float sampleTrail(vec2 p) {
  vec2 uv = wrapPos(p, u_simSize) / u_simSize;
  return texture(u_trail, uv).r;
}

float sense(vec2 p, float angle, float dist) {
  vec2 sp = p + vec2(cos(angle), sin(angle)) * dist;
  return (
    sampleTrail(sp) * 2.0 +
    sampleTrail(sp + vec2(1.0, 0.0)) +
    sampleTrail(sp - vec2(1.0, 0.0)) +
    sampleTrail(sp + vec2(0.0, 1.0)) +
    sampleTrail(sp - vec2(0.0, 1.0))
  ) / 6.0;
}

float wrapAngleDelta(float target, float current) {
  float d = mod(target - current + 3.14159265, 6.2831853) - 3.14159265;
  return d;
}

void main() {
  vec2 pos = a_agent.xy;
  float angle = a_agent.z;
  float seed = a_agent.w;

  float sensorAngle = u_physics.x;
  float turnAngle = u_physics.y;
  float sensorDist = u_physics.z;
  float moveSpeed = u_physics.w;

  float left = sense(pos, angle - sensorAngle, sensorDist);
  float center = sense(pos, angle, sensorDist);
  float right = sense(pos, angle + sensorAngle, sensorDist);

  float rnd = hash31(vec3(pos + seed * 0.17, u_time * 19.3 + float(gl_VertexID) * 0.013));

  if (center > left && center > right) {
    angle += (rnd - 0.5) * u_randomSteer * 0.45;
  } else if (center < left && center < right) {
    angle += (rnd - 0.5) * 2.0 * turnAngle;
  } else if (left > right) {
    angle -= turnAngle * (0.72 + rnd * 0.52);
  } else if (right > left) {
    angle += turnAngle * (0.72 + rnd * 0.52);
  } else {
    angle += (rnd - 0.5) * u_randomSteer;
  }

  for (int i = 0; i < 8; i++) {
    vec4 attr = u_attractors[i];
    if (attr.z > 0.001 && attr.w > 1.0) {
      vec2 delta = attr.xy - pos;
      float d2 = dot(delta, delta);
      float r2 = attr.w * attr.w;
      if (d2 > 4.0 && d2 < r2) {
        float dist = sqrt(d2);
        float falloff = 1.0 - dist / attr.w;
        float pull = attr.z * pow(falloff, 1.5);
        float targetAngle = atan(delta.y, delta.x);
        angle += wrapAngleDelta(targetAngle, angle) * clamp(pull * 0.22, 0.0, 0.52);
      }
    }
  }

  float stepScale = 0.85 + hash11(seed + float(gl_VertexID) * 0.001) * 0.3;
  pos = wrapPos(pos + vec2(cos(angle), sin(angle)) * moveSpeed * stepScale, u_simSize);
  v_agent = vec4(pos, angle, seed);
}
`;

const DUMMY_FRAG = /* glsl */ `#version 300 es
precision mediump float;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.0);
}
`;

const DEPOSIT_VERT = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec4 a_agent;
uniform vec2 u_simSize;

void main() {
  vec2 ndc = (a_agent.xy / u_simSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = 1.0;
}
`;

const DEPOSIT_FRAG = /* glsl */ `#version 300 es
precision mediump float;

uniform float u_deposit;
out vec4 fragColor;

void main() {
  fragColor = vec4(u_deposit, 0.0, 0.0, 1.0);
}
`;

const FULLSCREEN_VERT = /* glsl */ `#version 300 es
precision highp float;

out vec2 v_uv;

void main() {
  vec2 p = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const DIFFUSE_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_trail;
uniform vec2 u_simSize;
uniform float u_decay;
uniform float u_diffuseWeight;
uniform float u_maxTrail;
uniform vec4 u_attractors[8];

out vec4 fragColor;

void main() {
  vec2 texel = 1.0 / u_simSize;
  float sum = 0.0;

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 sampleUv = fract(v_uv + vec2(float(ox), float(oy)) * texel);
      sum += texture(u_trail, sampleUv).r;
    }
  }

  float original = texture(u_trail, v_uv).r;
  float blurred = sum / 9.0;
  float value = mix(original, blurred, u_diffuseWeight);

  vec2 px = v_uv * u_simSize;
  for (int i = 1; i < 8; i++) {
    vec4 attr = u_attractors[i];
    if (attr.z > 0.001 && attr.w > 1.0) {
      float bloomR = attr.w * 0.22;
      vec2 d = px - attr.xy;
      float d2 = dot(d, d);
      if (d2 < bloomR * bloomR) {
        float falloff = 1.0 - sqrt(d2) / bloomR;
        value += falloff * falloff * attr.z * 0.025;
      }
    }
  }

  value = clamp(value * u_decay, 0.0, u_maxTrail);
  fragColor = vec4(value, 0.0, 0.0, 1.0);
}
`;

const RENDER_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_trail;
uniform float u_exposure;
uniform vec4 u_palette[5];

out vec4 fragColor;

vec3 mapPalette(float tIn) {
  float t = clamp(tIn, 0.0, 1.0);
  vec4 s0 = u_palette[0];
  vec4 s1 = u_palette[1];
  vec4 s2 = u_palette[2];
  vec4 s3 = u_palette[3];
  vec4 s4 = u_palette[4];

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

void main() {
  float raw = texture(u_trail, v_uv).r;
  float intensity = clamp(1.0 - exp(-raw * u_exposure), 0.0, 1.0);
  float toned = pow(intensity, 0.88);
  vec3 col = mapPalette(toned);

  float highlight = smoothstep(0.68, 1.0, toned);
  float bgLuma = dot(u_palette[0].rgb, vec3(0.299, 0.587, 0.114));
  if (bgLuma > 0.5) {
    col = mix(col, u_palette[4].rgb * 0.82, highlight * 0.28);
  } else {
    col += u_palette[4].rgb * highlight * 0.22;
  }

  vec2 centered = (v_uv - vec2(0.5)) * vec2(1.15, 1.0);
  float vig = 1.0 - smoothstep(0.35, 1.05, length(centered)) * 0.28;
  col = mix(u_palette[0].rgb, col, vig);

  fragColor = vec4(col, 1.0);
}
`;

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`GLSL compile error (${label}): ${log}`);
  }
  return shader;
}

function linkProgram(gl, vertSrc, fragSrc, label, varyings = null) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);

  if (varyings) {
    gl.transformFeedbackVaryings(program, varyings, gl.INTERLEAVED_ATTRIBS);
  }

  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`GLSL link error (${label}): ${log}`);
  }
  return program;
}

export async function createWebGL2Backend(canvas, options = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  if (!gl) {
    throw new Error('WebGL2 is not supported in this browser.');
  }

  const budget = BACKEND_BUDGETS.webgl2;
  let activePalette = options.palette;
  let dpr = Math.min(window.devicePixelRatio || 1, SIM_PARAMS.maxDpr);
  let viewWidth = canvas.clientWidth || window.innerWidth;
  let viewHeight = canvas.clientHeight || window.innerHeight;
  let dims = computeSimDimensions(viewWidth, viewHeight, dpr, budget);
  let agentCount = getAgentCount(budget, viewWidth);
  let readTrailIdx = 0;
  let readAgentIdx = 0;
  let useFloatTrail = false;
  let contextLost = false;
  let destroyed = false;

  const attractorUniforms = new Float32Array(SIM_PARAMS.maxAttractors * 4);
  const paletteUniforms = new Float32Array(20);

  let updateProgram = null;
  let depositProgram = null;
  let diffuseProgram = null;
  let renderProgram = null;
  let locs = {};

  let emptyVao = null;
  let tf = null;
  let agentBufs = [null, null];
  let agentVaos = [null, null];
  let trailTex = [null, null];
  let trailFbo = [null, null];

  function updatePaletteArray() {
    for (let i = 0; i < 5; i++) {
      const s = activePalette.stops[i];
      paletteUniforms[i * 4] = s[0];
      paletteUniforms[i * 4 + 1] = s[1];
      paletteUniforms[i * 4 + 2] = s[2];
      paletteUniforms[i * 4 + 3] = s[3];
    }
  }

  function updateAttractorsArray(attractors = []) {
    const minSim = Math.min(dims.simW, dims.simH);
    for (let i = 0; i < SIM_PARAMS.maxAttractors; i++) {
      const base = i * 4;
      const a = attractors[i];
      if (a && a.strength > 0.001) {
        attractorUniforms[base] = a.nx * dims.simW;
        // Convert top-left screen coordinates to WebGL bottom-left coordinates.
        attractorUniforms[base + 1] = (1.0 - a.ny) * dims.simH;
        attractorUniforms[base + 2] = a.strength;
        attractorUniforms[base + 3] = a.radiusFraction * minSim;
      } else {
        attractorUniforms[base] = 0;
        attractorUniforms[base + 1] = 0;
        attractorUniforms[base + 2] = 0;
        attractorUniforms[base + 3] = 0;
      }
    }
  }

  function createTrailPair(internalFormat, type) {
    const textures = [null, null];
    const fbos = [null, null];
    let ok = true;

    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, dims.simW, dims.simH, 0, gl.RGBA, type, null);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      textures[i] = tex;
      fbos[i] = fbo;
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        ok = false;
        break;
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (!ok) {
      textures.forEach((t) => t && gl.deleteTexture(t));
      fbos.forEach((f) => f && gl.deleteFramebuffer(f));
      return null;
    }

    return { textures, fbos };
  }

  function disposeBuffersAndTextures() {
    agentBufs.forEach((b) => b && gl.deleteBuffer(b));
    agentVaos.forEach((v) => v && gl.deleteVertexArray(v));
    trailTex.forEach((t) => t && gl.deleteTexture(t));
    trailFbo.forEach((f) => f && gl.deleteFramebuffer(f));
    agentBufs = [null, null];
    agentVaos = [null, null];
    trailTex = [null, null];
    trailFbo = [null, null];
  }

  function createTrailBuffers() {
    trailTex.forEach((t) => t && gl.deleteTexture(t));
    trailFbo.forEach((f) => f && gl.deleteFramebuffer(f));

    let pair = null;
    if (useFloatTrail) {
      pair = createTrailPair(gl.RGBA16F, gl.HALF_FLOAT);
    }
    if (!pair) {
      useFloatTrail = false;
      pair = createTrailPair(gl.RGBA8, gl.UNSIGNED_BYTE);
    }
    if (!pair) {
      throw new Error('Failed to create complete WebGL2 trail framebuffers.');
    }

    trailTex = pair.textures;
    trailFbo = pair.fbos;
    readTrailIdx = 0;

    gl.viewport(0, 0, dims.simW, dims.simH);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo[i]);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function createAgentBuffers() {
    agentBufs.forEach((b) => b && gl.deleteBuffer(b));
    agentVaos.forEach((v) => v && gl.deleteVertexArray(v));

    const initAgents = createInitialAgents(agentCount, dims.simW, dims.simH);
    for (let i = 0; i < 2; i++) {
      const buf = gl.createBuffer();
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, initAgents, gl.DYNAMIC_COPY);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      agentBufs[i] = buf;
      agentVaos[i] = vao;
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    readAgentIdx = 0;
  }

  function buildResources() {
    const extFloat = gl.getExtension('EXT_color_buffer_float');
    const extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('EXT_float_blend');
    useFloatTrail = Boolean(extFloat || extHalfFloat);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);

    updateProgram = linkProgram(gl, UPDATE_VERT, DUMMY_FRAG, 'update', ['v_agent']);
    depositProgram = linkProgram(gl, DEPOSIT_VERT, DEPOSIT_FRAG, 'deposit');
    diffuseProgram = linkProgram(gl, FULLSCREEN_VERT, DIFFUSE_FRAG, 'diffuse');
    renderProgram = linkProgram(gl, FULLSCREEN_VERT, RENDER_FRAG, 'render');

    locs = {
      update: {
        trail: gl.getUniformLocation(updateProgram, 'u_trail'),
        simSize: gl.getUniformLocation(updateProgram, 'u_simSize'),
        physics: gl.getUniformLocation(updateProgram, 'u_physics'),
        time: gl.getUniformLocation(updateProgram, 'u_time'),
        randomSteer: gl.getUniformLocation(updateProgram, 'u_randomSteer'),
        attractors: gl.getUniformLocation(updateProgram, 'u_attractors'),
      },
      deposit: {
        simSize: gl.getUniformLocation(depositProgram, 'u_simSize'),
        deposit: gl.getUniformLocation(depositProgram, 'u_deposit'),
      },
      diffuse: {
        trail: gl.getUniformLocation(diffuseProgram, 'u_trail'),
        simSize: gl.getUniformLocation(diffuseProgram, 'u_simSize'),
        decay: gl.getUniformLocation(diffuseProgram, 'u_decay'),
        diffuseWeight: gl.getUniformLocation(diffuseProgram, 'u_diffuseWeight'),
        maxTrail: gl.getUniformLocation(diffuseProgram, 'u_maxTrail'),
        attractors: gl.getUniformLocation(diffuseProgram, 'u_attractors'),
      },
      render: {
        trail: gl.getUniformLocation(renderProgram, 'u_trail'),
        exposure: gl.getUniformLocation(renderProgram, 'u_exposure'),
        palette: gl.getUniformLocation(renderProgram, 'u_palette'),
      },
    };

    emptyVao = gl.createVertexArray();
    tf = gl.createTransformFeedback();

    canvas.width = dims.canvasW;
    canvas.height = dims.canvasH;
    createTrailBuffers();
    createAgentBuffers();
    updatePaletteArray();
  }

  function handleContextLost(e) {
    e.preventDefault();
    contextLost = true;
  }

  function handleContextRestored() {
    if (destroyed) return;
    contextLost = false;
    try {
      buildResources();
    } catch (err) {
      console.error('WebGL2 context restore failed:', err);
    }
  }

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  buildResources();

  function step(attractors, time) {
    if (destroyed || contextLost) return;
    updateAttractorsArray(attractors);

    const writeAgentIdx = 1 - readAgentIdx;
    const writeTrailIdx = 1 - readTrailIdx;

    // 1. Update agents via Transform Feedback (sampling current trail texture)
    gl.useProgram(updateProgram);
    gl.uniform1i(locs.update.trail, 0);
    gl.uniform2f(locs.update.simSize, dims.simW, dims.simH);
    gl.uniform4f(
      locs.update.physics,
      SIM_PARAMS.sensorAngle,
      SIM_PARAMS.turnAngle,
      SIM_PARAMS.sensorDistance,
      SIM_PARAMS.moveSpeed
    );
    gl.uniform1f(locs.update.time, time);
    gl.uniform1f(locs.update.randomSteer, SIM_PARAMS.randomSteer);
    gl.uniform4fv(locs.update.attractors, attractorUniforms);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, trailTex[readTrailIdx]);

    gl.bindVertexArray(agentVaos[readAgentIdx]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, agentBufs[writeAgentIdx]);

    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, agentCount);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);

    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    // 2. Deposit updated agent positions into current trail framebuffer (additive)
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo[readTrailIdx]);
    gl.viewport(0, 0, dims.simW, dims.simH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    gl.useProgram(depositProgram);
    gl.uniform2f(locs.deposit.simSize, dims.simW, dims.simH);
    const depositVal = useFloatTrail ? budget.depositAmount : budget.depositAmount * 0.65;
    gl.uniform1f(locs.deposit.deposit, depositVal);

    gl.bindVertexArray(agentVaos[writeAgentIdx]);
    gl.drawArrays(gl.POINTS, 0, agentCount);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);

    // 3. Diffuse & decay into writeTrailIdx framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo[writeTrailIdx]);
    gl.viewport(0, 0, dims.simW, dims.simH);

    gl.useProgram(diffuseProgram);
    gl.uniform1i(locs.diffuse.trail, 0);
    gl.uniform2f(locs.diffuse.simSize, dims.simW, dims.simH);
    gl.uniform1f(locs.diffuse.decay, SIM_PARAMS.decayFactor);
    gl.uniform1f(locs.diffuse.diffuseWeight, SIM_PARAMS.diffuseWeight);
    gl.uniform1f(locs.diffuse.maxTrail, useFloatTrail ? 3.5 : 1.0);
    gl.uniform4fv(locs.diffuse.attractors, attractorUniforms);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, trailTex[readTrailIdx]);

    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    readAgentIdx = writeAgentIdx;
    readTrailIdx = writeTrailIdx;
  }

  function render() {
    if (destroyed || contextLost) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, dims.canvasW, dims.canvasH);
    gl.disable(gl.BLEND);

    gl.useProgram(renderProgram);
    gl.uniform1i(locs.render.trail, 0);
    const exposure = useFloatTrail ? budget.exposure : budget.exposure * 1.45;
    gl.uniform1f(locs.render.exposure, exposure);
    gl.uniform4fv(locs.render.palette, paletteUniforms);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, trailTex[readTrailIdx]);

    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  function resize(newWidth, newHeight, newDpr) {
    if (destroyed || contextLost) return;
    viewWidth = newWidth;
    viewHeight = newHeight;
    dpr = newDpr;
    const nextDims = computeSimDimensions(viewWidth, viewHeight, dpr, budget);
    const nextAgents = getAgentCount(budget, viewWidth);

    canvas.width = nextDims.canvasW;
    canvas.height = nextDims.canvasH;

    const sizeChanged = nextDims.simW !== dims.simW || nextDims.simH !== dims.simH;
    const agentsChanged = nextAgents !== agentCount;
    dims = nextDims;
    agentCount = nextAgents;

    if (sizeChanged) {
      createTrailBuffers();
    }
    if (sizeChanged || agentsChanged) {
      createAgentBuffers();
    }
  }

  function setPalette(palette) {
    activePalette = palette;
    updatePaletteArray();
  }

  function reset() {
    if (destroyed || contextLost) return;
    createTrailBuffers();
    createAgentBuffers();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    disposeBuffersAndTextures();
    if (emptyVao) gl.deleteVertexArray(emptyVao);
    if (tf) gl.deleteTransformFeedback(tf);
    if (updateProgram) gl.deleteProgram(updateProgram);
    if (depositProgram) gl.deleteProgram(depositProgram);
    if (diffuseProgram) gl.deleteProgram(diffuseProgram);
    if (renderProgram) gl.deleteProgram(renderProgram);
  }

  return {
    name: 'WebGL2',
    getAgentCount: () => agentCount,
    step,
    render,
    resize,
    setPalette,
    reset,
    destroy,
  };
}
