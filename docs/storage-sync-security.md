# Storage, Sync & Security

DevHub treats privacy and multi-device portability as hard architectural boundaries: workspace data is kept separate from browser-only setup preferences, secrets stay encrypted in this browser's IndexedDB vault and never sync or export, three-way merges reconcile concurrent edits without overwriting work, and network access is strictly gated at both the browser CSP layer and the JavaScript runtime layer.

---

## 1. Storage Topology

Source files: [`src/core/storage.js`](../src/core/storage.js), [`src/core/storage-ui.js`](../src/core/storage-ui.js), [`src/core/capabilities.js`](../src/core/capabilities.js).

```mermaid
flowchart LR
  subgraph LS["localStorage (prefix: devhub:)"]
    GS["Global Keys (data, last, network-offline, sync-*-cfg, tool prefs)"]
    FS["File-Scoped Keys on file:// (devhub:@<fnv1a>:<key>)"]
  end

  subgraph IDB["IndexedDB (db: 'devhub' v1, store: 'kv')"]
    FH["Unscoped: dataFile, dataBase, remoteBase:<adapter>"]
    SC["Scoped: [@<scope>:]pack/<id>/fonts, pack/<id>/assets, tool/<id>/keep, latest, settings"]
  end

  subgraph EXT["External Mirror / Sync"]
    FILE["Local devhub-data.json (File System Access API)"]
    REM["Remote Sync (GitHub Gist / Custom REST or WebDAV)"]
  end

  GS <-->|"data only (no secrets/prefs)"| FILE
  GS <-->|"data + remoteBase merge"| REM
  FH -.->|"FileSystemFileHandle + merge base"| FILE
  FH -.->|"remoteBase:<id>"| REM
```

### 1.1 Global vs File-Scoped `localStorage` (`DevHub.store`)

When opened over `file://`, browsers share a single `localStorage` origin across every `.html` file on disk. To allow multiple independent DevHub builds in separate folders (e.g., `DevHub-Work.html` vs `DevHub-Minimal.html`), `storage.js` computes a base-36 FNV-1a hash (`fileScopeId()`) of `decodeURIComponent(location.pathname)` and prefixes **setup keys** with `devhub:@<scope>:<key>` (on `http://`/`https://`, `<scope>` is `''` and keys remain `devhub:<key>`).

A one-time migration (`devhub:setup-scoped = '1'`) moves pre-scoping setup keys into the first opened file's namespace.

| Scope                           | Keys / Patterns                                                                | Contents                                                                                                          | Synced / Exported in Backups?                                                     |
| ------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **File-scoped (`FILE_SCOPED`)** | `/^theme/` (`theme`, `theme-scheme`, `theme-last-dark`, `theme-last-light`)    | Active theme pref, scheme, toggle pairs                                                                           | Exported in **Profile** (`exportProfile()`), **not** in `DevHub.data`             |
| File-scoped                     | `custom-themes`, `custom-presets`                                              | User-imported Style Packs (metadata) & runtime View Presets                                                       | `custom-themes` included in manual `exportBackup()`; not synced via `DevHub.data` |
| File-scoped                     | `/^removed-builtin-/` (`removed-builtin-tools`, `removed-builtin-themes`)      | Permanently removed built-in IDs                                                                                  | Local setup + Profile export                                                      |
| File-scoped                     | `pins`, `hidden-tools`, `nav-collapsed`                                        | Pinned sidebar tools, hidden tools, folded groups                                                                 | Local setup + Profile export                                                      |
| File-scoped                     | `appearance`, `style-draft`, `home-layout`, `home-tools-filter`                | Skin, shell, surface, density, accent, Studio draft, Home grid slots                                              | Local setup + Profile export                                                      |
| File-scoped                     | `/^workbench-/` (`workbench-tabs`, `workbench-split`, `workbench-split-ratio`) | Open tabs, active split tool, split %                                                                             | Local setup only                                                                  |
| File-scoped                     | `capability-trust`, `safe-style-mode`                                          | SHA-256 trust grants, Safe Mode flag                                                                              | **Never synced or exported**                                                      |
| **Global**                      | `data` (and `data-unreadable-<ts>` recovery)                                   | `DevHub.data.doc` (`{ savedAt, items }`)                                                                          | Yes (`DevHub.data` + backups + sync adapters)                                     |
| Global                          | `setup-scoped`, `last`, `last-backup`, `storage-dismissed`, `backup-snooze`    | Migration flag, last route, backup reminder state                                                                 | Local only                                                                        |
| Global                          | `network-offline`, `sync-adapter`, `sync-gist-cfg`, `sync-rest-cfg`            | Offline toggle, active sync adapter, sync settings (the token and auth header themselves are in the secret vault) | **Never exported or synced**                                                      |
| Global                          | `tool-net-log`, `tool-net-relays`                                              | Last 200 tool requests (no headers, queries or bodies), relay addresses                                           | **Never exported or synced**                                                      |
| Global                          | Tool prefs (`tasks-ui`, `git`, `json-*`, `cron-*`, `pw-opts`, etc.)            | Per-tool UI toggles                                                                                               | Local only                                                                        |

