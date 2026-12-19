---
description: DevHub architecture, security, UX, Windows formatting, and verification guardrails.
---

# DevHub Agent Guidelines

## Project Context & Layout

- Read [`PRODUCT.md`](PRODUCT.md) (who DevHub is for and what it promises) and [`DESIGN.md`](DESIGN.md) (the design system) before UI or product work. They stay at the repository root because the `impeccable` design skill reads and writes them there; don't move or rename them.
- Contributor guides live in [`docs/`](docs/README.md); `CONTRIBUTING.md` has the repository layout.
- Tests are grouped under `test/` by area: `core/`, `tools/`, `lib/`, `appearance/` (themes, Style Packs, effects) and `samples/`. Put a new suite in the folder of the code it covers.
- Build and CLI scripts sit in `scripts/`; CI check harnesses (`verify`, `smoke-test`, `perf`, `perf-slow`, `visual-*`) sit in `scripts/checks/`; the `npm run new-tool` template is `scripts/templates/tool.js`.

## Git & Branches

- Before starting any multi-file feature or revamp, run `git fetch origin --tags` and compare local `HEAD` against `origin/dev` so work never starts from a stale local checkout.
- Branch from `dev` and open PRs into `dev` (or, for larger multi-part features such as `feature/tool-permissions`, branch off `dev` and target PRs to that feature branch before merging into `dev`); `main` only takes release PRs from `dev`. Don't change the version in feature or fix PRs. Add a user-facing line under `## Unreleased` in `CHANGELOG.md` instead (or use the `skip-changelog` label for internal-only PRs). Only the maintainer releases, through a release PR made with `npm run release:prepare -- <patch|minor|major>`, using the checklist in `docs/versioning.md`. Merging a release PR makes `.github/workflows/ci.yml` tag and publish the GitHub Release.
- Keep personal agent tooling (skills, rules, caches) in the gitignored folders listed in `.gitignore` (`.agents/`, `.claude/`, `.codex/`, `.cursor/`, `.gemini/`, `.github/skills/`, ...). Skill-owned project files that must sit at fixed paths (`AGENTS.md`, `PRODUCT.md`, `DESIGN.md`) stay at the root, never in the repo. Still check `git diff --cached --name-only` before committing.

## Security, Privacy & CSP Invariants

- Never remove `worker-src blob:` from `buildCsp()` in `scripts/config.mjs` (required by the Regex tester anti-ReDoS worker).
- Preserve strict `connect-src 'none'` on offline-locked presets (`minimal`, `web`, `node`), allowlist CSP on `connected-gist`, and runtime Offline-by-default network guarding (`network-offline`) on online-capable builds.
- Never write tool inputs (passwords, tokens, secrets) or sync credentials (`sync-*-cfg`) into exported backups (`DevHub.data`) or build configs (`devhub.config.json`).
- Route every Offline → Online transition (sidebar `#conn-badge`, Customize `#cu-net-toggle`, Command Palette, and remote sync adapter activation) through `Hub.confirmGoOnline()` / `Hub.toggleOnlineWithConfirm()` so no UI path silently disables the runtime network guard; keep Online → Offline instant.

## UI & Customization Standards

- Keep interactive UI workflows zero-CLI for end users; tuck technical diagnostics or niche sync adapters (e.g., Custom HTTP/WebDAV) under a collapsible **Advanced** section.
- Make implicit runtime behavior explicit in the UI (e.g., show which Light/Dark theme pair a toggle targets, keep `Follow system` unlabeled with unrelated active theme names, and separate runtime View Presets from compiled build presets).
- Never ship misleading or no-op appearance controls: every option exposed in Customize or Style Studio (e.g., `Surface` modes, Layer Mixer dropdowns) must visibly apply across both standard themes and Style Pack v2 packs, persist its selected state across re-renders/reloads, and offer a clear path back to the active pack's defaults.
- Respect hidden tools (`!isHidden(toolId)`) across all dynamic copy and search surfaces — including Home Smart Input placeholders, status pills (e.g., open tasks), and Command Palette prompts or tool-registered search providers.
- **CSS Layers, Specificity & Rail Isolation:** Wrap core UI stylesheets (such as `src/core/home.css`) in `@layer app` so `@layer primitives` and `@layer responsive` cascade cleanly. Never rely on an earlier single-class rule (e.g., `.mob-nav-close { display: none; }`) to beat a later `.btn { display: inline-flex; }` rule in the same layer — qualify it (`.btn.mob-nav-close`) or scope it in `@layer responsive`. Keep `#sidebar` visually isolated from light workspace tokens (`color-scheme: dark`, dark `scrollbar-color`, and `#sidebar .btn.ghost:hover/:focus-visible` using `--rail-text` alpha rather than `--hover`).
- **Contrast & Native Controls:** Maintain WCAG AA (`>= 4.5:1`) on `--faint` copy and explicit `::placeholder` rules, WCAG 1.4.11 (`>= 3:1`) on `--border2` control boundaries, solid opaque `.modal` surfaces, and single-chevron `<select class="input">` styling (`appearance: none` + `::picker-icon { display: none }`).
- **Responsive & Split Pane Discipline:** Use `@container pane` queries (`container-type: inline-size` on `#view` and `#view-split`) instead of viewport-only `@media` queries for workspace widgets and multi-column tools so narrow desktop split panes adapt without clipping. Keep Split Pane disabled on `<= 760px` phones (relying on Workbench tabs), enforce `>= 44×44px` touch targets on `<= 760px` / `(pointer: coarse)`, and focus or swap panes (rather than tearing down Split Pane) when clicking a Workbench tab already open in Split View.
- **Accessibility & Safe Recovery:** Use semantic `<button>` elements (never click-only `<div>`s or nested `<button>` inside `[role="tab"]`), implement roving Arrow/Home/End tabindex on tablists, trap `Tab` focus and set `inert` on modals and the mobile slide-over drawer, and guard destructive or bulk actions (backup import, Appearance/Home reset, built-in deletion, `Close all tabs`) with `confirmDialog` and/or `Undo` recovery rather than native `window.confirm()`.

## Code & Test Verification

- Built-in tools use the `DevHub` facade (`core/hub.js`) for shared helpers and UI primitives; import other `src/core` modules directly only for optional features that aren't on the facade (see `docs/building-tools.md` §2.3).
- When refactoring or extracting modules (such as moving widgets between tools), verify exact exported method names and return shapes against the source files rather than assuming facade wrappers match.
- On Windows (`core.autocrlf=true`), NEVER run repo-wide `npm run format` (`prettier --write .`) over untouched files. Instead, run `npx prettier --write` / `--check` only on files modified or created in the task (excluding `.prettierignore` paths).
- Run `npm run lint`, `npm run test:unit`, `npm run verify`, `npm run build`, and (when preparing a PR or touching schemas) `npm run version:check` and `node scripts/pack-schema.mjs --check` before finishing code changes.
- When writing DOM UI code and Vitest (`happy-dom`) tests: stub absent browser APIs (`document.execCommand`, `window.confirm`) inside `try/finally`, assign `selectEl.value` explicitly after `innerHTML` re-renders, call `Hub.reload()` after `Hub.boot()` when asserting Home re-renders (`home.onArg` short-circuits `onHash` if `current === 'home'`), register a local `file` adapter when testing inactive remote sync adapters, and reset `modalStack`, `document.documentElement.dataset`, `connection.setOffline(true, false)`, and module-level registries in `afterEach`.
- Preserve existing smoke-test selectors (`scripts/checks/smoke-test.mjs`) unless intentionally updating both UI and smoke test together. Note clearly in reports when Playwright `npm run smoke` cannot run locally.
