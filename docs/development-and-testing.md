# Development, Testing & Release Guide

---

## 1. Local Development Workflow

Requires **Node.js 20+** (CI runs Node 22).

```sh
npm install
npm run dev         # Starts Vite dev server with live reload at http://localhost:5173
npm run build       # Compiles dist/DevHub.html (presets/full.json, or ./devhub.config.json if present)
npm run preview     # Serves dist/ locally via Vite preview
```

### Custom Build Recipes (`npm run devhub`)

```sh
npm run devhub -- list
npm run devhub -- build --preset minimal
npm run devhub -- build --preset web
npm run devhub -- build --preset node
npm run devhub -- build --preset connected-gist
npm run devhub -- build --kits debug,web --tools json,encode --exclude codes --themes dark,nord --default-theme nord --out MyDevHub.html
npm run devhub -- build --custom-tools ./custom-tools/my-tool/index.js
npm run devhub -- init --preset web --out devhub.config.json
npm run devhub -- validate devhub.config.json
npm run devhub -- catalog --out dist/catalog.json
npm run devhub -- icons
```

_(Note: `./devhub.config.json` and `custom-tools/` are gitignored by default so local workspace builds stay clean.)_

---

## 2. Verification & Quality Gates

| Script / Command                                                                     | What It Checks                                                                                                                                                                                                                                                                                                                                                                         | Environment Requirements                                                                                                                     |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint` (or `npx eslint src test scripts vite.config.js eslint.config.js`)    | ESLint rules across all JS/MJS sources, tests, and scripts.                                                                                                                                                                                                                                                                                                                            | Node                                                                                                                                         |
| `npm run format:check`                                                               | Prettier check across repo (see Windows CRLF guardrail below).                                                                                                                                                                                                                                                                                                                         | Node                                                                                                                                         |
| `npm run pack-schema` (`node scripts/pack-schema.mjs --check`)                       | Ensures `schema/devhub-pack.schema.json` matches validator option lists (`--check` fails if stale).                                                                                                                                                                                                                                                                                    | Node                                                                                                                                         |
| `npm run test:unit`                                                                  | Runs all 37 Vitest suites in `test/*.test.js` under `happy-dom`.                                                                                                                                                                                                                                                                                                                       | Node                                                                                                                                         |
| `npm run verify` (`scripts/verify.mjs`)                                              | Real Vite single-file builds of `minimal` (`< 410 KB`, verifies `js-yaml`/editor/Studio/Liquid Glass tree-shaken + `connect-src 'none'`), `connected-gist` (allowlist CSP + `node-cheats` excluded), and `full` (`https:`/`localhost` CSP + `worker-src blob:`).                                                                                                                       | Node                                                                                                                                         |
| `npm run smoke` (`scripts/smoke-test.mjs`)                                           | Opens compiled `dist/DevHub.html` in headless Chromium: exercises all 42 tools + Home, Tasks persistence/links/undo, File System Access 3-way merge mock, Error lens/Logs/Converters/Node tools, Customize modal themes/tools/export, Offline/Online fetch guard, per-file scoping, and asserts zero console errors.                                                                   | Playwright Chromium (`npm i --no-save playwright && npx playwright install chromium`, or `CHROME_PATH`, or `SKIP_SMOKE=1` in non-browser CI) |
| `npm run perf` (`node scripts/perf.mjs --runs 3 --check [--time-scale 1.6]`)         | CDP frame & CPU budget checks across `default`, `patchbay-v3`, `dune`, and `liquid-glass` (boot `localStorage` bytes, IDB opens, font/v3 paints, idle 5 s CPU, Style Studio drag latency & CSS writes, Liquid Glass lens limits).                                                                                                                                                      | Playwright Chromium                                                                                                                          |
| `npm run perf:slow` (`node scripts/perf-slow.mjs --check`)                           | CPU slowed 6x, default Light, Press, Patchbay and Liquid Glass in Full and Low graphics: boot, tool switches, new ticket, typing and palette times (loose limits), plus exact limits on endless animations, elements animated by a tool switch, `backdrop-filter` elements and saves per keystroke (none may animate or blur in Low graphics). `--build <file>` benches another build. | Playwright Chromium                                                                                                                          |
| `npm run visual:compare -- --base <base DevHub.html>`                                | Screenshots two builds in the same browser (9 theme/pack/Low graphics setups × 7 screens) and writes `visual-report/report.md` plus before/after/diff PNGs for each changed screen. Informational; `--strict` fails on any change.                                                                                                                                                     | Playwright Chromium                                                                                                                          |
| `npm run visual` (`node scripts/visual-baseline.mjs [--update] [--require-browser]`) | Captures/diffs 1440×900 PNGs across 7 theme/pack configurations × 4 views (`home`, `json`, `diff`, `palette`) in `test/visual-baselines/`, failing above 0.5% pixel delta (`> 4/255`).                                                                                                                                                                                                 | Playwright Chromium                                                                                                                          |

---

## 3. Coding, UI Test & Windows Guardrails

### `happy-dom` UI Test Conventions (`test/*.test.js`)

- Stub absent browser APIs (such as `document.execCommand`) inside `try / finally`.
- Assign `selectEl.value` explicitly after `innerHTML` re-renders (`happy-dom` does not always reflect `<option selected>` on `.value`).
- Clean up module-level registries (`localStorage.clear()`, `appearance.reset()`, unregister test skins/packs) to avoid cross-test pollution.

### Windows Line-Ending & Formatting Rules (`core.autocrlf=true`)

- **Never run repo-wide `prettier --write .` on Windows:** it rewrites CRLF line endings across untouched tracked files. Format and `--check` **only** files you created or edited (excluding `.prettierignore` paths).
- Run `npm run pack-schema` (`node scripts/pack-schema.mjs`) before running `vitest` on Windows if `git checkout` converted `schema/devhub-pack.schema.json` to CRLF, because `test/pack-v3.test.js` checks exact schema text equality.
- **Staging hygiene:** Never run `git add -A` or `git add .` blindly—explicitly stage only product/doc/test files and verify `git diff --cached --name-only` before committing.

### Security & CSP Checklist for Contributors

1. Preserve `worker-src blob:` in `buildCsp()` (`scripts/config.mjs`).
2. Keep strict `connect-src 'none'` on offline presets (`minimal`, `web`, `node`) and runtime `network-offline` defaulting to `true` on online-capable builds.
3. Never write credentials (`sync-*-cfg`), capability grants (`capability-trust`), or sensitive tool inputs into `DevHub.data` exports or `devhub.config.json`.
4. Gate any future elevated pack or custom-tool capability through `src/core/capabilities.js` + `.dh-safe-overlay`.

---

## 4. CI & Release Pipeline (`.github/workflows/build.yml`)

The GitHub Actions **Build** workflow runs automatically on every `push` to `main`, `v*` tag push, or PR. It has read-only access, except the separate `release` job, which never runs on PRs:

1. Installs dependencies on Ubuntu + Node 22 (`npm ci`).
2. Runs `npm run lint`, `npm run format:check`, `npm run test:unit`, `npm run verify`, `npm run build`, and Playwright Chromium `npm run smoke`.
   Then the perf budgets (`scripts/perf.mjs --check` and `scripts/perf-slow.mjs --check`, results in the `perf-results` artifact). They fail a PR and only warn on a push to `main`, so a release is never held back.
   On PRs it also builds the base branch and runs `scripts/visual-compare.mjs`: the job summary lists changed screens, and the `visual-report` artifact holds before/after/diff images. This step never fails the PR.
3. Uploads `dist/DevHub.html` as a workflow artifact (`devhub-html`).
4. **Automatic Release Publishing:** When pushing to `main` after updating `package.json`, `package-lock.json`, and `CHANGELOG.md`, the `release` job tags the version and creates a GitHub Release with `dist/DevHub.html` and `dist/DevHub-vMM.mm.pp.html` attached and release notes extracted from `CHANGELOG.md`.

**Version numbers:** releases, tags and the version DevHub shows are `vMM.mm.pp`, each part padded to two digits (`package.json` `1.2.3` → `v01.02.03`). `package.json` keeps plain semver, because npm rejects leading zeros. The `CHANGELOG.md` heading for a release must be the padded form, for example `## v01.02.03`. `formatVersion()` in `src/core/version.js` does the conversion in the app.
