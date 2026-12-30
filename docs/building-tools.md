# Building Tools for DevHub

DevHub supports **three levels for tool creation**. You can use a zero-build JSON tool inside a single-file `DevHub.html`. You can also write a full-DOM ESM module for a custom build or an upstream contribution.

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

DevHub stores zero-CLI custom tools in `DevHub.data['custom-tools']` (`{ items: [...] }`). These tools participate in 3-way sync and backups. Use **Customize → Tools → New tool** or **Import tool** (or `Ctrl/Cmd+K → Create custom tool`) to create, preview, export, or import them. When you set `runtimeCustomTools: false` in a build config (for example, `minimal`), the build excludes this runtime.

### 1.1 Envelope & Common Tool Schema

**Import tool** accepts three JSON shapes. `validateToolPack(raw)` checks the first two shapes. `parseBuiltinToolRef()` parses the third shape.

1. **Single tool export (`kind: 'devhub-tool'` or bare tool object):** Must include `schemaVersion: 1`, `id`, `name`, and `mode`.
2. **Pack export (`kind: 'devhub-tool-pack'` or `{ schemaVersion: 1, tools: [...] }`):** `1–50` tools with unique IDs.
3. **Built-in reference (`{ schemaVersion: 1, kind: 'devhub-builtin-tool', id, name }`):** Allows **Import tool** to re-enable a deleted built-in tool.

**Common Tool Fields:**

| Field           | Required | Rules & Limits                                                                                                                                                                                                                                                                                                                                   |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion` | Yes      | Must be `1`.                                                                                                                                                                                                                                                                                                                                     |
| `id`            | Yes      | `/^[a-z][a-z0-9-]{1,39}$/` (2–40 chars). Cannot equal `'home'` or a built-in ID. Import conflicts append `-custom`, `-custom-2`, and so on.                                                                                                                                                                                                      |
| `name`          | Yes      | String, 1–60 chars.                                                                                                                                                                                                                                                                                                                              |
| `mode`          | Yes      | `'template'` \| `'reference'` \| `'pipeline'` \| `'script'`.                                                                                                                                                                                                                                                                                     |
| `group`         | No       | Sidebar group heading, max 40 chars (default `'Custom'`).                                                                                                                                                                                                                                                                                        |
| `icon`          | No       | Built-in icon name (87 keys). An unknown key defaults to `'bolt'`. You can also use a sanitized inline SVG that starts with `<` (`<= 4096` chars). Allowed tags: `<path>`, `<circle>`, `<rect>`, `<line>`, `<polyline>`, `<polygon>`, `<ellipse>`. DevHub rejects comments, `on*`, `javascript:`, `data:`, `style=`, `href=`, and `xlink:href=`. |
| `desc`          | No       | Short description, max 200 chars.                                                                                                                                                                                                                                                                                                                |
| `keywords`      | No       | Extra search terms for `Ctrl/Cmd+K` and the Home Tool Index, max 200 chars.                                                                                                                                                                                                                                                                      |
| `detect`        | No       | Paste-detection rule: `{ pattern (<=300 regex), flags (/^[imsu]*$/), what (<=60), label (<=80), priority (1..100, default 45) }`. DevHub matches inputs `<= 20,000` chars at runtime.                                                                                                                                                            |
| `updated`       | No       | Finite epoch ms. DevHub sets this value when it creates or saves a tool, to resolve 3-way merge conflicts.                                                                                                                                                                                                                                       |
| `permissions`   | No       | Optional capability block. Use `network: 'never'` on any mode, or `network`, `secrets`, and `schedule` on `script` mode (see [1.6](#16-permissions-network-hosts-secrets-and-offline-only)). Script mode also supports `widget` for a Home slot.                                                                                                 |

---

### 1.2 Mode: `'template'` (Forms + Filter Interpolation)

This mode creates an interactive form. Its fields populate one or more live output tabs and handoff buttons for other installed tools.

- **`fields`** (optional, max 30): Array of `{ key, label?, type?, default?, placeholder?, options?, min?, max?, step? }`:
  - `key`: `/^[a-zA-Z_][a-zA-Z0-9_-]{0,39}$/`, unique within the tool.
  - All 7 `FIELD_TYPES`:
    - `'text'` (default): single-line text input (`default <= 4000` chars).
    - `'textarea'`: multi-line input. When you open the tool via `DevHub.send()` or paste detection, DevHub injects `ctx.input` into the **first `text` or `textarea` field**.
    - `'select'`: requires non-empty `options: string[]` (max 100). If `default` is absent, DevHub uses `options[0]`.
    - `'checkbox'`: boolean (`Boolean(default)`).
    - `'number'`: numeric input with optional finite `min`, `max`, and `step` (`> 0`).
    - `'range'`: slider with `min` (default `0`), `max` (default `100`, must be `> min`), and `step`.
    - `'color'`: `#rrggbb` color picker (defaults to `'#000000'`).
