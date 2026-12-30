# Storage, Sync & Security

DevHub separates workspace data from browser-only setup preferences. Secrets remain encrypted in the IndexedDB vault of this browser. DevHub never syncs or exports secrets. DevHub reads the other copy before each write, and three-way merges combine concurrent edits. Both the browser CSP and the JavaScript runtime restrict network access.

---

## Projects

Source files: [`src/core/project-scope.js`](../src/core/project-scope.js), [`src/core/projects.js`](../src/core/projects.js).

A project is a separate workspace. The first project has the ID `main` and uses the key names in the tables below. Thus its data does not move, and older versions of DevHub can read it. Each other project adds `:<id>` to the names of its own keys.

| Belongs to one project                                                                                      | Shared by all projects                                              |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `data` (tickets, notes, snippets), `curl-envs`, text drafts, task filters, standup options, backup reminder | Custom tools (kept in the `main` data document)                     |
| `dataFile`, `dataBase`, `remoteBase:<adapter>`, `sync-adapter`, `sync-gist-cfg`, `sync-rest-cfg`            | Secrets vault, Online switch, tool permissions, relays, network log |
| Saved results, settings and images of custom tools (`tool/<id>:<project>/...`)                              | Themes, style packs, layout, pins and other tool options            |

- To make a new stored value belong to a project, add its key to `PROJECT_KEYS`. To share a new data key, add it to `SHARED_DATA` in `storage.js`.
- A page shows one project for its whole life. A switch writes pending changes and reloads. Each tab remembers its project.
- A data file or remote copy holds `project: { id, name }`. DevHub does not combine two different projects without a confirmation, and never combines a copy that another project in this browser uses.
- When you delete a project, DevHub removes its data from this browser. It does not delete a data file or a remote copy.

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
    FH["Unscoped: dataFile, dataBase, remoteBase:<adapter>, vault/main"]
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

When you open DevHub over `file://`, browsers share one `localStorage` origin across every `.html` file on disk. To keep separate DevHub builds independent (for example, `DevHub-Work.html` and `DevHub-Minimal.html`), `storage.js` computes a base-36 FNV-1a hash (`fileScopeId()`) of `decodeURIComponent(location.pathname)`. `storage.js` adds the prefix `devhub:@<scope>:` to setup keys. On `http://` and `https://`, `<scope>` is `''`, and keys remain `devhub:<key>`.

A one-time migration sets `devhub:setup-scoped = '1'`. It moves older setup keys into the namespace of the first file that you open.

| Scope                           | Keys / Patterns                                                                | Contents                                                                                 | Synced / Exported in Backups?                                            |
| ------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **File-scoped (`FILE_SCOPED`)** | `/^theme/` (`theme`, `theme-scheme`, `theme-last-dark`, `theme-last-light`)    | Active theme preference, scheme, and toggle pairs                                        | Exported in **Profile** (`exportProfile()`), not in `DevHub.data`        |
| File-scoped                     | `custom-themes`, `custom-presets`                                              | Imported Style Pack metadata and runtime View Presets                                    | `custom-themes` in manual `exportBackup()`, not synced via `DevHub.data` |
| File-scoped                     | `/^removed-builtin-/` (`removed-builtin-tools`, `removed-builtin-themes`)      | IDs of built-in items that you removed                                                   | Local setup and Profile export                                           |
| File-scoped                     | `pins`, `hidden-tools`, `nav-collapsed`                                        | Pinned sidebar tools, hidden tools, and folded groups                                    | Local setup and Profile export                                           |
| File-scoped                     | `appearance`, `style-draft`, `home-layout`, `home-tools-filter`                | Skin, shell, surface, density, accent, Studio draft, and Home slots                      | Local setup and Profile export                                           |
| File-scoped                     | `/^workbench-/` (`workbench-tabs`, `workbench-split`, `workbench-split-ratio`) | Open tabs, active split tool, and split ratio                                            | Local setup only                                                         |
| File-scoped                     | `capability-trust`, `safe-style-mode`                                          | SHA-256 trust grants and Safe Mode flag                                                  | **Never synced or exported**                                             |
| **Global**                      | `data` (and `data-unreadable-<ts>` recovery)                                   | `DevHub.data.doc` (`{ savedAt, items }`)                                                 | Yes (`DevHub.data`, backups, and sync adapters)                          |
| Global                          | `setup-scoped`, `last`, `last-backup`, `storage-dismissed`, `backup-snooze`    | Migration flag, last route, and backup reminder state                                    | Local only                                                               |
| Global                          | `network-offline`, `sync-adapter`, `sync-gist-cfg`, `sync-rest-cfg`            | Offline toggle, active sync adapter, and sync metadata (tokens live in the secret vault) | **Never exported or synced**                                             |
| Global                          | `tool-net-log`, `tool-net-relays`                                              | Last 200 tool requests (no headers, queries, or bodies) and relay addresses              | **Never exported or synced**                                             |
| Global                          | Tool preferences (`tasks-ui`, `git`, `json-*`, `cron-*`, `pw-opts`, etc.)      | UI toggles for each tool                                                                 | Local only                                                               |

