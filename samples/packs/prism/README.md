# Prism

Holographic foil on pearl, or black opal after dark. Buttons and icons are iridescent, and a rainbow ring spins around the search box. An opal aurora turns slowly behind everything, and the title has a moving rainbow edge. The command palette, menus, and toasts use refracting glass.

| Pearl (light) | Black opal (dark) |
| --- | --- |
| ![Prism light Home](screenshots/light-home-hover.webp) | ![Prism dark Home](screenshots/dark-home-hover.webp) |
| ![Glass command palette](screenshots/light-json-palette.webp) | ![Glass toast over Tasks](screenshots/dark-tasks-toast.webp) |

**Import:** Customize → Themes → Import pack… → [`devhub-pack-prism.json`](devhub-pack-prism.json), then trust its
custom CSS. Needs DevHub v1.0.0+.

## What it demonstrates

| Feature | Where |
| --- | --- |
| Liquid glass with aberration | `effects.glass`: `refract: "overlays"` (palette, menus, toasts), `aberration: 16` for prismatic fringes, `scrim`, `opaque` fallback, and `parts.toast` overrides. The dark scheme overrides `opaque`, `scrim` and `brightness`. |
| Spinning ring without `@property` | customCss can't contain `<` or `>`, so `@property` syntax strings are out. The ring is an oversized conic-gradient square behind the input that rotates with `transform`, clipped by the input's rounded corners. |
| Gradient paint in components | The iridescent nav pill, primary button (its gradient slides on hover), `segment:on`, slot notches and toasts. |
| Frosted chrome | `blur` on the sidebar, tab bar and slots lets the aurora show through. |
| Fonts | Unbounded (heading font), Manrope (sans), Martian Mono (mono). |

## Low graphics

Glass becomes the solid `opaque` colour, blur goes away, and the aurora, ring, sidebar edge and shine stop.

## Regenerate

```sh
node samples/packs/prism/build.mjs
```
