# System Architecture

DevHub pairs a **build-time tree-shaking composer** (Node + Vite + `vite-plugin-singlefile`) with a **pure ESM runtime platform** (`window.DevHub`) so every build—from a strict air-gapped micro-toolbox to the full 42-tool workspace—ships as a single standalone `.html` file with zero external runtime fetches.

---

## 1. High-Level Component Architecture

```mermaid
flowchart TB
  subgraph Build["Build-Time Composition (Node + Vite)"]
    CFG["devhub.config.json / presets/*.json / CLI flags"]
    RES["scripts/config.mjs (validateAndResolveConfig + buildCsp)"]
    VMOD["virtual:devhub-bundle (themes, adapters, tools, optional features)"]
    LAY["CSS @layer Wrapper + vite-plugin-singlefile"]
    HTML["Single-file dist/DevHub*.html"]
    CFG --> RES --> VMOD --> LAY --> HTML
  end

  subgraph Runtime["Runtime Platform (Browser)"]
    MAIN["src/main.js -> Hub.boot()"]
    HUB["src/core/hub.js (+ command-palette.js, shortcuts.js)"]
    WB["workbench.js (Tabs + Alt+S Split Pane)"]
    HOME["home.js (12-col Modular Track + Quick Paste)"]
    DET["detect.js (Priority Paste Classifier)"]
    TOOLS["Built-in Tools + Zero-CLI Custom Tools"]
    STYLE["Style Pipeline (design-model + painter + effects + studio)"]
    STORE["Storage + Merge + Sync + Capabilities"]

    MAIN --> HUB
    HUB --> WB
    HUB --> HOME
    HUB --> TOOLS
    HUB --> DET
    HUB --> STYLE
    HUB --> STORE
  end

  HTML -. "opens on file:// or http(s)://" .-> MAIN
```

---

## 2. Build & Virtual Module Pipeline

Source files: [`scripts/config.mjs`](../scripts/config.mjs), [`scripts/devhub.mjs`](../scripts/devhub.mjs), [`vite.config.js`](../vite.config.js), [`src/kits/catalog.js`](../src/kits/catalog.js).

### 2.1 Configuration Resolution Order

`loadConfig()` (`scripts/config.mjs`) resolves configuration in strict precedence:

1. Explicit config path (`overrides.configPath` or env `DEVHUB_CONFIG`) — sets `presetName = raw.preset || 'custom'`.
2. Explicit preset (`overrides.preset` or env `DEVHUB_PRESET`) — loads `presets/<name>.json`.
3. Root `./devhub.config.json` if present on disk.
4. Fallback: `presets/full.json`.

Any CLI flag or `DEVHUB_*` environment variable overrides the loaded base config before `validateAndResolveConfig()` runs:

- **CSV / Value Overrides:** `DEVHUB_NAME`, `DEVHUB_KITS`, `DEVHUB_TOOLS`, `DEVHUB_CUSTOM_TOOLS`, `DEVHUB_EXCLUDE`, `DEVHUB_THEMES`, `DEVHUB_DEFAULT_THEME`, `DEVHUB_CONNECTION`, `DEVHUB_ADAPTERS`, `DEVHUB_HOSTS`, `DEVHUB_TOOL_NETWORK`, `DEVHUB_OUT` (CSV parsers treat `"none"` case-insensitively as `[]`). `DEVHUB_EMPTY_OUT=0` keeps existing files in `dist/`.
- **Tool Resolution:** Final built-in tool set = `(⋃ selected kits' tools ∪ explicit tools) \ exclude`.
- **`customTools[]` Guardrails:** Every build-time custom entry must end in `.js` or `.mjs`, contain no `;`, quotes, or newlines, resolve strictly inside the workspace root, and exist on disk.
- **Output Filename Rule:** Must match `/^[a-zA-Z0-9._-]+\.html$/` inside `dist/`.

### 2.2 Built-in Presets (`presets/*.json`)