- **`outputs`**: `1–10` output definitions `{ label (<=40), template (string) }`, or top-level shorthand `template: string`.
- **Template Syntax:** `{{ key }}`, `{{ key=fallback }}`, or `{{ key=fallback | filter1 | filter2 }}`. DevHub uses the fallback when `values[key]` is `undefined`, `null`, or `''`.
- **All 9 Built-in `TEMPLATE_FILTERS`** (case-insensitive, in left-to-right order):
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

This mode shows a categorized, searchable command table with live `<placeholder>` inputs (`src/lib/cheats-ui.js`). DevHub indexes the sheet in `Ctrl/Cmd+K` for queries of `3` or more characters.

- **`sections`** (non-empty array): `{ id?, name (1..50), rows }`.
- **`rows`** (non-empty array per section): `{ title (1..120), command (or value, 1..2000), note? (<=240, supports backtick inline code) }`.
- **Fill-in tokens:** Wrap variables in `<name>` that match `/<([a-z][\w -]*)>/gi`. Up to **8** unique tokens from visible rows appear as inputs above the sheet. Click a command card to copy its value.

---

### 1.4 Mode: `'pipeline'` (Chained Text Transforms)

This mode runs sequential text operations over pasted input (`sampleInput <= 50,000` chars). Each step has a live toggle pill.

- **`steps` (`1–30`):** `{ op, enabled?: true, ...params }`.

| Category              | Operation (`op`)                                                                           | Parameters & Exact Behavior                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Whitespace & Case** | `trim`, `lower`, `upper`, `title`, `kebab`, `camel`, `snake`                               | Standard transforms. `title` capitalizes the first letter and lowercases the rest of each word.                                             |
| **Line Ordering**     | `sort`, `sort-desc`, `dedupe`, `reverse-lines`, `strip-blank`, `number-lines`              | Splits input on `/\r?\n/`. `dedupe` keeps the first occurrence. `number-lines` adds `1. `, `2. `, and so on before each line.               |
| **Per-Line Affix**    | `prefix-suffix`                                                                            | Adds `prefix` (`''`) and `suffix` (`''`) to each line.                                                                                      |
| **Search & Filter**   | `replace`                                                                                  | `find`, `replace`, `regex` (`false`), `flags` (`'g'` default, `'g'` forced in regex mode).                                                  |
|                       | `filter-lines`                                                                             | `pattern`, `invert` (`false`), `regex` (`false`), `flags` (`/^[imsu]*$/`). Strips `'g'` so `re.test` stays stateless.                       |
|                       | `extract`                                                                                  | `pattern`, `flags` (`'g'` forced), `join` (`'\n'`). Emits capture group `1` if it exists, or the full match otherwise (max 10,000 matches). |
| **Encoding & Data**   | `base64-encode`, `base64-decode`, `url-encode`, `url-decode`, `json-pretty`, `json-minify` | UTF-8 safe Base64 (`base64-decode` also normalizes URL-safe `-_`). Pretty JSON uses 2-space indentation.                                    |
|                       | `split-join`                                                                               | `sep` (`','`, empty string `''` splits into Unicode code points `[...text]`), `join` (`'\n'`).                                              |

---

### 1.5 Mode: `'script'` (Sandboxed Web Worker + Live Canvas API)

This mode runs JavaScript inside an ephemeral `blob:` Web Worker (`sandbox.js` + `tool-worker.js`). The worker has **no direct DOM, storage, or network access**. SHA-256 local trust consent (`capabilities.js`) protects import and sync.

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

