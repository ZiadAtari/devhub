# System Architecture

DevHub pairs a **build-time composer** (Node, Vite, and `vite-plugin-singlefile`) with a **pure ESM runtime** (`window.DevHub`). Every build produces one standalone `.html` file with zero external runtime fetches. Builds range from an offline micro-toolbox to the full 42-tool workspace.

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

Any CLI flag or `DEVHUB_*` environment variable overrides the base config before `validateAndResolveConfig()` runs:

- **CSV and Value Overrides:** `DEVHUB_NAME`, `DEVHUB_KITS`, `DEVHUB_TOOLS`, `DEVHUB_CUSTOM_TOOLS`, `DEVHUB_EXCLUDE`, `DEVHUB_THEMES`, `DEVHUB_DEFAULT_THEME`, `DEVHUB_CONNECTION`, `DEVHUB_ADAPTERS`, `DEVHUB_HOSTS`, `DEVHUB_TOOL_NETWORK`, and `DEVHUB_OUT`. CSV parsers convert `"none"` (case-insensitive) to `[]`. `DEVHUB_EMPTY_OUT=0` keeps existing files in `dist/`.
- **Tool Resolution:** Final built-in tool set = `(⋃ selected kits' tools ∪ explicit tools) \ exclude`.
- **`customTools[]` Rules:** Every build-time custom entry must end in `.js` or `.mjs`. It must contain no `;`, quotes, or newlines. It must resolve inside the workspace root and exist on disk.
- **Output Filename Rule:** The filename must match `/^[a-zA-Z0-9._-]+\.html$/` inside `dist/`.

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

1. **`devhubCssLayers()` (`vite.config.js`):** Wraps imported `.css` files that are outside `src/styles/` and have no `@layer` declaration. This keeps CSS specificity flat:
   - `src/lib/**/*.css` → `@layer primitives`
   - `src/core/**/*.css` → `@layer app`
   - `src/tools/**/*.css` and custom tool CSS → `@layer tool`
2. **`devhubComposer()` (`vite.config.js`):** Resolves `virtual:devhub-bundle` to code from `generateVirtualEntry(resolved)`:
   - It registers only selected `THEMES` JSON files and selected `ADAPTERS`.
   - It imports only selected `TOOLS[id].entry` modules and `customTools[]`.
   - It imports `initCustomToolsFeature()` when `runtimeCustomTools !== false`.
   - It imports `initStyleStudioFeature()` and `initSelects()` when `styleStudio !== false`.
   - It imports `initLiquidGlassFeature()` when `liquidGlass !== false`.
   - It imports `initToolNetwork()` when `toolNetwork` applies on `online` or `allowlist` builds.
   - It always imports `initPointerLightFeature()`.
   - When those flags equal `false` (as in `minimal`), Vite removes the Tool Builder, Style Studio, Liquid Glass, heavy libraries (`js-yaml`, editor), and unused tools.
3. **Compile-time Defines:** `vite.config.js` injects `__APP_VERSION__`, `__BUILD_DATE__`, `__REPO_URL__`, and `__DEVHUB_BUILD__` (`src/core/version.js`).
4. **Build Output Plugins:**
   - `dynamicCsp()` inserts the build-mode `<meta http-equiv="Content-Security-Policy">` tag before `<meta name="referrer">` in `index.html`.
   - `notices()` inserts the third-party notices HTML comment inside `<head>`.
   - `viteSingleFile()` inlines all JS and CSS (`target: 'es2020'`, `build.cssMinify: 'esbuild'` for Vite 8).
   - `renameOutput()` renames `dist/index.html` to `dist/<output.filename>`.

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

- **Built-in vs. custom tools (`hub.js`):** When a tool registers during static ESM evaluation (before `booted = true`) without `custom: true`, `hub.js` records it in `builtinArchive` with `builtin: true`. It compares that archive against `removed-builtin-tools`. Runtime-created and imported tools set `custom: true`.
- **Tab visibility pause:** When the tab moves to the background, `visibilitychange` sets `document.documentElement.dataset.pageHidden = 'true'`. That attribute pauses all keyframe animations (`base.css`).
- **Initial route:** When `location.hash` is empty at boot, `Hub.boot()` replaces the URL history state with `#/<store.get('last', 'home')>`. It adds no back-button entry.

---

## 4. Core Shell Subsystems

### 4.1 URL Routing & View Lifecycle (`src/core/hub.js`)

