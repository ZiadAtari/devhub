# DevHub

A modular, open-source developer workbench that compiles into **one self-contained HTML file** (`DevHub.html`). Choose the **Tools**, **Tool Kits**, **Themes**, and **Connection Mode** that you need. Build options range from an air-gapped micro-toolbox (`connect-src 'none'`) to a 42-tool workspace with multi-device sync, zero-CLI custom tools, and a Style Pack v3 engine.

Paste an error, log, JWT, curl command, TLS certificate, or data blob anywhere. DevHub classifies the input and opens the matching tool.

---

## Documentation

| Guide | Covers |
| --- | --- |
| [**Docs Index**](docs/README.md) | Overview and navigation across all technical guides. |
| [**System Architecture**](docs/architecture.md) | Build and virtual-bundle pipeline, boot sequence, hash routing, multi-tab and `Alt+S` split-pane workbench, 12-column Home slots, paste detection, and module map (with Mermaid diagrams). |
| [**Storage, Sync & Security**](docs/storage-sync-security.md) | File-scoped `localStorage`, IndexedDB `'kv'` schema, `DevHub.data` format v2, three-way merge (`mergeDocs`), CSP and runtime Offline guard, Sync Adapters (`file`, `gist`, `rest`), SHA-256 capability trust, and sandbox isolation. |
| [**Network Access & Secrets**](docs/network-and-secrets.md) | Permission-based internet access, encrypted secret vault, scheduled tools, sandbox restrictions, limits, and how to disable network access. |
| [**Building Tools**](docs/building-tools.md) | **Zero-CLI Custom Tools** (`template`, `reference`, `pipeline`, `script`, and Live `2d`/`webgl`/`webgl2` Canvas API). Also covers **Platform API v1** (`DevHub.register`, `new-tool`, `customTools`, `homeWidgets`, `detect`, `palette`, and 10 shared `src/lib/` primitives). |
| [**Building Themes & Style Packs**](docs/building-themes.md) | CSS `@layer` cascade, Design lowering, and CSSOM painter. Covers Schema v1/v2/v3 (`palette`, OKLCH `seed`, 91 CSS tokens, materials, textures, 32+ components, 10 zones, WOFF2 fonts, assets, Liquid Glass, effects, motion). Also covers Live Style Studio and plugin APIs. |
| [**Development, Testing & Release**](docs/development-and-testing.md) | `devhub` CLI, Vitest (`happy-dom`), `verify`, Playwright `smoke` / `perf` / `visual` harnesses, Windows formatting guardrails, and CI auto-releases. |
| [**Versioning & Releases**](docs/versioning.md) | Patch, minor, and major release criteria (DevHub checklist and examples), and how changelog notes become a release. |

---

## Using DevHub

