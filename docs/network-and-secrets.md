# Network Access and Secrets for Tools

DevHub starts Offline by default. This guide explains how a tool accesses the network and how DevHub stores and uses secrets (API keys, tokens, signing keys, and 2FA seeds). The first half is for users. The second half is for tool authors and security reviewers.

---

## For users

### The short version

- **No outbound traffic occurs in Offline mode.** The badge at the bottom of the sidebar is the master switch. DevHub always starts Offline. Offline presets (`minimal`, `web`, and `node`) cannot switch to Online mode.
- **A tool reaches only approved hosts.** When you import a script tool that requests network access, the import review dialog lists its code, hosts, secrets, and schedules. Choose **Import (ask before running)** to select individual hosts, secrets, and schedules when you open the tool for the first time. Tools that accept an address from you (such as the HTTP builder or JWT **Fetch keys from issuer**) prompt once per host.
- **Tools never read secret values.** A tool requests DevHub to use a secret (for example, send a key to `api.example.com` or generate a 2FA code). DevHub returns only the result.
- **Grants remain in this browser.** Trust grants, secrets, and the request log never sync, export, or leave the device.
- **You can inspect and revoke access.** **Customize → Permissions** lists every grant with one-click removal. **Customize → Network** shows the last 200 requests. **Customize → Secrets** lists your secrets and where DevHub may send them.

![Import review dialog for a script tool with requested hosts, secrets, and code](images/tool-permissions/1-import-review.png)

_The import review dialog lists the requested hosts, secrets, and code of a script tool before you trust it._

![Customize Permissions panel with granted hosts, secrets, and offline-only tools](images/tool-permissions/3-permissions.png)

_Customize → Permissions lists active grants with one-click removal and offline-only built-in tools._

![Password generator header with the Offline only badge](images/tool-permissions/4-offline-badge.png)

_Built-in tools that handle sensitive data show an Offline only badge. DevHub blocks their network requests even in Online mode._

### Saving a secret

1. Open **Customize → Secrets**.
2. Click **Add secret**.
3. Enter a name (for example, `github-token`). Select a kind. Enter the secret value.
4. Optional: enter allowed hosts under **Sent only to**. DevHub sends the secret only to those hosts.

When a tool declares a secret that you did not save, it shows a **Set up** button. Click that button. DevHub opens the form with the secret name in the field.

DevHub encrypts secrets with AES-GCM inside this browser's IndexedDB. By default, DevHub uses a non-exportable device key in the same browser. You do not need to unlock it. To add a passphrase lock, enable a **passphrase**. Secrets then remain locked until you unlock them. DevHub locks them again after an idle timeout.

### If you forget the passphrase

When you set a passphrase, DevHub shows a **recovery key** one time. Keep it in a password manager, or print it. DevHub does not store it.

![Dialog that shows a new recovery key with Copy and Download buttons](images/tool-secrets/recovery-key.png)

_DevHub shows the recovery key one time._

- **You have the recovery key:** select **Forgot passphrase?**, enter the key, and set a new passphrase. Your secrets stay. The same recovery key continues to work.
- **You do not have the recovery key:** select **Forgot passphrase?** and reset the vault. This deletes all saved secrets. Tickets, notes, and snippets stay.
- **You set the passphrase in an earlier version:** you have no recovery key yet. Open **Customize → Secrets** and select **Create recovery key…**.
- **You lost the recovery key:** select **New recovery key…**. The old key stops working.

If you change the passphrase in an earlier version of DevHub, the recovery key stops working. Create a new one.

Keep the recovery key as safe as the passphrase. A person with the key and access to this browser can open your secrets.

### HTML files on your disk

If you open `DevHub.html` from your disk, the browser can give other local HTML files access to the same storage. In device mode, such a file can use your saved secrets, including a sync token. A passphrase prevents this while the vault is locked. It does not protect tickets or notes.

Sync setup shows this warning until you set a passphrase.

![GitHub Gist sync setup with a warning and an Add a passphrase button](images/tool-secrets/sync-warning.png)

| Value                              | Where it lives                                                  | Synced or exported? |
| ---------------------------------- | --------------------------------------------------------------- | ------------------- |
| Secret values                      | IndexedDB, encrypted (AES-GCM)                                  | Never               |
| Secret names, labels, and hosts    | IndexedDB, beside the ciphertext                                | Never               |
| Grants (hosts, secrets, schedules) | `localStorage` `capability-trust` (per-file on `file://`)       | Never               |
| Request log (last 200)             | `localStorage` `tool-net-log` (no headers, queries, or bodies)  | Never               |
| HTTP builder environments          | `localStorage` `curl-envs` (plain text. Store keys in Secrets.) | Never               |

![Customize Secrets panel with saved secrets and the Add a passphrase button](images/tool-secrets/secrets.png)

_Customize → Secrets lists saved labels, kinds, and encryption status. It does not show secret values._

![Save secret form with label, name, kind, value, and Sent only to fields](images/tool-secrets/setup.png)

_The secret form lets you limit a secret to specific hosts with the Sent only to field._

![Hash and HMAC tool with digests from a saved signing key](images/tool-secrets/hash.png)

_Hash & HMAC signs input with a saved signing key. It does not show the key value._

### Tools that run by themselves

A script tool can request a schedule from every minute to once a day to refresh a Home slot. The review screen lists the schedule with its own checkbox. You can enable or disable it later in **Customize → Permissions**.

