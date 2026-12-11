---
description: DevHub architecture, security, UX, Windows formatting, and verification guardrails.
---

# DevHub Agent Guidelines

## Git & Branches

- Before starting any multi-file feature or revamp, run `git fetch origin --tags` and compare local `HEAD` against `origin/main` so work never starts from a stale local checkout.
- Do not bump `package.json` or `package-lock.json` versions during normal feature work; pushing an untagged version to `main` triggers `.github/workflows/build.yml` to tag and publish a GitHub Release automatically.

## Security, Privacy & CSP Invariants

- Never remove `worker-src blob:` from `buildCsp()` in `scripts/config.mjs` (required by the Regex tester anti-ReDoS worker).
- Preserve strict `connect-src 'none'` on offline-locked presets (`minimal`, `web`, `node`), allowlist CSP on `connected-gist`, and runtime Offline-by-default network guarding (`network-offline`) on online-capable builds.
- Never write tool inputs (passwords, tokens, secrets) or sync credentials (`sync-*-cfg`) into exported backups (`DevHub.data`) or build configs (`devhub.config.json`).

## UI & Customization Standards

- Keep interactive UI workflows zero-CLI for end users; tuck technical diagnostics or niche sync adapters (e.g., Custom HTTP/WebDAV) under a collapsible **Advanced** section.
- Make implicit runtime behavior explicit in the UI (e.g., show which Light/Dark theme pair a toggle targets, keep `Follow system` unlabeled with unrelated active theme names, and separate runtime View Presets from compiled build presets).

## Code & Test Verification

- When refactoring or extracting modules (such as moving widgets between tools), verify exact exported method names and return shapes against the source files rather than assuming facade wrappers match.
- On Windows (`core.autocrlf=true`), NEVER run repo-wide `npm run format` (`prettier --write .`) over untouched files. Instead, run `npx prettier --write` / `--check` only on files modified or created in the task (excluding `.prettierignore` paths).
- Run `npm run lint`, `npm run test:unit`, `npm run verify`, and `npm run build` before finishing code changes. When adding DOM widget tests in Vitest (`happy-dom`), stub browser APIs absent from `happy-dom` (such as `document.execCommand`) inside `try/finally`.
- Preserve existing smoke-test selectors (`scripts/smoke-test.mjs`) unless intentionally updating both UI and smoke test together. Note clearly in reports when Playwright `npm run smoke` cannot run locally.
