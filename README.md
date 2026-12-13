# DevHub

A modular, open-source developer toolbox that compiles into **one self-contained HTML file**. Pick only the **Tools**, **Tool Kits**, **Themes**, and **Connection Mode** you want—from a tiny strict-offline essentials file (`connect-src 'none'`) to a connected workspace that syncs via GitHub Gist or WebDAV/REST.

Paste an error, a log, a JWT, a curl command, a certificate, or a blob of data and DevHub automatically recognises it and offers the right tool.

## Using it

1. Download `DevHub.html` from the [latest release](https://github.com/ZiadAtari/devhub/releases/latest) (or compose your own build, see below).
2. Keep it in a fixed place, for example `Documents/DevHub/DevHub.html`, and open it in Chrome, Edge, or Firefox. Bookmark it.
3. Click the **sliders icon** in the sidebar footer (or `Ctrl/Cmd+K` → **Customize DevHub**) to switch or import JSON themes, show/hide tools, export your profile or `devhub.config.json`, and configure sync.
4. On Home, choose **Create data file…** and save `devhub-data.json` somewhere safe, such as a OneDrive folder.

Home also includes a **Notes** pad for each day and a **Standup** written from your tickets (when the `work` kit / `tasks` tool is included), ready to paste into Slack or Jira.

`Ctrl/Cmd+K` jumps to any tool, action, ticket, snippet, or cheat-sheet command.

**Paste anything.** Paste with nothing focused (or into Ctrl+K, or the box on Home) and DevHub recognises it: stack traces, logs, JWTs, certificates, curl commands, JSON/YAML/XML/CSV/.env, `package.json`, lockfiles, `tsconfig`, `.cpuprofile` and heap snapshots, router code, semver ranges, SQL, cron expressions, UUIDs/ULIDs/ObjectIds/snowflakes, timestamps, URLs, IPs and CIDRs, colours, HTTP and error codes, Base64, hex, merge conflicts, and hidden characters.

Other keys: `?` lists shortcuts, `P` pins the current tool to the top of the sidebar (or use the star), `g h` goes home. Sidebar sections fold.

---

## Modular Architecture

DevHub uses a **hybrid build-time + runtime** architecture so you get deep modularity without losing the clean, single-file `DevHub.html`:

- **Build-time composition (`devhub.config.json` / presets / CLI):** Vite tree-shakes and bundles *only* your selected Kits, Tools, Built-in Themes, and Sync Adapters into one single HTML file—and bakes in the exact matching Content-Security-Policy (`connect-src`).
- **Runtime customization (in the browser):** Switch built-in themes, import/export Schema v1 JSON themes, show/hide installed tools, export/import runtime Profile JSON, or export a `devhub.config.json` to share or rebuild.

### Built-in Tool Kits

| Kit | Tools |
| --- | --- |
| `work` | Tasks board (rich text, linked tickets, context, time tracking, undo, Home Notes & Standup), Snippets (`{{placeholders}}`), Git helpers (branch names, Conventional Commits, commit linter) |
| `debug` | Error lens (JS, Python, Java, .NET, Go, Rust, Ruby, PHP + Node `ERR_*`), Log analyzer, Text inspector (invisible/confusable chars, mojibake), Diff, Regex tester (worker-isolated anti-ReDoS), Error & status codes |
| `transform` | JSON (format, tree view, JSONPath/jq filter, path copy), Convert data (JSON/YAML/XML/CSV/TSV/.env/query string/Markdown/SQL INSERT), Encode/Decode, SQL format & lint, JSON → types (TS, Zod, Go, Python, C#, Java, Kotlin, Rust, JSON Schema), Text tools, Numbers & bits, Timestamps, Markdown preview |
| `inspect` | JWT, Hash & HMAC, ID inspector (UUID v1–v7, ULID, ObjectId, KSUID, Snowflake) |
| `web` | HTTP request builder (curl ⇄ 10 languages), URL inspector, Subnet calculator, Certificate decoder, Colour |
| `generate` | Passwords, Secrets & keys, Mock data |
| `reference` | Cron, chmod, Cheat sheets (git rescue, docker, k8s, shell, PowerShell, Postgres, Node, Python, HTTP, semver), World clock (meeting planner across zones) |
| `node` | `package.json` doctor, Semver playground, Lockfile inspector (npm/Yarn/pnpm), `.env` tools, npm scripts, Route mapper (Express/Fastify/Koa/Hono/NestJS), Profile viewer (`.cpuprofile` flame graph & heap snapshots), `tsconfig` explainer, Node cheat sheets |

### Themes (Schema v1 JSON)

Built-in themes: `dark`, `light`, `nord`, `catppuccin-mocha`, `solarized-light`, `high-contrast` (plus `system` auto-switching).

You can import or export any theme at runtime in **Customize → Themes** as a validated JSON file:

```json
{
  "schemaVersion": 1,
  "id": "my-theme",
  "name": "My Theme",
  "colorScheme": "dark",
  "tokens": {
    "--bg": "#0d0f13",
    "--panel": "#171a21",
    "--accent": "#7aa2ff",
    "--text": "#e6e8ed"
  }
}
```

Only allowlisted CSS custom properties are accepted, and unsafe CSS values (`;`, `{`, `}`, `url(...)`, `<`, `>`) are rejected.

### Connection Modes & Sync Adapters

Your build-time connection posture is enforced via the HTML `<meta http-equiv="Content-Security-Policy">` header, while the default `full` build also provides an instant runtime **Offline / Online** toggle (starting in **Offline** mode by default with an active JavaScript guard blocking outbound `fetch`, `XHR`, `WebSocket`, `EventSource`, and `sendBeacon`):

| Mode | CSP `connect-src` | Purpose |
| --- | --- | --- |
| `offline` (`minimal`, `web`, `node`) | `'none'` | Strict air-gapped privacy locked by browser policy. Zero network requests possible. Uses local `devhub-data.json` (File System Access API) or browser storage. |
| `allowlist` (`connected-gist`) | Explicit origins (e.g. `https://api.github.com`) | Permits sync only with declared origins and adapter defaults. |
| `online` (`full` default) | `https: http://localhost:* http://127.0.0.1:*` | Starts in runtime **Offline** mode with a one-click sidebar toggle to go **Online** for cloud sync without rebuilding. |

Built-in sync adapters:
- `file` (`local`, offline): Mirrors changes to a local `devhub-data.json` file (Chrome/Edge), with three-way merging (`mergeDocs`) across machines.
- `gist` (`remote`, network): Syncs `devhub-data.json` to a secret GitHub Gist (`https://api.github.com`), with three-way merging.
- `rest` (`remote`, network): Syncs to any custom WebDAV / REST / presigned URL (`GET` + `PUT`/`POST`), with three-way merging.

Credentials (like GitHub tokens or Authorization headers) are stored strictly in browser `localStorage` and are never exported into data backups or synced payloads.

### Where your data lives

- **Your data** (tasks, notes, snippets, and anything a tool saves with `DevHub.data`) is kept in the browser *and*, once linked or synced, mirrored to your `devhub-data.json` or active sync adapter.
- **Preferences** (theme, last tool, hidden tools, pins, tool options) stay in the browser only.
- **Tool inputs** such as passwords, tokens and keys are never saved.

If you use DevHub on two machines with the same synced file (OneDrive, Dropbox) or remote adapter, changes made on both are merged when you switch back to the tab or save: tickets and snippets combine one by one, notes added on both sides are kept, and a ticket edited on both keeps the newer edit.

### Updating

Download the new `DevHub.html` and save it **over the old one, with the same name in the same folder**. Your data file is separate, so nothing is lost, and browser storage is kept too.

---

## Developing & Composing Custom Builds

Needs Node 20 or later.

```sh
npm install
npm run dev         # live-reloading dev server at http://localhost:5173
npm run build       # writes dist/DevHub.html (presets/full.json, or ./devhub.config.json if present)
npm run test:unit   # unit tests only (Vitest, test/*.test.js); npm run test:watch reruns on save
npm run verify      # builds and checks minimal, connected-gist, and full single-file bundles
npm test            # unit tests, then the Playwright smoke test on dist/DevHub.html
npm run smoke       # opens dist/DevHub.html in headless Chrome and clicks through it
npm run lint        # ESLint
npm run format      # Prettier; CI fails if a file isn't formatted (npm run format:check)
```

Built-in presets live in `presets/`: `full`, `minimal`, `web`, `node`, `connected-gist`.

Use the `devhub` CLI to inspect, configure, and build custom single-file bundles:

```sh
# List all presets, kits, tools, themes, and sync adapters
npm run devhub -- list

# Build a built-in preset
npm run devhub -- build --preset minimal
npm run devhub -- build --preset node

# Compose an ad-hoc build from kits, extra tools, exclusions, and themes
npm run devhub -- build --kits debug,web --tools json,encode --exclude codes --themes dark,nord --out MyDevHub.html

# Build a connected bundle allowlisted only to GitHub Gist
npm run devhub -- build --preset connected-gist

# Initialize a starter devhub.config.json (gitignored; picked up automatically by `npm run build`)
npm run devhub -- init --preset web --out devhub.config.json
npm run devhub -- validate devhub.config.json

# Export the JSON catalog (used by CLI and external/Web Builder tools)
npm run devhub -- catalog --out dist/catalog.json
```

The smoke test needs Playwright and fails if it isn't installed (`npm i --no-save playwright && npx playwright install chromium`), or set `SKIP_SMOKE=1` to skip it on purpose. Set `CHROME_PATH` to use an existing Chrome or Chromium binary.

### Layout

```text
index.html                 page shell (sidebar, top bar, main area)
presets/                   official build presets (full, minimal, web, node, connected-gist)
scripts/
  config.mjs               config loader, validator, CSP builder, virtual bundle generator
  devhub.mjs               CLI (`list`, `init`, `validate`, `build`, `catalog`)
  new-tool.mjs             new-tool scaffolder
  verify.mjs               multi-preset single-file build verification
  smoke-test.mjs           Playwright end-to-end smoke test
src/
  main.js                  entry: base styles, core platform, virtual:devhub-bundle, boot
  core/
    hub.js                 Platform API v1 registry, router, sidebar, profiles, Ctrl+K, keys
    home.js / home.css     tool-independent landing page + homeWidgets host
    detect.js              extensible priority-sorted paste-detection registry
    themes.js              runtime Schema v1 JSON theme engine
    theme-schema.js        pure theme validator
    connection.js          connection policy + sync adapter coordinator
    customize-ui.js        Customize modal (Themes, Tools & Kits, Connection & Sync)
    merge.js               three-way data merge for synced files/adapters
    storage.js / -ui.js    localStorage, IndexedDB, File System Access API, backups
    ui.js / util.js        toast, copy, download, pickFile, modal, byte/DOM helpers
    icons.js / version.js  extensible SVG icons + build metadata
  connections/             pluggable sync adapters (local-file, github-gist, rest)
  kits/catalog.js          pure catalog of kits, tools, themes, and adapters
  lib/                     tree-shakable shared libs (semver, jsonc, findings, diff, editor, markup, formats, cheats-ui)
  styles/                  shared CSS (base.css, primitives.css, app.css, responsive.css)
  themes/                  built-in Schema v1 JSON themes
  tools/<id>/              self-contained tools (index.js + optional tool-only CSS/data)
templates/tool/            starting point for new Platform API v1 tools
test/                      Vitest unit tests
vite.config.js             virtual bundle composer + dynamic CSP + vite-plugin-singlefile
```

---

## Authoring Guide (Platform API v1)

### Option A: Zero-CLI Custom Tools (in `DevHub.html`)

Click **Customize → Tools → New tool** (or press `Ctrl/Cmd+K` → **Create custom tool**) to build and preview custom tools right inside DevHub with zero CLI:

- **Template Form:** Typed inputs (`text`, `textarea`, `select`, `number`, `range` slider, `color`, `checkbox`) rendered through `{{field}}` placeholders and filters (`lower`, `upper`, `kebab`, `camel`, `snake`, `url`, `base64`, `json`).
- **Cheat Sheet / Lookup:** Searchable tables of internal commands or runbooks with `<placeholder>` fill-ins, indexed in `Ctrl/Cmd+K`.
- **Text Pipeline:** Chained pure text transforms (`trim`, `replace`, `filter-lines`, `extract`, `sort`, `dedupe`, `base64`, `url`, `json-pretty/minify`, `split-join`).
- **Sandboxed JS Script (Advanced):** Pure `(input, params, helpers) => result` transforms executed in an isolated `blob:` Web Worker with no DOM, storage, or network access, gated by local SHA-256 trust confirmation on import/sync.
  - **Draw:** paint `helpers.canvas(width, height)` (an `OffscreenCanvas`) and return it (or `{ canvas, caption }`) to show an image.
  - **Animate:** return `{ live: { width, height, fps, wide, context, setup(ctx, info), frame(ctx, info) } }`. DevHub hands the worker a real canvas (`2d`, `webgl` or `webgl2`) and calls `frame` once per animation frame with `{ t, dt, frame, mouse, wheel, keys, events, params, input }`. Return a string or `{ hud }` from `frame` to show a status line, or `{ stop: true }` to end. Editing fields or input while it runs updates `info.params` / `info.input` without a restart; **Run** restarts it. A frame that takes longer than 1 s stops the worker.
  - **Live input and output:** while a button is held, `info.events` carries every sampled pointer point as `{ type: 'move', x, y, pressure }`; `down`/`up` events carry `button`, `pressure`, `shift`, `ctrl` and `alt`; key events carry `shift` and `repeat`, and Ctrl/Cmd+Z, Y, S and C reach the tool as `{ type: 'key', key, ctrl: true }`. Images pasted with the canvas focused, or dropped on it, arrive as `{ type: 'image', bitmap, name, x, y }`. A frame may also return `cursor` (a CSS cursor name), `download: { name, canvas | blob, type }` to save a file, `copy: canvas | blob` to copy an image, and `keep: canvas | blob | null` to keep one image for this tool in this browser, which comes back as `info.kept` (a `Blob`) in `setup` next time. Kept images are local only, never synced, and are deleted with the tool.
  - **Theme:** `info.theme` (in `setup` and every frame) holds the active theme or Style Pack as plain values: colours (`bg`, `bg2`, `panel`, `panel2`, `text`, `muted`, `faint`, `border`, `border2`, `accent`, `accentWeak`, `onAccent`, `ok`, `warn`, `err`) as `#rrggbb` or `#rrggbbaa`, `radius`, `radiusSm`, `radiusLg` in px, and the `sans`, `mono` and `display` font stacks. Fonts a pack bundles are loaded into the worker, so `ctx.font` can name them.

Custom tools are stored in `DevHub.data` (so they sync and merge via `devhub-data.json` or remote adapters) and can be exported/imported as Tool Pack v1 JSON files.

### Option B: Build-Time Tools (`customTools` or Built-in)

For full-DOM custom tools kept private in your local checkout (gitignored, no merge conflicts on upstream pulls):

```sh
npm run new-tool -- my-tool "My tool" --custom
# Add "./custom-tools/my-tool/index.js" to devhub.config.json under "customTools": [...]
npm run devhub -- build --custom-tools ./custom-tools/my-tool/index.js
```

For built-in contributor tools, scaffold into `src/tools/` and register in `src/kits/catalog.js` automatically:

```sh
npm run new-tool -- my-tool "My tool" --kit transform --register
npm run devhub -- icons   # list built-in icon keys
npm run dev
```

A tool registers itself with `DevHub.register(...)`:

```js
import DevHub from '../../core/hub.js';
// import './my-tool.css';

DevHub.register({
  id: 'my-tool',
  kit: 'transform',
  order: 900,
  name: 'My tool',
  group: 'Transform',
  icon: 'bolt',                     // or register custom icons via icons: { myIcon: '<path .../>' }
  desc: 'Short description',
  keywords: 'search keywords',
  detect: {                         // optional: register paste-detection rules
    priority: 50,
    test: ({ raw, one, lines, json, hasMatch }) =>
      raw.startsWith('demo:') && { what: 'a demo string', label: 'Open in My tool' },
  },
  homeWidget: {                     // optional: render a card/widget on Home
    order: 50,
    render(box, { go, esc, icon }) { /* ... */ },
  },
  render(el, ctx) {
    el.innerHTML = `<div class="panel">…</div>`;
    return () => {};                // optional cleanup when leaving the tool
  },
});
```

Then add or verify the tool's entry in `src/kits/catalog.js` under `KITS.<kit>.tools` and `TOOLS` (or pass `--register` to `new-tool`). Always scope DOM queries to `el` (`$('#my-id', el)`) so split-pane mode works cleanly, and use `{ items: [{ id, updated }] }` with `DevHub.data.set()` for automatic item-level three-way sync merges.

Cross-tool handoff: check `if (DevHub.has('json'))` or call `DevHub.send('json', text)`—if `'json'` isn't included in the user's build, `DevHub.send` shows a clear toast instead of breaking.

### Adding a Sync Adapter

Create a module in `src/connections/<id>.js` exporting an adapter object (`{ id, name, desc, kind, requiresNetwork, defaultHosts, status(), statusLabel(), pull(), push(serialized), configure(el, { onDone }), disconnect() }`) and register it in `ADAPTERS` inside `src/kits/catalog.js`. Always check `connection.isHostAllowed(url)` before calling `fetch`, and store secrets only in `DevHub.store` (`localStorage`), never in `DevHub.data`.

---

## Releasing

```sh
npm version minor        # or patch / major: bumps package.json and creates a v* tag
git push --follow-tags
```

The `Build` workflow runs `lint`, `format:check`, `test:unit`, `verify`, `build`, and the Playwright smoke test (`npm run smoke`). On `main` (when the version in `package.json` is not yet tagged) or on a `v*` tag push, it publishes a GitHub Release with `dist/DevHub.html` attached. Add a section to `CHANGELOG.md` before releasing.
