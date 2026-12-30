# Botanica

A herbarium by day and a greenhouse at night. A eucalyptus sprig sways at the corner of Home, and a vine grows under the date. Cards sprout into place and flip their leaf-cut corners on hover. Soft pollen drifts by day, and fireflies blink at night.

| Day | Night |
| --- | --- |
| ![Botanica light Home](screenshots/light-home.webp) | ![Botanica dark Home](screenshots/dark-home.webp) |
| ![Tasks on specimen paper](screenshots/light-tasks.webp) | ![JSON tool at night](screenshots/dark-json.webp) |

**Import:** Customize → Themes → Import pack… → [`devhub-pack-botanica.json`](devhub-pack-botanica.json), then
trust its custom CSS. Needs DevHub v1.0.0+.

## What it demonstrates

| Feature | Where |
| --- | --- |
| Generated SVG assets | `build.mjs` draws the fern (26 leaflet pairs along a Bézier stem), sprig, vine, and sprout logo. Each uses day and night colorways (7 of 12 allowed `assets`). |
| Assets in four places | `backgrounds.sidebar` (fern, faded with `opacity`), `components["stage.title"].background` (vine), `backgrounds.stage` (sprig), `brand.logo`. |
| Animating an asset | customCss can't use `url()`. The stage hides its own sprig (`background-size: 0 0`) and its `::before` takes it with `background-image: inherit`, so the pseudo-element can sway with a transform. The vine under the date grows in the same way. |
| Per-tool components | `"tool:tasks"` puts the Tasks board on dot-ruled specimen paper. |
| Shapes in components | Leaf-cut radii (e.g. `[3, 14, 3, 14]`, `[6, 28, 6, 28]`) on tickets, modals, toasts, alerts and stats (and cards/slots in `customCss`). |
| Fonts | Fraunces (display, variable weight), Figtree (sans), DM Mono (mono). |
| Effects | `grain` as paper fibre, a warm `vignette`. |
| Fireflies | Two radial-gradient layers (`#app::before`, `#sidebar::after`) drift with transforms and blink with opacity, at different speeds. |

## Low graphics

The illustrations, paper texture, and leaf shapes stay. Swaying, sprouting, pollen drift, and firefly blinking stop.

## Regenerate

```sh
node samples/packs/botanica/build.mjs
```