| Preset           | Included Kits & Tools                                                          | Themes          | Optional Runtime Features                   | Connection Mode & Adapters                                  | Output                |
| ---------------- | ------------------------------------------------------------------------------ | --------------- | ------------------------------------------- | ----------------------------------------------------------- | --------------------- |
| `full`           | All 8 kits (**42 tools**)                                                      | All 14          | Builder, Style Studio, Liquid Glass enabled | `online` · `['file', 'gist', 'rest']`                       | `DevHub.html`         |
| `minimal`        | 0 kits · 6 tools (`json`, `encode`, `diff`, `regex`, `url`, `time`)            | `dark`, `light` | All three disabled (`false`)                | `offline` · `['file']`                                      | `DevHub-Minimal.html` |
| `web`            | `debug`, `web`, `inspect` + `json`, `encode`, `convert`, `time` (**18 tools**) | All 14          | All enabled                                 | `offline` · `['file']`                                      | `DevHub-Web.html`     |
| `node`           | `node`, `debug`, `inspect` + `json`, `encode`, `time` (**21 tools**)           | All 14          | All enabled                                 | `offline` · `['file']`                                      | `DevHub-Node.html`    |
| `connected-gist` | `work`, `debug`, `transform` (**18 tools**)                                    | All 14          | All enabled                                 | `allowlist` · `['file', 'gist']` (`https://api.github.com`) | `DevHub-Gist.html`    |

### 2.3 Vite Plugin Chain & Tree-Shaking

```mermaid
flowchart LR
  IN["index.html + src/main.js"] --> P1["1. devhubCssLayers()"]
  P1 --> P2["2. devhubComposer() -> virtual:devhub-bundle"]
  P2 --> P3["3. dynamicCsp() (build only)"]
  P3 --> P4["4. notices() (build only)"]
  P4 --> P5["5. viteSingleFile()"]
  P5 --> P6["6. renameOutput() -> dist/<filename>.html"]
```

1. **`devhubCssLayers()` (`vite.config.js`):** Wraps imported `.css` files (outside `src/styles/` and without an existing `@layer` declaration) automatically so specificity stays flat:
   - `src/lib/**/*.css` → `@layer primitives`
   - `src/core/**/*.css` → `@layer app`
   - `src/tools/**/*.css` and custom tool CSS → `@layer tool`
2. **`devhubComposer()` (`vite.config.js`):** Resolves `virtual:devhub-bundle` to code emitted by `generateVirtualEntry(resolved)`:
   - Registers only selected `THEMES` JSONs and selected `ADAPTERS`.
   - Side-effect imports only selected `TOOLS[id].entry` modules plus `customTools[]`.
   - Conditionally imports `initCustomToolsFeature()` (`runtimeCustomTools !== false`), `initStyleStudioFeature()` and `initSelects()` (`styleStudio !== false`), `initLiquidGlassFeature()` (`liquidGlass !== false`), and `initToolNetwork()` (`toolNetwork`, only for `online` and `allowlist` builds). Always imports `initPointerLightFeature()`. Setting those flags `false` (as in `minimal`) tree-shakes out the Tool Builder, Style Studio, Liquid Glass displacement engine, heavy libraries (`js-yaml`, rich text editor), and unused tools.
3. **Compile-time Defines:** Injects `__APP_VERSION__`, `__BUILD_DATE__`, `__REPO_URL__`, and `__DEVHUB_BUILD__` (`src/core/version.js`).
4. **`dynamicCsp()`, `notices()` & `viteSingleFile()`:** Inserts the build-mode `<meta http-equiv="Content-Security-Policy">` before `<meta name="referrer">` in `index.html`, injects the third-party notices HTML comment in `<head>`, inlines all JS/CSS (`target: 'es2020'`, `build.cssMinify: 'esbuild'` for Vite 8), and renames `dist/index.html` to `dist/<output.filename>`.

### 2.4 `devhub` CLI (`npm run devhub -- <cmd>`)

