# DevHub samples

Reference Style Packs and custom tools that show what DevHub can do. Each one is a working file you can
import as-is, plus the script that generates it, so you can read how it's built and start your own from it.

- **Style Packs** change how DevHub looks and moves. Import one from **Customize → Themes → Import pack…**.
- **Custom tools** add new tools to the sidebar. Import one from **Customize → Tools → Import tool**.

Both are plain JSON. Packs with custom CSS and tools with scripts ask for your consent on import, and every sample except npm Latest and Ask an LLM works offline.

## Style Packs

| Pack | Taste | Shows off |
| --- | --- | --- |
| [Neon Grid](packs/neon-grid/) | Synthwave arcade cabinet: a perspective grid scrolls under a striped sun, neon tubes, flickering sign type | `dynamic.kitAccents` (a neon colour per tool group), SVG asset in `backgrounds`, glow / bloom / grain / vignette, pointer light, keyframes in `customCss` |
| [Botanica](packs/botanica/) | A herbarium by day, a greenhouse at night: hand-drawn ferns that sway, leaf-cut cards, pollen and fireflies | Seven generated SVG `assets` (day + night), `brand` logo asset, 3 bundled fonts, `tool:<id>` components, patterns, the `background-image: inherit` trick for animating an asset |
| [Prism](packs/prism/) | Holographic foil on pearl, or black opal: cards turn iridescent under the pointer, a rainbow ring spins round the search box | `effects.glass` with strong chromatic aberration and per-part overrides, foil driven by `effects.pointer`, gradient paint in components, opal aurora |

[Neon Grid](packs/neon-grid/) · [Botanica](packs/botanica/) · [Prism](packs/prism/)

<p>
<img src="packs/neon-grid/screenshots/dark-home.webp" width="32%" alt="Neon Grid, dark">
<img src="packs/botanica/screenshots/light-home.webp" width="32%" alt="Botanica, light">
<img src="packs/prism/screenshots/light-home-hover.webp" width="32%" alt="Prism, light">
</p>

All three are dual packs (dark and light), Schema v3, and need DevHub v1.0.0 or newer. Every
animation sits in `customCss` or `motion`, so **Low graphics** (Customize → Appearance → Performance) and the
system's reduce-motion setting turn all of it off and leave a still version of the same look.

### Regenerating a pack

```sh
node samples/packs/neon-grid/build.mjs
```

The generators need only Node 20+ and npm: fonts are downloaded from Fontsource on first run and cached in
`samples/packs/.cache/` (git-ignored). Each one validates the pack with DevHub's own importer and refuses to write
it if anything would be dropped on import, and `test/samples/packs.test.js` checks the committed JSON the same way.
Shared helpers (fonts, SVG data URIs, staggered delays, prettier output) are in [`packs/_kit/kit.mjs`](packs/_kit/kit.mjs).

## Custom tools

| Tool | What it does |
| --- | --- |
| [Flame Graph](tools/flame-graph/) | Paste collapsed stacks or a Chrome/Node `.cpuprofile` and explore an interactive flame graph (click to zoom, wheel, search highlight, PNG export). |
| [Easing Lab](tools/easing-lab/) | Drag cubic-bezier handles or tune a spring, watch live previews, copy the CSS. |
| [Pixel Inspector](tools/pixel-inspector/) | Drop or paste a screenshot, zoom, measure gaps with edge snapping, pick colours and check WCAG contrast. |
| [Authenticator](tools/totp/) | 2FA codes from seeds saved in **Customize → Secrets**. Shows how a tool uses a secret without ever seeing it. |
| [npm Latest](tools/npm-latest/) | Paste a `package.json` and see which dependencies are behind their latest npm release. Shows how a tool uses the network through DevHub, limited to the one host it declares. |
| [Ask an LLM](tools/ask-llm/) | Send text to Claude, OpenAI, OpenRouter or a local model and watch the answer stream in. Shows streamed responses, `helpers.show` and API keys the tool never sees. |
| [CI Status](tools/ci-status/) | GitHub Actions status for your repositories, in a Home slot that refreshes every 5 minutes. Shows `permissions.schedule`, `widget` and an optional token. |

The tools take their colours and fonts from the active pack, so each sample pack restyles them too.

## Learn more

- [Building themes & Style Packs](../docs/building-themes.md): every field these packs use.
- [Building tools](../docs/building-tools.md): the custom tool format and script runtime.
