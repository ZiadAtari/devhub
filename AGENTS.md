---
description: DevHub architecture, security, UX, Windows formatting, and verification guardrails.
---

# DevHub Agent Guidelines

## Project Context & Layout

- Read [`PRODUCT.md`](PRODUCT.md) and [`DESIGN.md`](DESIGN.md) before UI or product work.
- Do not move or rename `PRODUCT.md` or `DESIGN.md`. The `impeccable` design skill reads and writes them at the repository root.
- Contributor guides are in [`docs/`](docs/README.md). `CONTRIBUTING.md` contains the repository layout.
- Tests live under `test/` by area: `core/`, `tools/`, `lib/`, `appearance/` (themes, Style Packs, effects), and `samples/`. Put a new suite in the folder for the code it covers.
- Build and CLI scripts live in `scripts/`.
- CI check harnesses (`verify`, `smoke-test`, `perf`, `perf-slow`, `visual-*`) live in `scripts/checks/`.
- The `npm run new-tool` template is `scripts/templates/tool.js`.

## Git & Branches

- Before starting a multi-file feature or revamp, run `git fetch origin --tags`. Compare local `HEAD` against `origin/dev` so work never starts from a stale checkout.
- Branch from `dev` and open pull requests into `dev`. For multi-part features (such as `feature/tool-permissions`), branch from `dev` and target pull requests to that feature branch before merging into `dev`.
- Only release pull requests merge from `dev` into `main`.
- Do not change the version in feature or fix pull requests. Add a user-facing line under `## Unreleased` in `CHANGELOG.md` instead, or use the `skip-changelog` label for internal-only pull requests.
- Only the maintainer cuts releases, using `npm run release:prepare -- <patch|minor|major>` and the checklist in `docs/versioning.md`.
- Merging a release pull request makes `.github/workflows/ci.yml` tag and publish the GitHub Release.
- Keep personal agent tooling (skills, rules, caches) in the gitignored folders listed in `.gitignore` (`.agents/`, `.claude/`, `.codex/`, `.cursor/`, `.gemini/`, `.github/skills/`). Do not commit personal agent tooling to the repository.
- Keep shared agent context files (`AGENTS.md`, `PRODUCT.md`, `DESIGN.md`) at the repository root, where skills expect them.
- Check `git diff --cached --name-only` before you commit.
- On Windows PowerShell, write pull request descriptions to a temp file and pass `--body-file <path>` to `gh pr create` or `gh pr edit`. Do not inline markdown or backticks in double-quoted strings because PowerShell corrupts escape sequences such as `\t`, `\n`, `\v`, `\r`, and `\f`.
- Follow `.github/pull_request_template.md` (`## What this changes`, `## How to test`, `## Checklist`). Check that a user-facing bullet sits under `## Unreleased` in `CHANGELOG.md`.

## Security, Privacy & CSP Invariants

- Never remove `worker-src blob:` from `buildCsp()` in `scripts/config.mjs`. The Regex tester anti-ReDoS worker requires it.
- Preserve strict `connect-src 'none'` on offline-locked presets (`minimal`, `web`, `node`).
- Preserve allowlist CSP on `connected-gist`.
- Preserve runtime Offline-by-default network guarding (`network-offline`) on online-capable builds.
- Never write tool inputs (passwords, tokens, secrets) or sync credentials (`sync-*-cfg`) into exported backups (`DevHub.data`) or build configs (`devhub.config.json`).
- Route every Offline-to-Online transition through `Hub.confirmGoOnline()` or `Hub.toggleOnlineWithConfirm()`. This covers sidebar `#conn-badge`, Customize `#cu-net-toggle`, Command Palette, and remote sync adapter activation. No UI path may silently disable the runtime network guard.
- Keep Online-to-Offline transitions instant.

## UI & Customization Standards

- Keep interactive UI workflows zero-CLI for end users. Tuck technical diagnostics and niche sync adapters (such as Custom HTTP/WebDAV) under a collapsible **Advanced** section.
- Make implicit runtime behavior explicit in the UI. Show which Light/Dark theme pair a toggle targets. Do not label `Follow system` with unrelated active theme names. Separate runtime View Presets from compiled build presets.
- Never ship misleading or no-op appearance controls. Every option in Customize or Style Studio (such as `Surface` modes or Layer Mixer dropdowns) must visibly apply across standard themes and Style Pack v2 packs.
- Each appearance option must persist across re-renders and reloads. It must also provide a clear path back to the active pack's defaults.
- Respect hidden tools (`!isHidden(toolId)`) across all dynamic copy and search surfaces. This includes Home Smart Input placeholders, status pills (such as open tasks), Command Palette prompts, and tool-registered search providers.
- **CSS Layers, Specificity & Rail Isolation:**
  - Wrap core UI stylesheets (such as `src/core/home.css`) in `@layer app` so `@layer primitives` and `@layer responsive` cascade cleanly.
  - Do not rely on an earlier single-class rule (such as `.mob-nav-close { display: none; }`) to override a later `.btn { display: inline-flex; }` rule in the same layer. Qualify it (`.btn.mob-nav-close`) or scope it in `@layer responsive`.
  - Keep `#sidebar` visually isolated from light workspace tokens (`color-scheme: dark`, dark `scrollbar-color`, and `#sidebar .btn.ghost:hover/:focus-visible` using `--rail-text` alpha rather than `--hover`).
