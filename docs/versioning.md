# Versioning

DevHub uses [Semantic Versioning](https://semver.org/): **MAJOR.MINOR.PATCH**. Version **1.0.0** is the first stable release. Builds `0.2.0` to `2.5.1` were development builds before the repository became public. Their notes sit at the bottom of `CHANGELOG.md`.

A version number is a promise to DevHub users:

- **Patch** (`1.4.2 → 1.4.3`): "Update safely. Nothing new changes, and nothing breaks."
- **Minor** (`1.4.2 → 1.5.0`): "New features are available. Your existing work continues to work."
- **Major** (`1.4.2 → 2.0.0`): "Read the notes first. A feature that you use changed or no longer exists."

Do not ask "how large was the change?" Ask "**what must an existing user do, or what do they lose, after an update?**" A one-line change that blocks old backups is major. A 3,000-line new tool is minor.

---

## 1. Know what users depend on

These are DevHub's public surfaces: the things users, their files, or other people's packs and tools rely on. Breaking any of them is a major change.

| Surface                               | Where it lives                                                                                       | Why users depend on it                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Data file and backups**             | `DevHub.data` (`format: 2`), `devhub-data.json`, exported backups, `src/core/storage.js`, `merge.js` | Users store tasks, notes, and snippets there. They may sync between machines that run different versions. |
| **Browser storage**                   | `localStorage` and IndexedDB keys (`devhub:data`, prefs, file-scoped setup)                          | Setup and data survive an update only if new builds read the old keys.                                    |
| **Style Pack schema**                 | `schema/devhub-pack.schema.json`, `src/core/theme-schema.js` (`schemaVersion` 1 to 3)                | Users write, share, and import packs.                                                                     |
| **Custom tool schema and script API** | `src/core/tool-schema.js` (`TOOL_SCHEMA_VERSION`), the sandbox API in `docs/building-tools.md`       | Users write and share tools whose scripts call this API.                                                  |
| **Platform API**                      | `DevHub.register`, `DevHub.send`, `homeWidgets`, `detect`, `palette` (`API_VERSION`)                 | Built-in and custom-build tools call this API.                                                            |
| **Build config and CLI**              | `devhub.config.json`, `presets/`, `npm run devhub` flags, connection modes, and CSP                  | Users keep custom builds and scripts that call the CLI.                                                   |
| **Sync adapters**                     | File, Gist, and REST/WebDAV formats and settings                                                     | Every machine reads the synced file, possibly on different versions.                                      |
| **Addresses and habits**              | `#/<tool>/<arg>` links, tool ids, keyboard shortcuts, `?safe-style=1`                                | Users keep bookmarks, habits, and links in external docs.                                                 |
| **Tools and themes that exist**       | The built-in tool and theme list                                                                     | A user may depend on a tool or theme every day.                                                           |

Anything not in this table (internal modules, CSS class names, DOM structure, test helpers, file layout) can change in any release.

---

## 2. The checklist

Review every change since the last release. Answer these questions in order. **The first "yes" decides the bump. The highest result wins.**

**Major. Does an existing feature stop working, or must a user act?**

1. Does a data file, backup, or synced file from this version fail or lose data in the previous version? Does an old file fail in this version?
2. Does a valid Style Pack or custom tool fail to import, or change unexpectedly?
3. Does an existing Platform API call, script API call, or `devhub.config.json` option fail or change meaning?
4. Did you remove or rename a built-in tool, theme, kit, preset, sync adapter, CLI flag, or connection mode without an alias?
5. Do existing `#/tool` links, tool ids, or keyboard shortcuts now open a different view or do nothing?
6. Does an offline build now make network requests, or do privacy defaults become weaker (for example, does DevHub save inputs)?

**Minor. Is there a new feature to use?**

7. Did you add a new tool, kit, theme, preset, sync adapter, setting, shortcut, or CLI flag?
8. Can packs, custom tools, or the Platform API do something new (new schema fields, API methods, components)? Old packs and tools must still work unchanged.
9. Does an existing tool gain a visible new ability (new formats, languages, or modes)?
10. Did you deprecate an item (it still works, but shows a warning)? Deprecation is minor. Removal is a later major release.

**Patch. Otherwise.**

11. Bug fixes, including fixes that make DevHub match its docs.
12. Performance, accessibility, and contrast fixes, or copy and layout edits with no new option.
13. Docs, tests, CI, refactors, and dev dependency updates.
14. Security fixes, unless the fix breaks a public surface. If it does, bump major and explain why in the notes.

### When it is a judgment call

- **"It was a bug, but users relied on it."** If the fix changes saved data, pack output, or tool output, treat it as major. Otherwise treat it as a patch and note what changed.
- **A data format change with a migration.** If the new build upgrades old files and the old build reads new files, it is minor. If the old build cannot read new files, it is major.
- **New optional schema fields** that older builds ignore are minor. New **required** fields are major.
- **Changed defaults** (default theme, default preset, Offline state) are minor if the user's saved choice still wins. They are major if they override the user's choice.
- **Visual redesigns** are minor if every option stays reachable. They are major only if they remove a setting or option.
- **Shortcuts:** Adding one is minor. Changing or removing one is major unless the old key still works.
- **Uncertain between two levels?** Select the higher one. A surprise in a patch harms users more than a cautious minor.

---

## 3. Examples

| Change                                                                                 | Bump  | Why                                              |
| -------------------------------------------------------------------------------------- | ----- | ------------------------------------------------ |
| Regex tester no longer freezes on a catastrophic pattern                               | Patch | Bug fix, nothing new to learn                    |
| Tool switching 40% faster on slow laptops                                              | Patch | Performance                                      |
| Fix contrast of faint text in Solarized Light                                          | Patch | Accessibility fix                                |
| Update Vite, ESLint and Vitest                                                         | Patch | Dev tooling only                                 |
| New "JWT → curl" button in the JWT tool                                                | Minor | New ability in an existing tool                  |
| New Protobuf decoder tool in the Transform kit                                         | Minor | New tool                                         |
| Style Pack v3 gains an optional `effects.noise` field                                  | Minor | Old packs unaffected, and older builds ignore it |
| New `DevHub.notify()` method for tools                                                 | Minor | New API, nothing removed                         |
| Mark the `nord-light` theme id as deprecated in favor of `polar-daylight` (both work)  | Minor | Deprecation                                      |
| Data file `format: 3` that 1.x builds cannot open                                      | Major | Old builds break on new files                    |
| Remove the Mock data tool                                                              | Major | Removes something users may rely on              |
| Rename tool id `encode` to `codec` with no redirect                                    | Major | Breaks `#/encode` links and custom build configs |
| Custom tool scripts lose access to `helpers.net.request()` or `helpers.secrets.totp()` | Major | Breaks existing shared tools                     |
| Change `Alt+S` from split pane to save                                                 | Major | Changes a shortcut people already use            |
| Style Pack `schemaVersion: 1` packs no longer import                                   | Major | Breaks existing packs                            |

If one release holds three patches and one minor change, it is a minor release. One major change makes the whole release major.

---

## 4. Writing it down

Every change gets a line in `CHANGELOG.md` for users. State what changes for users, not which file moved. Major releases start with a **Breaking changes** list. For each item, state what breaks and what the user must do. Example: "Packs with `schemaVersion: 1` no longer import. Open them in Style Studio and export again to upgrade."

Prefer an additive path when it is cheap. Keep an alias, accept the old field, or migrate old data on load. That turns potential majors into minors and keeps breaking changes grouped together.

---

## 5. Where the version appears

| Place                                  | Form                                   | Example              |
| -------------------------------------- | -------------------------------------- | -------------------- |
| `package.json` and `package-lock.json` | `X.Y.Z`                                | `1.2.0`              |
| `CHANGELOG.md` section heading         | `## X.Y.Z`                             | `## 1.2.0`           |
| Git tag                                | `vX.Y.Z`                               | `v1.2.0`             |
| GitHub Release title                   | `DevHub vX.Y.Z`                        | `DevHub v1.2.0`      |
| Release files                          | `DevHub.html` and `DevHub-vX.Y.Z.html` | `DevHub-v1.2.0.html` |
| In the app (Data & Sync, Customize)    | `vX.Y.Z`                               | `v1.2.0`             |

Style Packs, custom tools, and the data file have their own `schemaVersion` or `format` numbers. Those numbers change only when that format changes. They are independent of the DevHub version. Raising one in a way older builds cannot read is a major DevHub release.

---

## 6. Branches and releases

DevHub has two long-lived branches:

- **`dev`** is the default branch. Start all work from `dev`. Open your pull request into `dev`.
- **`main`** holds released code only. It accepts pull requests from `dev` alone. Every merge into `main` is a release.

```
feature/fix branch ──PR──▶ dev ──release PR──▶ main ──▶ tag vX.Y.Z + GitHub Release
```

**Contributors never change the version.** Each pull request into `dev` adds one or more lines under `## Unreleased` at the top of `CHANGELOG.md`. Each line describes what changes for DevHub users. The **Changelog** check fails a PR that changes the version or adds no notes. For an internal change (tests, CI, docs), a maintainer adds the `skip-changelog` label. Merging into `dev` releases no version. It only updates the [Dev build](development-and-testing.md#dev-build) pre-release.

**The maintainer decides when to release and selects the version number:**

1. Read the `## Unreleased` notes on `dev`. Check each note against section 2. The highest result is the bump.
2. Create a branch from `dev`. Run `npm run release:prepare -- <patch|minor|major>` (or an exact version such as `1.4.0`). The script moves Unreleased notes under `## X.Y.Z` and sets the version in `package.json` and `package-lock.json`.
3. Add a one-line summary under the new heading. For a major release, add a **Breaking changes** list (section 4). Merge that branch into `dev` as `Prepare vX.Y.Z`.
4. Open a pull request from `dev` into `main` titled `Release vX.Y.Z`. Merge it with a merge commit (not squash) so `dev` and `main` share history. CI tags `vX.Y.Z` and publishes the GitHub Release with `DevHub.html` and the section notes.

The **Changelog** check on `main` rejects pull requests from any branch other than `dev`. It also rejects pull requests that do not raise the version. Release when the Unreleased notes are ready to ship. You can release right away for an important fix, or batch several changes together.

**Urgent fixes** follow the same path. Fix on a branch from `dev`, merge into `dev`, then prepare and release a patch. Do not create tags or releases by hand. If someone pushes a tag by hand, CI checks that it matches `package.json` before it releases.
