# DevHub

An offline toolbox for everyday engineering work: paste an error, a log, a token, a curl command or a blob of data and DevHub tells you what it is and what to do with it. It has 43 tools, from a stack-trace analyzer and a cert decoder to a Node.js toolkit (package.json doctor, lockfile inspector, flame graphs). It ships as **one self-contained HTML file** that you open straight from disk. It needs no server and no install, and it makes no network requests (a Content-Security-Policy blocks them all).

The source is a normal project, so each tool can be changed on its own. The build puts everything back into a single `DevHub.html`.

## Using it

1. Download `DevHub.html` from the [latest release](https://github.com/ZiadAtari/devhub/releases/latest) (or build it, see below).
2. Keep it in a fixed place, for example `Documents/DevHub/DevHub.html`, and open it in Chrome or Edge. Bookmark it.
3. On Home, choose **Create data file…** and save `devhub-data.json` somewhere safe, such as a OneDrive folder.

Home has a **Notes** pad for each day and a **Standup** written from your tickets, ready to paste into Slack or Jira.

`Ctrl/Cmd+K` jumps to any tool, action, ticket, snippet or cheat-sheet command.

**Paste anything.** Paste with nothing focused (or into Ctrl+K, or the box on Home) and DevHub recognises it: stack traces, logs, JWTs, certificates, curl commands, JSON/YAML/XML/CSV/.env, package.json, lockfiles, tsconfig, .cpuprofile and heap snapshots, router code, semver ranges, SQL, cron expressions, UUIDs/ULIDs/ObjectIds/snowflakes, timestamps, URLs, IPs and CIDRs, colours, HTTP and error codes, base64, hex, merge conflicts and hidden characters. It offers the right tool with the text already filled in.

Other keys: `?` lists shortcuts, `P` pins the current tool to the top of the sidebar (or use the star), `g h` goes home. Sidebar sections fold.

### Tools

| Section | Tools |
| --- | --- |
| Work | Tasks board (rich text, linked tickets, context, time tracking, undo), Snippets (saved commands with `{{placeholders}}`), Git helpers (branch name and Conventional Commit message from a ticket, commit message linter) |
| Debug | Error lens (stack traces from JS, Python, Java, .NET, Go, Rust, Ruby, PHP: root cause, your frames, ~110 known errors with fixes, including Node's ERR_* and npm errors), Log analyzer, Text inspector (invisible/confusable chars, mojibake), Diff, Regex tester (with plain-English explanation and code), Error & status codes |
| Transform | JSON (format, tree view, JSONPath/jq filter, path copy), Convert data (JSON/YAML/XML/CSV/TSV/.env/query string/Markdown/SQL INSERT), Encode/Decode, SQL format & lint, JSON to types (TS, Zod, Go, Python, C#, Java, Kotlin, Rust, JSON Schema), Text tools, Numbers & bits, Timestamps, Markdown preview (copy as HTML, Slack, Jira) |
| Inspect | JWT, Hash & HMAC, ID inspector (UUID v1–v7, ULID, ObjectId, KSUID, Snowflake) |
| Web & network | HTTP request builder (curl in, code out for 10 languages), URL inspector, Subnet calculator, Certificate decoder, Colour |
| Generate | Passwords, Secrets & keys, Mock data |
| Reference | Cron, chmod, Cheat sheets (git rescue, docker, k8s, shell, PowerShell, Postgres, Node, Python, HTTP headers, semver), World clock (meeting planner across zones) |
| Node.js | package.json doctor (ranges, duplicates, engines, type, ESM/CJS, exports maps), Semver playground, Lockfile inspector (npm, Yarn, pnpm: tree, duplicates, why is it installed), .env tools (validate, diff with .env.example, mask secrets), npm scripts (run order, pre/post hooks, Windows pitfalls), Route mapper (Express, Fastify, Koa, Hono, NestJS to a table and curl), Profile viewer (.cpuprofile flame graph, heap snapshot summary), tsconfig explainer (TS 6.0 deprecations, module/target combos), Node cheat sheets (fs/path/stream, CLI and inspect flags, event loop) |

### Where your data lives

- **Your data** (tasks, and anything a tool saves with `DevHub.data`) is kept in the browser *and*, once linked, written to your `devhub-data.json` on every change.
- **Preferences** (theme, last tool, tool options) stay in the browser only.
- **Tool inputs** such as passwords, tokens and keys are never saved.

Browsers ask again for permission to write to the file after a restart, so you may see a **Reconnect** button. Chrome may offer "Allow on every visit", which stops the prompt. If the browser's data was wiped (some work laptops clear it on exit), choose **Open existing file…** and pick your `devhub-data.json`. Everything comes back.

If you use DevHub on two machines with the same synced file (OneDrive, Dropbox), changes made on both are merged when you switch back to the tab or save: tickets and snippets are combined one by one, notes added on both sides are all kept, and a ticket edited on both keeps the newer edit. Saving to a file needs Chrome or Edge. In Firefox, use **Export backup** from the sidebar's version button (Data & about).

### Updating

Download the new `DevHub.html` and save it **over the old one, with the same name in the same folder**. Your data file is separate, so nothing is lost, and browser storage is kept too. The version number is at the bottom of the sidebar. Click it for the Data & about dialog.

## Developing

Needs Node 20 or later.

```sh
npm install
npm run dev      # live-reloading dev server at http://localhost:5173
npm run build    # writes dist/DevHub.html (one file, everything inlined)
npm test         # unit tests, then the smoke test on dist/DevHub.html
npm run test:unit   # unit tests only (Vitest, test/*.test.js); npm run test:watch reruns on save
npm run smoke    # opens dist/DevHub.html in headless Chrome and clicks through it (needs Playwright, see below)
npm run lint     # ESLint
npm run format   # Prettier; CI fails if a file isn't formatted (npm run format:check)
```

The smoke test needs Playwright and fails if it isn't installed. Install it with `npm i --no-save playwright && npx playwright install chromium`, or set `SKIP_SMOKE=1` to skip the smoke test on purpose. Set `CHROME_PATH` to use a Chrome or Chromium that is already installed.

### Layout

```
index.html               page shell (sidebar, top bar, main area)
src/main.js              entry: loads styles, core, every tool, then boots
src/core/
  hub.js                 tool registry, router, sidebar, theme, Ctrl+K palette, keyboard
  storage.js             store (browser prefs), data (your data), dataFile (the linked .json file)
  storage-ui.js          storage status, Data & about dialog, Home banner, backups
  ui.js                  toast, copy, download, pickFile, modal
  util.js                DOM, text and byte helpers
  detect.js              recognises pasted text and suggests a tool
  diff.js                Myers line/word diff
  icons.js               the icon set
  version.js             version and build date (filled in at build time)
src/styles/              shared CSS (theme variables, layout, controls, shared tool styles)
src/tools/<id>/index.js  one folder per tool. Each registers itself.
templates/tool/          starting point for new tools
scripts/                 new-tool scaffolder and the smoke test
test/                    unit tests for the parsers and data code (Vitest)
```

## Adding a tool

```sh
npm run new-tool -- regex "Regex tester"
npm run dev
```

That creates `src/tools/regex/index.js`. Any folder in `src/tools/` with an `index.js` is picked up automatically, so there's no list to edit. A tool is one call:

```js
import DevHub from '../../core/hub.js';
import './regex.css';                      // optional, styles for this tool

DevHub.register({
  id: 'regex',                             // unique; the URL is DevHub.html#/regex
  order: 60,                               // sidebar position (lower is higher up)
  name: 'Regex tester',                    // sidebar and Ctrl+K label
  group: 'Inspect',                        // sidebar section; a new name makes a new section
  icon: 'search',                          // a key from src/core/icons.js
  desc: 'Test regular expressions',        // top bar and Home card
  keywords: 'regexp pattern match',        // extra Ctrl+K search words
  render(el, ctx) {                        // el: main area; ctx.actions: top-bar slot; ctx.onKey(fn); ctx.arg; ctx.input (text handed over)
    el.innerHTML = `<div class="panel">…</div>`;
    return () => {};                       // optional cleanup when leaving the tool
  },
});
```

Helpers on `DevHub`: `$`, `$$`, `esc`, `icon`, `toast`, `copy`, `download`, `pickFile`, `modal`, `debounce`, `store`, `data`, byte/text helpers (`toHex`, `fromHex`, `bytesToB64`, `b64ToBytes`, `b64url`, `bytesToText`, `utf8enc`), `randInt`, `hlJSON`, `relTime`, `todayStr`, `fmtDate`. Any element with `data-copy="#selector"` copies that element's value when clicked.

To save something:

- `DevHub.store.get(key, fallback)` / `.set(key, value)` for per-browser preferences.
- `DevHub.data.get(key, fallback)` / `.set(key, value)` for real data that should also go into the data file. `DevHub.data.on(key, ({ external }) => …)` tells you when it changed underneath you (file loaded, backup imported, another tab).

Built-in `order` values: Home 0, Work 10–13, Debug 20–25, Transform 30–38, Inspect 40–42, Web & network 50–54, Generate 60–62, Reference 70–73, Node.js 80–88. Shared Node helpers: `src/core/semver.js` (npm range rules), `src/core/jsonc.js` (comments, duplicate keys), `src/core/findings.js` (the doctor-style findings list).

To hand text to another tool, call `DevHub.send('json', text)`; the target reads it as `ctx.input`. To make Paste-anything offer your tool, add a rule to `src/core/detect.js`. `DevHub.paletteSources.push(q => [...])` adds Ctrl+K items.

Keep tools offline. The built page blocks network requests, so `fetch` calls to other hosts will fail.

## Releasing

Releases are automatic. When a push to `main` has a `package.json` version with no matching `vX.Y.Z` tag yet, the `Build` workflow builds and tests it, creates the tag, and publishes a GitHub Release with `DevHub.html` (and a versioned copy) attached. The release notes are that version's section of `CHANGELOG.md`.

To release, merge a PR that:

1. sets `version` in `package.json` and `package-lock.json` to the new number (`npm version minor --no-git-tag-version` does both), and
2. renames `## Unreleased` in `CHANGELOG.md` to `## X.Y.Z`.

Don't make tags or releases by hand. If you do push a `vX.Y.Z` tag, it must sit on a commit whose `package.json` says `X.Y.Z`, or the build fails at "Decide whether to release". PR builds warn when the version is already tagged, which means merging won't release.

To redo a release: delete the release and its tag on github.com, then run Actions > Build > Run workflow on `main`.