> **Tool inputs** (secrets, passwords, HMAC keys, JWTs, and pasted payloads) remain in memory as DOM state. DevHub never writes them to `localStorage`, IndexedDB, or data files.

### 1.2 IndexedDB (`'devhub'` v1, store `'kv'`)

`storage.js` keeps one cached `IDBDatabase` connection (`idb`). It retries automatically after `InvalidStateError` or `TransactionInactiveError` failures. The helpers `idb.getScoped`, `idb.setScoped`, and `idb.delScoped` migrate legacy keys on the first read.

| Key Pattern                     | Scoped? | Stored Payload                                                                                                                                                 |
| ------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataFile`                      | No      | `FileSystemFileHandle` for the linked local `devhub-data.json`                                                                                                 |
| `dataBase`                      | No      | Copy of the last synced `{ savedAt, items }` for local 3-way merges (`unlink()` removes this key)                                                              |
| `remoteBase:<adapterId>`        | No      | Copy of the last synced `{ savedAt, items }` for remote 3-way merges                                                                                           |
| `vault/main`                    | No      | Secret vault (`vault.js`): labels, kinds, hosts, AES-GCM ciphertext, and either the non-exportable device key or the PBKDF2 salt. **Never exported or synced** |
| `[@<scope>:]pack/<id>/fonts`    | Yes     | Embedded WOFF2 font entries (`pack-engine.js`, legacy `pack-fonts:<id>`)                                                                                       |
| `[@<scope>:]pack/<id>/assets`   | Yes     | Embedded data-URI image map (`pack-engine.js`, legacy `pack-assets:<id>`)                                                                                      |
| `[@<scope>:]tool/<id>/keep`     | Yes     | `Blob` image that a Live Script tool saves (`custom-tool-live.js`, legacy `tool-keep:<id>`)                                                                    |
| `[@<scope>:]tool/<id>/latest`   | Yes     | Latest script-tool run result or error for Home slots (`tool-runs.js`)                                                                                         |
| `[@<scope>:]tool/<id>/settings` | Yes     | `{ input, params }` from the last run, which scheduled runs reuse (`tool-runs.js`)                                                                             |

### 1.3 Wire Format (`format: 2`)

Data backups (`exportBackup()`), writes to a linked `devhub-data.json` file, and remote sync payloads use wire format v2:

```json
{
  "app": "devhub",
  "format": 2,
  "appVersion": "1.1.0",
  "savedAt": 1765660000000,
  "exportedAt": "2026-12-13T21:06:40.000Z",
  "data": {
    "tasks": { "prefix": "T", "seq": 12, "columns": [], "tasks": [] },
    "snippets": { "items": [] },
    "custom-tools": { "items": [] }
  }
}
```

Manual `exportBackup()` also attaches `packs: [...]`. Imported packs with `customCss` always require new capability consent with `{ trustCustomCss: false }`.

---

## 2. Sync and Three-Way Merge

Source files: [`src/core/sync.js`](../src/core/sync.js), [`src/core/merge.js`](../src/core/merge.js).

The linked file, Gist and REST sync all use `reconcile()`. It obeys these rules:

1. It reads the other copy before it writes to it. A remote copy is also read when DevHub opens.
2. It never overwrites a copy that it cannot read.
3. It compares contents, not `savedAt`. Thus a hand edit of the file stays.
4. Without a base, it combines both copies. A base that was taken from a different Gist or address does not count. If browser data is lost, DevHub removes the bases.
5. One sync runs at a time, across all tabs (Web Locks).

A REST server or a Gist has no lock. If two computers write in the same second, the second write can remove the first change from the server. The first computer still holds it, and sends it again at its next sync.

DevHub runs `mergeDocs` when both local state and the other copy changed since `base` (`dataBase` or `remoteBase:<id>`), or when there is no base.

```mermaid
flowchart TD
  K["For each key in ours.items union theirs.items"] --> S1{"same(o, t) or same(t, b)?"}
  S1 -- Yes --> KO["Keep ours (o)"]
  S1 -- No --> S2{"same(o, b)?"}
  S2 -- Yes --> KT["Keep theirs (t)"]
  S2 -- No --> S3{"One side undefined?"}
  S3 -- Yes --> KD["Keep defined side (edit beats delete)"]
  S3 -- No --> S4{"Both modified — key type?"}
  S4 -- "'tasks'" --> MT["mergeTasks: merge columns by ID, union log & resources, max(time), newer ticket scalars, renumber clashing new IDs"]
  S4 -- "{ items: [{ id }] } or [{ id }]" --> MI["mergeItems: per-id merge (deleted vs untouched -> drop, both edited -> higher updated wins)"]
  S4 -- "Other scalar / array" --> LW["Keep newer doc savedAt"]
