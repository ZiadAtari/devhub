# Neon Grid

A synthwave arcade cabinet. A perspective grid scrolls toward you under a striped sun on Home, every tool group
lights its own neon tube, the date flickers on like a sign, and a faint CRT refresh band rolls down the screen.
Light mode is "outrun dawn": a dark violet rail against a pink sky.

| Dark | Light |
| --- | --- |
| ![Neon Grid dark Home](screenshots/dark-home.webp) | ![Neon Grid light Home](screenshots/light-home.webp) |
| ![JSON tool with a lit card](screenshots/dark-json-hover.webp) | ![Tasks board](screenshots/dark-tasks.webp) |

**Import:** Customize → Themes → Import pack… → [`devhub-pack-neon-grid.json`](devhub-pack-neon-grid.json), then
trust its custom CSS (needed for the motion). Needs DevHub v01.00.00+.

## What it demonstrates

| Feature | Where |
| --- | --- |
| Per-tool-group accents | `schemes.*.dynamic.kitAccents`: Work is magenta, Debug orange, Transform cyan, Inspect lime… The nav marker, focus rings and primary buttons follow the group of the open tool. |
| SVG asset in a zone background | The sun is an SVG (gradient disc cut by a `<mask>` of bands) in `assets`, placed with `backgrounds.stage` over a sky gradient. Day and night versions. |
| Brand logo asset | `brand.logo: "asset:logo"`, a wireframe mountain on a horizon. |
| Effects | `glow` on the primary button and slot notches, `bloom` on the title, `grain` + `vignette` on the canvas, `pointer` for the lit card edges and the cabinet glow. Light mode overrides them per scheme. |
| Built-in motion | `motion.animations`: `glow-pulse` on slot notches and the primary button. |
| customCss motion | The grid floor is `.hm-stage::after` rotated in 3D under a `perspective` on the stage; the animation only moves it with `transform`, so it stays on the compositor. Also: sign flicker, staggered "boot" of the tool grid, CRT roll, button sheen. |
| Three fonts | Orbitron (display), Exo 2 (sans), Share Tech Mono (mono). |

## Low graphics

The cabinet stays neon, but nothing moves: Low graphics sets `animation: none` and `transition: none` on every
element, drops the backdrop blur and text shadows, and switches the effects off. All keyframes are also wrapped in
`@media (prefers-reduced-motion: no-preference)`.

## Regenerate

```sh
node samples/packs/neon-grid/build.mjs
```
