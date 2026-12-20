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

| Script / Command                                                                            | What It Checks                                                                                                                                                                                                                                                                                                                                                                                                     | Environment Requirements                                                                                                                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                              | ESLint rules across all JS/MJS sources, tests, and scripts.                                                                                                                                                                                                                                                                                                                                                        | Node                                                                                                                                         |
| `npm run format:check`                                                                      | Prettier check across repo (see Windows CRLF guardrail below).                                                                                                                                                                                                                                                                                                                                                     | Node                                                                                                                                         |
| `npm run pack-schema` (`node scripts/pack-schema.mjs --check`)                              | Ensures `schema/devhub-pack.schema.json` matches validator option lists (`--check` fails if stale).                                                                                                                                                                                                                                                                                                                | Node                                                                                                                                         |
| `npm run test:unit`                                                                         | Runs every Vitest suite under `test/` (`core/`, `tools/`, `lib/`, `appearance/`, `samples/`) with `happy-dom`.                                                                                                                                                                                                                                                                                                     | Node                                                                                                                                         |
| `npm run verify` (`scripts/checks/verify.mjs`)                                              | Real Vite single-file builds of `minimal` (`< 415 KB`, verifies `js-yaml`/editor/Studio/Liquid Glass and the tool network broker `X-DevHub-Target` tree-shaken + `connect-src 'none'`), `connected-gist` (allowlist CSP + `node-cheats` excluded), and `full` (`https:`/`localhost` CSP + `worker-src blob:` + `X-DevHub-Target`).                                                                                 | Node                                                                                                                                         |
| `npm run smoke` (`scripts/checks/smoke-test.mjs`)                                           | Opens compiled `dist/DevHub.html` in headless Chromium: exercises all 42 tools + Home, Tasks persistence/links/undo, File System Access 3-way merge mock, Error lens/Logs/Converters/Node tools, Customize modal themes/tools/export, Offline/Online fetch guard, per-file scoping, section 12 script sandbox & network/secrets broker probe, and asserts zero console errors.                                     | Playwright Chromium (`npm i --no-save playwright && npx playwright install chromium`, or `CHROME_PATH`, or `SKIP_SMOKE=1` in non-browser CI) |
| `npm run perf` (`node scripts/checks/perf.mjs --runs 3 --check [--time-scale 1.6]`)         | CDP frame & CPU budget checks across `default`, `patchbay-v3`, `dune`, and `liquid-glass` (boot `localStorage` bytes, IDB opens, font/v3 paints, idle 5 s CPU, Style Studio drag latency & CSS writes, Liquid Glass lens limits).                                                                                                                                                                                  | Playwright Chromium                                                                                                                          |
| `npm run perf:slow` (`node scripts/checks/perf-slow.mjs --check`)                           | CPU slowed 6x, 7 scenarios (default Light, Press, and Liquid Glass in Full and Low graphics, plus Patchbay in Full): boot, tool switches, new ticket, typing and palette times (loose limits), plus exact limits on endless animations, elements animated by a tool switch, `backdrop-filter` elements and saves per keystroke (none may animate or blur in Low graphics). `--build <file>` benches another build. | Playwright Chromium                                                                                                                          |
| `npm run visual:compare -- --base <base DevHub.html>`                                       | Screenshots two builds in the same browser (9 theme/pack/Low graphics setups × 7 screens) and writes `visual-report/report.md` plus before/after/diff PNGs for each changed screen. Informational; `--strict` fails on any change.                                                                                                                                                                                 | Playwright Chromium                                                                                                                          |
| `npm run visual` (`node scripts/checks/visual-baseline.mjs [--update] [--require-browser]`) | Captures/diffs 1440×900 PNGs across 7 theme/pack configurations × 4 views (`home`, `json`, `diff`, `palette`) in `test/visual-baselines/`, failing above 0.5% pixel delta (`> 4/255`).                                                                                                                                                                                                                             | Playwright Chromium                                                                                                                          |

---

## 3. Coding, UI Test & Windows Guardrails

### `happy-dom` UI Test Conventions (`test/**/*.test.js`)

- Stub absent browser APIs (such as `document.execCommand`) inside `try / finally`.
- Assign `selectEl.value` explicitly after `innerHTML` re-renders (`happy-dom` does not always reflect `<option selected>` on `.value`).
- Clean up module-level registries (`localStorage.clear()`, `appearance.reset()`, unregister test skins/packs) to avoid cross-test pollution.

