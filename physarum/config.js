export const BASE_BG = '#050814';
export const BASE_BG_RGB = [0.020, 0.031, 0.078];

export const SIM_PARAMS = {
  sensorAngle: 0.42,
  turnAngle: 0.38,
  sensorDistance: 14.0,
  moveSpeed: 1.35,
  decayFactor: 0.948,
  diffuseWeight: 0.82,
  randomSteer: 0.08,
  maxAttractors: 8,
  clickAttractorLife: 5.5,
  clickAttractorStrength: 2.8,
  clickAttractorRadiusFraction: 0.24,
  cursorAttractorStrength: 0.75,
  cursorAttractorRadiusFraction: 0.16,
  maxDpr: 1.5,
  mobileBreakpoint: 768,
  warmupSteps: 28,
  reducedMotionSteps: 56,
};

export const BACKEND_BUDGETS = {
  webgpu: {
    desktopAgents: 327680, // 1280 * 256 workgroups
    mobileAgents: 163840,  // 640 * 256 workgroups
    trailScale: 1.0,
    maxTrailDim: 1920,
    depositAmount: 0.055,
    exposure: 1.25,
  },
  webgl2: {
    desktopAgents: 72000,
    mobileAgents: 36000,
    trailScale: 0.65,
    maxTrailDim: 1280,
    depositAmount: 0.20,
    exposure: 1.35,
  },
};

export const PALETTES = [
  {
    id: 'bioluminescent',
    name: 'Bioluminescent',
    accent: '#22d3ee',
    swatch: 'linear-gradient(135deg, #00d4ff 0%, #9b30ff 48%, #ff2e97 78%, #ffbe3b 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.000, 0.831, 1.000, 0.24], // #00d4ff electric cyan
      [0.608, 0.188, 1.000, 0.54], // #9b30ff neon violet
      [1.000, 0.180, 0.592, 0.78], // #ff2e97 luminous magenta
      [1.000, 0.745, 0.231, 1.00], // #ffbe3b warm amber/gold
    ],
  },
  {
    id: 'solar-reef',
    name: 'Solar Reef',
    accent: '#34d399',
    swatch: 'linear-gradient(135deg, #00f5a0 0%, #00d9f5 45%, #ff6b35 78%, #ffe66d 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.000, 0.961, 0.627, 0.24], // #00f5a0 bioluminescent mint
      [0.000, 0.851, 0.961, 0.54], // #00d9f5 bright aqua
      [1.000, 0.420, 0.208, 0.80], // #ff6b35 coral flame
      [1.000, 0.902, 0.427, 1.00], // #ffe66d sunlit gold
    ],
  },
  {
    id: 'hypernova',
    name: 'Hypernova',
    accent: '#fb7185',
    swatch: 'linear-gradient(135deg, #2563eb 0%, #f43f5e 48%, #fb923c 78%, #fef08a 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.145, 0.388, 0.922, 0.24], // #2563eb cobalt electric
      [0.957, 0.247, 0.369, 0.56], // #f43f5e crimson neon
      [0.984, 0.573, 0.235, 0.80], // #fb923c molten tangerine
      [0.996, 0.941, 0.541, 1.00], // #fef08a incandescent gold
    ],
  },
];

export function computeSimDimensions(viewWidth, viewHeight, dpr, budget) {
  const safeW = Math.max(1, Math.round(viewWidth * dpr));
  const safeH = Math.max(1, Math.round(viewHeight * dpr));
  let simW = Math.max(160, Math.round(safeW * budget.trailScale));
  let simH = Math.max(120, Math.round(safeH * budget.trailScale));

  const maxDim = Math.max(simW, simH);
  if (maxDim > budget.maxTrailDim) {
    const scale = budget.maxTrailDim / maxDim;
    simW = Math.max(160, Math.round(simW * scale));
    simH = Math.max(120, Math.round(simH * scale));
  }

  return { canvasW: safeW, canvasH: safeH, simW, simH };
}

export function getAgentCount(budget, viewportWidth) {
  return viewportWidth < SIM_PARAMS.mobileBreakpoint
    ? budget.mobileAgents
    : budget.desktopAgents;
}

export function createInitialAgents(count, width, height) {
  const data = new Float32Array(count * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  const ringCount = Math.floor(count * 0.65);

  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    let x;
    let y;
    let angle;

    if (i < ringCount) {
      // Soft radial nebula so luminous filaments weave across the viewport immediately.
      const theta = Math.random() * Math.PI * 2;
      const radial = Math.pow(Math.random(), 0.72) * minDim * 0.44;
      const stretchX = Math.max(1.0, width / minDim * 0.82);
      const stretchY = Math.max(1.0, height / minDim * 0.82);
      x = cx + Math.cos(theta) * radial * stretchX;
      y = cy + Math.sin(theta) * radial * stretchY;
      // Wrap cleanly within simulation bounds.
      x = ((x % width) + width) % width;
      y = ((y % height) + height) % height;
      const toCenter = Math.atan2(cy - y, cx - x);
      const swirl = (Math.random() < 0.5 ? 1 : -1) * (0.25 + Math.random() * 0.55);
      angle = toCenter + swirl;
    } else {
      x = Math.random() * width;
      y = Math.random() * height;
      angle = Math.random() * Math.PI * 2;
    }

    data[offset] = x;
    data[offset + 1] = y;
    data[offset + 2] = angle;
    data[offset + 3] = Math.random() * 1000.0;
  }

  return data;
}
