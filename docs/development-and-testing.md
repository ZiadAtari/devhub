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

## 4. CI & Release Pipeline (`.github/workflows/ci.yml`)

The **CI** workflow runs on every pull request (forks included), every push to `main`, and `v*` tag pushes. It's read-only by default; only the `release` job can write, and it never runs on pull requests. A new push to a PR cancels that PR's older run.

| Job                                      | Runs on              | What it does                                                                                                                                                                       | Blocks a PR?                |
| ---------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **Lint, format & unit tests** (`checks`) | PRs, `main`          | `npm run lint`, `format:check`, `pack-schema --check`, `test:unit`, `verify`                                                                                                       | Yes                         |
| **Build & smoke test** (`build`)         | PRs, `main`          | `npm run build`, then `npm run smoke` in Playwright Chromium. Uploads `DevHub.html` as the `DevHub` artifact                                                                       | Yes                         |
| **Version & changelog** (`version`)      | PRs (not Dependabot) | `scripts/release-version.mjs --check --base <base branch>`: version higher than the base, `package-lock.json` matches, `CHANGELOG.md` has the `## X.Y.Z` section                   | Yes                         |
| **Performance budgets** (`perf`)         | PRs, `main`          | `scripts/perf.mjs` and `scripts/perf-slow.mjs` on the built file, results in the `perf-results` artifact                                                                           | Yes on PRs, warns on `main` |
| **Visual changes** (`visual`)            | PRs                  | Builds the base branch and runs `scripts/visual-compare.mjs`. The job summary lists changed screens, and the `visual-report` artifact holds before/after/diff images               | Never                       |
| **CI passed** (`ci-passed`)              | always               | Passes only when every blocking job above passed or didn't apply. This is the one check to require in branch rules                                                                 | Yes                         |
| **Release** (`release`)                  | `main`, `v*` tags    | When `package.json` has a version with no tag yet, tags it and publishes a GitHub Release with `DevHub.html` and `DevHub-vX.Y.Z.html`, with notes from that `CHANGELOG.md` section | n/a                         |

Run `npm run version:check` before opening a PR to catch a missing bump. Dependabot (`.github/dependabot.yml`) opens grouped monthly PRs for dev tooling and Actions, and `.github/CODEOWNERS` requests the maintainer's review on every PR.

### Repository settings for maintainers

These live in GitHub settings rather than in the repo, so set them once the repo is public:

- **Settings → Rules → Rulesets → New branch ruleset** for `main`: require a pull request (1 approval, code owner review, dismiss stale approvals), require the **CI passed** status check, block force pushes and deletions. Add yourself to the bypass list only if you want to push hotfixes directly.
- **Settings → Actions → General → Fork pull request workflows:** "Require approval for all outside collaborators", so a first-time contributor's workflow runs only after you look at it.
- **Settings → Actions → General → Workflow permissions:** "Read repository contents and packages permissions". The release job asks for write access itself.
- **Settings → Code security:** turn on private vulnerability reporting (`SECURITY.md` points to it), Dependabot alerts and secret scanning.

---

## 5. Versioning

DevHub uses [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`, starting from **1.0.0**, the first stable release. Builds numbered 0.2.0 to 2.5.1 were development builds from before the repository was public. Their notes are at the bottom of `CHANGELOG.md`.

### Which number to bump

Every pull request bumps the version, because merging it publishes a release. Pick the part by what changes for someone using DevHub:

| Bump                      | When                                                          | Examples                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Patch** `1.0.0 → 1.0.1` | Fixes and polish that need nothing from users                 | a bug fix, a contrast fix, a faster tool switch, docs, CI, dependency updates                                                                                                      |
| **Minor** `1.0.0 → 1.1.0` | Something new that keeps working with what users already have | a new tool or kit, a new built-in theme, a new Style Pack or custom tool feature, a new sync adapter                                                                               |
| **Major** `1.0.0 → 2.0.0` | Anything that can break what users already have               | a data file or backup that older builds can't read, a Style Pack or custom tool schema change that breaks existing packs or tools, a removed tool, a changed `DevHub.register` API |

When one PR mixes changes, the biggest one wins. A minor bump resets the patch number (`1.2.3 → 1.3.0`), and a major bump resets both (`1.2.3 → 2.0.0`).

Style Pack, custom tool and data file formats carry their own `schemaVersion` or `format` numbers. Those change only when the format changes, and a format change that older builds can't read is a major DevHub release.

### Where the version appears

| Place                                  | Form                                   | Example              |
| -------------------------------------- | -------------------------------------- | -------------------- |
| `package.json` and `package-lock.json` | `X.Y.Z`                                | `1.2.0`              |
| `CHANGELOG.md` section heading         | `## X.Y.Z`                             | `## 1.2.0`           |
| Git tag                                | `vX.Y.Z`                               | `v1.2.0`             |
| GitHub Release title                   | `DevHub vX.Y.Z`                        | `DevHub v1.2.0`      |
| Release files                          | `DevHub.html` and `DevHub-vX.Y.Z.html` | `DevHub-v1.2.0.html` |
| In the app (Data & Sync, Customize)    | `vX.Y.Z`                               | `v1.2.0`             |

To bump, run `npm version <X.Y.Z> --no-git-tag-version`, which updates both `package.json` and `package-lock.json`. Then add the `## X.Y.Z` section at the top of `CHANGELOG.md`: one line saying what the release is about, then a bullet for each change, written for users. `npm run version:check` checks that all three agree and that the version is higher than `main`.

Don't create tags or releases by hand. The **Release** job in CI does both when the version reaches `main`. If a tag is pushed by hand anyway, CI checks that it matches `package.json` before releasing.