```

### Merge Guarantees

- **`tasks` (`mergeTasks`):** If two copies create new tickets with the same ID, `mergeTasks` renumbers `ours` to `${prefix}-${++seq}` and adds a note to the toast. `mergeTasks` combines `log` entries in time order and combines `resources`. It selects `Math.max(o.time, t.time)` and advances `seq` past all ticket numbers. It escapes regex metacharacters in `prefix`. It merges custom `columns` by ID with `mergeItems`. When both copies edit the same column, it keeps the copy with the newer `savedAt` value.
- **Custom columns and older versions:** DevHub 1.1.0 and older know only the five default statuses. They change any other status to `todo`. Thus DevHub always saves a default status in `status`. If a ticket is in a different column, DevHub also saves `column: { id, status }`. The `id` is the real column. If `status` and `column.status` are different, an older version moved the ticket, and DevHub uses that move.
- **Both sides edited the same text:** A daily note keeps both texts. A snippet stays twice, and the older one has `(other copy)` in its title. A ticket keeps the newer description and saves the older one as a note.
- **ID-based collections:** `mergeItems` merges any `{ items: [{ id, updated }] }` or `[{ id, updated }]` collection item by item. Built-in tools such as `snippets` and `custom-tools` use this shape. Arrays without `.id` objects skip `mergeItems` and use document-level `savedAt` instead.
- **Same-origin browser tabs:** `storage.js` listens to `window.addEventListener('storage', ...)` for `devhub:data` updates. Open tabs in the same browser synchronize immediately.
- **Coalesced writes:** `data.set()` collects `localStorage` writes with a 250 ms delay (`PERSIST_DELAY_MS`). It writes all queued changes on `pagehide`, `beforeunload`, and `visibilitychange`.

---

## 3. Connection Policy, CSP & Runtime Offline Guard

Source files: [`scripts/config.mjs`](../scripts/config.mjs), [`src/core/connection.js`](../src/core/connection.js).

Every build embeds a strict Content-Security-Policy `<meta>` tag:

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src <CONNECT_SRC>; form-action 'none'; base-uri 'none'
```

| Build Mode (`connection.mode`)       | CSP `connect-src`                                                         | Default Runtime State  | Behavior                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `offline` (`minimal`, `web`, `node`) | `'none'`                                                                  | Locked Offline         | The browser blocks all outbound network requests. The build omits network sync adapters.                                      |
| `allowlist` (`connected-gist`)       | Declared origins + adapter `defaultHosts` (e.g. `https://api.github.com`) | **Offline by default** | The user can click `#conn-badge` to switch to **Online** mode. Only allowlisted origins pass `isHostAllowed()` and CSP.       |
| `online` (`full` default)            | `https: http://localhost:* http://127.0.0.1:*`                            | **Offline by default** | DevHub starts Offline (`network-offline = true`). In **Online** mode, DevHub permits HTTPS, `localhost`, or `127.0.0.1` sync. |

> **Build and tool restrictions:** Online and allowlist builds can disable tool network access with `toolNetwork: false` (`--tool-network off`) while sync remains active. Built-in tools that process sensitive values (`encode`, `hash`, `mock`, `password`, `secrets`) declare `permissions: { network: 'never' }`. DevHub blocks their network requests even in Online mode. See [Network Access & Secrets](network-and-secrets.md).

### Runtime Network Guard (`applyNetworkGuard`)

When `connection.isOffline()` is `true` (the default at boot for every preset), DevHub installs these runtime guards:

- **`window.fetch` and `XMLHttpRequest.prototype.open`:** These methods reject or throw for every URL except `blob:` and `data:`. The guard accepts strings, `Request`, and `URL` instances so workers, canvas images, and sandboxed script tools continue to work.
- **`navigator.sendBeacon`:** DevHub replaces this method with a stub that returns `false`.
- **`window.WebSocket` and `window.EventSource`:** DevHub replaces these constructors with constructors that throw errors.

When you switch to Online mode, DevHub restores the saved native APIs. When you switch to Offline mode, DevHub cancels any queued remote push timer and installs the guards again.