- **Hash format:** Use `#/<toolId>` or `#/<toolId>/<uriEncodedArg>`. The router decodes each path segment after `<toolId>/` and passes the result as `ctx.arg`. Malformed `%` sequences stay literal.
- **Same-tool deep links:** When `#/<currentId>/<newArg>` triggers `hashchange` and the tool defines `onArg(arg)`, `onArg(arg)` runs in place. The DOM does not remount.
- **Full mount (`openTool(id, arg)`):**
  1. Run the previous tool's cleanup function (if present) inside `try/catch`. Reset `Hub.keyHandler = null`.
  2. Run `workbench.ensureNoCollision(t.id, prevPrimary)` if the target tool is open in the split pane.
  3. Set `html[data-active-tool]` and `html[data-active-kit]` for kit accents and tool styles.
  4. Replace `#view` with a shallow clone (`old.cloneNode(false)`). Garbage collection then removes unused DOM listeners.
  5. Call `t.render(view, { arg, input, actions, net, onKey })`.
  6. Open or update the workbench tab. Expand a collapsed sidebar group.
  7. Mount the active split pane if open. Then update `document.title` and `devhub:last`.
- **Cross-tool handoff:** `DevHub.send(id, text)` validates that `Hub.byId[id]` exists. It shows a toast if the build excludes that tool. Otherwise it stages a one-shot `inbox` value for `ctx.input` and opens the tool.

### 4.2 Workbench: Multi-Tab Bar & Split Pane (`src/core/workbench.js`)

- **Open Tabs:** Non-Home tools append to file-scoped `workbench-tabs` (up to `MAX_TABS = 12`, FIFO eviction).
  - Tabs use sibling `<button role="tab">` and close `<button>` elements with Arrow, Home, and End roving tabindex.
  - The tab bar scrolls the active tab into view when clipped. It shows overflow edge fades.
  - Secondary actions move into a mobile `⋯` overflow menu (`#wb-more-btn`).
  - Users can close tabs with middle-click or `×`. Users can close the active tab with `Alt+W`.
  - Both the tab bar and Command Palette share `closeAllWithUndo()`. That helper restores closed tabs and any active split pane.
- **Side-by-Side Split Pane (`Alt+S`):** Opens a second independent tool inside `#view-split` on viewports wider than `760px`. DevHub saves the ratio in `workbench-split-ratio`. Pointer, touch, or keyboard input (`Arrow`, `Home`, `End`, `Enter`) on `#split-resizer` clamps the ratio to `25%–75%`. On viewports `<= 760px` wide, the layout hides Split Pane controls so users use the Workbench tab bar.
  - **Active-Pane Focus and Shortcuts:** When a user clicks or focuses inside `#view` or `#split-pane`, DevHub sets `data-active-pane`. It highlights the active pane with a `2px` top `--accent` line. It routes `onKey` shortcuts to that pane.
  - **Collision Guard (`ensureNoCollision` and Tab Click):** If you click a Split Pane tab, DevHub focuses it (from `home`) or swaps panes (from another tool). It does not close Split Pane. Sidebar, hash, or palette navigation swaps the previous primary tool into Split Pane.
  - **Shell Cycle (`#wb-shell-btn` and `#tb-shell-btn`):** Switches between `workbench` (tab bar visible) and `sidebar` (**Side Dock** rail navigation).

### 4.3 Home & 12-Column Modular Track (`src/core/home.js`, `src/core/appearance.js`)

- **Container-Responsive Grid:** `#view` and `#view-split` set `container-type: inline-size` and `container-name: pane`. The `.hm-track` 12-column grid (`14px` gap) and two-column layouts adapt with `@container pane` queries inside narrow split panes and small screens.
- **Mobile Navigation Drawer (`<= 760px`):** Replaces the permanent rail with a `280px` slide-over drawer. It includes `#mob-nav-close`, `<main inert>`, a `Tab` focus trap, and opener focus restoration.
- **Span classes:** `homeLayout` configurations map to `full` (12 cols), `half` (6 cols), `wide` (5 cols), `third` or `mid` (4 cols), `narrow` (3 cols), or `auto` (widget `defaultSpan`).
- **Built-in Home modules:**
  - `smart-input` (`order: 5`, `full`): Shows the date, a live clock, and an open-tasks pill (hidden when `tasks` is hidden). It includes a paste box for `DevHub.detect()` and a Quick Launch strip (default: `json`, `diff`, `regex`, `jwt`, `encode`, `tasks`).
  - `tools` (`order: 30`, `full`): Provides a live-search Tool Index with group filters and roving Arrow, Home, and End tabs. It defaults to a `Quick` shelf of up to 6 curated, pinned, or recent tools. It validates `!Hub.isHidden(t.id)` for every item.
