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
  clickAttractorLife: 6.5,
  clickAttractorStrength: 3.8,
  clickAttractorRadiusFraction: 0.32,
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
    accentLight: '#0284c7',
    swatch: 'linear-gradient(135deg, #00d4ff 0%, #9b30ff 48%, #ff2e97 78%, #ffbe3b 100%)',
    swatchLight: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 42%, #7c3aed 74%, #be185d 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.000, 0.831, 1.000, 0.24], // #00d4ff electric cyan
      [0.608, 0.188, 1.000, 0.54], // #9b30ff neon violet
      [1.000, 0.180, 0.592, 0.78], // #ff2e97 luminous magenta
      [1.000, 0.745, 0.231, 1.00], // #ffbe3b warm amber/gold
    ],
    lightStops: [
      [0.957, 0.969, 0.984, 0.00], // #f4f7fb crisp paper
      [0.720, 0.910, 0.980, 0.24], // soft sky cyan
      [0.020, 0.580, 0.860, 0.54], // cerulean
      [0.486, 0.227, 0.929, 0.78], // vivid violet
      [0.745, 0.094, 0.365, 1.00], // deep magenta ink
    ],
  },
  {
    id: 'solar-reef',
    name: 'Solar Reef',
    accent: '#34d399',
    accentLight: '#047857',
    swatch: 'linear-gradient(135deg, #00f5a0 0%, #00d9f5 45%, #ff6b35 78%, #ffe66d 100%)',
    swatchLight: 'linear-gradient(135deg, #34d399 0%, #0d9488 45%, #ea580c 78%, #9a3412 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.000, 0.961, 0.627, 0.24], // #00f5a0 bioluminescent mint
      [0.000, 0.851, 0.961, 0.54], // #00d9f5 bright aqua
      [1.000, 0.420, 0.208, 0.80], // #ff6b35 coral flame
      [1.000, 0.902, 0.427, 1.00], // #ffe66d sunlit gold
    ],
    lightStops: [
      [0.957, 0.969, 0.984, 0.00], // #f4f7fb crisp paper
      [0.730, 0.950, 0.880, 0.24], // soft mint mist
      [0.055, 0.647, 0.620, 0.54], // ocean teal
      [0.918, 0.345, 0.047, 0.80], // reef coral
      [0.680, 0.220, 0.060, 1.00], // deep terracotta
    ],
  },
  {
    id: 'hypernova',
    name: 'Hypernova',
    accent: '#fb7185',
    accentLight: '#e11d48',
    swatch: 'linear-gradient(135deg, #2563eb 0%, #f43f5e 48%, #fb923c 78%, #fef08a 100%)',
    swatchLight: 'linear-gradient(135deg, #60a5fa 0%, #2563eb 42%, #e11d48 76%, #c2410c 100%)',
    stops: [
      [0.020, 0.031, 0.078, 0.00], // #050814 deep night
      [0.145, 0.388, 0.922, 0.24], // #2563eb cobalt electric
      [0.957, 0.247, 0.369, 0.56], // #f43f5e crimson neon
      [0.984, 0.573, 0.235, 0.80], // #fb923c molten tangerine
      [0.996, 0.941, 0.541, 1.00], // #fef08a incandescent gold
    ],
    lightStops: [
      [0.957, 0.969, 0.984, 0.00], // #f4f7fb crisp paper
      [0.790, 0.860, 0.990, 0.24], // soft cobalt wash
      [0.145, 0.388, 0.922, 0.56], // royal cobalt
      [0.882, 0.114, 0.282, 0.80], // vivid crimson
      [0.761, 0.255, 0.047, 1.00], // deep ember
    ],
  },
];

export function resolvePaletteForTheme(palette, theme) {
  const isLight = theme === 'light';
  return {
    id: palette.id,
    name: palette.name,
    accent: isLight ? palette.accentLight : palette.accent,
    accentLight: palette.accentLight,
    accentDark: palette.accent,
    swatch: isLight ? palette.swatchLight : palette.swatch,
    stops: isLight ? palette.lightStops : palette.stops,
  };
}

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