Every transition from Offline mode to Online mode routes through `Hub.confirmGoOnline()` or `Hub.toggleOnlineWithConfirm()`. These paths include `#conn-badge`, Customize `#cu-net-toggle`, the Command Palette, and remote sync activation. Every transition from Online mode to Offline mode is instant.

Manual backup imports (`importBackup()`) show item counts in `confirmDialog`. They show an `Undo` toast instead of `window.confirm()`.

---

## 4. Sync Adapter Architecture (`src/connections/*`)

Source files: [`src/connections/credential.js`](../src/connections/credential.js), [`src/connections/local-file.js`](../src/connections/local-file.js), [`src/connections/github-gist.js`](../src/connections/github-gist.js), [`src/connections/rest.js`](../src/connections/rest.js), [`src/core/connection.js`](../src/core/connection.js).

### Built-in Adapters

1. **`file` (`localFileAdapter`):** This adapter copies data to a local file through the Chromium File System Access API (`showSaveFilePicker` and `showOpenFilePicker`). It writes 350 ms after each edit. It writes or reads the file when tab visibility changes.
2. **`gist` (`githubGistAdapter`):** This adapter syncs `devhub-data.json` to a secret GitHub Gist (`public: false`) through `https://api.github.com`. It stores the Personal Access Token (`gist` scope) as encrypted data in the secret vault as `devhub-gist-token`. DevHub binds the token to `https://api.github.com`. `sync-gist-cfg` records only the Gist ID, file name, and token presence.
3. **`rest` (`restAdapter`):** This adapter syncs to a WebDAV file URL, an S3 presigned URL, or a REST endpoint. `GET` treats HTTP 404 as an empty remote. `PUT` or `POST` pushes JSON. An optional `Authorization` header remains encrypted in the secret vault as `devhub-sync-auth`. DevHub binds it to the endpoint origin when the URL uses `https:`.

### Custom Sync Adapter Contract

Create a build-time adapter in `src/connections/<id>.js`. Register it under `ADAPTERS` in `src/kits/catalog.js`:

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
  target() {
    /* optional: which place this is (address, file ID). A base from another place is not used. */
  },

  // Option B (local): override full sync cycle directly
  // async sync(announce, interactive) { ... }
};
```

> **Invariants:** Call `connection.isHostAllowed(url)` before every `fetch`. Never store secrets in `DevHub.data`. After a transient `'error'` status, later manual retries or visibility retries can recover when the network returns.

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

### 5.1 How DevHub Protects Data

- **Digest pinning (`trustStore`):** DevHub stores grants per file scope in `capability-trust` (`{ kind, id, digest, capabilities, hosts, userHosts, secrets, schedule, grantedAt }`). It never exports or syncs grants. If you change a pack's `customCss` (top-level or under `schemes.dark` / `schemes.light`), DevHub invalidates the SHA-256 digest. If you change a custom tool's `code` or `permissions` (`hosts`, `secrets`, `schedule`), DevHub invalidates the digest and prompts for consent again.
- **Unspoofable consent overlay (`.dh-safe-overlay`):** Scoped pack CSS runs under `@scope (#app, .overlay:not(.dh-safe-overlay))`. Malicious pack CSS cannot style, hide, or spoof the consent dialog.
- **Ephemeral script sandbox (`createSandbox` + `tool-worker.js`):**
  - Scripts run inside an isolated `blob:` Web Worker under `'use strict'`.
  - DevHub replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem`, and `webkitResolveLocalFileSystemURL` with stubs that throw errors (`writable: false, configurable: false`). It replaces them on both the global object and every prototype that defines them.
  - Scripts cannot access `window`, `document`, `DevHub.store`, `DevHub.data`, IndexedDB, or the Cache API. Network requests and secret calls go through DevHub (`helpers.net` and `helpers.secrets`). DevHub checks tool grants for each call. See [Network Access & Secrets](network-and-secrets.md).
  - `npm run smoke` imports a probe tool that tests each blocked API and fails if any API works.
  - DevHub enforces hard timeouts of **2,000 ms** for sync transforms and live `setup()`, and **1,000 ms** per live animation frame. It stops workers that do not respond.
- **Regex anti-ReDoS isolation (`src/tools/regex/index.js`):** The built-in Regex tester runs matches in the same `createSandbox` worker pattern. This requires `worker-src blob:`. The worker stops catastrophic backtracking. The UI tab does not freeze.
- **Safe Style Recovery Mode:** Press `Ctrl/Cmd+Shift+Alt+R` to activate `data-safe-style="true"`. You can also open `?safe-style=1`. Safe Mode disables bundled fonts, v3 pack rules, effects, `customCss`, kit accent overrides, and Liquid Glass displacement lenses until you clear it.