- **Widget Slot API:** Tools add cards with `homeWidget` or `homeWidgets` (`DevHub.registerHomeWidget`). Home omits empty widgets (`slot.innerHTML.trim() === ''`) from `#hm-modules`.

### 4.4 Priority Paste Detection (`src/core/detect.js`)

When a user pastes text onto Home, into the Command Palette (`> 6` chars), or globally outside text inputs (`Ctrl/Cmd+V`):

1. `detect(input)` trims the input and builds an immutable context object:
   - `raw`: trimmed text
   - `one`: `!/\n/.test(raw)` (single-line test)
   - `lines`: `raw.split(/\r?\n/)`
   - `json`: parsed object or array when the text has a leading `{` or `[` and parses as valid JSON (otherwise `null`)
   - `hasMatch()`: returns `true` after a higher-priority detector matches
2. Registered detectors run in ascending `priority` order (`default: 50`).
3. `detect()` deduplicates matches by `tool` ID (the lowest priority wins). It filters matches by visibility (`!DevHub.isHidden(tool)`). The Command Palette hides generic single-line `"text"` fallbacks when `!raw.includes('\n')`.

### 4.5 Command Palette & Expanding Search Bars (`hub.js`, `command-palette.js`, `search.js`, `src/lib/search-bar.js`)

- **Shared Search (`search.js` → `DevHub.search(typed, raw)`):** Both the Command Palette and the Home search box use the same search and rank logic. Both surfaces return the same results.
- **Command Palette (`Ctrl/Cmd+K`):** Indexes visible tools, tool-registered `palette(q)` providers, and global actions (storage, customize, and themes). It hides `palette(q)` providers when the tool is hidden or removed. It also shows `DevHub.detect()` suggestions for pasted multi-line or structured payloads.
- **Expanding Search Bars (`src/lib/search-bar.js`):** Shared `.dh-search` pattern across Tasks, JSON filter, Codes, Cheat Sheets, Logs, Routes, Profile Viewer, Lockfile Inspector, and Snippets:
  - It is compact initially with a short placeholder.
  - It expands via `flex-basis` or `width` on focus or when it has a value (`.has-val`). It also shows an inline clear (`×`) button.
  - It opens a `.dh-sug` chip tray after 90 ms. This delay lets the bar finish its expansion before the chips appear.
  - It supports both `'append'` qualifier toggles (Tasks) and `'replace'` examples (`JSON`, `Codes`, `Cheat sheets`).

---

## 5. Repository Module Map

