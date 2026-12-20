# Building Tools for DevHub

DevHub supports **three levels of tool authoring**, letting you choose between zero-build portable JSON tools that work directly inside a single-file `DevHub.html` and full-DOM ESM modules compiled into custom or upstream builds.

```mermaid
flowchart TD
  Q1{"Need full DOM, third-party npm libs,\nor custom DOM Home Widgets?"}
  Q1 -- "No (forms, runbooks, pipelines,\nsandboxed JS, Home slots, 2D/WebGL graphics)" --> ZC["Option A: Zero-CLI Custom Tool\n(Tool Pack v1 JSON)\nStored in DevHub.data & synced"]
  Q1 -- "Yes" --> Q2{"Private local tool or\nupstream contribution?"}
  Q2 -- "Private / Team" --> BT["Option B: Build-Time Custom Tool\n(custom-tools/<id>/index.js)\nBundled via customTools[]"]
  Q2 -- "Open-Source Built-in" --> BI["Option C: Built-in Tool\n(src/tools/<id>/index.js)\nRegistered in src/kits/catalog.js"]
```

---

## Part 1 — Zero-CLI Custom Tools (Tool Pack v1 Schema)

Source files: [`src/core/tool-schema.js`](../src/core/tool-schema.js), [`src/core/custom-tools.js`](../src/core/custom-tools.js), [`src/core/tool-builder-ui.js`](../src/core/tool-builder-ui.js), [`src/core/tool-worker.js`](../src/core/tool-worker.js).

Zero-CLI custom tools live inside `DevHub.data['custom-tools']` (`{ items: [...] }`), participate automatically in 3-way sync and backups, and can be created, live-previewed, exported, and imported via **Customize → Tools → New tool** / **Import tool** (or `Ctrl/Cmd+K → Create custom tool`). Setting `runtimeCustomTools: false` in a build config (e.g. `minimal`) tree-shakes this runtime out.

### 1.1 Envelope & Common Tool Schema

**Import tool** accepts three JSON shapes (the first two validated by `validateToolPack(raw)`, the third parsed by `parseBuiltinToolRef()`):

1. **Single tool export (`kind: 'devhub-tool'` or bare tool object):** Must include `schemaVersion: 1`, `id`, `name`, `mode`, etc.
2. **Pack export (`kind: 'devhub-tool-pack'` or `{ schemaVersion: 1, tools: [...] }`):** `1–50` tools with unique IDs.
3. **Built-in reference (`{ schemaVersion: 1, kind: 'devhub-builtin-tool', id, name }`):** Used by `Import tool` to re-enable a previously deleted built-in tool.

**Common Tool Fields:**

| Field           | Required | Rules & Limits                                                                                                                                                                                                                                                                                                          |
| --------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion` | Yes      | Must be `1`.                                                                                                                                                                                                                                                                                                            |
| `id`            | Yes      | `/^[a-z][a-z0-9-]{1,39}$/` (2–40 chars). Cannot equal `'home'` or a built-in ID. On import conflicts, suffixes `<id>-custom`, `<id>-custom-2`, etc.                                                                                                                                                                     |
| `name`          | Yes      | String, 1–60 chars.                                                                                                                                                                                                                                                                                                     |
| `mode`          | Yes      | `'template'` \| `'reference'` \| `'pipeline'` \| `'script'`.                                                                                                                                                                                                                                                            |
| `group`         | No       | Sidebar group heading, max 40 chars (default `'Custom'`).                                                                                                                                                                                                                                                               |
| `icon`          | No       | Built-in icon name (87 keys, unknown falls back to `'bolt'`) **or** sanitized inline SVG fragment starting with `<` (`<= 4096` chars; allows only `<path>`, `<circle>`, `<rect>`, `<line>`, `<polyline>`, `<polygon>`, `<ellipse>`; rejects comments, `on*`, `javascript:`, `data:`, `style=`, `href=`, `xlink:href=`). |
| `desc`          | No       | Short description, max 200 chars.                                                                                                                                                                                                                                                                                       |
| `keywords`      | No       | Extra search terms for `Ctrl/Cmd+K` and Home Tool Index, max 200 chars.                                                                                                                                                                                                                                                 |
| `detect`        | No       | Paste-detection rule: `{ pattern (<=300 regex), flags (/^[imsu]*$/), what (<=60), label (<=80), priority (1..100, default 45) }`. Matches inputs `<= 20,000` chars at runtime.                                                                                                                                          |
| `updated`       | No       | Finite epoch ms (auto-set on create/save for 3-way merge conflict resolution).                                                                                                                                                                                                                                          |
| `permissions`   | No       | Optional capability block: `network: 'never'` on any mode, or `network` / `secrets` / `schedule` on `script` mode (see [1.6](#16-permissions-network-hosts-secrets-and-offline-only)). Script mode also supports `widget` for a Home slot.                                                                              |

---

### 1.2 Mode: `'template'` (Forms + Filter Interpolation)

Generates a live interactive form whose fields populate one or more live-updating output tabs (plus handoff buttons to other installed tools).

- **`fields`** (optional, max 30): Array of `{ key, label?, type?, default?, placeholder?, options?, min?, max?, step? }`:
  - `key`: `/^[a-zA-Z_][a-zA-Z0-9_-]{0,39}$/`, unique within tool.
  - All 7 `FIELD_TYPES`:
    - `'text'` (default): single-line text input (`default <= 4000` chars).
    - `'textarea'`: multi-line input. Note: if launched via `DevHub.send()` or paste detection, `ctx.input` is injected automatically into the **first `text` or `textarea` field**.
    - `'select'`: requires non-empty `options: string[]` (max 100); defaults to `options[0]` if `default` is missing.
    - `'checkbox'`: boolean (`Boolean(default)`).
    - `'number'`: numeric input with optional finite `min`, `max`, `step` (`> 0`).
    - `'range'`: slider with `min` (default `0`), `max` (default `100`, must be `> min`), `step`.
    - `'color'`: `#rrggbb` color picker (defaults to `'#000000'`).
