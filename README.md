# Obin Joseph — Portfolio Website

Personal portfolio for **Obin Joseph**, Senior Data Engineer in Newcastle, UK. Built as a zero-build static site using semantic HTML, modern CSS, and native ES modules — ready for GitHub Pages.

## Live Site

- Primary URL: `https://www.obinjoseph.com`

## Features

- **Vibrant Physarum background simulation** (`physarum/`) over a deep `#050814` base
  - **Primary backend (`physarum/backends/webgpu.js`)**: WGSL compute shaders with atomic deposit buffer (~328k agents desktop, ~164k mobile). Initializes and validates adapter, device, buffers, and pipelines before locking the canvas context.
  - **Automatic fallback (`physarum/backends/webgl2.js`)**: GLSL ES 3.00 Transform Feedback + ping-pong framebuffers (~72k agents desktop, ~36k mobile, `0.65` trail scale with higher deposit weight).
  - **Device-lost recovery**: Automatically clones/replaces the canvas DOM node and falls back to WebGL2 on `device.lost`.
  - **Interactive food attractors**: Click/tap open space to drop temporary attractors; subtle cursor attraction on pointer move. Clicks inside links, buttons, and controls are ignored.
  - **3 switchable palettes**: Bioluminescent, Solar Reef, and Hypernova.
  - **Accessibility & performance**: DPR capped at `1.5`, agent count halved below `768px`, pauses on hidden tab (`visibilitychange`), renders a calm static frame when `prefers-reduced-motion: reduce` is enabled.
- **Scannable glass UI**: Translucent dark glass cards (`backdrop-filter: blur`) with `Space Grotesk`, `Inter`, and `JetBrains Mono`.
- **Corner control bar**: Play/Pause, Palette Switcher, Reset Simulation, and active engine badge (`WebGPU` or `WebGL2`).

## Testing Both Backends

Serve locally with any static HTTP server (ES modules require HTTP, not `file://`):

```bash
python3 -m http.server 8123
```

Then preview:

- Default (WebGPU with automatic WebGL2 fallback): `http://localhost:8123/`
- Force WebGPU attempt: `http://localhost:8123/?backend=webgpu`
- Force WebGL2 fallback: `http://localhost:8123/?backend=webgl2`

## Repository Structure

- `index.html` — Single-page semantic portfolio (Hero, About, Tech Stack, Certifications)
- `style.css` — Design tokens, glass surfaces, typography, responsive layout, corner controls
- `script.js` — Native ES module wiring navigation, scroll reveals, experience counter, and simulation controls
- `physarum/index.js` — Engine detection, dynamic imports, lifecycle, and pointer events
- `physarum/config.js` — Shared parameters, color ramps, and per-backend budgets
- `physarum/backends/webgpu.js` — WGSL compute + render backend
- `physarum/backends/webgl2.js` — GLSL Transform Feedback + ping-pong framebuffer fallback
- `CNAME`, `favicon.svg`, `robots.txt`, `sitemap.xml` — Domain and SEO assets
