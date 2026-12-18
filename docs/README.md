# DevHub Documentation

Welcome to the DevHub documentation. DevHub is a modular engineering workbench that compiles into **one self-contained HTML file** (`dist/DevHub.html`) with built-in offline privacy, pluggable sync, zero-CLI and build-time custom tools, and a declarative Style Pack v1/v2/v3 engine.

## Documentation Map

| Guide | Who it is for | What it covers |
| --- | --- | --- |
| [**System Architecture**](architecture.md) | Contributors & integrators | Build pipeline (`config.mjs` + `vite.config.js`), boot sequence, hash router, multi-tab workbench & split pane, 12-column Modular Track Home, paste-detection pipeline, expanding search bars, and full module map. |
| [**Storage, Sync & Security**](storage-sync-security.md) | Power users, security reviewers & sync authors | `localStorage` file-scoping (FNV-1a), IndexedDB `'kv'` schema, `DevHub.data` v2 backups, three-way merge (`mergeDocs`), build-time CSP + runtime network guard, sync adapter contract (`file`, `gist`, `rest`), digest-pinned capability trust (`capabilities.js`), and Worker sandboxing. |
| [**Network Access & Secrets**](network-and-secrets.md) | Users, tool authors & security reviewers | The Online switch, per-host grants, the encrypted secret vault, scheduled tools, the request path through the network broker, what the script sandbox removes, limits, and what DevHub can't protect against. |
| [**Building Tools**](building-tools.md) | Tool & plugin authors | Zero-CLI Tool Pack v1 (`template`, `reference`, `pipeline`, `script` + Live `2d`/`webgl`/`webgl2` Canvas API, theme/font snapshots, image paste/drop, SHA-256 trust) **and** Platform API v1 (`DevHub.register`, `new-tool`, `customTools`, `homeWidgets`, `detect`, `palette`, shared `src/lib/` primitives). |
| [**Building Themes & Style Packs**](building-themes.md) | Theme & Style Pack authors | CSS 9-layer cascade, Design lowering & incremental CSSOM painter, Schema v1/v2/v3 reference (`palette` OKLab math, OKLCH `seed`, all 90 tokens, materials, textures, 32+ component parts, 10 background zones, WOFF2 fonts & assets, Liquid Glass & effects, motion), Style Studio guide, and Theme Engine Plugin APIs. |
| [**Development, Testing & Release**](development-and-testing.md) | Open-source maintainers & contributors | CLI (`npm run devhub`), Vitest (`happy-dom`) conventions, single-file `verify.mjs`, Playwright `smoke` / `perf` / `visual` harnesses, Windows CRLF/Prettier guardrails, and GitHub Actions release workflow. |
| [**Product Context**](../PRODUCT.md) | Contributors & coding agents | Who DevHub is for, what it promises (offline, private, one file), and the product principles every change must keep. |
| [**Design System**](../DESIGN.md) | Contributors & coding agents | The "Modular Track" visual language: colour tokens, typography, layout grid, elevation, components, and do's and don'ts. |
| [**Versioning & Releases**](versioning.md) | Maintainers & contributors | What counts as a breaking change in DevHub, the patch/minor/major checklist with examples, `## Unreleased` changelog notes, and `npm run release:prepare`. |

---

## Quick Numbers

- **Built-in Catalog (`CATALOG_VERSION = 1`):** 8 Kits, **42 built-in tools** (+ `home`), **14 built-in themes** (7 Dark, 7 Light), **3 sync adapters**, **85 SVG icons**, and **5 official build presets** (`full`, `minimal`, `web`, `node`, `connected-gist`).
- **Two Tool Authoring Models:** Zero-CLI in-app custom tools (`Tool Pack v1` synced in `DevHub.data`, sandboxed via `blob:` Web Worker for scripts) and full-DOM build-time tools (`src/tools/` or gitignored `custom-tools/` via `Platform API v1`).
- **Three Style Pack Generations:** Schema `v1` (token map), `v2` (orthogonal parametric materials, textures, typography, chrome & dynamic behaviors), and `v3` (palette math, 32+ components & `"tool:<id>"` selectors, 10 layered zones, bundled WOFF2 fonts & assets, Liquid Glass refraction, and keyframes).