1. Download `DevHub.html` from the [latest release](https://github.com/ZiadAtari/devhub/releases/latest), or compose a custom single-file build below. For the newest unreleased build, download [`dist/DevHub.html`](https://github.com/ZiadAtari/devhub/raw/dev/dist/DevHub.html) from the `dev` branch.
2. Save the file in a stable folder (for example `Documents/DevHub/DevHub.html`). Open it in Chrome, Edge, or Firefox, and bookmark it.
   Preferences (`theme`, `pins`, hidden tools, layout) isolate per file path on `file://`.
3. Click the **sliders icon** in the sidebar footer, or press `Ctrl/Cmd+K` and select **Customize DevHub**. You can switch or import Style Packs, open **Live Style Studio**, manage tools, export your browser settings or `devhub.config.json`, and configure sync.
4. On Home, select **Create data file…** (Chrome/Edge) to mirror `devhub-data.json` into a synced folder such as OneDrive or Dropbox. Alternatively, configure **GitHub Gist** or **Custom HTTP / WebDAV** sync in **Data & Sync**.

### Everyday Shortcuts

- `Ctrl/Cmd+K` — Command palette (jump to tools, actions, tickets, snippets, cheat-sheet commands, or paste data to route)
- `Ctrl/Cmd+V` — Paste anywhere (outside inputs) to detect and open the matching tool
- `Alt+S` — Toggle side-by-side split pane (`Alt+W` closes active tab)
- `P` / `[` / `g h` / `?` — Pin tool / fold sidebar / go Home / shortcut reference
- `Ctrl/Cmd+Shift+Alt+R` — Activate **Safe Style Mode** recovery (also `?safe-style=1`)

---

## Feature Overview

### 8 Built-in Tool Kits (42 Tools + Home)

| Kit | Included Tools |
| --- | --- |
| `work` | Tasks (custom workflow columns, board, list, nested subtasks, blockers, work log, backups, Home Notes, and Standup), Snippets (`{{placeholders}}`), Git helpers (branches, Conventional Commits, linter) |
| `debug` | Error lens (JS, Python, Java, .NET, Go, Rust, Ruby, PHP, Node `ERR_*`). Log analyzer. Text inspector (zero-width, confusables, mojibake). Diff. Regex tester (worker-isolated anti-ReDoS). Error and status codes. |
| `transform` | JSON (formatter, lossless tree, JSONPath/jq). Convert data (JSON/YAML/XML/CSV/TSV/.env/Query/Markdown/SQL). Encode/Decode. SQL format and lint. JSON → types (TS, Zod, Go, Python, C#, Java, Kotlin, Rust, JSON Schema). Text tools. Numbers and bits. Timestamps. Markdown preview. |
| `inspect` | JWT, Hash and HMAC, ID inspector (UUID v1–v7, ULID, ObjectId, KSUID, Snowflake) |
| `web` | HTTP request builder (curl ⇄ 8 languages and tools, Send, Environments and secrets), URL inspector, Subnet calculator, Certificate decoder, Colour |
| `generate` | Password generator, Secrets and IDs, Mock data |
| `reference` | Cron, chmod, Cheat sheets, World clock |
| `node` | `package.json` doctor, Semver playground, Lockfile inspector (npm/Yarn/pnpm), `.env` tools, npm scripts, Route mapper (Express/Fastify/Koa/Hono/NestJS), Profile viewer (`.cpuprofile` and heap snapshots), `tsconfig` explainer, Node cheat sheets |

### Custom Tools & Style Packs

- **Zero-CLI Custom Tools:** Create and share `Template Form`, `Cheat Sheet / Lookup`, `Text Pipeline`, and `Sandboxed JS Script` tools inside `DevHub.html`. Script tools support static, Markdown (`{ markdown }`), streamed/live (`helpers.show`), and `OffscreenCanvas` outputs. They also support **Live `2d`/`webgl`/`webgl2` animations** (pointer, pressure, keyboard, image-drop), network/secret permissions, scheduled Home slots (`widget`, `permissions.schedule`), theme/font snapshots, and SHA-256 consent pinning.
- **Themes & Style Packs (`v1` / `v2` / `v3`):** Ships **14 built-in packs** (7 Dark, 7 Light) with runtime JSON import and export backed by [`schema/devhub-pack.schema.json`](schema/devhub-pack.schema.json). Includes **Live Style Studio** (OKLCH ramps, WCAG AA contrast auto-fix, Layer Mixer, photo palette extraction, WOFF2 font bundling). Also includes layered textures and backgrounds, 32+ component targets, motion keyframes, and Chromium **Liquid Glass** SVG displacement refraction.
- **Tool network access & secrets:** Tools reach the internet only through DevHub, only to allowed hosts, and only while DevHub is Online. API keys and tokens stay in an encrypted vault (**Customize → Secrets**) that tools can use but never read. See [Privacy](#privacy).
- **Privacy, Offline Guard & Sync:** Build-time CSP (`offline`, `allowlist`, `online`) pairs with an active runtime **Offline** guard at boot. Preferences stay in `localStorage`, and encrypted secrets stay in IndexedDB. Neither enters `DevHub.data` or exports. Three-way merging (`mergeDocs`) syncs across local files, GitHub Gist, or WebDAV/REST.

---

## Privacy

- **Offline by default.** Every build opens Offline, and the sidebar badge is the master switch. Offline presets (`minimal`, `web`, `node`) cannot go online (`connect-src 'none'`).
- **Your data stays yours.** Workspace data stays in this browser. It goes to your own data file, Gist, or WebDAV server only if you configure sync. There is no DevHub server, account, or analytics.
- **Tools ask first.** A tool that requests network access lists every host on its review screen. Tools where you type an address ask once per host. Script tools run in a sandbox with no direct network or storage access.
- **Secrets never leave the device.** The browser encrypts saved keys and tokens, never syncs them, and never exports them. Tools receive only results (such as a signed request or a 2FA code), not secret values. You can limit each secret to specific hosts.
- **You can inspect and undo everything.** **Customize → Permissions** lists every grant, **Customize → Network** lists the last 200 requests, and **Customize → Secrets** lists your secrets.

Details: [Network Access & Secrets](docs/network-and-secrets.md) and [Storage, Sync & Security](docs/storage-sync-security.md). To report a problem privately, see [SECURITY.md](SECURITY.md).

---

## Developing & Composing Custom Builds

Requires **Node.js 20+**.

```sh
npm install
npm run dev         # live-reloading dev server at http://localhost:5173
npm run build       # builds dist/DevHub.html (presets/full.json, or ./devhub.config.json)
npm run test:unit   # Vitest unit tests (test/**/*.test.js)
npm run verify      # single-file bundle & CSP verification across minimal, connected-gist, full
npm run smoke       # headless Chromium end-to-end smoke test on dist/DevHub.html
npm run perf        # CDP performance budget checks across showcase packs
npm run perf:slow   # 6x-slowed CPU budgets in Full and Low graphics (weak-laptop check)
npm run visual      # Playwright screenshot regression checks across 7 themes/packs
npm run visual:compare -- --base <old DevHub.html>   # list screens that changed vs another build
npm run lint        # ESLint
```

Compose tailored single-file builds using `presets/` (`full`, `minimal`, `web`, `node`, `connected-gist`) or `devhub.config.json`:

```sh
npm run devhub -- list
npm run devhub -- build --preset minimal
npm run devhub -- build --kits debug,web --tools json,encode --themes dark,nord --out MyDevHub.html
npm run new-tool -- my-tool "My tool" --custom
```

See [**docs/building-tools.md**](docs/building-tools.md), [**docs/building-themes.md**](docs/building-themes.md), and [**docs/development-and-testing.md**](docs/development-and-testing.md) for full schemas, APIs, and contributor guidelines.

---

## Contributing

Bug reports, tool ideas, Style Packs, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security problems privately as described in [SECURITY.md](SECURITY.md). Third-party code, palettes, and fonts receive credit in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

The MIT License governs DevHub. See [LICENSE](LICENSE).
