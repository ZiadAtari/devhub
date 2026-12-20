# Botanica

A herbarium by day and a greenhouse at night. A eucalyptus sprig sways at the corner of Home, a vine grows in under
the date, cards sprout into place and flip their leaf-cut corners when you hover them. By day, soft pollen drifts;
at night fireflies blink in the dark.

| Day | Night |
| --- | --- |
| ![Botanica light Home](screenshots/light-home.webp) | ![Botanica dark Home](screenshots/dark-home.webp) |
| ![Tasks on specimen paper](screenshots/light-tasks.webp) | ![JSON tool at night](screenshots/dark-json.webp) |

**Import:** Customize → Themes → Import pack… → [`devhub-pack-botanica.json`](devhub-pack-botanica.json), then
trust its custom CSS. Needs DevHub v1.0.0+.

## What it demonstrates

| Feature | Where |
| --- | --- |
| Generated SVG assets | `build.mjs` draws the fern (26 leaflet pairs along a Bézier stem), the sprig, the vine and the sprout logo, each in a day and a night colourway: 7 of the 12 allowed `assets`. |
| Assets in four places | `backgrounds.sidebar` (fern, faded with `opacity`), `components["stage.title"].background` (vine), `backgrounds.stage` (sprig), `brand.logo`. |
| Animating an asset | customCss can't use `url()`. The stage hides its own sprig (`background-size: 0 0`) and its `::before` takes it with `background-image: inherit`, so the pseudo-element can sway with a transform. The vine under the date grows in the same way. |
| Per-tool components | `"tool:tasks"` puts the Tasks board on dot-ruled specimen paper. |
| Shapes in components | Leaf-cut radii (e.g. `[3, 14, 3, 14]`, `[6, 28, 6, 28]`) on tickets, modals, toasts, alerts and stats (and cards/slots in `customCss`). |
| Fonts | Fraunces (display, variable weight), Figtree (sans), DM Mono (mono). |
| Effects | `grain` as paper fibre, a warm `vignette`. |
| Fireflies | Two radial-gradient layers (`#app::before`, `#sidebar::after`) drift with transforms and blink with opacity, at different speeds. |

## Low graphics

The illustrations, paper and leaf shapes stay; the sway, sprouting, pollen drift and firefly blink stop.

## Regenerate

```sh
node samples/packs/botanica/build.mjs
```