### Windows Line-Ending & Formatting Rules (`core.autocrlf=true`)

- **Never run repo-wide `prettier --write .` on Windows:** it rewrites CRLF line endings across untouched tracked files. Format and `--check` **only** files you created or edited (excluding `.prettierignore` paths).
- Run `npm run pack-schema` (`node scripts/pack-schema.mjs`) before running `vitest` on Windows if `git checkout` converted `schema/devhub-pack.schema.json` to CRLF, because `test/appearance/pack-v3.test.js` checks exact schema text equality.
- **Staging hygiene:** Never run `git add -A` or `git add .` blindly—explicitly stage only product/doc/test files and verify `git diff --cached --name-only` before committing.

### Security & CSP Checklist for Contributors

1. Preserve `worker-src blob:` in `buildCsp()` (`scripts/config.mjs`).
2. Keep strict `connect-src 'none'` on offline presets (`minimal`, `web`, `node`) and runtime `network-offline` defaulting to `true` on online-capable builds.
3. Never write secrets (`vault/main`), sync configs (`sync-*-cfg`), capability grants (`capability-trust`), tool request logs/relays (`tool-net-log`, `tool-net-relays`), or sensitive tool inputs into `DevHub.data` exports or `devhub.config.json`.
4. Gate any future elevated pack or custom-tool capability through `src/core/capabilities.js` + `.dh-safe-overlay`.

---

## 4. CI & Release Pipeline (`.github/workflows/ci.yml`)

