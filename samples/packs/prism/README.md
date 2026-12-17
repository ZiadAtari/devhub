# Prism

Holographic foil on pearl, or black opal after dark. Tool cards and Home slots turn iridescent where the pointer
is, a rainbow ring spins round the search box, an opal aurora turns slowly behind everything, the title catches a
travelling rainbow edge, and the command palette, menus and toasts are real glass that splits light at the edges.

| Pearl (light) | Black opal (dark) |
| --- | --- |
| ![Prism light Home with a foil card](screenshots/light-home-hover.webp) | ![Prism dark Home](screenshots/dark-home-hover.webp) |
| ![Glass command palette](screenshots/light-json-palette.webp) | ![Glass toast over Tasks](screenshots/dark-tasks-toast.webp) |

**Import:** Customize → Themes → Import pack… → [`devhub-pack-prism.json`](devhub-pack-prism.json), then trust its
custom CSS. Needs DevHub v01.00.00+.

## What it demonstrates

| Feature | Where |
| --- | --- |
| Liquid glass with aberration | `effects.glass`: `refract: "overlays"` (palette, menus, toasts), `aberration: 16` for prismatic fringes, `scrim`, `opaque` fallback, and `parts.toast` overrides. The dark scheme overrides `opaque`, `scrim` and `brightness`. |
| Pointer-driven foil | `effects.pointer` sets `--lx/--ly` on the hovered card; customCss draws a repeating rainbow there with `mix-blend-mode`, shifted by the pointer and masked to a circle around it. |
| Spinning ring without `@property` | customCss can't contain `<` or `>`, so `@property` syntax strings are out. The ring is an oversized conic-gradient square behind the input that rotates with `transform`, clipped by the input's rounded corners. |
| Gradient paint in components | The iridescent nav pill, primary button (its gradient slides on hover), `segment:on`, slot notches and toasts. |
| Frosted chrome | `blur` on the sidebar, tab bar and slots lets the aurora show through. |
| Fonts | Unbounded (display), Manrope (sans), Martian Mono (mono). |

## Low graphics

Glass becomes the solid `opaque` colour, blur goes away, and the aurora, ring, foil sheen and shine stop.

## Regenerate

```sh
node samples/packs/prism/build.mjs
```
