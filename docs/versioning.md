# Versioning

DevHub uses [Semantic Versioning](https://semver.org/): **MAJOR.MINOR.PATCH**, starting at **1.0.0**, the first stable release. Builds numbered 0.2.0 to 2.5.1 were development builds from before the repository was public. Their notes are at the bottom of `CHANGELOG.md`.

A version number is a promise to the people who use DevHub:

- **Patch** (`1.4.2 → 1.4.3`): "Update without thinking. Nothing new to learn, nothing breaks."
- **Minor** (`1.4.2 → 1.5.0`): "There's something new. Everything you have keeps working."
- **Major** (`1.4.2 → 2.0.0`): "Read the notes first. Something you rely on changed or went away."

So the question is never "how big was the change?" It's "**what does someone who already uses DevHub have to do, or lose, after updating?**" A one-line change that stops old backups from importing is major. A 3,000-line new tool is minor.

---

## 1. Know what users depend on

These are DevHub's public surfaces: the things users, their files, or other people's packs and tools rely on. Breaking any of them is a major change.

| Surface                               | Where it lives                                                                                       | Users depend on it because…                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Data file and backups**             | `DevHub.data` (`format: 2`), `devhub-data.json`, exported backups, `src/core/storage.js`, `merge.js` | Their tasks, notes and snippets live there, sometimes synced between machines running different versions. |
| **Browser storage**                   | `localStorage` / IndexedDB keys (`devhub:data`, prefs, file-scoped setup)                            | Their setup and data survive an update only if new builds still read the old keys.                        |
| **Style Pack schema**                 | `schema/devhub-pack.schema.json`, `src/core/theme-schema.js` (`schemaVersion` 1 to 3)                | People write, share and import packs.                                                                     |
| **Custom tool schema and script API** | `src/core/tool-schema.js` (`TOOL_SCHEMA_VERSION`), the sandbox API in `docs/building-tools.md`       | People write and share tools, and their scripts call that API.                                            |
| **Platform API**                      | `DevHub.register`, `DevHub.send`, `homeWidgets`, `detect`, `palette` (`API_VERSION`)                 | Built-in and custom-build tools are written against it.                                                   |
| **Build config and CLI**              | `devhub.config.json`, `presets/`, `npm run devhub` flags, connection modes and CSP                   | People keep custom builds and scripts that call the CLI.                                                  |
| **Sync adapters**                     | file, Gist and REST/WebDAV formats and settings                                                      | A synced file is read by every machine, possibly on different versions.                                   |
| **Addresses and habits**              | `#/<tool>/<arg>` links, tool ids, keyboard shortcuts, `?safe-style=1`                                | Bookmarks, muscle memory and links in other people's docs.                                                |
| **Tools and themes that exist**       | the built-in tool and theme list                                                                     | Someone may use a tool or theme every day.                                                                |

Anything not in this table (internal modules, CSS class names, DOM structure, test helpers, file layout) can change in any release.

---

## 2. The checklist

Go through every change since the last release and answer these in order. **The first "yes" decides, and the highest result across all changes wins.**

**Major. Does anything a user already has stop working, or need them to act?**

1. Will a data file, backup or synced file written by this version fail to load, or lose data, in the previous version? Or will one written by the previous version fail here?
2. Will a Style Pack or custom tool that imports today be rejected, or look or behave differently in a way its author didn't choose?
3. Does a Platform API call, custom tool script API or `devhub.config.json` option that worked before now fail or mean something else?
4. Is a built-in tool, theme, kit, preset, sync adapter, CLI flag or connection mode removed or renamed, with no alias left behind?
5. Do existing `#/tool` links, tool ids or keyboard shortcuts now go somewhere else or do nothing?
6. Does an offline build now make network requests, or do privacy defaults get looser (for example, inputs start being saved)?

**Minor. Is there something new to notice or use?**

7. Is there a new tool, kit, theme, preset, sync adapter, setting, shortcut or CLI flag?
8. Can packs, custom tools or the Platform API do something they couldn't before (new schema fields, API methods, components)? Old packs and tools must still work unchanged.
9. Does an existing tool gain a visible new ability (new formats, languages or modes)?
10. Is something deprecated (still works, now warns)? Deprecation is minor, and the removal is a later major.

**Patch. Otherwise.**

11. Bug fixes, including fixes that make DevHub match its docs.
12. Performance, accessibility and contrast fixes, copy and layout polish that adds no new option.
13. Docs, tests, CI, refactors, and dev dependency updates.
14. Security fixes, unless the fix itself breaks a surface (then major, and say why in the notes).

### When it's a judgment call

- **"It was a bug, but people relied on it."** If fixing it changes saved data or a pack or tool's output, treat it as major. Otherwise it's a patch, and the notes say what changed.
- **A data format change with a migration.** If the new build upgrades old files automatically **and** the old build can still read the new files, it's minor. If the old build can't read the new files (for example, sync between two machines on different versions breaks), it's major.
- **New optional schema fields** that older builds ignore are minor. New **required** fields are major.
- **Changed defaults** (default theme, default preset, Offline on or off) are minor if the user's saved choice still wins. They're major if they override what the user chose.
- **Visual redesigns** are minor if nothing moves out of reach, and major only if they remove a setting or option.
- **Shortcuts:** adding one is minor. Changing or removing one is major, unless the old key still works alongside the new one.
- **Not sure between two levels?** Pick the higher one. A surprise in a patch costs users more than a cautious minor.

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
| Mark the `nord-light` theme id as deprecated in favour of `polar-daylight` (both work) | Minor | Deprecation                                      |
| Data file `format: 3` that 1.x builds can't open                                       | Major | Old builds break on new files                    |
| Remove the Mock data tool                                                              | Major | Removes something users may rely on              |
| Rename tool id `encode` to `codec` with no redirect                                    | Major | Breaks `#/encode` links and custom build configs |
| Custom tool scripts lose access to `ctx.copy()`                                        | Major | Breaks existing shared tools                     |
| Change `Alt+S` from split pane to save                                                 | Major | Changes a shortcut people already use            |
| Style Pack `schemaVersion: 1` packs no longer import                                   | Major | Breaks existing packs                            |

If one release holds three patches and one minor change, it's a minor release. One major change makes the whole release major.

---

## 4. Writing it down

Every change gets a line in `CHANGELOG.md`, written for users: what changed for them, not which file moved. Major releases start with a **Breaking changes** list that says, for each change, what breaks and what to do about it, for example: "Packs with `schemaVersion: 1` no longer import. Open them in Style Studio and export again to upgrade."

Prefer an additive path when it's cheap: keep an alias for a renamed tool id, accept the old schema field alongside the new one, or migrate old data on load. That turns would-be majors into minors, and lets the real major wait until several breaking changes can ship together.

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

Style Packs, custom tools and the data file have their own `schemaVersion` or `format` numbers. Those change only when that format changes, and they're independent of the DevHub version. Raising one in a way older builds can't read is a major DevHub release.

---

## 6. Branches and releases

DevHub has two long-lived branches:

- **`dev`** is the default branch. All work starts here: branch off `dev` and open your pull request into `dev`.
- **`main`** holds released code only. It takes pull requests from `dev` alone, and every merge into it is a release.

```
feature/fix branch ──PR──▶ dev ──release PR──▶ main ──▶ tag vX.Y.Z + GitHub Release
```

**Contributors never change the version.** Each pull request into `dev` adds one or more lines under `## Unreleased` at the top of `CHANGELOG.md`, saying what changes for people using DevHub. The **Changelog** check fails a PR that changes the version or adds no notes. For a change users can't notice (tests, CI, docs), a maintainer adds the `skip-changelog` label instead. Merging into `dev` releases nothing.

**The maintainer decides when to release and what number it gets:**

1. Read the `## Unreleased` notes on `dev` and run each one through the checklist in section 2. The highest result is the bump.
2. On a branch off `dev`, run `npm run release:prepare -- <patch|minor|major>` (or an exact version such as `1.4.0`). It moves the Unreleased notes under a new `## X.Y.Z` heading and sets the version in `package.json` and `package-lock.json`.
3. Add a one-line summary under the new heading. For a major release, add a **Breaking changes** list (section 4). Merge that into `dev` as `Prepare vX.Y.Z`.
4. Open a pull request from `dev` into `main` titled `Release vX.Y.Z`, and merge it with a merge commit (not squash), so `dev` and `main` share history. CI then tags `vX.Y.Z` and publishes the GitHub Release with `DevHub.html` and the notes from that section.

The **Changelog** check on `main` rejects pull requests from any branch other than `dev`, and pull requests that don't raise the version. Release whenever the Unreleased notes are worth shipping: right away for an important fix, or batch several changes together.

**Urgent fixes** go through the same path: fix on a branch off `dev`, merge into `dev`, then prepare and release a patch. Don't create tags or releases by hand. If a tag is pushed by hand anyway, CI checks that it matches `package.json` before releasing.