| Command    | Arguments & Flags                                                                                                                                                                                      | Purpose                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `list`     | —                                                                                                                                                                                                      | Lists presets, kits, built-in tools, themes, and adapters from `src/kits/catalog.js`. |
| `init`     | `[--preset <name>] [--out devhub.config.json]`                                                                                                                                                         | Writes a starter `devhub.config.json` from a built-in preset.                         |
| `validate` | `[path] [--config <path>] [--preset <name>]`                                                                                                                                                           | Validates config and prints resolved bundle summary + CSP header.                     |
| `build`    | `--preset`, `--config`, `--kits`, `--tools`, `--custom-tools`, `--exclude`, `--themes`, `--default-theme`, `--connection`, `--adapters`, `--hosts`, `--tool-network`, `--name`, `--out`, `--keep-dist` | Validates configuration and runs Vite single-file build into `dist/`.                 |
| `catalog`  | `[--out path]`                                                                                                                                                                                         | Outputs `{ catalogVersion, presets, kits, tools, themes, adapters }` JSON.            |
| `icons`    | —                                                                                                                                                                                                      | Prints all 87 built-in icon keys in `src/core/icons.js`.                              |

---

## 3. Runtime Boot Sequence

Source files: [`src/main.js`](../src/main.js), [`src/core/hub.js`](../src/core/hub.js), [`src/core/storage.js`](../src/core/storage.js).

```mermaid
sequenceDiagram
  participant Main as "src/main.js"
  participant Store as "storage.js"
  participant Bundle as "virtual:devhub-bundle"
  participant Hub as "hub.js"
  participant Theme as "themes / appearance"
  participant Conn as "connection.js"

  Note over Main,Store: Phase 1 - Static ESM Evaluation
  Main->>Store: import hub -> data.load() -> store.initScope()
  Store->>Store: Compute FNV-1a file scope & migrate legacy keys
  Main->>Hub: Attach window.DevHub, brand paint hook, key/paste listeners
  Main->>Bundle: Register themes, adapters, tools + init optional features

  Note over Main,Conn: Phase 2 - Explicit Boot
  Main->>Store: initStorageUI() -> version badge, status chip, dataFile.init()
  Main->>Hub: initCustomizeUI() -> register 4 core sections (+ Permissions, Secrets, Network from features)
  Main->>Hub: Hub.boot()
  Hub->>Hub: syncBuiltinTools() & sort Hub.tools (order, name)
  Hub->>Theme: appearance.prepare() -> themes.init() -> appearance.init()
  Hub->>Hub: workbench.initResizer()
  Hub->>Conn: connection.init() -> applyNetworkGuard() + badge listeners
  Hub->>Hub: buildNav() -> navCounts -> bind hashchange -> booted=true -> onHash()
```

### Key Boot Invariants

- Built-in vs custom distinction (`hub.js`): Any tool registered during static ESM evaluation (before `booted = true`) without `custom: true` is recorded in `builtinArchive` (`builtin: true`) and reconciled against `removed-builtin-tools`. Runtime-created or imported tools set `custom: true`.
- Tab visibility pause: `visibilitychange` toggles `document.documentElement.dataset.pageHidden = 'true'` when the tab is backgrounded, pausing all keyframe animations (`base.css`).
- Initial route: When `location.hash` is empty on boot, `Hub.boot()` replaces URL history state to `#/<store.get('last', 'home')>` without adding a back-button entry.

---

## 4. Core Shell Subsystems

### 4.1 URL Routing & View Lifecycle (`src/core/hub.js`)

- Hash format: `#/<toolId>` or `#/<toolId>/<uriEncodedArg>`. Multi-segment paths after `<toolId>/` are decoded segment-by-segment (malformed `%` sequences remain literal) and passed as `ctx.arg`.
- Same-tool deep links: If `#/<currentId>/<newArg>` fires `hashchange` and the tool defines `onArg(arg)`, `onArg(arg)` runs in place without remounting the DOM.
- Full mount (`openTool(id, arg)`):
  1. Invokes the previous tool's cleanup function (if any) in `try/catch` and resets `Hub.keyHandler = null`.
  2. Runs `workbench.ensureNoCollision(t.id, prevPrimary)` if the target tool is open in the split pane.
  3. Sets `html[data-active-tool]` and `html[data-active-kit]` (used by per-kit dynamic accents and tool-targeted styles).
  4. Replaces `#view` with a shallow clone (`old.cloneNode(false)`) so any dangling DOM listeners are garbage-collected cleanly.
  5. Calls `t.render(view, { arg, input, actions, onKey })`, opens/updates the workbench tab, unfolds its sidebar group if collapsed, mounts the active split pane if open, and updates `document.title` and `devhub:last`.
