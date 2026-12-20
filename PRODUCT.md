# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual software engineers (especially web and Node.js developers) using DevHub daily in a pinned browser tab—including on locked-down or corporate work machines where installing native utilities or pasting sensitive data into third-party web tools is restricted or risky.

## Product Purpose

DevHub provides a fast, private, everyday engineering toolbox and personal workspace (tasks, daily notes, standup generation, snippets, and debugging/transformation/inspection/reference utilities) in a single self-contained HTML file. Success means an engineer can drop `DevHub.html` in a folder, bookmark it, paste any error/log/token/payload, and immediately get the right tool with zero installation, zero backend server, and zero data leakage.

## Positioning

Three core mechanisms together differentiate DevHub from cloud dev-tool sites and heavy native apps:

1. **Single-file, zero-install distribution:** Compiles via Vite (`vite-plugin-singlefile`) into one self-contained `DevHub.html` file that runs locally in Chrome, Edge, or Firefox.
2. **Offline-by-default privacy & CSP enforcement:** Supports strict air-gapped presets (`connect-src 'none'`), allowlisted sync presets, and runtime Offline-by-default network guarding (`network-offline`) on online-capable builds—while never saving sensitive tool inputs (passwords, tokens, keys) or exporting sync credentials.
3. **Paste-anything auto-detection + modular composition:** Pasting anywhere automatically recognizes stack traces, logs, JWTs, certificates, curl commands, structured data, Node/package artifacts, IDs, timestamps, SQL, cron, and more, routing straight to the right tool; kits, tools, themes, and sync adapters can be composed at build time or customized at runtime.

## Operating Context

- **Environment:** Runs locally from disk (`DevHub.html` in a bookmarked browser tab on Chrome, Edge, or Firefox) or via `npm run dev` during development.
- **Data & sync workflow:** User data (tasks, notes, snippets) is stored in the browser and optionally mirrored to a local `devhub-data.json` (File System Access API, e.g., in OneDrive/Dropbox) or remote sync adapters (GitHub Gist, custom WebDAV/REST) with three-way merging (`mergeDocs`) across machines. Preferences stay in the browser only.
- **Daily rituals:** Keyboard-driven navigation (`Ctrl/Cmd+K` command palette, `?` shortcuts, `P` pin, `g h` home), global paste-to-detect, daily Notes, and Standup generation for Slack/Jira.

## Capabilities and Constraints

- **Hybrid build-time + runtime modularity:** 8 built-in tool kits (`work`, `debug`, `transform`, `inspect`, `web`, `generate`, `reference`, `node`), 5 build presets (`full`, `minimal`, `web`, `node`, `connected-gist`), 14 built-in Schema v3 Style Packs (7 Dark, 7 Light, plus `system`) with Live Style Studio, Zero-CLI Custom Tools (including live canvases and scheduled Home slots), encrypted Secret Vault, Tool Permissions & brokered network access, and pluggable sync adapters (`file`, `gist`, `rest`).
- **Security & CSP invariants:** Preserve `worker-src blob:` in `buildCsp()` (Regex tester anti-ReDoS worker), strict `connect-src 'none'` on offline-locked presets, allowlist CSP on `connected-gist`, runtime Offline-by-default guarding on online builds, and safe CSS token validation on imported JSON themes.
- **Zero-CLI end-user UX:** Interactive UI workflows must require no CLI for end users; technical diagnostics and niche sync adapters (e.g., Custom HTTP/WebDAV) stay tucked under collapsible **Advanced** sections.
- **Explicit runtime behavior:** Implicit runtime behavior must be explicit in the UI (e.g., showing which Light/Dark theme pair a toggle targets, separating runtime View Presets from compiled build presets).

## Brand Commitments

- **Name:** DevHub (open-source, repository `ZiadAtari/devhub`).
- **Identity:** Practical, trustworthy, developer-native utility—no telemetry, no account wall, no fabricated claims.

## Evidence on Hand

- `README.md` — product overview, tool kits, themes, connection modes, data model, and authoring guide.
- `AGENTS.md` — architecture, security/CSP, UX, and verification guardrails.
- `presets/` and `src/kits/catalog.js` — official build presets and full catalog of kits, tools, themes, and sync adapters.
- `src/themes/` — built-in Schema v1 JSON themes.
- No marketing testimonials, external case studies, or press quotes exist in the repo; do not fabricate them.

## Product Principles

1. **Zero-friction, keyboard-first utility:** Every common action—pasting data, switching tools, pinning, or searching—should be reachable in seconds via keyboard or paste.
2. **Privacy by architecture, not promise:** Enforce network boundaries via CSP and runtime guards, keep sensitive tool inputs ephemeral, and never leak credentials into exports.
3. **One file, zero lock-in:** Keep the single-file `DevHub.html` deliverable self-contained and user data portable in plain `devhub-data.json`.
4. **Progressive disclosure for power features:** Keep everyday workflows clean and zero-CLI while tucking advanced sync and diagnostics behind explicit opt-in sections.

## Accessibility & Inclusion

- **Keyboard-first workflows:** Full keyboard navigation including `Ctrl/Cmd+K` command palette, `?` shortcut list, `P` to pin, and `g h` for Home.
- **Contrast & readability:** Meet WCAG 2.1 AA contrast standards across themes and maintain a dedicated `high-contrast` built-in theme.
