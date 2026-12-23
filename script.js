import { initPhysarum } from './physarum/index.js';

function updateYearsOfExperience() {
  const startDate = new Date(2018, 10, 1); // November 2018
  const now = new Date();
  const years = Math.floor((now - startDate) / (1000 * 60 * 60 * 24 * 365.25));

  const statEl = document.getElementById('yearsExperience');
  const inlineEl = document.getElementById('yearsExperienceInline');
  if (statEl) statEl.textContent = String(years);
  if (inlineEl) inlineEl.textContent = String(years);
}

function setupNavigation() {
  const header = document.getElementById('siteHeader');
  const toggle = document.getElementById('navToggle');
  const mobileMenu = document.getElementById('mobileMenu');
  const navLinks = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
  const sections = Array.from(document.querySelectorAll('section[id]'));

  function setMenuOpen(open) {
    if (!toggle || !mobileMenu) return;
    toggle.classList.toggle('active', open);
    mobileMenu.classList.toggle('active', open);
    toggle.setAttribute('aria-expanded', String(open));
    mobileMenu.setAttribute('aria-hidden', String(!open));
    document.body.style.overflow = open ? 'hidden' : '';
  }

  toggle?.addEventListener('click', () => {
    const isOpen = mobileMenu?.classList.contains('active');
    setMenuOpen(!isOpen);
  });

  mobileMenu?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setMenuOpen(false));
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mobileMenu?.classList.contains('active')) {
      setMenuOpen(false);
    }
  });

  function updateHeaderAndActiveNav() {
    header?.classList.toggle('scrolled', window.scrollY > 28);

    const scrollPos = window.scrollY + window.innerHeight * 0.3;
    let activeId = '';
    for (const section of sections) {
      if (scrollPos >= section.offsetTop) {
        activeId = section.id;
      }
    }

    for (const link of navLinks) {
      const target = link.getAttribute('href')?.slice(1);
      link.classList.toggle('active', target === activeId);
    }
  }

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        updateHeaderAndActiveNav();
        ticking = false;
      });
    },
    { passive: true }
  );

  updateHeaderAndActiveNav();
}

function setupScrollReveal() {
  const els = document.querySelectorAll('.reveal');
  if (!els.length) return;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
  );

  els.forEach((el) => observer.observe(el));
}

const THEME_STORAGE_KEY = 'color-scheme';
const THEME_COLORS = {
  light: '#f4f7fb',
  dark: '#050814',
};

function setupTheme() {
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const toggleBtn = document.getElementById('themeToggle');
  const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
  const listeners = new Set();

  function getSystemTheme() {
    return darkMedia.matches ? 'dark' : 'light';
  }

  function readStoredTheme() {
    try {
      const value = localStorage.getItem(THEME_STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function writeStoredTheme(value) {
    try {
      if (value === 'light' || value === 'dark') {
        localStorage.setItem(THEME_STORAGE_KEY, value);
      } else {
        localStorage.removeItem(THEME_STORAGE_KEY);
      }
    } catch {
      // Storage may be blocked; keep in-memory override on <meta>.
    }
  }

  function getCurrentOverride() {
    const content = colorSchemeMeta?.content;
    return content === 'light' || content === 'dark' ? content : null;
  }

  function getResolvedTheme() {
    return getCurrentOverride() ?? getSystemTheme();
  }

  function applyOverride(override) {
    if (colorSchemeMeta) {
      colorSchemeMeta.content = override ?? 'light dark';
    }
    const resolved = override ?? getSystemTheme();
    if (themeColorMeta) {
      themeColorMeta.content = THEME_COLORS[resolved];
    }
    if (toggleBtn) {
      toggleBtn.title = resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    }
    for (const listener of listeners) {
      listener(resolved);
    }
    return resolved;
  }

  toggleBtn?.addEventListener('click', () => {
    const system = getSystemTheme();
    const target = getResolvedTheme() === 'dark' ? 'light' : 'dark';
    const nextOverride = target !== system ? target : null;
    writeStoredTheme(nextOverride);
    applyOverride(nextOverride);
  });

  darkMedia.addEventListener('change', () => {
    // Keep any explicit stored override; only re-resolve when following system or updating meta/canvas.
    applyOverride(getCurrentOverride());
  });

  window.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY || e.key === null) {
      applyOverride(readStoredTheme());
    }
  });

  applyOverride(readStoredTheme() ?? getCurrentOverride());

  return {
    getResolvedTheme,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

async function setupPhysarumControls(themeController) {
  const canvas = document.getElementById('physarum-canvas');
  if (!canvas) return;

  const playBtn = document.getElementById('sim-toggle-play');
  const playIconUse = document.querySelector('#sim-play-icon use');
  const playLabel = document.getElementById('sim-play-label');
  const paletteBtn = document.getElementById('sim-palette-btn');
  const paletteSwatch = document.getElementById('sim-palette-swatch');
  const paletteName = document.getElementById('sim-palette-name');
  const resetBtn = document.getElementById('sim-reset-btn');
  const engineBadge = document.getElementById('sim-engine-badge');

  function syncUI(state) {
    if (engineBadge) {
      engineBadge.textContent = state.backend;
      engineBadge.title =
        state.agentCount > 0
          ? `Active backend: ${state.backend} (${state.agentCount.toLocaleString()} agents)`
          : `Active backend: ${state.backend}`;
    }

    if (playIconUse && playLabel && playBtn) {
      const playing = state.userWantsPlay;
      playIconUse.setAttribute('href', playing ? '#icon-pause' : '#icon-play');
      playLabel.textContent = playing ? 'Pause' : 'Play';
      playBtn.setAttribute('aria-label', playing ? 'Pause simulation' : 'Play simulation');
      playBtn.title = playing ? 'Pause simulation' : 'Play simulation';
    }

    if (state.palette) {
      document.documentElement.style.setProperty('--accent-light', state.palette.accentLight);
      document.documentElement.style.setProperty('--accent-dark', state.palette.accentDark);
      if (paletteSwatch) {
        paletteSwatch.style.background = state.palette.swatch;
      }
      if (paletteName) {
        paletteName.textContent = state.palette.name;
      }
    }
  }

  const controller = await initPhysarum(canvas, {
    theme: themeController.getResolvedTheme(),
    onStateChange: syncUI,
  });

  themeController.onChange((theme) => controller.setTheme(theme));

  playBtn?.addEventListener('click', () => controller.togglePlay());
  paletteBtn?.addEventListener('click', () => controller.cyclePalette());
  resetBtn?.addEventListener('click', () => controller.reset());
}

document.addEventListener('DOMContentLoaded', () => {
  const themeController = setupTheme();
  updateYearsOfExperience();
  setupNavigation();
  setupScrollReveal();
  setupPhysarumControls(themeController).catch((err) => {
    console.warn('Physarum initialization error:', err);
  });
});