- Cross-tool handoff: `DevHub.send(id, text)` verifies `Hub.byId[id]` exists (showing a clear toast if excluded from a custom build), stages a one-shot `inbox` delivered as `ctx.input`, and navigates/remounts cleanly.

### 4.2 Workbench: Multi-Tab Bar & Split Pane (`src/core/workbench.js`)

- **Open Tabs:** Non-Home tools append to file-scoped `workbench-tabs` (up to `MAX_TABS = 12`, FIFO eviction). Tabs use sibling `<button role="tab">` + close `<button>` markup with Arrow/Home/End roving tabindex, auto-scroll the active tab into view with overflow edge fades, collapse secondary actions into a mobile `⋯` overflow menu (`#wb-more-btn`), support middle-click or `×` close, `Alt+W` active-tab close, and shared `closeAllWithUndo()` (Tab Bar + Command Palette) restoring both closed tabs and any active split pane.
- **Side-by-Side Split Pane (`Alt+S`):** Opens a second independent tool inside `#view-split` on viewports `> 760px` (ratio persisted in `workbench-split-ratio`, clamped `25%–75%` via pointer, touch, or keyboard `Arrow`/`Home`/`End`/`Enter` on `#split-resizer`). On `<= 760px` phones, Split Pane chrome is hidden so users rely on the Workbench multi-tab bar.
  - **Active-Pane Focus & Shortcuts:** Clicking or focusing inside `#view` or `#split-pane` sets `data-active-pane`, highlights the active pane with a `2px` top `--accent` indicator, and routes tool `onKey` shortcuts to whichever pane is active.
  - **Collision Guard (`ensureNoCollision` & Tab Click):** Clicking a Workbench tab already open in Split Pane focuses the split pane (from `home`) or swaps panes (from another tool) instead of tearing down Split Pane. Navigating via sidebar/hash/palette swaps the previous primary tool into split (or falls back cleanly).
  - **Shell Cycle (`#wb-shell-btn`):** Switches between `workbench` (tab bar visible) and `sidebar` (**Side Dock** rail navigation).

### 4.3 Home & 12-Column Modular Track (`src/core/home.js`, `src/core/appearance.js`)

- **Container-Responsive Grid:** `#view` and `#view-split` define `container-type: inline-size; container-name: pane`, so `.hm-track` (12-column CSS grid, `14px` gap) and shared two-column tool layouts adapt via `@container pane` queries inside narrow desktop split panes as well as small screens.
- **Mobile Navigation Drawer (`<= 760px`):** Replaces the permanent rail with a labeled `280px` slide-over drawer featuring `#mob-nav-close`, `<main inert>`, `Tab` focus trapping, and opener focus restoration.
- Span classes map `homeLayout` configurations: `full` (12 cols), `half` (6 cols), `wide` (5 cols), `third` / `mid` (4 cols), `narrow` (3 cols), `auto` (widget `defaultSpan`).
- Built-in Home modules:
  - `smart-input` (`order: 5`, `full`): Date + ticking clock, open-tasks pill (hidden when `tasks` is hidden), auto-growing paste box wired directly into `DevHub.detect()`, and Pinned/Quick Launch strip (defaults to `json`, `diff`, `regex`, `jwt`, `encode`, `tasks`).
  - `tools` (`order: 30`, `full`): Group-filterable, live-searchable Tool Index with roving Arrow/Home/End tabs, defaulting to a `Quick` shelf that backfills up to 6 curated/pinned/recent tools while respecting `!Hub.isHidden(t.id)`.
- Widget Slot API: Tools contribute cards via `homeWidget` or `homeWidgets` (`DevHub.registerHomeWidget`). Empty widgets (`slot.innerHTML.trim() === ''`) are automatically omitted from `#hm-modules`.

### 4.4 Priority Paste Detection (`src/core/detect.js`)

