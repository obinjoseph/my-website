import { PALETTES, SIM_PARAMS, resolvePaletteForTheme } from './config.js';

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, summary, [role="button"], [data-no-attractor]';

function getRequestedBackend() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('backend') || '').trim().toLowerCase();
  if (raw === 'webgl2' || raw === 'webgpu') return raw;
  return 'auto';
}

export async function initPhysarum(canvas, callbacks = {}) {
  let currentCanvas = canvas;
  let backend = null;
  let paletteIndex = 0;
  let currentTheme = callbacks.theme === 'light' ? 'light' : 'dark';
  let rafId = null;
  let simTime = 0;
  let lastFrameTime = performance.now();
  let resizeTimer = null;
  let destroyed = false;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let userWantsPlay = !reducedMotion;

  // Slot 0 = subtle cursor attractor, slots 1..7 = click/tap temporary food attractors.
  const clickAttractors = [];
  let nextClickSlot = 0;
  const maxClickSlots = SIM_PARAMS.maxAttractors - 1;

  const cursor = {
    nx: 0.5,
    ny: 0.5,
    activity: 0,
  };

  function getActivePalette() {
    return resolvePaletteForTheme(PALETTES[paletteIndex], currentTheme);
  }

  function buildAttractorPayload() {
    const payload = [
      {
        nx: cursor.nx,
        ny: cursor.ny,
        strength: cursor.activity > 0.01 ? SIM_PARAMS.cursorAttractorStrength * cursor.activity : 0,
        radiusFraction: SIM_PARAMS.cursorAttractorRadiusFraction,
      },
    ];

    for (let i = 0; i < maxClickSlots; i++) {
      const a = clickAttractors[i];
      if (a && a.life > 0) {
        const lifeNorm = a.life / SIM_PARAMS.clickAttractorLife;
        const envelope = Math.min(1.0, lifeNorm * 1.45);
        payload.push({
          nx: a.nx,
          ny: a.ny,
          strength: SIM_PARAMS.clickAttractorStrength * envelope,
          radiusFraction: SIM_PARAMS.clickAttractorRadiusFraction,
        });
      } else {
        payload.push({ nx: 0, ny: 0, strength: 0, radiusFraction: 0 });
      }
    }

    return payload;
  }

  function updateAttractors(dt) {
    if (cursor.activity > 0) {
      cursor.activity = Math.max(0, cursor.activity - dt * 0.85);
    }
    for (let i = 0; i < clickAttractors.length; i++) {
      const a = clickAttractors[i];
      if (a && a.life > 0) {
        a.life = Math.max(0, a.life - dt);
      }
    }
  }

  function runWarmup(steps) {
    if (!backend) return;
    const empty = buildAttractorPayload();
    for (let i = 0; i < steps; i++) {
      simTime += 0.016;
      backend.step(empty, simTime);
    }
    backend.render();
  }

  function getState() {
    const activeClickCount = clickAttractors.filter((a) => a && a.life > 0).length;
    return {
      backend: backend ? backend.name : 'Static',
      agentCount: backend ? backend.getAgentCount() : 0,
      palette: getActivePalette(),
      playing: rafId !== null,
      userWantsPlay,
      reducedMotion,
      activeAttractors: activeClickCount,
      cursorActivity: Number(cursor.activity.toFixed(2)),
    };
  }

  function emitState() {
    const state = getState();
    callbacks.onStateChange?.(state);
    callbacks.onBackendChange?.(state.backend, state.agentCount);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function frame(now) {
    rafId = null;
    if (destroyed || !backend || !userWantsPlay || document.hidden) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    simTime += dt;

    updateAttractors(dt);
    backend.step(buildAttractorPayload(), simTime);
    backend.render();

    rafId = requestAnimationFrame(frame);
  }

  function startLoop() {
    if (destroyed || !backend || !userWantsPlay || document.hidden || rafId !== null) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  async function initWebGL2(targetCanvas) {
    const { createWebGL2Backend } = await import('./backends/webgl2.js');
    return createWebGL2Backend(targetCanvas, { palette: getActivePalette() });
  }

  async function handleWebGPUDeviceLost(info) {
    if (destroyed) return;
    console.warn('WebGPU device lost, switching cleanly to WebGL2:', info?.message || info?.reason);
    const wasPlaying = userWantsPlay;
    stopLoop();

    if (backend) {
      backend.destroy();
      backend = null;
    }

    // Clone and replace canvas so the WebGL2 context starts from a clean DOM node.
    const freshCanvas = currentCanvas.cloneNode(false);
    currentCanvas.replaceWith(freshCanvas);
    currentCanvas = freshCanvas;

    try {
      backend = await initWebGL2(currentCanvas);
      runWarmup(reducedMotion ? SIM_PARAMS.reducedMotionSteps : SIM_PARAMS.warmupSteps);
      emitState();
      if (wasPlaying && !document.hidden) {
        startLoop();
      }
    } catch (err) {
      console.error('Fallback to WebGL2 after device.lost failed:', err);
      emitState();
    }
  }

  async function createPreferredBackend() {
    const requested = getRequestedBackend();

    if (requested === 'webgl2') {
      return initWebGL2(currentCanvas);
    }

    if (requested === 'webgpu' || 'gpu' in navigator) {
      try {
        const { createWebGPUBackend } = await import('./backends/webgpu.js');
        return await createWebGPUBackend(currentCanvas, {
          palette: getActivePalette(),
          onDeviceLost: handleWebGPUDeviceLost,
        });
      } catch (err) {
        console.warn('WebGPU unavailable, falling back to WebGL2:', err?.message || err);
      }
    }

    return initWebGL2(currentCanvas);
  }

  function getCanvasSize() {
    return {
      width: currentCanvas.clientWidth || window.innerWidth || 1,
      height: currentCanvas.clientHeight || window.innerHeight || 1,
    };
  }

  let { width: lastWidth, height: lastHeight } = getCanvasSize();
  let lastDpr = Math.min(window.devicePixelRatio || 1, SIM_PARAMS.maxDpr);

  // Event handlers on window so foreground navigation and buttons remain unobstructed.
  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target instanceof Element && e.target.closest(INTERACTIVE_SELECTOR)) return;

    const { width: w, height: h } = getCanvasSize();
    clickAttractors[nextClickSlot] = {
      nx: Math.min(1, Math.max(0, e.clientX / w)),
      ny: Math.min(1, Math.max(0, e.clientY / h)),
      life: SIM_PARAMS.clickAttractorLife,
    };
    nextClickSlot = (nextClickSlot + 1) % maxClickSlots;

    // If paused or in reduced motion, step gently once on explicit click for subtle feedback.
    if (backend && !rafId && !reducedMotion) {
      backend.step(buildAttractorPayload(), simTime + 0.016);
      backend.render();
    }
  }

  function onPointerMove(e) {
    const { width: w, height: h } = getCanvasSize();
    cursor.nx = Math.min(1, Math.max(0, e.clientX / w));
    cursor.ny = Math.min(1, Math.max(0, e.clientY / h));
    cursor.activity = 1.0;
  }

  function onPointerLeave() {
    cursor.activity = 0;
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stopLoop();
    } else if (userWantsPlay) {
      startLoop();
    }
    emitState();
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (destroyed || !backend) return;
      const { width: nextW, height: nextH } = getCanvasSize();
      const nextDpr = Math.min(window.devicePixelRatio || 1, SIM_PARAMS.maxDpr);

      // Ignore no-op resizes and mobile browser address-bar height jitter on scroll.
      if (nextW === lastWidth && nextH === lastHeight && nextDpr === lastDpr) return;
      const isTouchOrNarrow =
        nextW < 1024 || window.matchMedia('(pointer: coarse)').matches;
      if (
        isTouchOrNarrow &&
        nextW === lastWidth &&
        nextDpr === lastDpr &&
        Math.abs(nextH - lastHeight) < 200
      ) {
        return;
      }

      lastWidth = nextW;
      lastHeight = nextH;
      lastDpr = nextDpr;

      backend.resize(nextW, nextH, nextDpr);
      runWarmup(reducedMotion ? SIM_PARAMS.reducedMotionSteps : 10);
      emitState();
    }, 180);
  }

  try {
    backend = await createPreferredBackend();
  } catch (err) {
    console.warn('Both WebGPU and WebGL2 failed; keeping static background.', err);
    backend = null;
  }

  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('blur', onPointerLeave, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize, { passive: true });

  if (backend) {
    runWarmup(reducedMotion ? SIM_PARAMS.reducedMotionSteps : SIM_PARAMS.warmupSteps);
    if (userWantsPlay) {
      startLoop();
    }
  }

  function togglePlay() {
    if (!backend) return getState();
    userWantsPlay = !userWantsPlay;
    if (userWantsPlay) {
      startLoop();
    } else {
      stopLoop();
    }
    emitState();
    return getState();
  }

  function setPalette(indexOrId) {
    let idx = paletteIndex;
    if (typeof indexOrId === 'number' && indexOrId >= 0 && indexOrId < PALETTES.length) {
      idx = indexOrId;
    } else if (typeof indexOrId === 'string') {
      const found = PALETTES.findIndex((p) => p.id === indexOrId);
      if (found >= 0) idx = found;
    }
    paletteIndex = idx;
    if (backend) {
      backend.setPalette(getActivePalette());
      backend.render();
    }
    emitState();
    return getActivePalette();
  }

  function cyclePalette() {
    return setPalette((paletteIndex + 1) % PALETTES.length);
  }

  function setTheme(theme) {
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    if (nextTheme === currentTheme) return getActivePalette();
    currentTheme = nextTheme;
    if (backend) {
      backend.setPalette(getActivePalette());
      backend.render();
    }
    emitState();
    return getActivePalette();
  }

  function reset() {
    clickAttractors.length = 0;
    nextClickSlot = 0;
    cursor.activity = 0;
    simTime = 0;
    if (backend) {
      backend.reset();
      runWarmup(reducedMotion ? SIM_PARAMS.reducedMotionSteps : SIM_PARAMS.warmupSteps);
    }
    emitState();
    return getState();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoop();
    clearTimeout(resizeTimer);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('blur', onPointerLeave);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onResize);
    if (backend) {
      backend.destroy();
      backend = null;
    }
  }

  emitState();

  const controller = {
    togglePlay,
    cyclePalette,
    setPalette,
    setTheme,
    reset,
    getState,
    destroy,
  };

  window.__physarum = {
    getState,
  };

  return controller;
}