- **Max script code:** `262,144` chars (**256 KB**). **Max runtime input:** `2,000,000` chars. **Max `params`:** 20 fields.
- **Blocked worker globals:** DevHub replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem`, and `webkitResolveLocalFileSystemURL` with stubs that throw errors on `self` **and every prototype that defines them**. Send network requests through `helpers.net` instead (see [1.8](#18-network-requests)).
- **Timeouts:** `2,000 ms` for one-shot scripts and live `setup()`. `1,000 ms` per live `frame()`.
- **Max Canvas Size:** `2048 × 2048 px`. **Max File/Blob Transfers:** `32 MB` for image paste/drop, `download`, `copy`, and `keep`.
- **Execution wrapper:** Your code runs inside `function(input, params, helpers) { ... }`. The runner awaits a returned `Promise`. Do not use bare top-level `await` outside an `async` function.

#### `helpers` API & Return Shapes

| Helper                                          | Signature & Behavior                                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helpers.lines(s)`                              | Splits a string into lines (`/\r?\n/`).                                                                                                                                                           |
| `helpers.parseJson(s)`                          | Runs strict `JSON.parse`.                                                                                                                                                                         |
| `helpers.prettyJson(v)`                         | Returns `JSON.stringify(v, null, 2)`.                                                                                                                                                             |
| `helpers.urlEncode(s)` / `helpers.urlDecode(s)` | Safe URI component helpers.                                                                                                                                                                       |
| `helpers.b64Encode(s)` / `helpers.b64Decode(s)` | UTF-8 safe Base64 helpers.                                                                                                                                                                        |
| `helpers.canvas(w = 320, h = 200)`              | Creates an `OffscreenCanvas` (dimensions from `1` to `2048`) for one-shot graphics.                                                                                                               |
| `helpers.secrets.*`                             | Uses saved secrets and does not reveal their values (async). See [1.7 Secrets](#17-secrets).                                                                                                      |
| `helpers.net.*`                                 | Sends requests to granted hosts (async). See [1.8 Network requests](#18-network-requests).                                                                                                        |
| `helpers.show(result)`                          | Shows `result` while the script continues to run (progress or streamed text). Accepts any one-shot shape except a canvas. DevHub sends updates at most every 50 ms. The final result replaces it. |

**One-Shot Return Shapes:**

- `string | number | boolean | null | undefined` → Monospace text `<pre>`.
- `{ error: string }` → Error banner.
- `{ output, lang? }` → Highlighted JSON if `lang === 'json'`, else plain `<pre>`.
- `{ markdown: string }` → Safe Markdown (escapes input, allows only `http(s)` and `mailto` links).
- `{ kv: [[key, value], ...] }` → Two-column key-value grid.
- `{ table: { cols: string[], rows: any[][] }, caption?: string }` → HTML table (copies as TSV) with an optional one-line caption above it (max 300 chars).
- `{ findings: [{ level: 'err'|'warn'|'ok'|'info', msg }] }` → Diagnostic severity list.
- `OffscreenCanvas` or `{ canvas: OffscreenCanvas, caption?, pixelated? }` → Transfers an `ImageBitmap` to show generated graphics.
- Any other object or array → Formatted, syntax-highlighted JSON.

#### Live Canvas API (`{ live: { ... } }`)

Return `{ live: config }` to stream interactive `requestAnimationFrame` loops onto an `OffscreenCanvas`:

| Property                       | Default / Bounds                       | Notes                                                                                    |
| ------------------------------ | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `width`, `height`              | `480 × 300` (`16..2048`)               | Backing pixel resolution of the canvas.                                                  |
| `fps`                          | `60` (`1..60`)                         | Target frame rate. The live UI adds Pause/Resume, Fullscreen, and an FPS meter.          |
| `context`                      | `'2d'` (`'2d' \| 'webgl' \| 'webgl2'`) | Passed as `ctx` into `setup(ctx, info)` and `frame(ctx, info)`.                          |
| `pixelated`, `wide`, `caption` | `false`, `false`, `''`                 | `wide: true` stacks editor and live view at full width. `caption` max 300 chars.         |
| `setup(ctx, info)`             | Optional (async allowed)               | Runs once after attach (`info = { width, height, params, input, kept, theme, fonts? }`). |
| `frame(ctx, info)`             | Required (async allowed)               | Runs on each active animation frame (`info` below).                                      |

**`info` passed to every `frame(ctx, info)` call:**

- **Timing & Geometry:** `t` (elapsed active seconds), `dt` (seconds since last frame, clamped `<= 0.25`), `frame` (0-based integer), `width`, `height`.
- **Input State:** `mouse` (`{ x, y, down, buttons, inside, pressure }` in canvas coordinates), `wheel` (accumulated `deltaY`), `keys` (`string[]` that the user currently holds).
- **Event Queue (`info.events`, max 400/frame):**
  - Pointer: `{ type: 'down' | 'up', x, y, button, pressure, shift, ctrl, alt }` and `{ type: 'move', x, y, buttons, pressure }` (from `getCoalescedEvents()` when the user holds a button).
  - Wheel: `{ type: 'wheel', x, y, deltaY }`.
  - Keyboard (when canvas has focus): `{ type: 'key', key, ctrl?, shift, repeat }`. Captures `Arrows`, `Space`, `PageUp`, `PageDown`, `Tab`, and `Ctrl/Cmd + Z/Y/S/C`. `Ctrl+V` triggers image paste.
  - Pasted or dropped images (`<= 32 MB`): `{ type: 'image', bitmap (ImageBitmap), name, x, y, source: 'paste' | 'drop' }`. Call `ev.bitmap.close()` after you draw the image.
- **Live Parameters & Theme:** `params`, `input` (updated live while `setup()` does not restart), and `theme` (`ThemeSnapshot`).
  - `theme` contains 15 color tokens (hex `#rrggbb`, or `#rrggbbaa` when alpha is present, such as `accentWeak`), `radius`, `radiusSm`, `radiusLg`, `sans`, `mono`, optional `display`, and `dark` boolean.
  - `fonts` contains up to 8 pack WOFF2 faces (max 4 MB base64 total). DevHub registers them on `self.fonts` inside the worker so `ctx.font` can use pack fonts.

**Return Value from `frame(ctx, info)`:**
Return a string (sets HUD text, max 300 chars) or `{ hud?, stop?, cursor?, download?, copy?, keep? }`:

- `stop: true` — Ends the loop cleanly (`finished`).
- `cursor` — One of 18 allowlisted CSS cursors (`default`, `auto`, `pointer`, `crosshair`, `grab`, `grabbing`, `move`, `text`, `none`, resize cursors, and so on).
- `download` — `{ name?, blob? | canvas?, type?: 'image/png' | 'image/jpeg' | 'image/webp' }` triggers an OS-safe file download.
- `copy` — `Blob | OffscreenCanvas | { blob } | { canvas }` writes a PNG image to the clipboard. A plain `string` (max 1,000,000 chars) copies as text.
- `keep` — `Blob | OffscreenCanvas | null`. Stores (or clears with `null`) one local image per tool in scoped IndexedDB (`tool/<id>/keep`). The next run receives this image as `info.kept` in `setup()`.

**Worked examples:** [`samples/tools/`](../samples/tools/) contains live-canvas tools with source code, build scripts, and screenshots:

- [Easing Lab](../samples/tools/easing-lab/) (drag handles, params, text copy)
- [Flame Graph](../samples/tools/flame-graph/) (large input parsing, wheel zoom, in-canvas search, PNG download)
- [Pixel Inspector](../samples/tools/pixel-inspector/) (pasted and dropped images, `keep`, annotated downloads)
- [Authenticator](../samples/tools/totp/) (2FA codes from the secret vault)

**Keyboard Shortcut inside Script Mode:** Press `Ctrl/Cmd+Enter` inside the script tool to run the script again immediately.

### 1.6 Permissions: network hosts, secrets and offline-only

A tool can declare extra permissions in an optional `permissions` block. Tools without it behave the same as before. For the user-facing and security overview, see [Network Access and Secrets](network-and-secrets.md).

```json
"permissions": {
  "network": { "hosts": ["https://api.anthropic.com", "https://*.atlassian.net"], "userHosts": false, "stream": true },
  "secrets": [{ "id": "llm-key", "label": "Model API key", "kind": "api-key", "hosts": ["https://api.anthropic.com"] }]
}
```

- **`network: "never"`** (any mode) declares an offline-only tool. Its header shows an **Offline only** badge. **Customize → Permissions** lists it. Built-in Password generator, Secrets & IDs, Encode / Decode, Hash & HMAC, and Mock data declare it.
- **`network.hosts`** (script tools only): exact origins (`https://host[:port]`), `https://*.host` for subdomains, or `http://localhost:port` / `http://127.0.0.1:port`. Do not include paths, bare `*`, or plain `http` to other hosts. Maximum 20 hosts.
- **`network.userHosts: true`** supports tools where the user types the address (such as an HTTP client). DevHub asks the user to approve each new host on first use.
- **`secrets`**: named secrets that the tool can use. The tool never sees their values.
  - `kind` is one of `api-key`, `bearer`, `basic`, `header`, `webhook-url`, `totp`, `signing-key`, or `env`.
  - `hosts` lists where the tool can send the secret. Each host must also appear in `network.hosts`. Leave `hosts` empty for offline secrets (signing, TOTP).
  - `hosts: "saved"` uses each saved secret's own **Sent only to** list (a secret without one cannot be used this way). With `hosts: "saved"`, `id: "*"` matches any saved secret.
  - Tools cannot access secret names that start with `devhub-`.

**Consent.** DevHub treats hosts and secrets as elevated capabilities. The review screen (on import, sync, or first run) lists each capability with a checkbox. DevHub grants only the items that the user leaves checked. DevHub pins the grant to a SHA-256 digest of the script code and its permissions. If the code or permissions change, DevHub prompts the user again. Grants stay in `capability-trust` in this browser and never sync or export. **Customize → Permissions** lists each grant with a delete button for each host or secret and a **Revoke all** button.

> Tools use secrets through `helpers.secrets` (see 1.7) and hosts through `helpers.net` (see 1.8). `stream: true` allows the tool to read responses as they arrive (see 1.8, Streamed responses).

| Script review                                                                                      | Customize > Permissions                                                                                      | Offline-only badge                                                                                    |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| ![Script review screen with host and secret checkboxes](images/tool-permissions/2-tool-review.png) | ![Permissions section with tool grants and the offline-only list](images/tool-permissions/3-permissions.png) | ![Password generator header with the Offline only badge](images/tool-permissions/4-offline-badge.png) |

### 1.7 Secrets

DevHub stores API keys, tokens, signing keys, and 2FA seeds in a **secret vault** (**Customize → Secrets**). A script tool never sees a secret's value. It asks DevHub to run the operation and receives only the result.

- **Where secrets live:** In this browser's IndexedDB, encrypted with AES-GCM (Web Crypto). Secrets never enter `DevHub.data`, backups, Profile exports, `devhub.config.json`, or sync. Every DevHub file opened in this browser shares the same vault. DevHub also stores the Gist token (`devhub-gist-token`) and Custom URL `Authorization` header (`devhub-sync-auth`) here. Older configs in `localStorage` move into the vault on first load.
- **Device mode (default):** Stores a non-exportable Web Crypto key next to the vault. Requires no configuration. It stops someone who copies browser storage files from access to values. It does not stop code that runs in this browser profile.
- **Passphrase mode (opt-in):** **Add a passphrase…** derives the key with PBKDF2-SHA-256 (600,000 rounds) and keeps it only in memory. The vault locks after an idle period (15 minutes by default). It asks for the passphrase the next time a tool needs a secret. DevHub also shows a **recovery key** once. With it, **Forgot passphrase?** sets a new passphrase and keeps the secrets. Without the passphrase and the recovery key, you can only reset the vault, which deletes the secrets.
- **Names:** 1–40 lowercase letters, digits, or dashes. A tool declares an exact name (`"id": "hook-key"`) or a family that ends in `*` (`"id": "totp-*"`). DevHub reserves names that start with `devhub-`.

A tool can only use a secret that it declared in `permissions.secrets`, that the user granted, and that exists in the vault with the declared `kind`. DevHub checks every call and rejects unauthorized calls with a plain-language error.

| Call (all return Promises)                              | Kinds                                           | Result                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `helpers.secrets.list()`                                | any declared                                    | `[{ id, label, kind }]` for granted secrets that exist in the vault                    |
| `helpers.secrets.has(id)`                               | any declared                                    | `true` / `false`                                                                       |
| `helpers.secrets.totp(id, opts?)`                       | `totp` (base32 seed or `otpauth://totp/…` link) | `{ code, remaining, period, digits, issuer }` (`opts` supports `{ now }`)              |
| `helpers.secrets.sign({ id, alg, data, encoding })`     | `signing-key`, `api-key`, `header`, `bearer`    | HMAC of `data`. `alg`: `HMAC-SHA1/256/384/512`. `encoding`: `hex`/`base64`/`base64url` |
| `helpers.secrets.signJwt({ id, alg, header, payload })` | `signing-key`                                   | A signed JWT (`HS256/384/512`, `RS256/384/512`, `ES256/384` with a PKCS#8 PEM key)     |
| `helpers.secrets.setup(id)`                             | any declared                                    | Opens **Customize → Secrets** with the secret name or family pre-filled                |

If a tool requests a declared secret that is not saved, the call rejects. DevHub shows a toast with a **Set up** button that opens the same form. While DevHub processes a call or waits for a passphrase, the script's time budget pauses.

```js
// Sign a webhook payload with a saved key (declared as { id: 'hook-key', kind: 'signing-key' })
const sig = await helpers.secrets.sign({ id: 'hook-key', alg: 'HMAC-SHA256', data: input });
return { kv: [['X-Signature', 'sha256=' + sig]] };
```

To send a secret in a request, put `{{secret:id}}` in a header, the URL, or the body (see 1.8). DevHub inserts the value only after it checks three conditions. The tool must declare the secret, the user must grant it, and the secret must bind to that host.

Built-in tools use the vault through `savedKeyField(input, { kinds })` from `src/core/secret-picker.js`. It adds a **Key source** dropdown next to a key field ("Type it", each matching saved secret, "Save a key…"). Hash & HMAC and JWT use it.

| Customize > Secrets                                                     | Set up from a tool                                                    | Authenticator sample                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| ![Secrets page with two saved secrets](images/tool-secrets/secrets.png) | ![Secrets form that a tool pre-filled](images/tool-secrets/setup.png) | ![Authenticator sample with two codes](../samples/tools/totp/screenshots/2-codes-light.png) |

### 1.8 Network requests

A script tool that declares `permissions.network` can send HTTP requests through DevHub. The worker still has no `fetch`. Each call goes to DevHub's **network broker** in the page. The broker checks the call, sends it, and returns the response.

```js
// permissions: { network: { hosts: ['https://registry.npmjs.org'] } }
const r = await helpers.net.get('https://registry.npmjs.org/react/latest', { responseType: 'json' });
return r.ok ? `react ${r.body.version}` : { error: `HTTP ${r.status}` };
```

| Call (all return Promises)                                                            | Notes                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helpers.net.request({ url, method, headers, query, body, responseType, timeoutMs })` | `method`: GET (default), HEAD, POST, PUT, PATCH, DELETE, or OPTIONS. Adds `query` to the URL. Sends an object `body` as JSON. `responseType`: `auto` (default), `text`, `json`, or `blob`. `timeoutMs`: up to 120,000 (default 60,000). |
| `helpers.net.get(url, opts)`                                                          | Same as `request` with `method: 'GET'`.                                                                                                                                                                                                 |
| `helpers.net.post(url, body, opts)`                                                   | Same as `request` with `method: 'POST'`.                                                                                                                                                                                                |

The result is `{ ok, status, statusText, url, redirected, headers, body, ms }`. For JSON responses (or `responseType: 'json'`), DevHub parses `body` as JSON. For binary types, `body` is a `Blob`. For other types, `body` is text. A non-2xx status returns normally with `ok: false`. A refused or failed request rejects with a plain-language message.

**What DevHub checks, in order:**

1. The tool did not declare `network: "never"`.
2. DevHub is **Online** and the build allows the host. An `allowlist` build reaches only its listed hosts.
3. The tool holds a grant for the host. The review screen grants declared `hosts`. With `userHosts: true`, an ungranted host prompts **Let _tool_ connect to _host_?** on first use and saves the answer.
4. Every `{{secret:id}}` in the URL, headers, or body matches a declared, granted, and saved secret bound to this host. This step checks both the declaration's `hosts` and the secret's **Sent only to** list. Use `{{secret:id|base64}}` to Base64-encode a value (for example, `Authorization: Basic {{secret:login|base64}}`).
5. The tool is under its limits: 4 concurrent requests and 60 requests per minute.

**How DevHub sends requests:**

- No cookies or browser credentials (`credentials: 'omit'`) and no referrer.
- A request that carries a secret never follows a redirect. Other requests redirect only to the same origin or to an allowed host.
- DevHub refuses responses and request bodies over 10 MB.
- Tools cannot set `Cookie`, `Cookie2`, `Host`, `Origin`, `Referer`, `Proxy-*`, `Sec-*`, or `X-DevHub-Target` headers.
- While a request waits, the script's time budget pauses and the tool shows **Cancel request**.
- Tools that declare network access do not run as you type. Press **Run**.

#### Streamed responses

For answers that arrive over time (LLM output, server-sent events, NDJSON, or long downloads), declare `"stream": true` in `permissions.network` and pass `stream: true` to the request. The result has no `body`. Instead, it provides:

| Method         | Result                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `res.chunks()` | Async iterator of text chunks as they arrive.                                                                |
| `res.lines()`  | Async iterator of lines (`\n`, `\r\n`, or `\r`) for NDJSON and similar formats.                              |
| `res.events()` | Async iterator of server-sent events `{ event, data, id }` (`text/event-stream`, parsed like `EventSource`). |
| `res.text()`   | The full body as one string after the stream ends.                                                           |
| `res.cancel()` | Stops the download. If you exit a `for await` loop early (`break` or `return`), the loop stops the download. |

You can read a response once, with one of these methods. Combine it with `helpers.show()` to show text while it streams:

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

A stream holds one of the tool's 4 request slots until it ends. `timeoutMs` sets the longest wait between chunks. A stream ends after 10 minutes or 10 MB total. The log records the stream once it ends, with its total size. The script's time budget pauses while it waits for data, and **Cancel request** stops the stream. When the script returns, DevHub closes any open stream. Built-in tools get the same methods on `ctx.net.request(...)` results.

**Request log:** **Customize → Network** lists the last 200 requests (tool, method, host, path, status or error, size, time). DevHub never records query strings, headers, or bodies. A secret in the path appears as `{{secret:id}}`.

**Relays:** Some services do not send the CORS headers that a browser page needs. If you run your own forwarder, add it under **Customize → Network → Relays** for that host. DevHub sends the same method, headers, and body to the relay URL, with the target address in an `X-DevHub-Target` header. The relay must forward the request and return the response with CORS headers. The relay must use `https` (or `http` on localhost), and the build must allow it. DevHub does not include or recommend a relay because a relay sees every request and its secrets.

**Built-in tools** receive the same broker as `ctx.net` in `render(el, ctx)`. `ctx.net.available()` is `true` in builds that enable tool networking, and `ctx.net.request(opts, { signal })` works as described above. Built-in tools ask on first use for every host. JWT uses it for the **`Fetch keys from issuer`** button (OpenID discovery, then `/.well-known/jwks.json`).

**HTTP request builder:** The built-in builder shows a **Send** button in builds with the broker. It declares `network.userHosts` and `secrets: [{ id: "*", hosts: "saved" }]`. A header such as `Authorization: Bearer {{secret:github-token}}` works only for hosts that the secret allows. **Environments** hold sets of `{{name}}` variables (such as a base URL or an ID) that populate the URL, headers, body, and basic auth. DevHub stores environments as plain settings in this browser, so store API keys in Secrets. A browser cannot skip TLS checks, send `-F` file uploads, or read `@file` bodies. **Send** warns about these limits, while the generated code still includes them.

| Send with an environment                                                                                     | First request to a new host                                                   |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| ![HTTP request builder with an environment, a secret header, and the response](images/http-builder/send.png) | ![Dialog that asks to connect to a new host](images/http-builder/approve.png) |

**Builds:** The build includes the broker only where CSP allows outbound requests (`online` and `allowlist` builds). Set `toolNetwork: false` in a build config, or pass `--tool-network off` on the CLI, to exclude the broker from those builds.

| Network log and relays                                                          | First-use approval                                                               | npm Latest sample                                                                                   |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| ![Customize Network page with recent requests](images/tool-network/network.png) | ![JWT dialog that asks to connect to an issuer](images/tool-network/approve.png) | ![npm Latest sample with outdated dependencies](../samples/tools/npm-latest/screenshots/result.png) |

The [Ask an LLM](../samples/tools/ask-llm/) sample streams answers from Anthropic, OpenAI, OpenRouter, Ollama, or any OpenAI-compatible server. It keeps the API key in Secrets:

| Streaming                                                                                           | Finished answer                                                                              |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![Ask an LLM sample while the answer streams](../samples/tools/ask-llm/screenshots/1-streaming.png) | ![Ask an LLM sample with the full answer](../samples/tools/ask-llm/screenshots/2-answer.png) |

### 1.9 Schedules and Home slots

A script tool can update a Home slot automatically. Use this for data such as build status, an on-call rotation, a queue length, or certificate expiry.

```json
"permissions": { "network": { "hosts": ["https://api.github.com"] }, "schedule": { "every": "5m" } },
"widget": { "span": "third" }
```

- **`widget`** (`true` or `{ "span": "third" | "half" | "full" }`) gives the tool a Home slot that shows its latest result. It includes **Refresh** and **Open** buttons. You can move, resize, or hide it in **Customize → Layout**. It shows text, JSON, Markdown, `kv`, tables, and findings, not images or live canvases.
- **`permissions.schedule`** (`{ "every": "5m" }`, or `"5m"`, range `1m` to `1d` in `s`, `m`, `h`, or `d`) runs the tool automatically at that interval. This is an elevated capability. The review screen lists it with a checkbox and includes it in the grant digest. You can disable and enable it in **Customize → Permissions**.
- **What a run uses:** A tool with a widget or schedule stores the input and fields from its last run in this browser (never synced). Scheduled runs and **Refresh** reuse those values. Before the first run, they use `sampleInput` and default fields.
- **When it runs:** A scheduled tool runs only while DevHub is open and its tab is visible. Network tools run only while DevHub is Online. DevHub catches up when you go Online or return to the tab. A scheduled run never prompts the user. An unapproved host, locked vault, or missing secret ends the run with an error in the slot, and `helpers.secrets.setup()` returns `false`.
- DevHub stores the latest result per tool in IndexedDB, scoped to this file. It never syncs or exports. When you delete the tool, DevHub deletes the stored result.

The [CI Status](../samples/tools/ci-status/) sample checks GitHub Actions every 5 minutes, with an optional `github-token` secret:

| Home slot                                                                 | Review screen                                                                         | Customize > Permissions                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![CI Status Home slot with workflow state](images/tool-schedule/slot.png) | ![Import review screen with the schedule capability](images/tool-schedule/review.png) | ![Permissions page with the schedule row](images/tool-schedule/permissions.png) |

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
  - `DevHub.has(id)` — Checks whether the current build includes tool `id` before you show a cross-tool button or link.
  - `DevHub.go(id, arg?)` — Navigates to `#/<id>` with an optional encoded argument.
  - `DevHub.send(id, text)` — Sends `text` as one-shot `ctx.input` to tool `id`. Shows an error toast and returns `false` if the build excludes that tool.
  - `DevHub.current()`, `DevHub.reload()`, `DevHub.clearArg()`, `DevHub.detect(text)`.
- **Registration Helpers:** `registerIcon`, `registerIcons`, `registerDetector`, `registerHomeWidget`, `registerSettingsSection`.
- **Data & Merge Conventions:**
  - Store workspace data with `DevHub.data.set('my-tool', { items: [{ id, updated: Date.now(), ... }] })`. `mergeDocs()` reconciles edits across devices item by item.
  - Subscribe to external updates with `const off = DevHub.data.on('my-tool', ({ external }) => ...)` and return `off` from `render()`.
  - Store non-synced UI preferences with `DevHub.store.get/set`. Never store sensitive tool inputs (keys, passwords, or pasted secrets).
- **Split-Pane Safety:**
  - Always pass `el` (`$('#id', el)`, `$$('.sel', el)`) instead of global `document.querySelector`.
  - Avoid `data-copy="#my-id"`, or use unique scoped IDs. `ui.js` resolves `data-copy` selectors against `document`.
  - Place header action buttons in `ctx.actions` (`#tb-actions` in primary view, `#wb-split-actions` in split view).
- **UI Primitives & Helpers on `DevHub`:** `toast`, `copy`, `download`, `pickFile`, `modal`, `confirmDialog`, `icon`, `idb`, `dataFile`, `$`, `$$`, `esc`, `debounce`, `isMac`, `utf8enc`, `toHex`, `fromHex`, `bytesToB64`, `b64ToBytes`, `b64url`, `bytesToText`, `randInt`, `hlJSON`, `relTime`, `pad2`, `todayStr`, `fmtDate`, `isTyping`.
- **Imports from `src/core`:** Built-in tools import `DevHub` from `core/hub.js` and use the facade above. Import another core module directly only for an optional feature that is absent from the facade (for example, `core/sandbox.js` in Regex or `core/secret-picker.js` in Hash and JWT). This keeps optional code bundled only with tools that use it. Never import a core module for a helper that the facade already provides.

### 2.4 Styling tools so Style Packs reach them

Tool CSS sits in `@layer tool`, below `@layer pack`. A Style Pack restyles any element that uses a shared class. Elements that use custom classes and fixed values ignore Style Packs. Follow these rules:

- **Use the shared classes** instead of custom look-alikes: `.btn` (`.primary`, `.ghost`, `.danger`, `.sm`, `.icon`), `.input`, `.seg` with `button.on`, `.chip`, `.panel`, `.code-out` / `pre.code`, `.tbl`, `.kbd`, `.mini`, and the tool parts below. Add your own class only for layout (for example, `class="btn tk-work"`).
- **Tool parts** (pack part names in brackets):
  - `.badge` (`badge`) for small labels such as levels, tags, and HTTP methods.
  - `.alert` (`alert`, also `.msg` and `.banner`) for a finding or message row with an icon.
  - `.stat` (`stat`, also `.mini`) for a count tile, and `button.stat.on` for a filter toggle.
  - Add a tone class (`err`, `warn`, `ok`, `info`, or `acc`). A pack keeps those semantic colors and applies its radius, border, and font.
- **Never hardcode radii or colors.** Use `var(--radius-sm|--radius|--radius-lg|--radius-pill)` and color tokens (`--panel`, `--panel2`, `--border`, `--accent`, `--err`, `--err-weak`, and so on). Packs control these tokens.
- **Show selected and active states with `outline`**, not `border` or `box-shadow`. A pack's border and shadow rules override tool CSS and can hide the state.
- **Prefix every tool class** (for example, `.lg-…`, `.tk-…`). Tool CSS is global, and bare element selectors (such as `mark { }`) leak into every tool.

### 2.5 Shared Tree-Shakeable Libraries (`src/lib/`)

Import only what your tool needs so unused libraries tree-shake out of lean custom builds:

| Library                                                         | Key Exports & Role                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`src/lib/search-bar.js`](../src/lib/search-bar.js)             | `initSearchBox`, `attachSearchSuggestions` — `.dh-search` bar that expands, with a clear button and staggered chip tray (`append` and `replace` modes).                                                                                                                                             |
| [`src/lib/cheats-ui.js`](../src/lib/cheats-ui.js)               | `renderCheatSheet`, `cheatPaletteSource` — searchable cheat-sheet UI, `<placeholder>` form, and `Ctrl+K` integration.                                                                                                                                                                               |
| [`src/lib/findings.js`](../src/lib/findings.js)                 | `md`, `summary`, `renderFindings` — diagnostic severity counters and cards (`err`, `warn`, `info`, `ok`).                                                                                                                                                                                           |
| [`src/lib/diff.js`](../src/lib/diff.js)                         | `diffArrays` — Myers O(ND) diff with common prefix/suffix trim and fallback cap.                                                                                                                                                                                                                    |
| [`src/lib/editor.js`](../src/lib/editor.js)                     | `createEditor`, `wireMarkup` — WYSIWYG Slack/Jira/Markdown rich editor with `#ticket`, `@mention`, and `:emoji` completion.                                                                                                                                                                         |
| [`src/lib/markup.js`](../src/lib/markup.js)                     | `render`, `renderInline`, `toSlack`, `toJira`, `toMarkdown`, `toPlain`, `refsIn`, `mentionsIn`, `taskCount`, `toggleTask`, `htmlToMarkup`, `htmlHasFormatting`, `domToMarkup`, `EMOJI_NAMES`, `emoji`, `safeUrl` — safe-by-construction markup parser and exporters.                                |
| [`src/lib/formats.js`](../src/lib/formats.js)                   | `BigNum`, `parseJSON`, `flatten`, `parseCSV`, `writeCSV`, `parseXML`, `writeXML`, `formatXML`, `parseEnv`, `writeEnv`, `parseQuery`, `writeQuery`, `parseLoose`, `writeMarkdown`, `writeSQL`, `loadYaml`, `FORMATS`, `guess` — multi-format parser/writer that preserves big integers and decimals. |
| [`src/lib/jsonc.js`](../src/lib/jsonc.js)                       | `stripJsonc`, `parseJsonc`, `errorPos`, `duplicateKeys` — comment and trailing-comma JSONC parser and diagnostics.                                                                                                                                                                                  |
| [`src/lib/semver.js`](../src/lib/semver.js)                     | `parse`, `valid`, `fmt`, `compare`, `sort`, `specKind`, `parseRange`, `validRange`, `check`, `satisfies`, `maxSatisfying`, `minVersion`, `compString`, `normalize`, `describeSet`, `describe`, `unbounded`, `isExact`, `inc` — `node-semver`-compatible engine.                                     |
| [`src/lib/node-cheats-data.js`](../src/lib/node-cheats-data.js) | `NODE_SHEETS` — shared Node.js, npm, and semver cheat-sheet data.                                                                                                                                                                                                                                   |
