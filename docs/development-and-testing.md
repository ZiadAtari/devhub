# Development, Testing & Release Guide

---

## 1. Local Development Workflow

DevHub requires **Node.js 20 or newer**. CI uses Node 22.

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

_(Note: `.gitignore` excludes `./devhub.config.json` and `custom-tools/` by default so local workspaces stay clean.)_

---

## 2. Verification & Quality Gates

| Script / Command                                                                            | What It Checks                                                                                                                                                                                                                                                                                              | Environment Requirements                                                                                                                     |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                              | ESLint rules across all JS/MJS sources, tests, and scripts.                                                                                                                                                                                                                                                 | Node                                                                                                                                         |
| `npm run format:check`                                                                      | Prettier check across repo (see Windows CRLF guardrail below).                                                                                                                                                                                                                                              | Node                                                                                                                                         |
| `npm run pack-schema` (`node scripts/pack-schema.mjs --check`)                              | Checks that `schema/devhub-pack.schema.json` matches validator option lists (`--check` fails if stale).                                                                                                                                                                                                     | Node                                                                                                                                         |
| `npm run test:unit`                                                                         | Runs every Vitest suite under `test/` (`core/`, `tools/`, `lib/`, `appearance/`, `samples/`) with `happy-dom`.                                                                                                                                                                                              | Node                                                                                                                                         |
| `npm run verify` (`scripts/checks/verify.mjs`)                                              | Builds `minimal` (`< 415 KB`, no `js-yaml`, editor, Studio, Liquid Glass, or `X-DevHub-Target`, plus `connect-src 'none'`). Also builds `connected-gist` (allowlist CSP, no `node-cheats`) and `full` (`https:`/`localhost` CSP, `worker-src blob:`, and `X-DevHub-Target`).                                | Node                                                                                                                                         |
| `npm run smoke` (`scripts/checks/smoke-test.mjs`)                                           | Opens `dist/DevHub.html` in headless Chromium. Tests all 42 tools, Home, Tasks, the 3-way merge mock, Node tools, Customize, the Offline/Online guard, file scoping, and sandbox probes. Asserts zero console errors.                                                                                       | Playwright Chromium (`npm i --no-save playwright && npx playwright install chromium`, or `CHROME_PATH`, or `SKIP_SMOKE=1` in non-browser CI) |
| `npm run perf` (`node scripts/checks/perf.mjs --runs 3 --check [--time-scale 1.6]`)         | Runs CDP frame and CPU budgets on `default`, `patchbay-v3`, `dune`, and `liquid-glass`. Measures boot `localStorage` bytes, IDB opens, paints, idle 5 s CPU, drag latency, CSS writes, and Liquid Glass lens limits.                                                                                        | Playwright Chromium                                                                                                                          |
| `npm run perf:slow` (`node scripts/checks/perf-slow.mjs --check`)                           | Runs 7 scenarios at 6x slower CPU (default Light, Press, and Liquid Glass in Full and Low graphics, plus Patchbay in Full). Measures boot, switch, ticket, typing, and palette times. Limits endless animations, `backdrop-filter` elements, and saves per keystroke. `--build <file>` tests another build. | Playwright Chromium                                                                                                                          |
| `npm run visual:compare -- --base <base DevHub.html>`                                       | Captures screenshots of two builds in the same browser (9 setups × 7 screens). Writes `visual-report/report.md` and before/after/diff PNGs for each changed screen. Informational by default. `--strict` fails on any change.                                                                               | Playwright Chromium                                                                                                                          |
| `npm run visual` (`node scripts/checks/visual-baseline.mjs [--update] [--require-browser]`) | Captures and compares 1440×900 PNGs for 7 theme/pack setups × 4 views (`home`, `json`, `diff`, `palette`) in `test/visual-baselines/`. Fails when pixel delta exceeds 0.5% (`> 4/255`).                                                                                                                     | Playwright Chromium                                                                                                                          |

---

## 3. Coding, UI Test & Windows Guardrails

### `happy-dom` UI Test Conventions (`test/**/*.test.js`)

- Stub absent browser APIs (such as `document.execCommand`) inside `try / finally`.
- Assign `selectEl.value` explicitly after `innerHTML` re-renders (`happy-dom` does not always reflect `<option selected>` on `.value`).
- Clean up module-level registries (`localStorage.clear()`, `appearance.reset()`, unregister test skins/packs) to avoid cross-test pollution.

### Windows Line-Ending & Formatting Rules (`core.autocrlf=true`)

- **Never run repo-wide `prettier --write .` on Windows.** It rewrites CRLF line endings in untouched tracked files. Format and run `--check` **only** on files that you created or edited (exclude `.prettierignore` paths).
- On Windows, run `npm run pack-schema` (`node scripts/pack-schema.mjs`) before `vitest` if `git checkout` converts `schema/devhub-pack.schema.json` to CRLF. `test/appearance/pack-v3.test.js` checks exact schema text equality.
- **Staging rules:** Never run `git add -A` or `git add .` blindly. Stage only product, doc, or test files. Check `git diff --cached --name-only` before you commit.

