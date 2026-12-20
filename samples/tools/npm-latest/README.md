# npm Latest

Paste a `package.json` and see which dependencies are behind their latest release on npm.

![npm Latest showing outdated dependencies](screenshots/result.png)

## What it's for

Before you upgrade a project, or when you pick up one you haven't touched in a while, you want to know how far behind it is without running `npm outdated` in a checkout:

- **Paste a `package.json`** and press **Run** (or `Ctrl+Enter`). The tool asks the npm registry for each package's latest version and marks each one as major, minor or patch behind, or up to date.
- **Check:** `deps` looks at `dependencies` and `devDependencies`. `all` adds peer and optional dependencies.
- **Sort by:** `status` puts the biggest jumps first, `name` keeps `package.json` order.

Ranges that aren't versions (`latest`, `file:`, git or URL specs) show as "not a version range". The tool checks at most 50 packages per run.

## Network and privacy

This sample needs DevHub to be **Online** (the badge at the bottom of the sidebar), and it can only reach `https://registry.npmjs.org`, the one host it declares. When you import it, DevHub shows that host and asks whether to allow it. The registry sees the package names you check, nothing else. Every request shows in **Customize → Network**, without query strings, headers or bodies.

## DevHub features it shows

- **`permissions.network.hosts`:** the tool declares `["https://registry.npmjs.org"]`. Any other address is refused by DevHub before a request is sent.
- **`helpers.net.get(url)`:** returns `{ ok, status, statusText, url, redirected, headers, body, ms }`; pass `{ responseType: 'json' }` to get the parsed JSON in `body`. Requests run in DevHub, not in the tool's worker, so they never carry cookies and the 2 s script time limit is paused while they're in flight.
- **Limits:** DevHub lets a tool make 4 requests at once and 60 a minute, so the script checks 4 packages at a time and stops at 50.
- **An async script:** the script returns a Promise (`return run()`), which DevHub waits for.
- **A table with a caption:** `{ table: { cols, rows }, caption }` shows the summary line above the table.
- **Cancel:** while requests are pending, the Output panel shows **Cancel request**.

## Files

- `npm-latest.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/npm-latest/build.mjs`.
- `devhub-tool-npm-latest.json`: import this in DevHub (**Customize → Tools → Import tool**).