- **`outputs`**: `1–10` output definitions `{ label (<=40), template (string) }` (or top-level shorthand `template: string`).
- **Template Syntax:** `{{ key }}`, `{{ key=fallback }}`, or `{{ key=fallback | filter1 | filter2 }}`. Fallback is used whenever `values[key]` is `undefined`, `null`, or `''`.
- **All 9 Built-in `TEMPLATE_FILTERS`** (case-insensitive; chained left-to-right):
  `trim` · `lower` · `upper` · `kebab` · `camel` · `snake` · `url` (`encodeURIComponent`) · `base64` (UTF-8 safe Base64) · `json` (`JSON.stringify(String(v))`)

**Example (`template`):**

```json
{
  "schemaVersion": 1,
  "id": "branch-helper",
  "name": "Branch Helper",
  "group": "Custom",
  "icon": "git-branch",
  "mode": "template",
  "fields": [
    { "key": "type", "label": "Prefix", "type": "select", "options": ["feat", "fix", "chore"], "default": "feat" },
    { "key": "ticket", "label": "Ticket", "type": "text", "placeholder": "ENG-42" },
    { "key": "title", "label": "Title", "type": "text", "placeholder": "Refresh OAuth tokens" }
  ],
  "outputs": [
    {
      "label": "Git Checkout",
      "template": "git checkout -b {{type}}/{{ticket=work | lower}}-{{title=change | trim | kebab}}"
    }
  ]
}
```

---

### 1.3 Mode: `'reference'` (Searchable Cheat Sheet / Runbook)

Renders a categorized, searchable command lookup table with live `<placeholder>` fill-ins (`src/lib/cheats-ui.js`) and automatic `Ctrl/Cmd+K` indexing (for queries `>= 3` characters).

- **`sections`** (non-empty array): `{ id?, name (1..50), rows }`
- **`rows`** (non-empty array per section): `{ title (1..120), command (or value, 1..2000), note? (<=240, supports backtick inline code) }`
- **Fill-in tokens:** Wrap variables in `<name>` matching `/<([a-z][\w -]*)>/gi` (up to **8** unique tokens from currently visible rows appear as fill-in inputs above the sheet; click any command card to copy its filled value).

---

### 1.4 Mode: `'pipeline'` (Chained Text Transforms)

Runs pure sequential text operations over pasted input (`sampleInput <= 50,000` chars) with live toggle pills for every step.

- **`steps` (`1–30`):** `{ op, enabled?: true, ...params }`