- **Contrast & Native Controls:**
  - Maintain WCAG AA (`>= 4.5:1`) on `--faint` copy and explicit `::placeholder` rules.
  - Maintain WCAG 1.4.11 (`>= 3:1`) on `--border2` control boundaries.
  - Keep `.modal` surfaces solid and opaque.
  - Keep single-chevron `<select class="input">` styling (`appearance: none` and `::picker-icon { display: none }`).
- **Responsive & Split Pane Discipline:**
  - Use `@container pane` queries (`container-type: inline-size` on `#view` and `#view-split`) instead of viewport-only `@media` queries for workspace widgets and multi-column tools. This prevents clipping inside narrow desktop split panes.
  - Keep Split Pane disabled on `<= 760px` phones and rely on Workbench tabs instead.
  - Enforce `>= 44×44px` touch targets on `<= 760px` and `(pointer: coarse)`.
  - When a user clicks a Workbench tab already open in Split View, focus or swap panes instead of tearing down Split Pane.
- **Accessibility & Safe Recovery:**
  - Use semantic `<button>` elements. Never use click-only `<div>` elements or nest `<button>` inside `[role="tab"]`.
  - Implement roving Arrow, Home, and End `tabindex` on tablists.
  - Trap `Tab` focus and set `inert` on modals and the mobile slide-over drawer.
  - Guard destructive or bulk actions with `confirmDialog` and/or `Undo` recovery rather than native `window.confirm()`. This includes backup import, Appearance or Home reset, built-in deletion, and `Close all tabs`.
- **Critique & Review Scope:** For general UI reviews, prioritize the **desktop (`1280×800`) core UI** in built-in Dark and Light themes. Keep mobile checks and Style Packs out of scope unless the user asks for them.
- **Disclosures, Popovers & Action Affordances:**
  - Inside padded rounded `<details>` boxes, hide native `<summary>` markers (`list-style: none` and `::-webkit-details-marker { display: none }`). Use a flex layout with DevHub's rotating `chevron-right` icon so markers never clip borders.
  - Give state-changing CTAs beside status pills bordered `.btn.sm` styling instead of borderless `.ghost` text.
  - Render row overflow menus inside scrollable or filtered containers with `position: fixed` anchored to `summary.getBoundingClientRect()`. Flip menus upward near the viewport bottom and close them on scroll.
  - Pair infinite CSS animations with `@media (prefers-reduced-motion: reduce) { animation: none; }`.

## Code & Test Verification

- Built-in tools use the `DevHub` facade (`core/hub.js`) for shared helpers and UI primitives. Import other `src/core` modules directly only for optional features absent from the facade. See `docs/building-tools.md` §2.3.
- When you refactor or extract modules (such as moving widgets between tools), check exported method names and return shapes against the source files. Do not assume facade wrappers match.
- On Windows (`core.autocrlf=true`), NEVER run repo-wide `npm run format` (`prettier --write .`) over untouched files. Run `npx prettier --write` or `--check` only on files that you changed or created in the task (excluding `.prettierignore` paths).
- Run `npm run lint`, `npm run test:unit`, `npm run verify`, and `npm run build` before finishing code changes. When preparing a pull request or changing schemas, also run `npm run version:check` and `node scripts/pack-schema.mjs --check`.
- When you write DOM UI code and Vitest (`happy-dom`) tests:
  - Stub absent browser APIs (`document.execCommand`, `window.confirm`) inside `try/finally`.
  - Assign `selectEl.value` explicitly after `innerHTML` re-renders.
  - Call `Hub.reload()` after `Hub.boot()` when asserting Home re-renders (`home.onArg` returns early if `current === 'home'`).
  - Register a local `file` adapter when testing inactive remote sync adapters.
  - Reset `modalStack`, `document.documentElement.dataset`, `connection.setOffline(true, false)`, and module-level registries in `afterEach`.
- When you change interactive behavior (such as requiring an explicit **Run** click instead of auto-executing on open), update `scripts/checks/smoke-test.mjs` in the same pull request.
- Preserve existing smoke-test selectors unless you intentionally update both UI and smoke test together.
- Note in reports when Playwright `npm run smoke` cannot run locally. Also note when Windows CRLF causes local `release-version.mjs --check` false positives against LF `CHANGELOG.md`.