> **Tool inputs** (secrets, passwords, HMAC keys, JWTs, pasted payloads) are ephemeral DOM state and are **never** persisted to `localStorage`, IndexedDB, or data files.

### 1.2 IndexedDB (`'devhub'` v1, store `'kv'`)

`storage.js` maintains one cached `IDBDatabase` connection (`idb`) with automatic retry on stale `InvalidStateError` / `TransactionInactiveError`, plus scoped key helpers (`idb.getScoped` / `setScoped` / `delScoped` migrate legacy keys transparently on first read):

| Key Pattern                     | Scoped? | Stored Payload                                                                                                                                                             |
| ------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataFile`                      | No      | `FileSystemFileHandle` for linked local `devhub-data.json`                                                                                                                 |
| `dataBase`                      | No      | Deep copy of last synced `{ savedAt, items }` for local-file 3-way merge (`deleted on unlink()`)                                                                           |
| `remoteBase:<adapterId>`        | No      | Deep copy of last synced `{ savedAt, items }` for remote adapter 3-way merge                                                                                               |
| `vault/main`                    | No      | Secret vault (`vault.js`): labels, kinds, hosts and AES-GCM ciphertext; the non-exportable device key, or the PBKDF2 salt in passphrase mode. **Never exported or synced** |
| `[@<scope>:]pack/<id>/fonts`    | Yes     | Embedded WOFF2 font entries (`pack-engine.js`, legacy `pack-fonts:<id>`)                                                                                                   |
| `[@<scope>:]pack/<id>/assets`   | Yes     | Embedded data-URI image map (`pack-engine.js`, legacy `pack-assets:<id>`)                                                                                                  |
| `[@<scope>:]tool/<id>/keep`     | Yes     | Persisted `Blob` image kept by a Live Script tool (`custom-tools.js`, legacy `tool-keep:<id>`)                                                                             |
| `[@<scope>:]tool/<id>/latest`   | Yes     | Latest storable script-tool run result or error for Home slots (`tool-runs.js`)                                                                                            |
| `[@<scope>:]tool/<id>/settings` | Yes     | `{ input, params }` from the last run, reused by scheduled runs (`tool-runs.js`)                                                                                           |

### 1.3 Wire Format (`format: 2`)

Data backups (`exportBackup()`), linked local `devhub-data.json` writes, and remote sync payloads share wire format v2:

```json
{
  "app": "devhub",
  "format": 2,
  "appVersion": "2.0.1",
  "savedAt": 1765660000000,
  "exportedAt": "2026-12-13T21:06:40.000Z",
  "data": {
    "tasks": { "prefix": "T", "seq": 12, "tasks": [] },
    "snippets": { "items": [] },
    "custom-tools": { "items": [] }
  }
}
```

Manual `exportBackup()` also attaches `packs: [...]` (stripped of binary assets/fonts unless hydrated; imported packs with `customCss` always require fresh capability consent via `{ trustCustomCss: false }`).

---

## 2. Three-Way Merge (`mergeDocs`)

Source file: [`src/core/merge.js`](../src/core/merge.js). Runs automatically when both local state and the linked file / remote sync have changed since `base` (`dataBase` or `remoteBase:<id>`).

```mermaid
flowchart TD
  K["For each key in ours.items union theirs.items"] --> S1{"same(o, t) or same(t, b)?"}
  S1 -- Yes --> KO["Keep ours (o)"]
  S1 -- No --> S2{"same(o, b)?"}
  S2 -- Yes --> KT["Keep theirs (t)"]
  S2 -- No --> S3{"One side undefined?"}
  S3 -- Yes --> KD["Keep defined side (edit beats delete)"]
  S3 -- No --> S4{"Both modified — key type?"}
  S4 -- "'tasks'" --> MT["mergeTasks: union log & resources, max(time), newer ticket scalars, renumber clashing new IDs"]
  S4 -- "{ items: [{ id }] } or [{ id }]" --> MI["mergeItems: per-id merge (deleted vs untouched -> drop; both edited -> higher updated wins)"]
  S4 -- "Other scalar / array" --> LW["Keep newer doc savedAt"]