A scheduled run executes only when DevHub is open and its tab is visible. If the tool uses the network, DevHub must also be Online. Scheduled runs never show approval dialogs. If a run needs approval, the Home slot shows the reason and waits.

![Customize Permissions panel with an active 5-minute schedule grant](images/tool-schedule/permissions.png)

_Customize → Permissions lets you revoke an active schedule grant. The tool remains installed._

### If you don't want any of this

- Remain Offline. None of these network features run in Offline mode.
- Build an offline preset (`npm run devhub -- build --preset minimal`, `web`, or `node`). Its Content-Security-Policy sets `connect-src 'none'`, so the browser blocks all outbound requests.
- Disable tool networking in an online build. Set `toolNetwork: false` in `devhub.config.json`. You can also pass `--tool-network off` on the CLI. Sync continues to work, and tools cannot send requests.

---

## For tool authors and reviewers

### How a request travels

```mermaid
flowchart LR
  W["Script tool (Web Worker)"] -- "helpers.net.request()" --> B["DevHub network broker (page)"]
  B --> C1{"DevHub Online?"}
  C1 -- no --> X["Refused"]
  C1 -- yes --> C2{"Host granted?\n(or approved once)"}
  C2 -- no --> X
  C2 -- yes --> C3{"Every {{secret:id}}\ndeclared, granted and\nbound to this host?"}
  C3 -- no --> X
  C3 -- yes --> C4{"Within limits?\n4 at once, 60/min, 10 MB"}
  C4 -- no --> X
  C4 -- yes --> F["fetch(credentials: 'omit')"] --> R["Response back to the worker\n(secret values never included)"]
```

1. The tool declares its needs in `permissions` (see [Building Tools 1.6](building-tools.md#16-permissions-network-hosts-secrets-and-offline-only)). Available fields include `network.hosts`, `network.userHosts`, `network.stream`, `secrets`, `schedule`, and `network: "never"`.
2. The user approves all or part of those permissions on the review screen. DevHub pins the grant to a SHA-256 digest of the tool code plus its permissions. If you change the code or the permissions, DevHub invalidates the grant and prompts again.
3. At runtime, the worker sends each request to the broker on the main page. The broker checks the Online switch and build policy, then the host grant. Next, it checks each `{{secret:id}}` against the tool's declarations, grants, and the secret's **Sent only to** list. Last, it checks rate and size limits.
4. After every check passes, the broker inserts secret values and calls `fetch` with `credentials: 'omit'`.
5. A request that carries a secret never follows a redirect. Any other redirect must remain on a host that the tool may reach.

Secret operations that do not need the network (`helpers.secrets.totp`, `sign`, and `signJwt`) also run on the main page and return only the result.

![Review Sandboxed Scripts dialog for npm Latest with a request for registry.npmjs.org](images/tool-network/review.png)

_The review dialog for npm Latest requests access to `https://registry.npmjs.org`._

![JWT tool with a valid RS256 signature from issuer keys](images/tool-network/jwt-verified.png)

_JWT checks an RS256 signature after it fetches keys from an approved issuer host._

![Customize Network panel with recent tool requests and the Relays section](images/tool-network/network.png)

_Customize → Network logs method, host, path, status, size, and duration without headers, query strings, or bodies._

### What the sandbox removes

Script tools run inside a `blob:` Web Worker. Before user code executes, DevHub replaces these APIs on the worker global object and on every prototype that defines them:

`fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem`, `webkitResolveLocalFileSystemURL`.

If DevHub replaces them on prototypes, scripts cannot recover them with calls such as `WorkerGlobalScope.prototype.fetch.call(self, ...)`.

- DevHub removes `Worker` because a nested worker starts with a fresh global object that includes `fetch`.
- DevHub removes `indexedDB` because it stores the secret vault and device key.
- The page CSP (`script-src` allows no remote hosts) blocks dynamic `import()` of a URL.

The smoke test (`npm run smoke`, section 12) imports a probe tool that tries each blocked API, an ungranted host, and an undeclared secret. The test fails if any blocked call succeeds or if any ungranted request reaches the network.

### Limits

| Limit                         | Value                                      |
| ----------------------------- | ------------------------------------------ |
| Requests at once, per tool    | 4                                          |
| Requests per minute, per tool | 60                                         |
| Timeout                       | 60 s by default, up to 120 s               |
| Request or response size      | 10 MB                                      |
| Request headers               | 50                                         |
| Secret value size             | 64 KB                                      |
| Streamed response             | 10 MB and 10 minutes total                 |
| Schedule                      | Every 1 minute to once a day               |
| Script time                   | 2 s, paused while a DevHub call is pending |

### What DevHub can't protect against

- **An allowed host receives what you send.** If you let a tool send an API key to a server, that server receives the key. Use **Sent only to** to limit each secret to its own service.
- **A server can echo a secret back.** The broker inserts secrets into requests and returns the response to the tool. If an allowed host echoes requests, the tool could read the secret in the response. Approve only hosts that you trust.
- **Browser profile access exposes device-mode secrets.** Anyone who accesses your browser profile can decrypt secrets in device mode. Enable a passphrase if you need stronger local protection.
- **Relays read all forwarded traffic.** If you configure a relay under **Customize → Network**, the relay receives every request for its host, including secrets.

If you find a way to bypass these controls, report it privately with [SECURITY.md](../SECURITY.md).