### Security & CSP Checklist for Contributors

1. Preserve `worker-src blob:` in `buildCsp()` (`scripts/config.mjs`).
2. Keep strict `connect-src 'none'` on offline presets (`minimal`, `web`, `node`). Keep `network-offline` equal to `true` by default on online-capable builds.
3. Never write secrets (`vault/main`), sync configs (`sync-*-cfg`), capability grants (`capability-trust`), tool request logs or relays (`tool-net-log`, `tool-net-relays`), or sensitive tool inputs into `DevHub.data` exports or `devhub.config.json`.
4. Gate any future elevated pack or custom-tool capability with `src/core/capabilities.js` and `.dh-safe-overlay`.

---

## 4. CI & Release Pipeline (`.github/workflows/ci.yml`)

The **CI** workflow runs on every pull request (including forks), every push to `dev` and `main`, and every `v*` tag push. Contributors merge work into `dev`. Only release PRs merge from `dev` into `main` ([versioning.md](versioning.md#6-branches-and-releases)). CI runs read-only by default. Only the `release` and `dist` jobs can write, and they never run on pull requests. A new push to a PR cancels the previous run for that PR.

| Job                                               | Runs on            | What it does                                                                                                                                                                                                                                                                                                   | Blocks a PR?                          |
| ------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **Lint, format & unit tests** (`checks`)          | PRs, `dev`, `main` | `npm run lint`, `format:check`, `pack-schema --check`, `test:unit`, `verify`                                                                                                                                                                                                                                   | Yes                                   |
| **Build & smoke test** (`build`)                  | PRs, `dev`, `main` | `npm run build`, then `npm run smoke` in Playwright Chromium. Uploads `DevHub.html` as the `DevHub` artifact                                                                                                                                                                                                   | Yes                                   |
| **Changelog** (`changelog.yml`, its own workflow) | PRs                | `scripts/release-version.mjs --check`: a normal PR keeps the version and adds notes under `## Unreleased`. A release PR (maintainers only) raises the version and moves the notes under `## X.Y.Z`. The `skip-changelog` label skips the notes check. Into `main`: only from `dev`, and the version must go up | Yes                                   |
| **Performance budgets** (`perf`)                  | PRs, `dev`, `main` | `scripts/checks/perf.mjs` and `scripts/checks/perf-slow.mjs` on the built file, results in the `perf-results` artifact                                                                                                                                                                                         | Yes on PRs, warns on `dev` and `main` |
| **Visual changes** (`visual`)                     | PRs                | Builds the base branch and runs `scripts/checks/visual-compare.mjs`. The job summary lists changed screens, and the `visual-report` artifact holds before/after/diff images                                                                                                                                    | Never                                 |
| **CI passed** (`ci-passed`)                       | always             | Passes only when every blocking job above passed or didn't apply. Require this and **Changelog** in branch rules                                                                                                                                                                                               | Yes                                   |
| **Release** (`release`)                           | `main`, `v*` tags  | When a release PR raises `package.json` to an untagged version, tags it and publishes a GitHub Release. Attaches `DevHub.html` and `DevHub-vX.Y.Z.html`, with notes from that `CHANGELOG.md` section.                                                                                                          | n/a                                   |
| **Update dist/DevHub.html** (`dist`)              | `dev`              | Commits the full build to `dist/DevHub.html` on `dev`, after `checks` and `build` pass                                                                                                                                                                                                                         | n/a                                   |

Run `npm run version:check` before you open a PR to check the changelog and version. Dependabot (`.github/dependabot.yml`) opens grouped monthly PRs for dev tools and Actions. `.github/CODEOWNERS` requests a maintainer review on every PR.

### The build in `dist/`

After each merge into `dev`, the `dist` job commits the full build to `dist/DevHub.html`. This file is always the latest build of `dev`. The job commits only when the build changed.

- **Do not commit `dist/` in a pull request.** Pull requests that change the same built file conflict, so the `checks` job rejects the change.
- `npm run build` writes to the same file, so Git shows it as modified. Run `git restore dist` before you commit or pull.
- The commit of the `dist` job does not start CI again, because `ci.yml` ignores pushes that change only this file.

### Repository settings for maintainers

These settings live in GitHub rather than in the repo. **Rulesets and branch protection apply only when the repo is public** or on GitHub Pro. On a free private repo, GitHub ignores rules and leaves `main` and `dev` unprotected.

#### Rulesets (Settings → Rules → Rulesets)

The repository stores rulesets as JSON in [`.github/rulesets/`](../.github/rulesets/). To apply a ruleset, open **New ruleset ▾ → Import a ruleset**. Select the file, check the summary, and select **Create**. Import `main.json`, `dev.json`, and `release-tags.json`. If you change a ruleset in GitHub, export it (**⋯ → Export ruleset**) back into that folder.

| Setting                           | `main`                         | `dev`                                                   | Why                                                                                                                      |
| --------------------------------- | ------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Enforcement                       | Active                         | Active                                                  |                                                                                                                          |
| Target                            | `main`                         | `dev`                                                   |                                                                                                                          |
| Bypass list                       | Repository admin, **PRs only** | Repository admin, **PRs only**. Deploy keys, **Always** | Lets you merge your own PRs (see below). Direct pushes stay blocked, even for you. The deploy key lets CI update `dist/` |
| Restrict deletions                | ✓                              | ✓                                                       |                                                                                                                          |
| Block force pushes                | ✓                              | ✓                                                       |                                                                                                                          |
| Require a pull request            | ✓                              | ✓                                                       |                                                                                                                          |
| ↳ Required approvals              | 1                              | 1                                                       |                                                                                                                          |
| ↳ Dismiss stale approvals         | ✓                              | ✓                                                       | A push after approval needs a new review                                                                                 |
| ↳ Require code owner review       | ✓                              | ✓                                                       | `.github/CODEOWNERS` makes you the reviewer of every PR                                                                  |
| ↳ Require conversation resolution | ✓                              | ✓                                                       |                                                                                                                          |
| ↳ Allowed merge methods           | Merge                          | Squash                                                  | `dev` keeps one commit per PR. `main` receives one merge commit per release, which keeps `dev` and `main` aligned        |
| Require status checks             | **CI passed**, **Changelog**   | **CI passed**, **Changelog**                            | Both come from GitHub Actions. "CI passed" waits for every other blocking job                                            |
| ↳ Require branches up to date     | ✗                              | ✗                                                       | Would force a rebase of every open PR after each merge                                                                   |

`release-tags.json` targets tags `v*`. It blocks deleting or moving a release tag, but still lets the release job create new ones. Only a repository admin can bypass it.

**Your own PRs.** GitHub never lets a PR author approve their own PR, and you are the only code owner. With the `PRs only` bypass, the merge box on your own PR shows **Merge without waiting for requirements to be met**. Select it only after CI and Changelog pass. Contributors' PRs still need your approval. If a second maintainer joins, add that person to `CODEOWNERS` and delete the bypass.

#### Deploy key for `dist/`

The `dev` ruleset blocks direct pushes, and GitHub Actions cannot bypass it with its default token. The `dist` job pushes with a deploy key instead. Until you do these steps, the job only shows a warning.

1. Create a key pair in a folder outside the repo: `ssh-keygen -t ed25519 -N "" -C devhub-dist -f devhub-dist`
2. **Settings → Deploy keys → Add deploy key:** Paste `devhub-dist.pub`. Select **Allow write access**.
3. **Settings → Secrets and variables → Actions → New repository secret:** Use the name `DIST_DEPLOY_KEY`. Paste the full content of `devhub-dist`, including the last line break.
4. **Settings → Rules → Rulesets → dev → Bypass list → Add bypass:** Select **Deploy keys** and **Always allow**. Save the ruleset.
5. Delete both key files.

The bypass applies to every deploy key with write access, so do not add other write keys to this repo.

#### Actions (Settings → Actions → General)

- **Actions permissions:** Select "Allow ZiadAtari, and select non-ZiadAtari, actions and reusable workflows". Enable **Allow actions created by GitHub**. The workflows use only `actions/*`.
- **Approval for running fork pull request workflows:** Select **Require approval for all external contributors**. No external workflow runs until you review it.
- **Workflow permissions:** Select **Read repository contents and packages permissions**. The release job requests `contents: write` itself.
- **Allow GitHub Actions to create and approve pull requests:** Disable this option.

#### General (Settings → General)

- **Default branch:** Set this to `dev`. Forks, clones, and new pull requests then start from `dev`.
- **Pull requests:** Allow merge commits and squash merging. Disable rebase merging. The rulesets then select one method per branch. Enable **Always suggest updating pull request branches** and **Automatically delete head branches**.

#### Security (Settings → Advanced Security, called "Code security" on some accounts)

- **Private vulnerability reporting:** Enable this option. `SECURITY.md` points to it.
- **Dependabot alerts** and **Dependabot security updates:** Enable both options. Version updates come from `.github/dependabot.yml`.
- **Secret Protection → Secret scanning** and **Push protection:** Enable both options (free for public repos).
- **Code scanning → CodeQL analysis:** Select **Default**. This option is optional, and it is free for public repos.

---

## 5. Versioning

See [**versioning.md**](versioning.md) for patch, minor, and major rules and the release process. In short: contributors branch from `dev`, add notes under `## Unreleased` in `CHANGELOG.md`, and never change the version. The maintainer selects the next version, runs `npm run release:prepare -- <patch|minor|major>` on `dev`, and merges `dev` into `main` to release.