```

### Merge Guarantees

- **`tasks` (`mergeTasks`):** Renumbers clashing new tickets created independently with the same ID (`ours` receives `${prefix}-${++seq}` and adds a user-visible note in the toast), unions `log` entries chronologically and `resources`, takes `Math.max(o.time, t.time)`, and advances `seq` past all ticket numbers (safely escaping regex metacharacters in `prefix`).
- **Any `{ items: [{ id, updated }] }` or `[{ id, updated }]` collection** (used by `snippets`, `custom-tools`, and available to any built-in/custom tool): Reconciled automatically item by item. Arrays without `.id` objects (e.g. plain string arrays) bypass `mergeItems` and use doc-level recency instead of being discarded.
- **Same-origin browser tabs:** `storage.js` listens to `window.addEventListener('storage', ...)` for `devhub:data` updates so multiple open tabs stay synchronized immediately.

---

## 3. Connection Policy, CSP & Runtime Offline Guard

Source files: [`scripts/config.mjs`](../scripts/config.mjs), [`src/core/connection.js`](../src/core/connection.js).

Every build embeds a strict Content-Security-Policy `<meta>` tag:

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src <CONNECT_SRC>; form-action 'none'; base-uri 'none'
```

| Build Mode (`connection.mode`)       | CSP `connect-src`                                                         | Default Runtime State  | Behavior                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `offline` (`minimal`, `web`, `node`) | `'none'`                                                                  | Locked Offline         | Browser blocks all outbound network requests at the engine level; network sync adapters are omitted from the bundle. |
| `allowlist` (`connected-gist`)       | Declared origins + adapter `defaultHosts` (e.g. `https://api.github.com`) | **Offline by default** | User can click `#conn-badge` to go **Online**; only allowlisted origins pass `isHostAllowed()` and CSP.              |
| `online` (`full` default)            | `https: http://localhost:* http://127.0.0.1:*`                            | **Offline by default** | User starts Offline (`network-offline = true`). Switching **Online** permits HTTPS or localhost/127.0.0.1 sync.      |

> **Per-build & per-tool restrictions:** Online and allowlist builds can disable tool network access via `toolNetwork: false` (`--tool-network off`) while keeping sync working. Built-in tools that handle sensitive values (`encode`, `hash`, `mock`, `password`, `secrets`) declare `permissions: { network: 'never' }` and are hard-blocked even when Online. See [Network Access & Secrets](network-and-secrets.md).

### Runtime Network Guard (`applyNetworkGuard`)

Whenever `connection.isOffline()` is `true` (default on boot for all presets):

- **`window.fetch`** & **`XMLHttpRequest.prototype.open`:** Reject/throw for every URL except `blob:` and `data:` (supporting strings, `Request`, and `URL` instances—required for Vite workers, canvas images, and sandboxed script tools).
- **`navigator.sendBeacon`:** Replaced with a stub returning `false`.
- **`window.WebSocket`** & **`window.EventSource`:** Replaced with throwing constructors.

Toggling Online restores the saved native constructors; toggling Offline cancels any pending remote push timer and re-installs the guards. Every Offline → Online UI entry point (`#conn-badge`, Customize `#cu-net-toggle`, Command Palette `"Switch to Online mode"`, and activating a remote sync adapter) routes through `Hub.confirmGoOnline()` / `Hub.toggleOnlineWithConfirm()` so outbound network access is never enabled silently; switching Online → Offline remains instant. Manual backup imports (`importBackup()`) likewise preview item counts inside `confirmDialog` and offer an `Undo` toast instead of using native `window.confirm()`.

---

## 4. Sync Adapter Architecture (`src/connections/*`)

Source files: [`src/connections/credential.js`](../src/connections/credential.js), [`src/connections/local-file.js`](../src/connections/local-file.js), [`src/connections/github-gist.js`](../src/connections/github-gist.js), [`src/connections/rest.js`](../src/connections/rest.js), [`src/core/connection.js`](../src/core/connection.js).

### Built-in Adapters

1. **`file` (`localFileAdapter`):** Offline local disk mirror via Chromium's File System Access API (`showSaveFilePicker` / `showOpenFilePicker`), writing 350 ms after edits and flushing/pulling on tab visibility change.
2. **`gist` (`githubGistAdapter`):** Syncs `devhub-data.json` to a secret GitHub Gist (`public: false`) via `https://api.github.com` using a Personal Access Token (`gist` scope) kept encrypted in the secret vault as `devhub-gist-token` (bound to `https://api.github.com`); `sync-gist-cfg` only records the Gist ID, file name and that a token is saved.
3. **`rest` (`restAdapter`):** Syncs to any custom WebDAV file URL, S3 presigned URL, or REST endpoint (`GET` pull where 404 = empty remote; `PUT` or `POST` JSON push), with an optional `Authorization` header kept encrypted in the secret vault as `devhub-sync-auth` (bound to the endpoint origin when it is https).

### Custom Sync Adapter Contract

To add a build-time adapter in `src/connections/<id>.js` and register it under `ADAPTERS` in `src/kits/catalog.js`:

```js
export const myAdapter = {
  id: 'my-sync',
  name: 'My Sync Backend',
  shortName: 'MySync', // shown in #conn-badge when Online
  desc: 'Short description shown in Customize -> Data & Sync.',
  kind: 'remote', // 'local' | 'remote'
  requiresNetwork: true, // omitted automatically from connection.mode: 'offline' builds
  defaultHosts: ['https://sync.example.com'],

  status() {
    /* 'connected' | 'unconfigured' | 'needs-permission' | 'error' | 'unsupported' */
  },
  statusLabel() {
    /* Human-readable status summary */
  },
  disconnect() {
    /* Clear store config & call connection.notify() */
  },
  configure(el, { onDone }) {
    /* Render inline settings form inside Data & Sync */
  },

  // Option A (remote): let connection.syncNow() orchestrate 3-way merge via remoteBase:<id>
  async pull() {
    /* return raw JSON string or null */
  },
  async push(serializedJson) {
    /* upload payload; clear any stored lastError on success */
  },

  // Option B (local): override full sync cycle directly
  // async sync(announce) { ... }
};
```

> **Invariants:** Check `connection.isHostAllowed(url)` before every `fetch`, never store secrets in `DevHub.data`, and note that transient `'error'` statuses allow subsequent manual/visibility retries to recover cleanly once the network returns.

---

## 5. Unified Capability Trust & Sandbox Security

Source files: [`src/core/capabilities.js`](../src/core/capabilities.js), [`src/core/sandbox.js`](../src/core/sandbox.js), [`src/core/tool-worker.js`](../src/core/tool-worker.js).

```mermaid
flowchart TD
  IMP["Import Pack / Import Script Tool / Sync Merge"] --> INSP["inspectCapabilities(kind, item)"]
  INSP --> CHK{"Any elevated capability?\n(customCss or script code)"}
  CHK -- No --> RUN["Run immediately (standard capabilities only)"]
  CHK -- Yes --> SHA["Compute sha256Hex(codeOrCss)"]
  SHA --> TR{"trustStore.isTrusted(kind, item)\nmatches stored digest?"}
  TR -- Yes --> RUN
  TR -- No --> GATE["openCapabilityReview() modal (.dh-safe-overlay)"]
  GATE -- "Trust" --> GRANT["Pin digest in devhub:[@scope:]capability-trust"] --> RUN
  GATE -- "Safe Alternative" --> SAFE["Strip customCss / Keep script blocked"]
```

### 5.1 What Is Protected and How

- **Digest Pinning (`trustStore`):** Grants are stored locally per file scope in `capability-trust` (`{ kind, id, digest, capabilities, hosts, userHosts, secrets, schedule, grantedAt }`) and are **never** exported or synced. Modifying a pack's `customCss` (whether top-level or inside `schemes.dark` / `schemes.light`) or a custom tool's `code` or `permissions` (`hosts`, `secrets`, `schedule`) invalidates the SHA-256 digest and re-prompts for consent.
- **Unspoofable Consent Overlay (`.dh-safe-overlay`):** Scoped pack CSS runs under `@scope (#app, .overlay:not(.dh-safe-overlay))`, preventing malicious pack CSS from styling, hiding, or spoofing the capability consent dialog.
- **Ephemeral Script Sandbox (`createSandbox` + `tool-worker.js`):**
  - Scripts run inside an isolated `blob:` Web Worker under `'use strict'`. `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem` and `webkitResolveLocalFileSystemURL` are replaced with throwing stubs (`writable: false, configurable: false`) on the global **and on every prototype that defines them**, so `WorkerGlobalScope.prototype.fetch` or a nested worker can't bring the network back.
  - Zero access to `window`, `document`, `DevHub.store`, `DevHub.data`, IndexedDB (which holds the secret vault) or the Cache API. Network requests and secret operations go through DevHub (`helpers.net`, `helpers.secrets`), which checks the tool's grants: see [Network Access & Secrets](network-and-secrets.md).
  - `npm run smoke` imports a probe tool that tries each of these and fails if any works.
  - Enforces hard timeouts (**2,000 ms** for sync transforms and live `setup()`; **1,000 ms** per live animation frame), terminating hung or infinite-looping workers.
- **Regex Anti-ReDoS Isolation (`src/tools/regex/index.js`):** Built-in Regex tester runs matches through the same `createSandbox` worker pattern (requiring `worker-src blob:`), terminating catastrophic backtracking cleanly instead of freezing the UI tab.
- **Safe Style Recovery Mode:** Pressing `Ctrl/Cmd+Shift+Alt+R` (or opening `?safe-style=1`) activates `data-safe-style="true"`, disabling bundled fonts, v3 pack rules, effects, `customCss`, kit accent overrides, and Liquid Glass displacement lenses until cleared.
