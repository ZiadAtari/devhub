# DevHub Documentation

This index lists the DevHub documentation. DevHub compiles into **one self-contained HTML file** (`dist/DevHub.html`). It includes offline privacy, pluggable sync, custom tools, and a Style Pack engine (v1, v2, and v3).

## Documentation Map

| Guide | Who it is for | What it covers |
| --- | --- | --- |
| [**System Architecture**](architecture.md) | Contributors and integrators | Build pipeline (`config.mjs` and `vite.config.js`), boot sequence, hash router, and module map. Also covers workbench tabs, split pane, 12-column Home track, paste detector, and search bars. |
| [**Storage, Sync & Security**](storage-sync-security.md) | Power users, security reviewers, and sync authors | File-scoped `localStorage` (FNV-1a), IndexedDB `'kv'` schema, `DevHub.data` v2 backups, and `mergeDocs`. Also covers build-time CSP, the network guard, sync adapters (`file`, `gist`, `rest`), capability trust (`capabilities.js`), and Worker sandboxes. |
| [**Network Access & Secrets**](network-and-secrets.md) | Users, tool authors, and security reviewers | Online switch, per-host grants, encrypted secret vault, and scheduled tools. Also covers the network broker, script sandbox limits, and threats outside DevHub protection. |
| [**Building Tools**](building-tools.md) | Tool and plugin authors | Zero-CLI Tool Pack v1 (`template`, `reference`, `pipeline`, `script`, Canvas API, theme/font snapshots, image input, SHA-256 trust). Also covers Platform API v1 (`DevHub.register`, `new-tool`, `customTools`, `homeWidgets`, `detect`, `palette`, and `src/lib/` primitives). |
| [**Building Themes & Style Packs**](building-themes.md) | Theme and Style Pack authors | CSS 9-layer cascade, Design compiler, and CSSOM painter. Covers Schema v1, v2, and v3 (`palette` OKLab math, OKLCH `seed`, 91 tokens, materials, textures, 32+ components, 10 zones, fonts, assets, Liquid Glass, effects, motion). Also covers Style Studio and theme plugin APIs. |
| [**Development, Testing & Release**](development-and-testing.md) | Open-source maintainers and contributors | CLI (`npm run devhub`), Vitest (`happy-dom`) rules, `verify.mjs`, and Playwright checks (`smoke`, `perf`, `visual`). Also covers Windows CRLF and Prettier rules, plus the GitHub Actions release workflow. |
| [**Product Context**](../PRODUCT.md) | Contributors and coding agents | Target users, core promises (offline, private, one file), and product rules for every change. |
| [**Design System**](../DESIGN.md) | Contributors and coding agents | The "Modular Track" visual system: color tokens, typography, layout grid, elevation, components, and UI rules. |
| [**Versioning & Releases**](versioning.md) | Maintainers and contributors | Breaking changes, patch/minor/major checklist with examples, `## Unreleased` changelog notes, and `npm run release:prepare`. |

---

## Quick Numbers

- **Built-in Catalog (`CATALOG_VERSION = 1`):** 8 kits, **42 built-in tools** (plus `home`), **14 built-in themes** (7 Dark, 7 Light), **3 sync adapters**, **87 SVG icons**, and **5 official presets** (`full`, `minimal`, `web`, `node`, `connected-gist`).
- **Two Tool Models:** Zero-CLI custom tools (`Tool Pack v1`) save in `DevHub.data` and run in a `blob:` Web Worker sandbox. Build-time tools live in `src/tools/` or gitignored `custom-tools/` and use `Platform API v1`.
- **Three Style Pack Generations:**
  - Schema `v1`: token map.
  - Schema `v2`: materials, textures, typography, chrome, and dynamic behaviors.
  - Schema `v3`: palette math, 32+ components, `"tool:<id>"` selectors, 10 background zones, bundled WOFF2 fonts, assets, Liquid Glass, and keyframes.
