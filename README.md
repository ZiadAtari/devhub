# DevHub

An offline toolbox for everyday engineering work: a task board plus JSON, encode/decode, hash/HMAC, JWT, timestamp, password and secret tools. It ships as **one self-contained HTML file** that you open straight from disk. It needs no server and no install, and it makes no network requests (a Content-Security-Policy blocks them all).

The source is a normal project, so each tool can be changed on its own. The build puts everything back into a single `DevHub.html`.

## Using it

1. Download `DevHub.html` from the [latest release](https://github.com/ZiadAtari/devhub/releases/latest) (or build it, see below).
2. Keep it in a fixed place, for example `Documents/DevHub/DevHub.html`, and open it in Chrome or Edge. Bookmark it.
3. On Home, choose **Create data file…** and save `devhub-data.json` somewhere safe, such as a OneDrive folder.

`Ctrl/Cmd+K` jumps to any tool, action or ticket.

### Where your data lives

- **Your data** (tasks, and anything a tool saves with `DevHub.data`) is kept in the browser *and*, once linked, written to your `devhub-data.json` on every change.
- **Preferences** (theme, last tool, tool options) stay in the browser only.
- **Tool inputs** such as passwords, tokens and keys are never saved.

Browsers ask again for permission to write to the file after a restart, so you may see a **Reconnect** button. Chrome may offer "Allow on every visit", which stops the prompt. If the browser's data was wiped (some work laptops clear it on exit), choose **Open existing file…** and pick your `devhub-data.json`. Everything comes back.

If you use DevHub on two machines with the same synced file, the newer save wins when you switch back to the tab. Saving to a file needs Chrome or Edge. In Firefox, use **Export backup** from the sidebar's version button (Data & about).

### Updating

Download the new `DevHub.html` and save it **over the old one, with the same name in the same folder**. Your data file is separate, so nothing is lost, and browser storage is kept too. The version number is at the bottom of the sidebar. Click it for the Data & about dialog.

## Developing

Needs Node 20 or later.

```sh
npm install
npm run dev      # live-reloading dev server at http://localhost:5173
npm run build    # writes dist/DevHub.html (one file, everything inlined)
npm test         # opens dist/DevHub.html in headless Chrome and clicks through it (needs Playwright, see below)
```

`npm test` skips itself if Playwright isn't installed. To run it: `npm i --no-save playwright && npx playwright install chromium`.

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
  icons.js               the icon set
  version.js             version and build date (filled in at build time)
src/styles/              shared CSS (theme variables, layout, controls, shared tool styles)
src/tools/<id>/index.js  one folder per tool. Each registers itself.
templates/tool/          starting point for new tools
scripts/                 new-tool scaffolder and the smoke test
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
  render(el, ctx) {                        // el: main area; ctx.actions: top-bar slot; ctx.onKey(fn); ctx.arg
    el.innerHTML = `<div class="panel">…</div>`;
    return () => {};                       // optional cleanup when leaving the tool
  },
});
```

Helpers on `DevHub`: `$`, `$$`, `esc`, `icon`, `toast`, `copy`, `download`, `pickFile`, `modal`, `debounce`, `store`, `data`, byte/text helpers (`toHex`, `fromHex`, `bytesToB64`, `b64ToBytes`, `b64url`, `bytesToText`, `utf8enc`), `randInt`, `hlJSON`, `relTime`, `todayStr`, `fmtDate`. Any element with `data-copy="#selector"` copies that element's value when clicked.

To save something:

- `DevHub.store.get(key, fallback)` / `.set(key, value)` for per-browser preferences.
- `DevHub.data.get(key, fallback)` / `.set(key, value)` for real data that should also go into the data file. `DevHub.data.on(key, ({ external }) => …)` tells you when it changed underneath you (file loaded, backup imported, another tab).

Built-in `order` values: Home 0, Tasks 10, Password 20, Secrets 21, Encode 30, JWT 40, Hash 41, JSON 50, Timestamps 51.

Keep tools offline. The built page blocks network requests, so `fetch` calls to other hosts will fail.

## Releasing

```sh
npm version minor        # or patch / major: bumps package.json and creates a v* tag
git push --follow-tags
```

The `Build` workflow builds and tests every push. For `v*` tags it also publishes a GitHub Release with `DevHub.html` (and a versioned copy) attached. Add a line to `CHANGELOG.md` before you tag.