The **CI** workflow runs on every pull request (forks included), every push to `dev` and `main`, and `v*` tag pushes. Work goes into `dev`, and `main` only takes release PRs from `dev` ([versioning.md](versioning.md#6-branches-and-releases)). It's read-only by default; only the `release` job can write, and it never runs on pull requests. A new push to a PR cancels that PR's older run.

| Job                                               | Runs on            | What it does                                                                                                                                                                                                                                                                                                   | Blocks a PR?                          |
| ------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **Lint, format & unit tests** (`checks`)          | PRs, `dev`, `main` | `npm run lint`, `format:check`, `pack-schema --check`, `test:unit`, `verify`                                                                                                                                                                                                                                   | Yes                                   |
| **Build & smoke test** (`build`)                  | PRs, `dev`, `main` | `npm run build`, then `npm run smoke` in Playwright Chromium. Uploads `DevHub.html` as the `DevHub` artifact                                                                                                                                                                                                   | Yes                                   |
| **Changelog** (`changelog.yml`, its own workflow) | PRs                | `scripts/release-version.mjs --check`: a normal PR keeps the version and adds notes under `## Unreleased`. A release PR (maintainers only) raises the version and moves the notes under `## X.Y.Z`. The `skip-changelog` label skips the notes check. Into `main`: only from `dev`, and the version must go up | Yes                                   |
| **Performance budgets** (`perf`)                  | PRs, `dev`, `main` | `scripts/checks/perf.mjs` and `scripts/checks/perf-slow.mjs` on the built file, results in the `perf-results` artifact                                                                                                                                                                                         | Yes on PRs, warns on `dev` and `main` |
| **Visual changes** (`visual`)                     | PRs                | Builds the base branch and runs `scripts/checks/visual-compare.mjs`. The job summary lists changed screens, and the `visual-report` artifact holds before/after/diff images                                                                                                                                    | Never                                 |
| **CI passed** (`ci-passed`)                       | always             | Passes only when every blocking job above passed or didn't apply. Require this and **Changelog** in branch rules                                                                                                                                                                                               | Yes                                   |
| **Release** (`release`)                           | `main`, `v*` tags  | When a release PR has raised `package.json` to a version with no tag yet, tags it and publishes a GitHub Release with `DevHub.html` and `DevHub-vX.Y.Z.html`, with notes from that `CHANGELOG.md` section                                                                                                      | n/a                                   |

Run `npm run version:check` before opening a PR to check the changelog and version. Dependabot (`.github/dependabot.yml`) opens grouped monthly PRs for dev tooling and Actions, and `.github/CODEOWNERS` requests the maintainer's review on every PR.

### Repository settings for maintainers

These live in GitHub settings rather than in the repo. **Rulesets and branch protection only take effect once the repo is public** (or on GitHub Pro): on a free private repo GitHub accepts no rules and leaves `main` and `dev` unprotected.

#### Rulesets (Settings → Rules → Rulesets)

The rulesets are kept as JSON in [`.github/rulesets/`](../.github/rulesets/). To apply one, open **New ruleset ▾ → Import a ruleset**, pick the file, check the summary and select **Create**. Import `main.json`, `dev.json` and `release-tags.json`. If you change a ruleset in GitHub, export it (**⋯ → Export ruleset**) back into that folder so the two stay in step.

| Setting                           | `main`                         | `dev`                          | Why                                                                                                         |
| --------------------------------- | ------------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Enforcement                       | Active                         | Active                         |                                                                                                             |
| Target                            | `main`                         | `dev`                          |                                                                                                             |
| Bypass list                       | Repository admin, **PRs only** | Repository admin, **PRs only** | Lets you merge your own PRs (see below). Direct pushes stay blocked, even for you                           |
| Restrict deletions                | ✓                              | ✓                              |                                                                                                             |
| Block force pushes                | ✓                              | ✓                              |                                                                                                             |
| Require a pull request            | ✓                              | ✓                              |                                                                                                             |
| ↳ Required approvals              | 1                              | 1                              |                                                                                                             |
| ↳ Dismiss stale approvals         | ✓                              | ✓                              | A push after approval needs a new review                                                                    |
| ↳ Require code owner review       | ✓                              | ✓                              | `.github/CODEOWNERS` makes you the reviewer of every PR                                                     |
| ↳ Require conversation resolution | ✓                              | ✓                              |                                                                                                             |
| ↳ Allowed merge methods           | Merge                          | Squash                         | `dev` stays one commit per PR. `main` gets a merge commit per release, which keeps `dev` and `main` aligned |
| Require status checks             | **CI passed**, **Changelog**   | **CI passed**, **Changelog**   | Both come from GitHub Actions. "CI passed" waits for every other blocking job                               |
| ↳ Require branches up to date     | ✗                              | ✗                              | Would force a rebase of every open PR after each merge                                                      |

`release-tags.json` targets tags `v*`. It blocks deleting or moving a release tag, but still lets the release job create new ones. Only a repository admin can bypass it.

**Your own PRs.** GitHub never lets a PR author approve their own PR, and you are the only code owner. With the "PRs only" bypass, the merge box on your own PR shows **Merge without waiting for requirements to be met**. Tick it only once CI and Changelog are green. Contributors' PRs still need your approval as usual. If a second maintainer joins, add them to `CODEOWNERS` and you can drop the bypass.

#### Actions (Settings → Actions → General)

- **Actions permissions:** "Allow ZiadAtari, and select non-ZiadAtari, actions and reusable workflows", with **Allow actions created by GitHub** ticked. The workflows only use `actions/*`.
- **Approval for running fork pull request workflows:** **Require approval for all external contributors**, so no outside workflow runs until you have looked at it.
- **Workflow permissions:** **Read repository contents and packages permissions**. The release job asks for `contents: write` itself.
- **Allow GitHub Actions to create and approve pull requests:** off.

#### General (Settings → General)

- **Default branch:** `dev`, so forks, clones and new pull requests start from it.
- **Pull requests:** allow merge commits and squash merging, and turn off rebase merging. The rulesets then pick one method per branch. Turn on **Always suggest updating pull request branches** and **Automatically delete head branches**.

#### Security (Settings → Advanced Security, called "Code security" on some accounts)

- **Private vulnerability reporting:** on. `SECURITY.md` points to it.
- **Dependabot alerts** and **Dependabot security updates:** on. Version updates already come from `.github/dependabot.yml`.
- **Secret Protection → Secret scanning** and **Push protection:** on (free for public repos).
- **Code scanning → CodeQL analysis:** Set up → **Default**. Optional, but free for public repos.

---

## 5. Versioning

How to decide between a patch, minor and major release, and how releases are cut, is in [**versioning.md**](versioning.md). In short: contributors branch off `dev`, add notes under `## Unreleased` in `CHANGELOG.md` and never change the version. The maintainer picks the number with the checklist there, runs `npm run release:prepare -- <patch|minor|major>` on `dev`, and merges `dev` into `main` to release.
