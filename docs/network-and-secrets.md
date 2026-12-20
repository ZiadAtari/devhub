# Network Access and Secrets for Tools

DevHub is offline by default. This guide explains how a tool is allowed to reach the internet, how saved secrets (API keys, tokens, signing keys, 2FA seeds) are kept and used, and what you can check or turn off at any time. The first half is for people using DevHub; the second half is for tool authors and security reviewers.

---

## For users

### The short version

- **Nothing goes out while DevHub is Offline.** The badge at the bottom of the sidebar is the master switch, and DevHub always starts Offline. Builds made with an offline preset (`minimal`, `web`, `node`) can't go online at all.
- **A tool only reaches the hosts you allowed.** When you import a tool that wants the network, the review screen lists every host it asks for, with a checkbox. Tools where you type the address (the HTTP request builder, or "Fetch keys from issuer" in JWT) ask **Let _tool_ connect to _host_?** once per host.
- **Tools never see your secrets.** A tool asks DevHub to use a secret ("send this key to api.example.com", "give me the current 2FA code") and gets the result, not the value.
- **Everything you allow stays in this browser.** Grants, secrets and the request log never sync, never go into backups or exports, and never leave the device.
- **You can always see and undo it.** **Customize → Permissions** lists every grant with one-click removal. **Customize → Network** shows the last 200 requests. **Customize → Secrets** lists your secrets and where each may be sent.

### Saving a secret

Open **Customize → Secrets** and choose **Add secret**. Give it a name (for example `github-token`), a kind, the value, and optionally **Sent only to**: the hosts this secret may ever be sent to. A tool that declares the secret asks for it on the review screen; a tool that wants one you haven't saved yet offers a **Set up** button that opens the form with the name filled in.

Secrets are encrypted with AES-GCM in this browser's IndexedDB. By default the key is a device key kept in the same browser, so there's nothing to unlock. If you want more, turn on a **passphrase**: secrets then stay locked until you unlock them, and lock again after an idle time.

| Value                              | Where it lives                                                   | Synced or exported? |
| ---------------------------------- | ---------------------------------------------------------------- | ------------------- |
| Secret values                      | IndexedDB, encrypted (AES-GCM)                                   | Never               |
| Secret names, labels, hosts        | IndexedDB, next to the values                                    | Never               |
| Grants (hosts, secrets, schedules) | `localStorage` `capability-trust` (per-file on `file://`)        | Never               |
| Request log (last 200)             | `localStorage` `tool-net-log`, no headers, queries or bodies     | Never               |
| HTTP builder environments          | `localStorage` `curl-envs` (plain text, so keep keys in Secrets) | Never               |

### Tools that run by themselves

A tool can ask to run on a schedule (from every minute to once a day) to keep a Home slot up to date. The review screen lists it with its own checkbox, and **Customize → Permissions** can turn it off or on again. A scheduled run only happens while DevHub is open, its tab is visible and, if it uses the network, DevHub is Online. It never asks you anything: if it needs your OK, the Home slot says why and waits.

### If you don't want any of this

- Stay Offline. Nothing in this guide works while you are.
- Use an offline build (`npm run devhub -- build --preset minimal`, `web` or `node`): their Content-Security-Policy is `connect-src 'none'`, so the browser itself blocks every request.
- Build an online build without tool network access: `toolNetwork: false` in `devhub.config.json`, or `--tool-network off` on the CLI. Sync still works; tools can't call out.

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

1. The tool declares what it needs in `permissions` (see [Building Tools 1.6](building-tools.md#16-permissions-network-hosts-secrets-and-offline-only)): `network.hosts`, `network.userHosts`, `network.stream`, `secrets`, `schedule`, or `network: "never"` to promise it stays offline.
2. The user grants all or part of it on the review screen. The grant is pinned to a SHA-256 digest of the code plus the permissions, so changing either asks again.
3. At run time the worker sends each request to the broker in the page. The broker checks, in order: the Online switch and build policy, the host grant, each `{{secret:id}}` (declared, granted, bound to the request's host, and allowed by the saved secret's own **Sent only to** list), then the rate and size limits. Only then does it fill in secret values and call `fetch` with `credentials: 'omit'`.
4. A request that carries a secret never follows a redirect. Any redirect must stay on a host the tool may reach.

Secret operations that don't need the network (`helpers.secrets.totp`, `sign`, `signJwt`) run in the page too, and return only the result.

### What the sandbox removes

Script tools run in a `blob:` Web Worker. Before the tool's code runs, DevHub replaces these on the worker's global **and on every prototype that defines them**, so they can't be recovered with `WorkerGlobalScope.prototype.fetch.call(self, ...)`:

`fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `navigator`, `Worker`, `SharedWorker`, `indexedDB`, `caches`, `BroadcastChannel`, `webkitRequestFileSystem`, `webkitResolveLocalFileSystemURL`.

- `Worker` is gone because a nested worker starts with a fresh global, including a working `fetch`.
- `indexedDB` is gone because it holds the secret store and the device key.
- Dynamic `import()` of a URL is blocked by the page's CSP (`script-src` has no hosts).

The smoke test (`npm run smoke`, section 12) imports a probe tool that tries each of these, plus an ungranted host and an undeclared secret, and fails if any of them works or if any request other than the granted one reaches the network.

### Limits

| Limit                         | Value                                      |
| ----------------------------- | ------------------------------------------ |
| Requests at once, per tool    | 4                                          |
| Requests per minute, per tool | 60                                         |
| Timeout                       | 60 s by default, up to 120 s               |
| Request or response size      | 10 MB                                      |
| Request headers               | 50                                         |
| Secret value size             | 64 KB                                      |
| Streamed response             | 10 MB and 10 minutes in all                |
| Schedule                      | Every 1 minute to once a day               |
| Script time                   | 2 s, paused while a DevHub call is pending |

### What DevHub can't protect against

- **The host you allow sees what you send it.** If you let a tool send your API key to a server, that server has the key. **Sent only to** on each secret is how you make sure a key only ever goes to its own service.
- **A server can echo a secret back.** The broker fills secrets into requests, and the response goes to the tool. A tool that you allowed to send a secret to a host that echoes requests could read it in the response. Only grant hosts you trust.
- **Someone with access to your browser profile** can use your secrets in device mode. Use a passphrase if that matters to you.
- **Relays see everything.** A relay you add under **Customize → Network** receives every request for its host, secrets included.

Found a way around any of this? Please report it privately, as described in [SECURITY.md](../SECURITY.md).