When pasting onto Home, into the Command Palette (`> 6` chars), or globally outside typing inputs (`Ctrl/Cmd+V` with nothing focused):

1. `detect(input)` trims input and builds an immutable inspection context:
   - `raw`: trimmed text
   - `one`: `!/\n/.test(raw)` (single-line check)
   - `lines`: `raw.split(/\r?\n/)`
   - `json`: parsed object/array when starting with `{` or `[` and valid JSON (otherwise `null`)
   - `hasMatch()`: returns `true` once any higher-priority detector has matched
2. Registered detectors run in ascending `priority` order (`default: 50`).
3. Matches are deduplicated by `tool` ID (first/lowest priority wins) and filtered by visibility (`!DevHub.isHidden(tool)`). Command Palette suppresses generic single-line `"text"` fallbacks when `!raw.includes('\n')`.

### 4.5 Command Palette & Expanding Search Bars (`hub.js`, `command-palette.js`, `search.js`, `src/lib/search-bar.js`)

- **One shared search (`search.js` → `DevHub.search(typed, raw)`):** The Command Palette and the Home search box run the same search and ranking, so a result found in one is found in the other.
- **Command Palette (`Ctrl/Cmd+K`):** Indexes visible tools, tool-registered `palette(q)` providers (automatically suppressed when the owning tool is hidden or removed), global storage/customize/theme actions, and live `DevHub.detect()` suggestions for pasted multi-line or structured payloads.
- **Expanding Search Bars (`src/lib/search-bar.js`):** Shared `.dh-search` pattern across Tasks, JSON filter, Codes, Cheat Sheets, Logs, Routes, Profile Viewer, Lockfile Inspector, and Snippets:
  - Starts compact with a concise placeholder, expands smoothly via `flex-basis`/`width` transition on focus or non-empty value (`.has-val`), reveals an inline clear (`×`) button, and opens a staggered animated `.dh-sug` chip tray (90 ms delay so bar expansion finishes before chips fade in) supporting both `'append'` qualifier toggles (Tasks) and `'replace'` examples (`JSON`, `Codes`, `Cheat sheets`).

---

## 5. Repository Module Map

