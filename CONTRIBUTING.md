# Contributing to DevHub

Thanks for helping. Bug reports, tool ideas, Style Packs and pull requests are all welcome.

## Reporting a bug or asking for a feature

Open an issue and pick the template that fits. For a bug, say which browser you use, which DevHub version
(shown at the bottom of the **Data & Sync** page in Customize) and how to make it
happen. Please don't paste real tokens, passwords or private data into an issue: DevHub is built to keep
that kind of data on your machine.

Found a security problem? Don't open a public issue. See [SECURITY.md](SECURITY.md).

## Setting up

Requires Node.js 20 or newer (CI uses Node 22).

```sh
npm install
npm run dev        # live-reloading dev server at http://localhost:5173
npm run build      # builds dist/DevHub.html
```

The guides in [`docs/`](docs/README.md) explain how DevHub is built. Start with
[architecture](docs/architecture.md), then [building tools](docs/building-tools.md) or
[building themes](docs/building-themes.md).

## Making a change

1. Fork the repo and branch from `main`.
2. Keep each pull request to one change. A new tool goes in `src/tools/<id>/` (`npm run new-tool` scaffolds it).
3. Bump the version, following [Versioning](docs/development-and-testing.md#5-versioning): `package.json`, `package-lock.json` (`npm version <x.y.z> --no-git-tag-version` does
   both), and add a matching section at the top of `CHANGELOG.md`, headed `## x.y.z`, that says what changed for users.
   Merging a version that has no release yet publishes it automatically. `npm run version:check` checks the bump.
4. Run the checks CI runs:

   ```sh
   npm run lint
   npm run format:check
   npm run test:unit
   npm run verify
   npm run build && npm run smoke   # smoke needs Playwright's Chromium
   ```

   CI also checks the version bump and performance budgets, and lists screens that look different.
   A maintainer may need to approve CI before it runs on your first pull request.
   [docs/development-and-testing.md](docs/development-and-testing.md) explains each one.

5. Open the pull request and fill in the template.

## Ground rules

DevHub's promise is that it works offline and never leaks what you paste into it. Changes must keep that:

- No network calls unless the user turned DevHub online, and nothing that weakens the Content-Security-Policy
  on offline builds.
- Never store tool inputs such as passwords, tokens or keys, and never put them in backups or exports.
- No new runtime dependencies without a good reason. Everything ships inside one HTML file.

[AGENTS.md](AGENTS.md) lists the finer rules (CSS layers, accessibility, contrast, tests). They apply to
human contributors too.

## Licensing of contributions

DevHub is under the [MIT License](LICENSE). By contributing, you agree that your contribution is released
under it too.