| Area               | Path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Responsibility                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build & CLI        | [`scripts/config.mjs`](../scripts/config.mjs), [`scripts/devhub.mjs`](../scripts/devhub.mjs), [`vite.config.js`](../vite.config.js)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Config validation, CSP synthesis, virtual entrypoint, CLI subcommands, single-file Vite plugins                                                           |
| Build/Tooling      | [`scripts/new-tool.mjs`](../scripts/new-tool.mjs), [`scripts/pack-schema.mjs`](../scripts/pack-schema.mjs), [`scripts/release-version.mjs`](../scripts/release-version.mjs), [`scripts/themes/build.mjs`](../scripts/themes/build.mjs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Tool scaffolder, JSON Schema generator for Style Packs, release version script, and built-in theme generator                                              |
| Verification       | [`scripts/checks/`](../scripts/checks), [`test/`](../test)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Multi-preset bundle validation, Chromium smoke test, CDP perf budgets, screenshot diffing, Vitest suites                                                  |
| Catalog & Presets  | [`src/kits/catalog.js`](../src/kits/catalog.js), [`presets/`](../presets)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Authoritative manifest of kits, 42 built-in tools, 14 themes, 3 adapters, and 5 build presets                                                             |
| Shell & Core       | [`src/core/hub.js`](../src/core/hub.js), [`command-palette.js`](../src/core/command-palette.js), [`shortcuts.js`](../src/core/shortcuts.js), [`search.js`](../src/core/search.js), [`workbench.js`](../src/core/workbench.js), [`home.js`](../src/core/home.js), [`detect.js`](../src/core/detect.js), [`dock-fit.js`](../src/core/dock-fit.js), [`select.js`](../src/core/select.js), [`ui.js`](../src/core/ui.js), [`util.js`](../src/core/util.js), [`icons.js`](../src/core/icons.js), [`version.js`](../src/core/version.js), [`customize-ui.js`](../src/core/customize-ui.js), [`customize-appearance.js`](../src/core/customize-appearance.js), [`customize-tools.js`](../src/core/customize-tools.js), [`customize-layout.js`](../src/core/customize-layout.js), [`customize-connection.js`](../src/core/customize-connection.js) | Platform API v1, hash router, command palette, shortcuts, shared search, tabs/split, Home slots, UI helpers/icons/selects, settings dialog & sections     |
| Storage & Sync     | [`src/core/storage.js`](../src/core/storage.js), [`storage-ui.js`](../src/core/storage-ui.js), [`merge.js`](../src/core/merge.js), [`connection.js`](../src/core/connection.js), [`src/connections/`](../src/connections)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `localStorage` scoping, IDB `'kv'`, File System Access API, 3-way merge, CSP/offline guard, sync adapters                                                 |
| Security & Workers | [`src/core/capabilities.js`](../src/core/capabilities.js), [`permissions.js`](../src/core/permissions.js), [`permission-secrets.js`](../src/core/permission-secrets.js), [`permissions-ui.js`](../src/core/permissions-ui.js), [`net-broker.js`](../src/core/net-broker.js), [`net-stream.js`](../src/core/net-stream.js), [`net-ui.js`](../src/core/net-ui.js), [`vault.js`](../src/core/vault.js), [`secret-ops.js`](../src/core/secret-ops.js), [`secret-picker.js`](../src/core/secret-picker.js), [`secrets-ui.js`](../src/core/secrets-ui.js), [`sandbox.js`](../src/core/sandbox.js), [`tool-worker.js`](../src/core/tool-worker.js), [`src/core/lib/guards.js`](../src/core/lib/guards.js)                                                                                                                                        | SHA-256 digest trust store, declared permissions & grants, brokered network & streaming, encrypted secret vault, `blob:` Web Worker sandbox, sanitizers   |
| Custom Tools       | [`src/core/tool-schema.js`](../src/core/tool-schema.js), [`custom-tools.js`](../src/core/custom-tools.js), [`custom-tool-live.js`](../src/core/custom-tool-live.js), [`script-output.js`](../src/core/script-output.js), [`tool-widget.js`](../src/core/tool-widget.js), [`tool-runs.js`](../src/core/tool-runs.js), [`schedule.js`](../src/core/schedule.js), [`tool-builder-ui.js`](../src/core/tool-builder-ui.js), [`tool-starters.js`](../src/core/tool-starters.js)                                                                                                                                                                                                                                                                                                                                                                 | Tool Pack v1 validator/pipeline engine, worker host, live canvas driver, output/Home-slot renderers, scheduled runs, zero-CLI visual builder & starters   |
| Style Engine       | [`design-model.js`](../src/core/design-model.js), [`painter.js`](../src/core/painter.js), [`themes.js`](../src/core/themes.js), [`theme-schema.js`](../src/core/theme-schema.js), [`appearance.js`](../src/core/appearance.js), [`pack-engine.js`](../src/core/pack-engine.js), [`pack-v3.js`](../src/core/pack-v3.js), [`pack-v3-expr.js`](../src/core/pack-v3-expr.js), [`pack-picker.js`](../src/core/pack-picker.js), [`material-presets.js`](../src/core/material-presets.js), [`effects.js`](../src/core/effects.js), [`graphics.js`](../src/core/graphics.js), [`liquid-glass.js`](../src/core/liquid-glass.js), [`pointer-light.js`](../src/core/pointer-light.js), [`color-engine.js`](../src/core/color-engine.js), [`style-studio.js`](../src/core/style-studio.js)                                                            | Pack validation, expression evaluator, inheritance & OKLCH derivation, layered compilation, incremental CSSOM paint, effects, Liquid Glass, Style Studio  |
| Shared Libs        | [`src/lib/`](../src/lib)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 10 tree-shakeable shared primitives (`search-bar`, `cheats-ui`, `findings`, `diff`, `editor`, `markup`, `formats`, `jsonc`, `semver`, `node-cheats-data`) |
| Tools              | [`src/tools/`](../src/tools)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 42 self-contained built-in tool directories                                                                                                               |