| Category              | Operation (`op`)                                                                           | Parameters & Exact Behavior                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Whitespace & Case** | `trim`, `lower`, `upper`, `title`, `kebab`, `camel`, `snake`                               | Standard transforms (`title` capitalizes each word's leading `[a-z]`).                                                                |
| **Line Ordering**     | `sort`, `sort-desc`, `dedupe`, `reverse-lines`, `strip-blank`, `number-lines`              | Split on `/\r?\n/`. `dedupe` keeps first occurrence; `number-lines` prefixes `1. `, `2. `, …                                          |
| **Per-Line Affix**    | `prefix-suffix`                                                                            | `prefix` (`''`), `suffix` (`''`) prepended/appended to each line.                                                                     |
| **Search & Filter**   | `replace`                                                                                  | `find`, `replace`, `regex` (`false`), `flags` (`'g'` default; `'g'` forced in regex mode).                                            |
|                       | `filter-lines`                                                                             | `pattern`, `invert` (`false`), `regex` (`false`), `flags` (`/^[imsu]*$/`; `'g'` stripped automatically so `re.test` stays stateless). |
|                       | `extract`                                                                                  | `pattern`, `flags` (`'g'` forced), `join` (`'\n'`). Emits capture group `1` if defined else full match (max 10,000 matches).          |
| **Encoding & Data**   | `base64-encode`, `base64-decode`, `url-encode`, `url-decode`, `json-pretty`, `json-minify` | UTF-8 safe Base64 (`base64-decode` also normalizes URL-safe `-_`); 2-space pretty vs compact JSON.                                    |
|                       | `split-join`                                                                               | `sep` (`','`; empty string `''` splits into Unicode code points `[...text]`), `join` (`'\n'`).                                        |

---

### 1.5 Mode: `'script'` (Sandboxed Web Worker + Live Canvas API)

Executes JavaScript inside an ephemeral `blob:` Web Worker (`sandbox.js` + `tool-worker.js`) with **no direct DOM, storage, or network access**, protected by SHA-256 local trust consent on import/sync (`capabilities.js`).

```mermaid
sequenceDiagram
  participant UI as "custom-tools.js"
  participant Trust as "capabilities.js"
  participant SB as "sandbox.js (blob: Worker)"
  participant W as "tool-worker.js"

  UI->>Trust: trustStore.isTrusted('tool', spec)
  alt Untrusted on import or code changed
    UI->>Trust: openCapabilityReview() (SHA-256 preview modal)
    Trust-->>UI: User grants digest-pinned trust
  end
  UI->>SB: run({ code, input, params })
  SB->>W: Spawn blob: Worker (stub 15 globals on self & prototypes)
  alt Sync / One-Shot Return
    W-->>UI: { type: 'ok', result } (<= 2000ms) -> render text / JSON / kv / table / findings / ImageBitmap
  else Live Canvas Mode ({ live: { ... } })
    W-->>UI: { type: 'live', live } (Worker stays alive via keepAlive)
    UI->>UI: canvas.transferControlToOffscreen() + load IDB kept Blob + read ThemeSnapshot
    UI->>W: { type: 'attach', canvas, info } [transfer: OffscreenCanvas]
    W-->>UI: { type: 'attached' } after setup(ctx, info) (<= 2000ms)
    loop Every rAF matching target fps
      UI->>W: { type: 'frame', info } [transfer: ImageBitmaps]
      W-->>UI: { type: 'frame-done', hud, stop, cursor, download, copy, keep } (<= 1000ms)
    end
  end
```

#### Limits & Security Contract

- **Max script code:** `262,144` chars (**256 KB**) | **Max runtime input:** `2,000,000` chars | **Max `params`:** 20 fields.
- **Blocked worker globals:** `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem`, and `webkitResolveLocalFileSystemURL` are replaced with throwing stubs on `self` **and every prototype that defines them**. Network requests go through `helpers.net` instead (see [1.8](#18-network-requests)).
- **Timeouts:** `2,000 ms` for one-shot scripts and live `setup()`; `1,000 ms` per live `frame()`.
- **Max Canvas Size:** `2048 × 2048 px`; **Max File/Blob Transfers:** `32 MB` for image paste/drop, `download`, `copy`, and `keep`.
- **Execution wrapper:** Your code executes inside `function(input, params, helpers) { ... }`. Returning a `Promise` is supported (`await`-ed by the runner); do not use bare top-level `await` outside an `async` function.

#### `helpers` API & Return Shapes

| Helper                                          | Signature & Behavior                                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helpers.lines(s)`                              | Split string into lines (`/\r?\n/`).                                                                                                                                              |
| `helpers.parseJson(s)`                          | Strict `JSON.parse`.                                                                                                                                                              |
| `helpers.prettyJson(v)`                         | `JSON.stringify(v, null, 2)`.                                                                                                                                                     |
| `helpers.urlEncode(s)` / `helpers.urlDecode(s)` | Safe URI component helpers.                                                                                                                                                       |
| `helpers.b64Encode(s)` / `helpers.b64Decode(s)` | UTF-8 safe Base64 helpers.                                                                                                                                                        |
| `helpers.canvas(w = 320, h = 200)`              | Creates an `OffscreenCanvas` (dimensions clamped `1..2048`) for one-shot drawing.                                                                                                 |
| `helpers.secrets.*`                             | Use saved secrets without seeing them (async). See [1.7 Secrets](#17-secrets).                                                                                                    |
| `helpers.net.*`                                 | Requests to granted hosts (async). See [1.8 Network requests](#18-network-requests).                                                                                              |
| `helpers.show(result)`                          | Shows `result` now while the script keeps running (progress, streamed text). Any one-shot shape below except a canvas. Sent at most every 50 ms; the returned result replaces it. |

**One-Shot Return Shapes:**

- `string | number | boolean | null | undefined` → Monospace text `<pre>`
- `{ error: string }` → Error banner
- `{ output, lang? }` → Highlighted JSON if `lang === 'json'`, else plain `<pre>`
- `{ markdown: string }` → Rendered Markdown (DevHub's safe renderer: input is escaped, links are http(s) and mailto only)
- `{ kv: [[key, value], ...] }` → Two-column key-value grid
- `{ table: { cols: string[], rows: any[][] }, caption?: string }` → HTML table (copies as TSV), with an optional one-line caption above it (max 300 chars)
- `{ findings: [{ level: 'err'|'warn'|'ok'|'info', msg }] }` → Diagnostic severity list
- `OffscreenCanvas` or `{ canvas: OffscreenCanvas, caption?, pixelated? }` → Transfers an `ImageBitmap` to display crisp generated graphics
- Any other object / array → Formatted, syntax-highlighted JSON

#### Live Canvas API (`{ live: { ... } }`)

Return `{ live: config }` to stream interactive `requestAnimationFrame` loops onto an `OffscreenCanvas`:

| Property                       | Default / Bounds                       | Notes                                                                                      |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `width`, `height`              | `480 × 300` (`16..2048`)               | Backing pixel resolution of the canvas.                                                    |
| `fps`                          | `60` (`1..60`)                         | Target frame rate; live UI adds Pause/Resume, Fullscreen, and FPS meter.                   |
| `context`                      | `'2d'` (`'2d' \| 'webgl' \| 'webgl2'`) | Passed as `ctx` into `setup(ctx, info)` and `frame(ctx, info)`.                            |
| `pixelated`, `wide`, `caption` | `false`, `false`, `''`                 | `wide: true` stacks editor & live view full-width; `caption` max 300 chars.                |
| `setup(ctx, info)`             | Optional (async allowed)               | Called once after attach (`info = { width, height, params, input, kept, theme, fonts? }`). |
| `frame(ctx, info)`             | Required (async allowed)               | Called every active animation frame (`info` below).                                        |

**`info` passed to every `frame(ctx, info)` call:**

- **Timing & Geometry:** `t` (elapsed active seconds), `dt` (seconds since last frame, clamped `<= 0.25`), `frame` (0-based integer), `width`, `height`.
- **Input State:** `mouse` (`{ x, y, down, buttons, inside, pressure }` mapped inside canvas coordinates), `wheel` (accumulated `deltaY`), `keys` (`string[]` currently held).
- **Event Queue (`info.events`, max 400/frame):**
  - Pointer: `{ type: 'down' | 'up', x, y, button, pressure, shift, ctrl, alt }` and `{ type: 'move', x, y, buttons, pressure }` (from `getCoalescedEvents()` when buttons held).
  - Wheel: `{ type: 'wheel', x, y, deltaY }`.
  - Keyboard (when canvas focused): `{ type: 'key', key, ctrl?, shift, repeat }` (captures `Arrows`, `Space`, `PageUp`, `PageDown`, `Tab`, and `Ctrl/Cmd + Z/Y/S/C`; `Ctrl+V` triggers image paste).
  - Pasted or dropped images (`<= 32 MB`): `{ type: 'image', bitmap (ImageBitmap), name, x, y, source: 'paste' | 'drop' }` (transferred directly to the worker—call `ev.bitmap.close()` once drawn).
- **Live Parameters & Theme:** `params`, `input` (updated live without restarting `setup()`), `theme` (`ThemeSnapshot`: 15 `#rrggbb` colors + `radius`/`radiusSm`/`radiusLg` + `sans`/`mono`/`display` font stacks + `dark` boolean pushed on theme switch), and `fonts` (up to 8 pack WOFF2 faces automatically registered on `self.fonts` inside the worker so `ctx.font` can render pack typography!).

**Return Value from `frame(ctx, info)`:**
Return a string (sets HUD text, max 300 chars) or `{ hud?, stop?, cursor?, download?, copy?, keep? }`:

- `stop: true` — Ends the loop cleanly (`finished`).
- `cursor` — One of 18 allowlisted CSS cursors (`default`, `auto`, `pointer`, `crosshair`, `grab`, `grabbing`, `move`, `text`, `none`, resize cursors, etc.).
- `download` — `{ name?, blob? | canvas?, type?: 'image/png' | 'image/jpeg' | 'image/webp' }` triggers OS-safe file download.
- `copy` — `Blob | OffscreenCanvas | { blob } | { canvas }` writes PNG image to system clipboard; a plain `string` (max 1,000,000 chars) is copied as text (e.g. a CSS value or a hex colour).
- `keep` — `Blob | OffscreenCanvas | null`: saves (or clears with `null`) one local-only persisted image per tool in scoped IndexedDB (`tool/<id>/keep`), returned next run as `info.kept` in `setup()`.

**Worked examples:** [`samples/tools/`](../samples/tools/) has complete live-canvas tools with readable source, build scripts and screenshots: [Easing Lab](../samples/tools/easing-lab/) (drag handles, params, text copy), [Flame Graph](../samples/tools/flame-graph/) (large input parsing, wheel zoom, in-canvas search, PNG download), [Pixel Inspector](../samples/tools/pixel-inspector/) (pasted and dropped images, `keep`, annotated downloads) and [Authenticator](../samples/tools/totp/) (2FA codes from the secret vault).

**Keyboard Shortcut inside Script Mode:** Press `Ctrl/Cmd+Enter` anywhere inside the script tool to re-run immediately.

### 1.6 Permissions: network hosts, secrets and offline-only

A tool can declare what it needs beyond its sandbox in an optional `permissions` block. Tools without it behave exactly as before. For the user-facing and security overview, see [Network Access and Secrets](network-and-secrets.md).

```json
"permissions": {
  "network": { "hosts": ["https://api.anthropic.com", "https://*.atlassian.net"], "userHosts": false, "stream": true },
  "secrets": [{ "id": "llm-key", "label": "Model API key", "kind": "api-key", "hosts": ["https://api.anthropic.com"] }]
}
```

- **`network: "never"`** (any mode) declares an offline-only tool. Its header shows an **Offline only** badge and it is listed under Customize > Permissions. Built-in Password generator, Secrets & IDs, Encode / Decode, Hash & HMAC and Mock data declare it.
- **`network.hosts`** (script tools only): exact origins (`https://host[:port]`), `https://*.host` for subdomains, or `http://localhost:port` / `http://127.0.0.1:port`. No paths, no bare `*`, no plain `http` to other hosts. At most 20.
- **`network.userHosts: true`** is for tools where the user types the address (an HTTP client, a self-hosted tracker). Each new host is approved separately on first use.
- **`secrets`**: named secrets the tool may use without seeing their values. `kind` is one of `api-key`, `bearer`, `basic`, `header`, `webhook-url`, `totp`, `signing-key`, `env`. `hosts` lists where the secret may be sent, and each must also be in `network.hosts`. Leave `hosts` empty for secrets used offline (signing, TOTP). `hosts: "saved"` lets each saved secret's own **Sent only to** list decide where it may go (a secret without one can't be used this way); with it, `id: "*"` stands for any saved secret, for tools like an HTTP client where the user picks both the secret and the address. Names starting with `devhub-` are never reachable.

**Consent.** Hosts and secrets are elevated capabilities. The review screen (on import, sync or first run) lists each one with a checkbox, and only what the user leaves ticked is granted. The grant is pinned to a SHA-256 digest of the script code plus its permissions, so changing either asks again. Grants live in `capability-trust` in this browser and never sync or export. Customize > Permissions lists every grant, with a button to remove a single host or secret and a **Revoke all** button.

> Secrets are used through `helpers.secrets` (see 1.7) and hosts through `helpers.net` (see 1.8). `stream: true` lets the tool read responses as they arrive (see 1.8, Streamed responses).

| Script review                                                                               | Customize > Permissions                                                                                          | Offline-only badge                                                                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| ![Script review with host and secret checkboxes](images/tool-permissions/2-tool-review.png) | ![Permissions section with a tool's grants and the offline-only list](images/tool-permissions/3-permissions.png) | ![Password generator header with the Offline only badge](images/tool-permissions/4-offline-badge.png) |

### 1.7 Secrets

DevHub keeps API keys, tokens, signing keys and 2FA seeds in a **secret vault** (Customize > Secrets). A script tool never receives a secret's value: it asks DevHub to do the work with it and gets the result back.

- **Where secrets live:** in this browser's IndexedDB, encrypted with AES-GCM (Web Crypto). They never go into `DevHub.data`, backups, Profile exports, `devhub.config.json` or sync, and every DevHub file opened in this browser shares the same vault. The Gist token and the Custom URL `Authorization` value are kept here too (as `devhub-gist-token` and `devhub-sync-auth`); older configs that held them in `localStorage` move into the vault on first load.
- **Device mode (default):** the encryption key is a non-exportable Web Crypto key stored next to the vault. Nothing to set up. It stops someone copying the browser's storage files from reading the values, not code running in this browser profile.
- **Passphrase mode (opt-in):** **Add a passphrase…** derives the key from a passphrase (PBKDF2-SHA-256, 600,000 rounds) and keeps it only in memory. The vault locks after an idle time (15 minutes by default) and asks for the passphrase the next time something needs a secret. A forgotten passphrase can't be recovered.
- **Names:** 1-40 lowercase letters, digits or dashes. A tool declares an exact name (`"id": "hook-key"`) or a family ending in `*` (`"id": "totp-*"` matches every saved `totp-…` secret). Names starting with `devhub-` are reserved for DevHub and can't be declared.

A tool can only use a secret it declared in `permissions.secrets`, that the user granted, and that is saved with the declared `kind`. Every call is checked on DevHub's side; a refused call rejects with a plain-language error.

| Call (all return Promises)                              | Kinds                                           | Result                                                                               |
| ------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| `helpers.secrets.list()`                                | any declared                                    | `[{ id, label, kind }]` for granted secrets that are saved                           |
| `helpers.secrets.has(id)`                               | any declared                                    | `true` / `false`                                                                     |
| `helpers.secrets.totp(id, opts?)`                       | `totp` (base32 seed or `otpauth://totp/…` link) | `{ code, remaining, period, digits, issuer }` (`opts` supports `{ now }`)            |
| `helpers.secrets.sign({ id, alg, data, encoding })`     | `signing-key`, `api-key`, `header`, `bearer`    | HMAC of `data`; `alg` `HMAC-SHA1/256/384/512`, `encoding` `hex`/`base64`/`base64url` |
| `helpers.secrets.signJwt({ id, alg, header, payload })` | `signing-key`                                   | A signed JWT (`HS256/384/512`, `RS256/384/512`, `ES256/384` with a PKCS#8 PEM key)   |
| `helpers.secrets.setup(id)`                             | any declared                                    | Opens Customize > Secrets with a new secret of that name or family filled in         |

If a tool asks for a declared secret that isn't saved yet, the call rejects and DevHub shows a toast with a **Set up** button that opens the same form. While DevHub works on a call (or waits for the passphrase), the script's time budget is paused.

```js
// Sign a webhook payload with a saved key (declared as { id: 'hook-key', kind: 'signing-key' })
const sig = await helpers.secrets.sign({ id: 'hook-key', alg: 'HMAC-SHA256', data: input });
return { kv: [['X-Signature', 'sha256=' + sig]] };
```

To send a secret in a request, put `{{secret:id}}` in a header, the URL or the body (see 1.8). DevHub fills in the value only after checking that the secret is declared, granted and bound to that host.

Built-in tools use the vault through `savedKeyField(input, { kinds })` from `src/core/secret-picker.js`: it adds a **Key source** select next to a key field ("Type it", each matching saved secret, "Save a key…"). Hash & HMAC and JWT use it.

| Customize > Secrets                                                     | Set up from a tool                                                     | Authenticator sample                                                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Secrets page with two saved secrets](images/tool-secrets/secrets.png) | ![The Secrets form filled in by a tool](images/tool-secrets/setup.png) | ![Authenticator showing two codes](../samples/tools/totp/screenshots/2-codes-light.png) |

### 1.8 Network requests

A script tool that declares `permissions.network` can make HTTP requests through DevHub. The worker itself still has no `fetch`: each call goes to DevHub's **network broker** in the page, which checks it, sends it and hands back the response.

```js
// permissions: { network: { hosts: ['https://registry.npmjs.org'] } }
const r = await helpers.net.get('https://registry.npmjs.org/react/latest', { responseType: 'json' });
return r.ok ? `react ${r.body.version}` : { error: `HTTP ${r.status}` };
```

| Call (all return Promises)                                                            | Notes                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helpers.net.request({ url, method, headers, query, body, responseType, timeoutMs })` | `method` GET (default), HEAD, POST, PUT, PATCH, DELETE or OPTIONS. `query` is added to the URL. An object `body` is sent as JSON. `responseType` `auto` (default), `text`, `json` or `blob`. `timeoutMs` up to 120,000 (default 60,000). |
| `helpers.net.get(url, opts)`                                                          | Same as `request` with `method: 'GET'`.                                                                                                                                                                                                  |
| `helpers.net.post(url, body, opts)`                                                   | Same as `request` with `method: 'POST'`.                                                                                                                                                                                                 |

The result is `{ ok, status, statusText, url, redirected, headers, body, ms }`. `body` is parsed JSON when the response says it is JSON (or you asked for `json`), a `Blob` for binary types, and text otherwise. A non-2xx status is a normal result (`ok: false`); a refused or failed request rejects with a plain-language message.

**What DevHub checks, in order:**

1. The tool didn't declare `network: "never"`.
2. DevHub is **Online** and the build allows the host (an `allowlist` build only reaches its listed hosts).
3. The tool holds a grant for the host. Declared `hosts` are granted on the review screen. With `userHosts: true`, a host the tool wasn't granted shows **Let _tool_ connect to _host_?** the first time, and the answer is remembered.
4. Every `{{secret:id}}` in the URL, a header or the body is declared, granted, saved, and bound to this host (both the declaration's `hosts` and the secret's own **Sent only to**). Use `{{secret:id|base64}}` to Base64-encode a value, for example `Authorization: Basic {{secret:login|base64}}` with a `user:password` secret.
5. The tool is under its limits: 4 requests at once and 60 a minute.

**How it's sent:** no cookies or browser credentials (`credentials: 'omit'`), no referrer. A request that carries a secret never follows a redirect; any other request may only be redirected to the same origin or to a host the tool can reach. Responses over 10 MB and request bodies over 10 MB are refused. `Cookie`, `Cookie2`, `Host`, `Origin`, `Referer`, `Proxy-*`, `Sec-*`, and `X-DevHub-Target` headers can't be set. While a request is pending, the script's time budget is paused and the tool shows **Cancel request**. Tools that declare network access don't run as you type: press **Run**.

#### Streamed responses

For answers that arrive over time (LLM output, server-sent events, NDJSON, long downloads), declare `"stream": true` in `permissions.network` and pass `stream: true` to the request. The result then has no `body`; instead it has:

| Method         | Gives you                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| `res.chunks()` | An async iterator of text pieces, as they arrive.                                                               |
| `res.lines()`  | An async iterator of lines (`\n`, `\r\n` or `\r`), for NDJSON and similar.                                      |
| `res.events()` | An async iterator of server-sent events `{ event, data, id }` (`text/event-stream`, parsed like `EventSource`). |
| `res.text()`   | The whole body as one string, once the stream ends.                                                             |
| `res.cancel()` | Stops the download. Leaving a `for await` loop early (`break`, `return`) does the same.                         |

A response can be read once, with one of these. Combine it with `helpers.show()` to show the text while it streams:

```js
// permissions: { network: { hosts: ['https://api.example.com'], stream: true } }
async function run() {
  const res = await helpers.net.post('https://api.example.com/chat', { prompt: input }, { stream: true });
  let text = '';
  for await (const ev of res.events()) {
    if (ev.data === '[DONE]') break;
    text += JSON.parse(ev.data).delta;
    helpers.show({ markdown: text });
  }
  return { markdown: text };
}
return run();
```

A stream holds one of the tool's 4 request slots until it ends. `timeoutMs` becomes the longest wait between pieces of data, and a stream ends after 10 minutes or 10 MB in all. The log records it once it ends, with its total size. The script's time budget is paused while it waits for data, and **Cancel request** stops the stream. When the script returns, DevHub closes any stream it left open. Built-in tools get the same methods on `ctx.net.request(...)` results.

**Request log:** Customize > Network lists the last 200 requests (tool, method, host, path, status or error, size, time). Query strings, headers and bodies are never recorded, and a secret in the path shows as `{{secret:id}}`.

**Relays:** some services don't send the CORS headers a browser page needs, so no page can read their answers. If you run your own forwarder, add it under Customize > Network > Relays for that host. DevHub then sends the same method, headers and body to the relay URL, with the real address in an `X-DevHub-Target` header, and the relay is expected to forward the request and return the answer with CORS headers. The relay must be `https` (or `http` on localhost) and the build must allow it. DevHub doesn't ship or recommend a relay: it sees every request, secrets included.

**Built-in tools** get the same broker as `ctx.net` in `render(el, ctx)`: `ctx.net.available()` is true in builds that let tools use the network, and `ctx.net.request(opts, { signal })` works as above. Built-in tools ask on first use for every host. JWT uses it for **Fetch keys from issuer** (OpenID discovery, then `/.well-known/jwks.json`).

**HTTP request builder:** the built-in builder has a **Send** button in builds with the broker. It declares `network.userHosts` (each new host is approved once) and `secrets: [{ id: "*", hosts: "saved" }]`, so a header like `Authorization: Bearer {{secret:github-token}}` works only toward the hosts that secret is set to be sent to. **Environments** are named sets of `{{name}}` variables (a base URL, an id) that fill the URL, headers, body and basic auth, for Send and for the generated code. They're plain settings in this browser, so keys belong in Secrets. A browser can't skip TLS checks or send `-F` file uploads or `@file` bodies, so Send says so and the generated code still covers them.

| Send with an environment                                                                                    | First request to a new host                                         |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| ![HTTP request builder with an environment, a secret header and the response](images/http-builder/send.png) | ![Asking to connect to a new host](images/http-builder/approve.png) |

**Builds:** the broker is only bundled where the CSP lets anything out (`online` and `allowlist` builds). `toolNetwork: false` in a build config, or `--tool-network off` on the CLI, leaves it out of those too, for a build that should sync but never let tools call out.

| Network log and relays                                                       | First-use approval                                                     | npm Latest sample                                                                               |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| ![Customize > Network with recent requests](images/tool-network/network.png) | ![JWT asking to connect to an issuer](images/tool-network/approve.png) | ![npm Latest showing outdated dependencies](../samples/tools/npm-latest/screenshots/result.png) |

The [Ask an LLM](../samples/tools/ask-llm/) sample streams answers from Anthropic, OpenAI, OpenRouter, Ollama or any OpenAI-compatible server, with the API key kept in Secrets:

| Streaming                                                                                    | Finished answer                                                                       |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![Ask an LLM while the answer streams](../samples/tools/ask-llm/screenshots/1-streaming.png) | ![Ask an LLM with the full answer](../samples/tools/ask-llm/screenshots/2-answer.png) |

### 1.9 Schedules and Home slots

A script tool can keep a slot on Home up to date by itself, for things you'd otherwise keep a tab open for: build status, an on-call rota, a queue length, a price, a certificate's expiry.

```json
"permissions": { "network": { "hosts": ["https://api.github.com"] }, "schedule": { "every": "5m" } },
"widget": { "span": "third" }
```

- **`widget`** (`true` or `{ "span": "third" | "half" | "full" }`) gives the tool a Home slot that shows its latest result, with **Refresh** (run now) and **Open**. It can be moved, resized or hidden in Customize > Layout like any other slot. Text, JSON, Markdown, `kv`, tables and findings are shown; images and live canvases aren't kept.
- **`permissions.schedule`** (`{ "every": "5m" }`, or just `"5m"`; from `1m` to `1d`, in `s`, `m`, `h` or `d`) runs the tool by itself at that interval. It is an elevated capability: the review screen lists it with a checkbox, it is part of the grant digest, and Customize > Permissions can turn it off and on again.
- **What a run uses:** a tool with a widget or a schedule remembers the input and fields of its last run in the tool view (in this browser only, never synced) and opens with them again. Scheduled runs and Refresh reuse them, or the tool's `sampleInput` and default fields before the first run.
- **When it runs:** only while DevHub is open and its tab is visible, and, for a tool that uses the network, only while DevHub is Online (it catches up when you go Online or come back to the tab). A scheduled run never asks the user anything: a host that hasn't been approved yet, locked secrets or a missing secret end the run with an error in the slot, and `helpers.secrets.setup()` returns `false`.
- The latest result is kept per tool in IndexedDB, in this file's scope, and never syncs or exports. Deleting the tool deletes it.

The [CI Status](../samples/tools/ci-status/) sample checks GitHub Actions every 5 minutes, with an optional `github-token` secret:

| Home slot                                             | Review screen                                                          | Customize > Permissions                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| ![CI Status Home slot](images/tool-schedule/slot.png) | ![Import review listing the schedule](images/tool-schedule/review.png) | ![Permissions with the schedule row](images/tool-schedule/permissions.png) |

---

## Part 2 — Build-Time & Built-In Tools (Platform API v1)

Source files: [`src/core/hub.js`](../src/core/hub.js), [`scripts/new-tool.mjs`](../scripts/new-tool.mjs), [`scripts/templates/tool.js`](../scripts/templates/tool.js), [`src/kits/catalog.js`](../src/kits/catalog.js).

### 2.1 Scaffolding & Build-Time Custom Tools

```sh
# Private, gitignored custom tool (never conflicts with upstream pulls):
npm run new-tool -- my-tool "My tool" --custom
# Register in devhub.config.json ("customTools": ["./custom-tools/my-tool/index.js"]) or pass via CLI:
npm run devhub -- build --custom-tools ./custom-tools/my-tool/index.js

# Built-in contributor tool (creates src/tools/<id>/index.js and registers in catalog.js):
npm run new-tool -- my-tool "My tool" --kit transform --register
npm run devhub -- icons   # list all 87 built-in icon keys
npm run dev
```

### 2.2 `DevHub.register(tool, opts)` Contract

```js
import DevHub from '../../core/hub.js';
import './my-tool.css'; // Auto-wrapped in @layer tool by Vite!

const { $, esc, icon, store, data, toast } = DevHub;

DevHub.register({
  id: 'my-tool',
  kit: 'transform',
  order: 900, // Built-ins use 0–99; ties break alphabetically
  name: 'My tool',
  group: 'Transform',
  icon: 'bolt', // Built-in icon key or inline '<svg...>' / custom key via icons
  // icons: { customBadge: '<path .../>' },
  desc: 'One-line description',
  keywords: 'extra search terms',
  // permissions: { network: 'never' }, // Optional offline-only or { network: { userHosts: true } }

  detect: {
    // Optional priority paste classifier
    priority: 50, // Lower runs first (default 50)
    test: ({ raw, one, lines, json, hasMatch }) =>
      one && raw.startsWith('demo:') && { what: 'a demo payload', label: 'Open in My tool' },
  },

  homeWidget: {
    // Optional (or `homeWidgets: [...]`)
    order: 40,
    defaultSpan: 'third', // 'full' | 'wide' | 'mid' | 'third' | 'narrow'
    title: 'My Widget',
    onArg(arg) {
      /* called if #/home/<arg> changes */
    },
    render(slot, { arg, go, esc, icon }) {
      slot.innerHTML = `<div class="hm-slot-head">...</div>`;
      return () => {
        /* optional Home unmount cleanup */
      };
    },
  },

  palette(q) {
    // Optional Ctrl+K items (hidden automatically if tool is hidden)
    return [{ section: 'Actions', label: 'Run demo', icon: 'bolt', run: () => DevHub.go('my-tool') }];
  },

  onArg(arg) {
    /* Optional in-place update when hash stays on #/my-tool/<arg> */
  },

  render(el, ctx) {
    // ctx = { arg, input, actions, net, onKey }
    // Always scope queries to `el` (`$('#my-id', el)`) so split-pane mode works cleanly!
    el.innerHTML = `<div class="panel">...</div>`;
    if (ctx.input != null) {
      /* prefill from DevHub.send('my-tool', text) */
    }
    ctx.onKey(e => {
      /* called for unmodified keys when no modal/input focused (no-op in split pane) */
    });
    return () => {
      /* optional cleanup on tool exit / split close */
    };
  },
});
```

### 2.3 Key Platform API (`window.DevHub`) & Conventions

- **Navigation & Cross-Tool Handoff:**
  - `DevHub.has(id)` — check if a tool is included in the current custom build before linking or showing cross-tool buttons.
  - `DevHub.go(id, arg?)` — navigate to `#/<id>` (with optional encoded arg).
  - `DevHub.send(id, text)` — safely sends `text` as one-shot `ctx.input` to tool `id` (shows an error toast and returns `false` if omitted from a build).
  - `DevHub.current()`, `DevHub.reload()`, `DevHub.clearArg()`, `DevHub.detect(text)`.
- **Data & Merge Conventions:**
  - Save workspace data with `DevHub.data.set('my-tool', { items: [{ id, updated: Date.now(), ... }] })` so `mergeDocs()` reconciles edits across devices automatically item by item. Subscribe to external updates via `const off = DevHub.data.on('my-tool', ({ external }) => ...)` and return `off` as your `render()` cleanup.
  - Save non-synced UI preferences with `DevHub.store.get/set`. Never store sensitive tool inputs (keys, passwords, pasted secrets).
- **Split-Pane Safety:**
  - Always pass `el` (`$('#id', el)`, `$$('.sel', el)`) rather than global `document.querySelector`.
  - Avoid `data-copy="#my-id"` where possible or pair with unique scoped IDs; `ui.js` looks up `data-copy` selectors against `document`.
  - Use `ctx.actions` (`#tb-actions` in primary, `#wb-split-actions` in split) for header action buttons.
- **UI Primitives & Helpers exposed on `DevHub`:** `toast`, `copy`, `download`, `pickFile`, `modal`, `confirmDialog`, `icon`, `$`, `$$`, `esc`, `debounce`, `isMac`, `utf8enc`, `toHex`, `fromHex`, `bytesToB64`, `b64ToBytes`, `b64url`, `bytesToText`, `randInt`, `hlJSON`, `relTime`, `pad2`, `todayStr`, `fmtDate`, `isTyping`.

- **Imports from `src/core`:** a built-in tool imports `DevHub` from `core/hub.js` and uses the facade above for everything it offers. Import another core module directly only for an optional feature that isn't on the facade and should be bundled only with the tools that use it (for example `core/sandbox.js` in Regex or `core/secret-picker.js` in Hash and JWT). Never import a core module for a helper the facade already has.

### 2.4 Styling tools so Style Packs reach them

Tool CSS sits in `@layer tool`, below `@layer pack`, so a pack restyles anything that carries a shared class. Anything a tool draws with its own class and fixed values is invisible to packs. Rules:

- **Use the shared classes** instead of look-alikes: `.btn` (`.primary`, `.ghost`, `.danger`, `.sm`, `.icon`), `.input`, `.seg` with `button.on`, `.chip`, `.panel`, `.code-out` / `pre.code`, `.tbl`, `.kbd`, `.mini`, and the tool parts below. Add your own class next to the shared one for layout only (`class="btn tk-work"`).
- **Tool parts** (pack parts in brackets): `.badge` (`badge`) for small labels such as levels, tags and HTTP methods; `.alert` (`alert`, also `.msg` and `.banner`) for a finding or message row with an icon; `.stat` (`stat`, also `.mini`) for a count tile, `button.stat.on` for a filter toggle. Give them a tone class: `err`, `warn`, `ok`, `info` or `acc`. A pack's background and text colour skip toned elements, so the meaning colour stays while radius, border and font follow the pack.
- **Never hardcode radii or colours.** Use `var(--radius-sm|--radius|--radius-lg|--radius-pill)` and the colour tokens (`--panel`, `--panel2`, `--border`, `--accent`, `--err`, `--err-weak`, ...). Packs set these; `--radius-pill` turns square in square packs.
- **Show selected/active states with `outline`**, not border or box-shadow: a pack's border and shadow win over tool CSS and would hide the state.
- **Prefix every tool class** (`.lg-…`, `.tk-…`): tool CSS is global, and bare element selectors (`mark { }`) leak into every tool.

### 2.5 Shared Tree-Shakeable Libraries (`src/lib/`)

Import only what your tool needs so unused libraries tree-shake cleanly out of lean custom builds:

| Library                                                         | Key Exports & Role                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`src/lib/search-bar.js`](../src/lib/search-bar.js)             | `initSearchBox`, `attachSearchSuggestions` — expanding `.dh-search` bar with clear button and staggered chip tray (`append` & `replace` modes).                                                                                                                        |
| [`src/lib/cheats-ui.js`](../src/lib/cheats-ui.js)               | `renderCheatSheet`, `cheatPaletteSource` — searchable cheat-sheet UI + `<placeholder>` form + `Ctrl+K` integration.                                                                                                                                                    |
| [`src/lib/findings.js`](../src/lib/findings.js)                 | `md`, `summary`, `renderFindings` — diagnostic severity counters and cards (`err`, `warn`, `info`, `ok`).                                                                                                                                                              |
| [`src/lib/diff.js`](../src/lib/diff.js)                         | `diffArrays` — Myers O(ND) diff with common prefix/suffix trimming and fallback cap.                                                                                                                                                                                   |
| [`src/lib/editor.js`](../src/lib/editor.js)                     | `createEditor`, `wireMarkup` — WYSIWYG Slack/Jira/Markdown rich editor with `#ticket`, `@mention`, `:emoji` completion.                                                                                                                                                |
| [`src/lib/markup.js`](../src/lib/markup.js)                     | `render`, `renderInline`, `toSlack`, `toJira`, `toMarkdown`, `toPlain`, `refsIn`, `mentionsIn`, `taskCount`, `toggleTask`, `htmlToMarkup`, `domToMarkup` — safe-by-construction markup parser & exporters.                                                             |
| [`src/lib/formats.js`](../src/lib/formats.js)                   | `BigNum`, `parseJSON`, `flatten`, `parseCSV`/`writeCSV`, `parseXML`/`writeXML`, `parseEnv`/`writeEnv`, `parseQuery`/`writeQuery`, `parseLoose`, `writeMarkdown`, `writeSQL`, `FORMATS`, `guess` — multi-format parser/writer preserving big integers & exact decimals. |
| [`src/lib/jsonc.js`](../src/lib/jsonc.js)                       | `stripJsonc`, `parseJsonc`, `errorPos`, `duplicateKeys` — comment/trailing-comma JSONC parser & diagnostics.                                                                                                                                                           |
| [`src/lib/semver.js`](../src/lib/semver.js)                     | `parse`, `valid`, `compare`, `sort`, `parseRange`, `satisfies`, `maxSatisfying`, `minVersion`, `describe`, `inc` — `node-semver`-compatible engine.                                                                                                                    |
| [`src/lib/node-cheats-data.js`](../src/lib/node-cheats-data.js) | `NODE_SHEETS` — shared Node.js / npm / semver cheat-sheet data.                                                                                                                                                                                                        |