| Area               | Path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Responsibility                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build & CLI        | [`scripts/config.mjs`](../scripts/config.mjs), [`scripts/devhub.mjs`](../scripts/devhub.mjs), [`vite.config.js`](../vite.config.js)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Config validation, CSP synthesis, virtual entrypoint, CLI subcommands, single-file Vite plugins                                                           |
| Build/Tooling      | [`scripts/new-tool.mjs`](../scripts/new-tool.mjs), [`scripts/pack-schema.mjs`](../scripts/pack-schema.mjs), [`scripts/release-version.mjs`](../scripts/release-version.mjs), [`scripts/themes/build.mjs`](../scripts/themes/build.mjs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Tool scaffolder, JSON Schema generator for Style Packs, release version script, and built-in theme generator                                              |
| Verification       | [`scripts/checks/`](../scripts/checks), [`test/`](../test)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Multi-preset bundle check, Chromium smoke test, CDP perf budgets, screenshot diffing, Vitest suites                                                       |
| Catalog & Presets  | [`src/kits/catalog.js`](../src/kits/catalog.js), [`presets/`](../presets)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Authoritative manifest of kits, 42 built-in tools, 14 themes, 3 adapters, and 5 build presets                                                             |
| Shell & Core       | [`src/core/hub.js`](../src/core/hub.js), [`command-palette.js`](../src/core/command-palette.js), [`shortcuts.js`](../src/core/shortcuts.js), [`search.js`](../src/core/search.js), [`workbench.js`](../src/core/workbench.js), [`home.js`](../src/core/home.js), [`detect.js`](../src/core/detect.js), [`dock-fit.js`](../src/core/dock-fit.js), [`select.js`](../src/core/select.js), [`ui.js`](../src/core/ui.js), [`util.js`](../src/core/util.js), [`icons.js`](../src/core/icons.js), [`version.js`](../src/core/version.js), [`customize-ui.js`](../src/core/customize-ui.js), [`customize-appearance.js`](../src/core/customize-appearance.js), [`customize-tools.js`](../src/core/customize-tools.js), [`customize-layout.js`](../src/core/customize-layout.js), [`customize-connection.js`](../src/core/customize-connection.js) | Platform API v1, hash router, command palette, shortcuts, shared search, tabs/split, Home slots, UI helpers/icons/selects, settings dialog & sections     |
| Storage & Sync     | [`src/core/storage.js`](../src/core/storage.js), [`storage-ui.js`](../src/core/storage-ui.js), [`merge.js`](../src/core/merge.js), [`connection.js`](../src/core/connection.js), [`src/connections/`](../src/connections)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `localStorage` scoping, IDB `'kv'`, File System Access API, 3-way merge, CSP/offline guard, sync adapters                                                 |
| Security & Workers | [`src/core/capabilities.js`](../src/core/capabilities.js), [`permissions.js`](../src/core/permissions.js), [`permission-secrets.js`](../src/core/permission-secrets.js), [`permissions-ui.js`](../src/core/permissions-ui.js), [`net-broker.js`](../src/core/net-broker.js), [`net-stream.js`](../src/core/net-stream.js), [`net-ui.js`](../src/core/net-ui.js), [`vault.js`](../src/core/vault.js), [`secret-ops.js`](../src/core/secret-ops.js), [`secret-picker.js`](../src/core/secret-picker.js), [`secrets-ui.js`](../src/core/secrets-ui.js), [`sandbox.js`](../src/core/sandbox.js), [`tool-worker.js`](../src/core/tool-worker.js), [`src/core/lib/guards.js`](../src/core/lib/guards.js)                                                                                                                                        | SHA-256 digest trust store, declared permissions & grants, brokered network & streaming, encrypted secret vault, `blob:` Web Worker sandbox, sanitizers   |
| Custom Tools       | [`src/core/tool-schema.js`](../src/core/tool-schema.js), [`custom-tools.js`](../src/core/custom-tools.js), [`custom-tool-live.js`](../src/core/custom-tool-live.js), [`script-output.js`](../src/core/script-output.js), [`tool-widget.js`](../src/core/tool-widget.js), [`tool-runs.js`](../src/core/tool-runs.js), [`schedule.js`](../src/core/schedule.js), [`tool-builder-ui.js`](../src/core/tool-builder-ui.js), [`tool-starters.js`](../src/core/tool-starters.js)                                                                                                                                                                                                                                                                                                                                                                 | Tool Pack v1 validator/pipeline engine, worker host, live canvas driver, output/Home-slot renderers, scheduled runs, zero-CLI visual builder & starters   |
| Style Engine       | [`design-model.js`](../src/core/design-model.js), [`painter.js`](../src/core/painter.js), [`themes.js`](../src/core/themes.js), [`theme-schema.js`](../src/core/theme-schema.js), [`appearance.js`](../src/core/appearance.js), [`pack-engine.js`](../src/core/pack-engine.js), [`pack-v3.js`](../src/core/pack-v3.js), [`pack-v3-expr.js`](../src/core/pack-v3-expr.js), [`pack-picker.js`](../src/core/pack-picker.js), [`material-presets.js`](../src/core/material-presets.js), [`effects.js`](../src/core/effects.js), [`graphics.js`](../src/core/graphics.js), [`liquid-glass.js`](../src/core/liquid-glass.js), [`pointer-light.js`](../src/core/pointer-light.js), [`color-engine.js`](../src/core/color-engine.js), [`style-studio.js`](../src/core/style-studio.js)                                                            | Pack validation, expression evaluator, inheritance & OKLCH derivation, layered compilation, incremental CSSOM paint, effects, Liquid Glass, Style Studio  |
| Shared Libs        | [`src/lib/`](../src/lib)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 10 tree-shakeable shared primitives (`search-bar`, `cheats-ui`, `findings`, `diff`, `editor`, `markup`, `formats`, `jsonc`, `semver`, `node-cheats-data`) |
| Tools              | [`src/tools/`](../src/tools)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 42 self-contained built-in tool directories                                                                                                               |
