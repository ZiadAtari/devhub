# Changelog

## Unreleased

## 1.2.0

Projects, a recovery key for the secrets passphrase, a shorter Standup and Up Next, a cooler DevHub Light, customizable Tasks columns, nested subtasks, and many fixes that stop lost work, leaked secrets and wrong output.

- **A cleaner look:** **DevHub Light** now uses cool white panels and grey instead of warm paper. The new v1.2.0 screens are redesigned: the project list, **Up Next** and **Standup** on Home, subtasks on the Tasks board, the column manager, and the passphrase controls in **Customize > Secrets**.
- **Recovery key for the secrets passphrase:** when you set a passphrase, DevHub now shows a recovery key once. If you forget the passphrase, the key sets a new one and keeps your saved secrets. If you already have a passphrase, create a key in **Customize > Secrets**. Sync setup in a local `DevHub.html` now warns that other HTML files on your disk can use a saved token unless you set a passphrase.
- **Projects:** keep separate workspaces in one DevHub. Each project has its own tickets, notes, snippets, cURL environments, data file and sync. Custom tools, themes and secrets are shared. Your current data becomes the project **Main** and stays where it is. Switch with the project name above the search box, or with Ctrl+K.
- **Sync no longer overwrites data that it did not read:** DevHub now reads the Gist, server or linked file before each write, and reads the Gist or server when you open it. A first connection combines both copies instead of replacing one. A change of address no longer deletes items. A file or server copy that cannot be read, or that was edited by hand, is no longer overwritten. If browser data is lost, the next sync no longer deletes data from the other copy. A daily note, snippet or ticket description edited in two places keeps both texts. Gist sync works above 1 MB, so Gist builds now also allow `gist.githubusercontent.com`. An imported backup is now sent to the Gist or server.
- **New Standup and Up Next on Home:** both now show only what matters. The standup is a short status with three lists, **Done today**, **Working on** and **Stalled** (blocked, waiting on another ticket, or no update for two working days), with subtasks under their parent ticket. One **Copy** button replaces the Slack, Jira and MD buttons. It copies formatted text with a plain-text fallback. **Up Next** shows **Working on**, **Stalled** and up to three **Next** tickets, without the counters and status chips. The standup no longer lists older finished tickets or Daily Notes. The **Mon–Fri** menu on the standup is now a **Working days** setting in **Customize > Workspace**, and your selection stays.
- **Less lost work and fewer surprises:** JSON, Encode, JWT, curl and Git keep what you typed when you switch tools, a full browser storage now shows a warning that stays, and typing is no longer lost on a quick reload. Restore setup, backup import, sync setup and theme import check what they are given before they change anything. Many smaller layout, keyboard, paste detection, cron, world clock and wording problems are fixed, and DevHub's own dialogs replace the browser's prompt and confirm windows.
- **YAML no longer freezes the page:** in the built `DevHub.html`, any YAML input froze the browser tab, and some valid pnpm and Yarn lockfiles showed an error. This affected **Convert data**, the **Lockfile inspector** and YAML pasted on Home. The build now writes the NUL character as an escape, and the checks fail if a built file holds a raw one.
- **Customizable Tasks workflow columns:** Add, rename, reorder, and delete Board columns from the Tasks `⋯` menu. Map each column to a Backlog, To do, Active, Blocked, or Done role. Migrate tickets with Undo when you delete a column, and undo column edits (add, rename, reorder, role change). Status transitions store the target role so Standup stays accurate after a rename. Data files stay safe to share with DevHub 1.1.0: it shows a ticket from a custom column in the default column with the same role, and the ticket keeps its custom column when you open it in this version again.
- **Tasks and the editor no longer lose or change your text:** **Undo** now reverts only the delete, move or column change it belongs to, and keeps everything you did after it. An open ticket picks up changes from a second tab instead of writing over them, and closes if the ticket was deleted there. Two quick changes in two tabs are both kept, and Home notes no longer overwrite newer text. Text you type such as `__init__.py` or `~/path` stays as typed. Pasted code and diffs go into a code block, plain text stays plain, and large pastes no longer freeze the page. A note or subtask you have not added yet is kept when you close the ticket, and a new ticket with only a priority, date or tag is no longer thrown away.
- **Nested subtasks in Tasks Board and List views:** Expand a recursive subtask tray on Board cards. Each subtask includes a status selector, and orphaned matches show a parent chip. Browse a collapsible tree in List view with single-line rows and connectors. Toggle **Nest subtasks** and **Show archived** from the keyboard-accessible `⋯` menu.
- **Secrets, restore and custom tools no longer lose data:** two open tabs no longer overwrite each other's secrets or remove a passphrase set in the other tab. **Restore setup** keeps imported themes that have images. **Restore built-ins** works when the HTTP request builder was deleted. Saving a new custom tool under an existing name now asks before it replaces the old one, **Save & Open** closes Customize, and Style Studio colour and slider edits can be undone.
- **Compact People and Tags rows in Tasks:** Task cards and list rows show People as overlapping monogram chips and Tags as `#tag` labels on one row. Overflow uses a `+N` counter with tooltips and keyboard-accessible labels.
- **Safer sharing and correct output:** **.env tools** masks every secret line, including multi-line keys, commented-out settings and passwords that contain `@`, and the `.env.example` copy holds no values. **SQL** format keeps `0x1F`, `N'abc'` and non-English names whole. **Diff > Copy as patch** applies cleanly, with or without a final newline. **JWT** keeps large integers exactly. **Clean text** keeps the joiners inside emoji and Persian or Indic words. **Subnet calculator** says when a block mixes public and private addresses. **curl (cmd)** output can no longer run parts of a request body as commands, and keeps `-L`.
- **Rich-text editor code block and undo fixes:** Wrapping a multi-line selection in a code block replaces only the selected lines in place. Typing ```` ``` ```` opens an untyped code block immediately and puts any trailing text inside the block with `spellcheck="false"`. Added `Ctrl/Cmd+Z` Undo and `Ctrl/Cmd+Shift+Z` / `Ctrl+Y` Redo across ticket descriptions and notes.
- **Documentation audit and ASD-STE100 rewrite:** All 25 documentation files (root guides, `docs/`, and `samples/`) were audited against the codebase and rewritten to follow ASD-STE100 rules for clarity and readability. All existing Mermaid diagrams and screenshots are preserved, and the remaining `docs/images/` screenshots are embedded in `docs/network-and-secrets.md`.
- **Fixes in the tools:** Ctrl+Z now brings back the text after Format, Sort, paste formatting or Clear in the JSON, SQL, Markdown and Text tools. The HTTP builder keeps file uploads (`-F`) in every language and reads more curl options correctly. Also fixed: URL parameter edits, `.env`, CSV and JavaScript object conversion, large and invalid input in Diff, impossible dates, `$&` in regex code, Markdown plain text copy, snippet import, commented-out routes, and log problem groups.
- **Layout fixes:** Board subtask boxes are all the same size and keep people and long column names inside the card. The check marks in the Tasks `⋯` menu are visible again. A long code line no longer squeezes the Markdown editor. The HTTP request builder uses one column in a split pane. A wide Tasks List scrolls inside its own area. A JSON filter error no longer covers the query, and very long text wraps in Regex tester, URL inspector and the Git commit preview.
- **Fixes to the new Tasks columns, subtasks and editor:** A subtask under an archived ticket stays on the Board. A column change that finishes tickets (delete and move to Done, a role change to Done, or Reset defaults) now stops the timer and records the done date and history, so Standup shows them. ```` ```js ```` then Enter sets the code block language again. Sync keeps a new column order when the other copy also changed columns.
- **Dev build download:** The new **Dev build** pre-release on GitHub always holds the full `DevHub.html` of the newest merged change, at a link that stays the same. You can try a change before its release.

## 1.1.0

Permission-gated tool networking and an encrypted Secret Vault, HTTP Send with environments, scheduled Home-slot tools, streaming responses, refreshed high-contrast themes, unified Home search, and an accessibility & architecture overhaul.

- **Accessibility, CSS cascade & architecture cleanup:** Tasks and Snippets list items, Kanban cards, linked ticket chips, and sortable table headers are now keyboard-accessible `<button>` controls, and every icon-only button, Snippets input, and Tasks filter/column quick-add carries an `aria-label` (with proper menu ARIA and `Esc`-closes-menu-first handling). Shared `src/lib/` stylesheets now declare `@layer primitives` and tool stylesheets declare `@layer tool` (with mobile overrides in `@layer responsive`). Home adds a visible `<h1>`, multi-line arrow-key navigation in Smart Input, and `Alt+Enter` split-pane launch (also in Command Palette); clicking a hidden-tool recovery link now opens **Customize → Tools**. Workbench tabs preserve Split View on keyboard `Enter`/`Space`, highlight whichever tab is open in Split Pane, and offer an Undo toast when switching to Side Dock. **Customize** preserves keyboard focus across clicks, adds a `All | Dark | Light` theme filter, folds kit filters into a compact dropdown next to Search, adds `Shell` to **Workspace**, and guards preset delete / **Restore setup…** with confirmation and Undo. Actionable Undo toasts now pause on hover/focus with a dismiss button, backup Undo rolls back imported custom style packs, and Tasks' ticket-prefix editor uses a themed dialog instead of `window.prompt()`. Reduced-motion handling replaces the global `0.01ms` kill with targeted rules, the active task timer pulse uses composited `opacity` animation, live canvas tools clean up interrupted pointer/touch drags, and core UI/pack engines (`custom-tools.js`, `tool-builder-ui.js`, `customize-ui.js`, `hub.js`, `pack-v3.js`) are split into smaller acyclic modules with no change in behavior.
- **Tool permissions, Secrets, Network & Tool Builder UX polish:** GitHub Gist and Custom URL sync now ask before switching DevHub Online, and clear buttons confirm before removing credentials. **Customize > Secrets** adds duplicate-name protection, grouped secret kinds, show/hide eye toggles, idle-timeout controls, passphrase rotation, typed-`RESET` recovery, 45s reveal auto-hide without wiping open forms, and a quick-add dialog from **Hash & HMAC** and **JWT**. **Customize > Permissions** makes declared host and secret grants reversible with **Allow** / **Undo**, drops empty built-in grant records, and clarifies **Offline only** badges. **Customize > Network** adds an Online/Offline status toggle, live non-destructive request-log updates with filters, a clearer host-approval prompt (`Esc` dismisses without blocking the session), and labeled **Advanced: CORS Relays**. Network script tools wait for **Run** instead of auto-running on open, show inline recovery buttons (**Set up secret**, **Unlock & retry**, **Go Online & retry**, **Ask again**), and **Home** slots preserve their last valid result when a refresh fails. **Tool Builder** adds a collapsible **Permissions & Home Slot** editor (hosts, structured secret rows, schedule preservation, Home slot width), icon search, grouped pipeline ops, live validation, scroll/focus preservation, unsaved-draft discard confirmation, and safe default focus on import review. **Customize > Tools** overflow menus (`...`) now float cleanly above filtered lists without clipping.
- **Build allowlists read hosts like tool permissions:** in `allowlist` builds, `https://*.example.com` in `connection.allowedHosts` now covers subdomains only, not `example.com` itself, matching the build's CSP and how tool permissions read the same pattern. List `https://example.com` separately if you need it.
- **Script sandbox closed against direct network and storage access (security):** script tools could get around the blocked `fetch` by calling `WorkerGlobalScope.prototype.fetch` or starting a nested Worker, and could open IndexedDB, the Cache API, `BroadcastChannel` and `WebTransport`. All of these are now removed from the worker's global and its prototypes, so a tool can only use the network and saved secrets through DevHub's permission checks. A new smoke test imports a probe tool that tries each way out. New guide: [Network access and secrets](docs/network-and-secrets.md), plus a Privacy section in the README and an updated SECURITY.md.
- **HTTP request builder can send requests:** in builds that let tools use the network, a **Send** button runs the request from DevHub while it's Online and shows the status, time, size, body (JSON pretty-printed) and readable response headers. Each new host is approved once. **Environments** hold `{{name}}` variables (base URL, ids) for the URL, headers, body and basic auth, and a header can use a saved secret as `{{secret:name}}`, which DevHub fills in only toward the hosts that secret is set to be sent to. Tools can declare this kind of secret access with `hosts: "saved"`. Secret declarations are now checked by a module that Minimal builds leave out.
- **Tools on a schedule, with a Home slot:** a script tool can declare `widget` to get a Home slot that shows its latest result (with **Refresh** and **Open**), and `permissions.schedule` (`"5m"`, from 1 minute to 1 day) to run by itself while DevHub is open, visible and, for tools that use the network, Online. The schedule is listed on the review screen with a checkbox and can be turned off or on in **Customize > Permissions**. Scheduled runs never prompt: a host that needs approval or locked secrets show as an error in the slot. Tools with a schedule or slot reopen with the input and fields of their last run. New sample tool: **CI Status** (`samples/tools/ci-status/`) shows GitHub Actions results for your repositories.
- **Streamed answers and live output for tools:** a tool that declares `stream: true` can read a response as it arrives, through `res.chunks()`, `res.lines()`, `res.events()` (server-sent events) or `res.text()`, and stop it with `res.cancel()` or the **Cancel request** button. A stream counts as one request until it ends, waits at most the request's timeout between pieces, and stops after 10 minutes or 10 MB. Script tools can show a result while they keep running with `helpers.show(result)`, and can return `{ markdown }` to show rendered Markdown. New sample tool: **Ask an LLM** (`samples/tools/ask-llm/`) sends text to Anthropic, OpenAI, OpenRouter, Ollama or any OpenAI-compatible server and streams the answer, with the API key kept in Customize > Secrets.
- **Tools can use the network, with your permission:** script tools call `helpers.net.request()` and built-in tools `ctx.net.request()`. DevHub's network broker checks every request first: DevHub must be Online, the tool must hold a grant for the host (tools that let you type an address ask **Let *tool* connect to *host*?** once), and any `{{secret:id}}` in it must be granted and bound to that host. Requests never send cookies, a request with a secret never follows a redirect, and each tool gets at most 4 requests at once, 60 a minute, 60 s each and 10 MB per answer. A new **Customize > Network** page lists the last 200 requests (no headers, queries or bodies) and lets you route a host through your own relay for services without CORS. **JWT** can now fetch an issuer's public keys to verify a token. New sample tool: **npm Latest** (`samples/tools/npm-latest/`). Builds that are offline never include any of this, and `toolNetwork: false` (or `--tool-network off`) leaves it out of online builds.
- **Secret vault:** a new **Customize > Secrets** page keeps API keys, tokens, signing keys and 2FA seeds encrypted in this browser (AES-GCM). They never sync, export or go into backups, and nothing to set up: an optional passphrase locks them after an idle time. The Gist token and Custom URL `Authorization` value now live there too and move over on their own. Script tools can use a secret they declared and you granted through `helpers.secrets` (`totp`, `sign`, `signJwt`, `list`, `has`, `setup`) without ever seeing its value. Hash & HMAC and JWT gain a **Key source** picker to use a saved key instead of typing it. New sample tool: **Authenticator** (`samples/tools/totp/`) shows 2FA codes from saved seeds.
- **Tool permissions:** custom tools can declare a `permissions` block: the hosts they want to reach, the saved secrets they want to use, or `network: "never"` to promise they stay offline. The script review screen lists each host and secret with a checkbox, and only what you leave ticked is granted. Changing a tool's hosts or secrets asks again. A new **Customize > Permissions** page lists every grant with one-click removal and **Revoke all**. Grants stay in this browser and never sync. Password generator, Secrets & IDs, Encode / Decode, Hash & HMAC and Mock data now show an **Offline only** badge.
- **Code cleanup (no change in behaviour):** the shared search behind the Command Palette and the Home box moved out of `hub.js` into `src/core/search.js`; the built-in theme generator reuses the app's colour maths (`color-engine.js`) and shares one validate-and-format step with the sample pack generators (`scripts/lib/pack-file.mjs`); `DevHub.confirmDialog` joins the tool facade, and `docs/building-tools.md` says when a tool may import a core module directly.
- **Home search box:** the box on Home now runs the same search as the Command Palette (tools, tickets, actions, and "Looks like …" suggestions for pasted data) and lists the results under it. Enter opens the highlighted result and never adds a line; Shift+Enter adds one, the arrow keys move, Esc clears. The placeholder says what it searches. Hidden tools are left out of both searches (the palette used to list them as "Hidden"), and searching for one says it is hidden with a link to show it.
- **Built-in themes refreshed:** all built-ins are now Schema v3 packs made by one generator (`scripts/themes/build.mjs`), and every one meets the same contrast bar as DevHub Dark and Light: `--faint`, `--muted`, status and JSON colours at 4.5:1 on every surface, control edges (`--border2`) at 3:1. Nord, Polar Daylight, Catppuccin, Solarized, Braun and CRT Phosphor had secondary text, borders or status colours below that bar and are nudged up without changing hue. Nord, Catppuccin and Solarized now colour code with their own palette guides. DevHub Dark and Light look exactly as before.
- **New built-in themes:** **Solarized Dark** (pairs with Solarized Light) and **High Contrast Light** (pairs with High Contrast). High Contrast marks the active item, menu option and segment with a solid accent block and draws 2px focus rings.
- **Search suggestions stay on top:** an open search suggestion list (Tasks, JSON filter, Logs, ...) or a toolbar menu is lifted above the rest of the tool, so a Style Pack that gives each block of a tool its own layer can no longer paint the board over it. Suggestion lists also follow a pack's `menu` style now.
- **Sample packs 1.1.0 (Botanica, Neon Grid, Prism):** fixed the Tasks search suggestions showing under the board, and card hover lift being overridden: entrance animations no longer hold their end state (`animation-fill-mode: backwards`). Botanica's fern and sprig no longer cover sidebar labels or the Home buttons. Neon Grid's sun sits between the date and the Home buttons, the quick-launch chips are solid over the grid floor, and the light scheme's date is readable. Screenshots regenerated.
- **Sample packs 1.1.1: no pointer glow:** Botanica, Neon Grid and Prism no longer draw a glow or glare that follows the pointer (Prism's holographic foil on cards, Botanica's sunlight/lantern, Neon Grid's cabinet glow and card rings). It washed over the cards and Home panels under the cursor. Hover lifts and icon highlights stay. Screenshots regenerated.
- **Build on Vite 8:** DevHub builds with Vite 8. Built files look the same (all 63 visual-compare screens match), and Low graphics still turns off every blur.
- **YAML (js-yaml 5):** Convert data and the Lockfile inspector use js-yaml 5. When writing YAML, values other parsers would read as booleans (`yes`, `on`, `n`) are now quoted. Empty or comment-only YAML still converts to nothing instead of an error, and big numbers keep their exact digits.
- **Repository rulesets:** `.github/rulesets/` holds importable rulesets for `main`, `dev` and release tags, and the maintainer settings in `docs/development-and-testing.md` are now a full step-by-step setup.
- **Tidier repository:** CI check scripts moved to `scripts/checks/`, the new-tool template to `scripts/templates/`, and tests into `test/core`, `tools`, `lib`, `appearance` and `samples`. Local AI agent folders (`.claude/`, `.agents/`, `.github/skills/` and others) are gitignored and skipped by ESLint. CONTRIBUTING.md now maps the layout.
- **Smoke test:** the task-links check now waits for the debounced save instead of a fixed 150 ms, which made it fail now and then on CI.

## 1.0.0

First stable release, and the first one in the public repository.

- **MIT License:** DevHub is now open source under the MIT License (`LICENSE`).
- **Version numbers start again at 1.0.0:** this is the first stable release. Builds before it were development builds numbered 0.2.0 to 2.5.1, listed below.
- **New release process:** pull requests add notes under `## Unreleased` in this file and don't change the version. The maintainer releases with `npm run release:prepare -- <patch|minor|major>`, choosing the bump with the checklist in the new `docs/versioning.md`. A new **Changelog** check enforces this on PRs.
- **Neutral test pack:** the branded perf/visual test pack is replaced by **Dune** (`test/fixtures/packs/dune.json`), with the same layout, colours and fonts (so perf budgets are unchanged) and no third-party brand name or logo.
- **Third-party notices:** new `THIRD_PARTY_NOTICES.md` credits js-yaml (MIT), the Catppuccin, Nord and Solarized palettes (MIT), and the OFL fonts embedded in the sample and test packs. Built `DevHub.html` files now start with a short comment crediting js-yaml and linking the notices.
- **Contributor files:** `CONTRIBUTING.md`, `SECURITY.md` (private vulnerability reports), issue templates for bugs and tool ideas, and a pull request template.
- **CI for contributors:** the Build workflow becomes **CI**, split into parallel jobs (lint/format/unit, build & smoke, performance, visual changes) with one **CI passed** check to require. Read-only permissions by default, and only the release job, which never runs on PRs, can write. A new push to a PR cancels its older run. Adds Dependabot (monthly, grouped) and CODEOWNERS. `docs/development-and-testing.md` lists the repo settings to turn on once public.
- **AGENTS.md:** matches the new release process.

## Development builds (before 1.0.0)

These builds came before the first stable release and used the old numbering.

### 2.5.1

Faster tool switching and dropdowns on slow machines. Measured at 6x CPU slowdown in headless Chromium against 2.5.0.

- **Tool switches no longer animate the highlight moves (`src/core/hub.js`, `base.css`):** for two frames after a switch, `<html data-switching>` turns off transitions on the sidebar item, tab, pin and the input the new tool focuses. Those 120 ms colour/focus-ring fades repainted the whole freshly rendered tool every frame (~26 paints per switch in DevHub Light). Main-thread work per warm switch: Light 78 → 57 ms, paint 60 → 14 ms; Patchbay and Liquid Glass animate 10 elements per switch instead of 15.
- **Tab bar measures in the next frame (`src/core/workbench.js`):** 2.4.0's active-tab `scrollIntoView` and edge fades forced a full style + layout of the new tool right after it rendered, before late DOM writes (select enhancement, the tool's own updates), so the frame laid it out again. Now done once in `requestAnimationFrame`, and only scrolls when the tab is cut off.
- **Sidebar footer fit ignores per-switch attributes (`src/core/dock-fit.js`):** it re-measured the footer (2 forced layouts) whenever any `<html>` attribute was set, which every switch does (`data-active-tool`). Unchanged values and switch-only attributes are skipped now.
- **Cheaper dropdowns (`src/core/select.js`, `select.css`):** opening + closing a dropdown went from ~330 to ~175 ms of main-thread work. The trigger's border/focus-ring/background no longer fade on open/close (it repainted its whole dialog every frame), and options no longer stagger in one by one (one compositor layer per option); the menu itself still fades and slides in. The `<body>` observer skips added nodes that hold no `<select>` with a tag lookup instead of matching the full selector, and ignores its own wrapping.
- **`perf:slow` reports main-thread work per switch** (`switchTaskAvgMs`, shown as `(N main)`), which is steadier than wall time on CI runners that swing ~2x between runs.

### 2.5.0

Animated, theme- and Style-Pack-aware dropdown menus across DevHub, plus a **People** field and search filtering in Tasks.

#### Enhanced Dropdowns & Style Pack Integration

- **Progressive `<select>` Enhancement (`src/core/select.js`, `src/core/select.css`):** Progressively upgrades `<select class="input">` and `<select class="ghost-in">` across all built-in tools, modals, and Custom Tools into animated `.menu.dh-select-menu` listboxes while keeping the native `<select>` in the DOM for full event, `innerHTML`, and programmatic `.value` compatibility.
- **Unified Search-Bar Motion Language:** Mirrors `.dh-search` / `.dh-sug` choreography with `--fx-ease` / `--dh-menu-dur` entrance glides, rotating `--accent` chevrons, `.has-val` active-filter borders, staggered option reveal, `--accent-weak` selected rows, `<optgroup>` headers, full keyboard navigation + typeahead, automatic viewport bottom/top flip, and modal `.overlay` mounting so `#app.inert` never blocks clicks.
- **Action `.menu` Popovers & Material / Pack Support:** Added matching `dh-menu-in` entrance motion to all `.menu` popovers, added `select` (inheriting from `input`) and `menu.item` (`:on`) to Style Pack v3 (`src/core/pack-v3.js` & `schema/devhub-pack.schema.json`), updated `material-presets.js` (`borders`, `enclosure`, `controls: 'pill'`, `motion`), and preserved automatic `effects.glass` Liquid Glass refraction on dropdown menus while keeping `minimal` under its 410 KB single-file budget.

#### Tasks: People Involved & Search Filtering

- **People Field (`src/tools/tasks/db.js`, `ticket.js`):** Added normalized `people` storage on tickets (`normalizePeople()`, `DB.people()`), a **People** editor input with `<datalist id="tk-peoplelist">` autocomplete in the ticket dialog, and `**People:**` in Markdown/Slack/Jira context copies.
- **Board, List & Exports (`src/tools/tasks/index.js`, `tasks.css`):** Displays `.badge.person` pills on Board cards, adds a sortable **People** column in List view, and includes `people` in CSV exports.
- **Search & Palette Filtering (`src/tools/tasks/index.js`, `src/lib/search-bar.js`):** Added `people:<name>`, `person:<name>`, quoted multi-word names (`people:"Alice Chen"`), `@<name>` matching against `People`, and free-text indexing in both the Tasks search bar (with `people:` + top-people suggestion chips) and the Command Palette.

### 2.4.0

Foundation workbench UX, mobile navigation, split-pane responsiveness, accessibility, and safety upgrades across all themes and Style Packs.

#### Workbench, Split Pane & Home

- **Container-responsive Split Pane (`@container pane`):** `#view` and `#view-split` now act as inline-size containers so Home slots (`Notes`, `Up Next`, `Standup`) and two-column tool layouts adapt cleanly inside narrow split panes without clipping.
- **Active Split-Pane Focus & Keyboard Routing:** Clicking or focusing either split pane highlights it with a `2px` top `--accent` hairline and routes tool `onKey` shortcuts to the active pane. Clicking a Workbench tab already open in Split View focuses or swaps panes instead of closing Split Pane, and `#split-resizer` now supports keyboard (`Arrow`/`Home`/`End`/`Enter`), touch, and vertical drag resizing.
- **Tab Bar Overflow & Shared `Close all` Undo:** Active tabs auto-scroll into view with left/right scroll edge fades, and both the Tab Bar and Command Palette share `workbench.closeAllWithUndo()` (restoring closed tabs and the active split pane).
- **Home `Quick` Shelf & Standup Polish:** Home's `Tool Index` now defaults to a `Quick` shelf backfilled to 6 curated/pinned/recent tools on a wider card grid, `Standup` fits its header (`since <day>` + `Mon–Fri`) and single-row footer (`Notes` + `Slack`/`Jira`/`MD`) cleanly at `1280×800`, and the first-run storage prompt uses calm neutral `.banner-info` styling instead of warning amber.

#### Mobile Experience (`<= 760px`)

- **Labeled Slide-Over Drawer:** Replaced the locked `60px` unlabeled mobile icon rail with a `280px` slide-over drawer featuring a dedicated close button (`#mob-nav-close`), `<main inert>`, `Tab` focus trapping, and opener focus restoration.
- **Mobile Tab Chrome & Touch Targets:** Removed the duplicate Workbench `.topbar` hamburger button, tucked secondary tabbar actions into a `⋯` overflow menu (`#wb-more-btn`), disabled Split Pane chrome on `<= 760px` phones (relying on Workbench tabs), and raised interactive mobile/coarse-pointer controls to `>= 44×44px`.

#### Privacy, Safety & Recovery

- **Centralized Offline → Online Confirmation:** Every path that enables outbound network access (`#conn-badge`, `#cu-net-toggle`, Command Palette `"Switch to Online mode"`, and remote sync adapter activation) now prompts `confirmDialog` via `Hub.confirmGoOnline()` / `Hub.toggleOnlineWithConfirm()`, while switching back to Offline remains instant.
- **Backup, Reset & Built-in Recovery:** Replaced native `window.confirm()` on backup import with an item-summary `confirmDialog` + `Undo` toast, added `confirmDialog` + lossless `Undo` to Appearance and Home Layout resets, moved built-in tool/theme deletion behind `⋯` overflow menus with one-click **Restore built-ins**, and replaced Workspace's orange `Shown` buttons with calmer visibility pills.

#### Accessibility & Contrast

- **Keyboard & ARIA Semantics:** Added a focus-visible `Skip to workspace` link, modal focus trapping + `#app.inert`, semantic `<button>` elements on Home cards, Up Next tickets, and Pack cards, a visible `?` shortcuts button in the sidebar and Command Palette footers, descriptive `aria-label`s, and valid sibling `[role="tab"]` buttons with Arrow/Home/End roving tabindex on `#tabbar` and `Tool Index`.
- **Contrast & Native Controls:** Lifted `--faint` text and explicit `::placeholder` rules to WCAG AA (`>= 4.5:1`), lifted `--border2` control borders to WCAG 1.4.11 (`>= 3:1`), added a visible `.pal-in:focus-within` indicator, eliminated double `<select>` chevrons, isolated `#sidebar` scrollbars and ghost-button hover states inside the dark rail in Light mode, and ensured solid opaque `.modal` surfaces.
- Added `test/core-ux.test.js` covering modal/drawer focus traps, centralized Offline → Online gates, backup/reset/close-all Undo, split-pane focus/routing, roving tablists, and Home Quick shelf backfill.

### 2.3.1

Three sample Style Packs, as references for building your own.

- **New `samples/` folder** with an index (`samples/README.md`). Each sample has the pack JSON, the script that generates it, a README that maps every effect to the field that makes it, and screenshots.
- **Neon Grid:** a synthwave cabinet. A perspective grid scrolls under a striped SVG sun on Home, each tool group lights its own neon colour (`dynamic.kitAccents`), the date flickers on like a sign, a CRT band rolls down the screen. Glow, bloom, grain, vignette and the pointer light.
- **Botanica:** a herbarium by day and a greenhouse at night. Seven generated SVG illustrations (fern, sprig, vine, logo; day and night), a sprig that sways and a vine that grows in (an asset animated through `background-image: inherit`), leaf-cut cards, pollen by day and fireflies at night, Tasks on specimen paper (`tool:tasks`).
- **Prism:** holographic foil on pearl or black opal. Cards turn iridescent under the pointer, a rainbow ring spins round the search box, an opal aurora turns behind the app, and the palette, menus and toasts are glass with strong chromatic aberration.
- Every sample's motion is in `customCss` behind `prefers-reduced-motion` or in `motion`, so Low graphics stops all of it. Measured with `perf:slow` at 6x CPU: all three pass the slow-machine budgets in Full and Low, with zero running animations in Low.
- `test/sample-packs.test.js` checks that each sample imports with no validator warnings and keeps its custom CSS intact. The generators run the same validation and refuse to write a pack that would lose anything on import.

### 2.3.0

Three showcase tools under `samples/tools/`, and live tools can copy text.

- **Easing Lab** (`samples/tools/easing-lab/`): drag cubic-bezier handles or tune a spring, watch the curve play on five UI motions, and copy it as CSS, Web Animations or Tailwind. Springs come out as a CSS `linear()` easing with a matching duration. Paste any `cubic-bezier()`, `steps()` or `linear()` to see it.
- **Flame Graph** (`samples/tools/flame-graph/`): paste collapsed stacks, a `node --cpu-prof` / DevTools `.cpuprofile`, a Chrome Performance export or any trace-event JSON and explore it offline: click to zoom, wheel and drag, regex search with coverage, heaviest-self-time list, colour by package, PNG export, copy a stack.
- **Pixel Inspector** (`samples/tools/pixel-inspector/`): paste or drop a screenshot, measure gaps with edge snapping or drag boxes, pick colours with a loupe and check WCAG contrast, set 2x for Retina screenshots, and save the screenshot with your measurements drawn on it. The last screenshot is kept on the device.
- Each sample has its readable script, a `build.mjs` that makes the importable JSON, screenshots and a README listing which DevHub features it uses. Import the JSON from Customize → Tools → Import tool. `test/samples.test.js` checks that every sample validates and matches its source.
- **A live tool's frame can return `copy: 'some text'`** to copy text (a CSS value, a hex colour, a stack). Images still copy as before. Documented in docs/building-tools.md.
- ESLint checks `samples/`: build scripts as Node, tool scripts as Worker scripts with a top-level `return`.

### 2.2.3

Liquid Glass gets its refraction back, its toasts are readable, and new tickets open faster.

- **Liquid Glass bends the sidebar, Home slots, search bar, clock and tool cards again.** Since 2.0 only dialogs, menus and toasts refracted unless a pack set `effects.glass.refract`, so the pack's sidebar and cards were plain frost. The pack (1.1.0, in the project files and `test/fixtures/packs/liquid-glass.json`) now sets `refract` to its big surfaces; chips and the solid primary button stay frosted. Re-import it from Customize to get the change.
- **Lenses only go to surfaces on screen.** The glass runtime now watches which targets are visible and gives lenses to those, up to 48 at once (it was the first 16 in the page, on screen or not, so a grid of 42 tool cards was half bent, half flat). Off-screen surfaces keep the frost rule until they scroll into view, and equal-size cards still share one displacement map. Low graphics is unchanged: glass is solid there.
- **`effects.glass.refract` is documented** in docs/building-themes.md §5.4, with the budget and a note on toast text.
- **Liquid Glass toasts are readable.** Toasts use inverted colours by default, which on the pack's glass gave near-white text on white in light mode and near-black on smoky glass in dark mode. The pack now sets the toast text to its ink colour.
- **Error toasts keep their red in every pack.** A pack's toast background and text colour now skip `.toast.error`, like the tone classes on chips and badges.
- **A new ticket opens about twice as fast.** At 6x CPU slowdown, the time from clicking New to the dialog on screen went from 128 to 64 ms (Liquid Glass: 184 to 120 ms). The side panel and the checklist and activity sections are added one frame after the title and description, under the dialog's fade-in; the board no longer redraws behind the dialog (it updates when the dialog closes, as it did for edits); and the editor's one-off `execCommand` setting waits for the first focus instead of forcing an extra style and layout pass while the dialog is built.
- `npm run perf:slow` also reports and budgets the click-to-first-paint time of a new ticket (Event Timing), and lists each tool switch in `--json` output. `npm run perf`'s Liquid Glass budgets follow the pack: at most 48 glass elements on Home, and a looser local-only Studio frame time, because headless Chromium draws the sidebar lens without a GPU. For the same reason `perf:slow` allows Liquid Glass (Full) 1100 ms per tool switch instead of 450 and 140 ms of main-thread work per key instead of 60: the sidebar lens about doubles switch time without a GPU, and GitHub's runner measured the same commit at 44 and 92 ms/key. Low graphics keeps the normal budgets.
- **While a dialog is open, only the dialog's glass refracts.** The page behind the scrim keeps its frost, which saves a displacement pass per frame while you type in a ticket.
- `perf:slow` counts typing saves per 250 ms batching window instead of per key. When keys arrive slower than the window (Liquid Glass on CI types at ~225 ms/key), one save per key is still batched, and the old per-key limit failed `main` and PRs at random. Writing on every keystroke still fails.

### 2.2.2

A safety net in CI, so fast releases don't bring back slowness or visual breakage.

- **Every PR now runs the performance budgets.** `npm run perf` (normal speed) was in the repo but CI never ran it. It now runs on every PR, together with a new slow-machine check.
- **New slow-machine check, `npm run perf:slow`.** It slows the CPU down 6x, like a weak laptop, and runs the default Light theme, Press, Patchbay and Liquid Glass in Full and Low graphics. It times boot, switching tools, opening a new ticket, the main-thread work per key typed in it and the command palette, and it counts what made earlier releases stutter: endless animations, elements animated by a tool switch, blurred dialog backdrops and saves per keystroke. In Low graphics nothing may animate or blur. Counts have exact limits. Times have loose limits that only catch big regressions. Run on the 2.0.1 build, it fails on the blurred dialog backdrop and the missing Low graphics mode, the two problems fixed in 2.0.2 and 2.0.3.
- **Every PR gets a visual compare.** `npm run visual:compare` screenshots the base branch and the PR in the same browser: 9 themes, packs and Low graphics setups × 7 screens (Home, JSON, Tasks, Log analyzer, package.json, the command palette and a ticket). The job summary lists every screen that changed, and the `visual-report` artifact has before, after and diff images. It doesn't fail the PR, because restyles are often intended. The version label and the clock are pinned so they never count as a change.
- `scripts/perf.mjs` takes `--time-scale` (or `PERF_TIME_SCALE`) to loosen its time budgets on slower machines. CI uses 1.6, because GitHub's runners are about 1.5x slower than the machine the budgets were set on. With a time scale, the Style Studio check gates on main-thread work per slider input, not on frame time, which jumps a whole frame at a time on shared runners. Count budgets never scale.
- On a push to `main` the perf checks only warn, so they never hold back a release.
- The Press pack is now a test fixture (`test/fixtures/packs/press.json`).

### 2.2.1

Sidebar footer fixes.

- **The sidebar footer stays in view.** Only the tool list scrolls now, so the theme toggle, Customize, the connection badge and the storage status are always at the bottom of the sidebar, however long the tool list is.
- **Collapse or expand every tool group at once:** Alt+click (or Shift+click) a group label, or use "Collapse all tool groups" / "Expand all tool groups" in `Ctrl/Cmd+K`.
- **The Online/Offline badge and the storage status always fit on one row**, in every pack. When a pack's type (uppercase mono, wide letter spacing, such as Press) makes them wider than the sidebar, the connection badge shows just its icon, then the storage status does too if needed. Their colours, tooltips and screen-reader labels still say what they are. The fit is measured, and it updates when you switch theme or pack, resize, or a label changes.
- **Customize and the theme toggle are readable on dark sidebars again** in themes whose controls are styled for the light canvas (Wild Braun Light's keycap buttons drew them dark on dark).

### 2.2.0

Every tool now follows the active Style Pack, not only the app chrome.

- **Tools use the shared parts packs restyle.** The ticket's Start working button is a normal button; the ticket description and activity note boxes are editors that take the pack's input style (and its focus style while you type); the package.json, .env, npm scripts, tsconfig and lockfile findings are alerts; the Log analyzer's level counters, timeline, level labels and log view use stats, a panel, badges and the code style; Tasks board cards follow the pack's cards; regex flags are a normal segmented control; cron fields and world clock cards are tiles. Route methods, tags and the Node tools' small labels are badges.
- **Every hardcoded corner radius in tools now uses the radius tokens**, so square packs like Press are square everywhere. New `--radius-pill` token for pill shapes: it turns square when a pack's corners are square (4px or less).
- **New pack parts:** `badge`, `alert`, `stat` (with `:on`), `editor`, `ticket`, `segment.group` and `table.head`. Until a pack styles one, it follows a broader part (`chip`, `panel`, `card`, `input`), so existing packs (Press, Patchbay, Dune, Liquid Glass) reach the tools without changes. See docs/building-themes.md §5.1.
- **Toned elements keep their meaning colours.** A pack's background and text colour for chips, badges, alerts and stats skip elements marked error, warning, ok, info or accent; their radius, border and font still follow the pack. Before this, a pack's chip background hid the red of "4 errors".
- Selected and active states that tools draw (working ticket, linked tickets, world clock "you", log level filter) now use outlines, so a pack's border can't hide them.
- Fixed: the Log analyzer's `mark` highlight style leaked into every tool.
- docs/building-tools.md §2.4: how to style a tool so packs reach it.

### 2.1.0

Style Packs can react to the pointer.

- **New `effects.pointer` effect plugin.** It sets `--mx`/`--my` (pointer position) on `#app`, and `--lx`/`--ly` (position inside) plus `data-lit` on the card, slot, input, panel or button under the pointer, so a pack can draw a spotlight, a crosshair or edges that light up with plain CSS. The properties don't inherit, so moving the pointer restyles only `#app` and one surface, at most once per frame. Off in Low graphics and Safe Style mode. See docs/building-themes.md §5.4.
- Made for the new **Press** pack (tuxedo brutalist: oxblood ticker, stamped slabs that press in on hover, a drafting crosshair that follows the pointer), which is shared as a pack file rather than built in.

### 2.0.3

Low graphics mode for slower computers.

- **New Low graphics setting** (Customize → Appearance → Performance, or `Ctrl/Cmd+K` → "Turn on low graphics"). It turns off animations and transitions, blur, text shadows, dialog shadows and Style Pack effects (glow, grain, vignette, liquid glass), and gives glass surfaces their solid colour so text stays readable. Colours, fonts and layout stay the same. The setting is saved per browser, and `?graphics=low` or `?graphics=full` in the URL overrides it for one visit.
- Why it helps: since 0.8, 310 elements are animated instead of 57, and each one restyles and repaints for every frame it moves. With the CPU slowed 6x, switching tools costs this much in Low graphics compared with Full:
  - Repainting: 73% less, lower than 0.8.
  - Restyling: 62% less.
  - Layer updates: 68% less.
- Smaller fixes:
  - Opening a ticket no longer forces an extra full-page layout when the editors are set up.
  - Closing a dialog gives focus back after the close has painted.
  - A slow `:has()` rule on Home tool cards is now a class.
- Effect plugins can provide `lowCss(cfg, ctx)` to give a cheap stand-in in Low graphics.

### 2.0.2

Smoother dialogs and typing on slower machines.

- **Dialogs no longer blur the page behind them.** The backdrop blur behind every dialog (tickets, Customize, imports) was redrawn on every animation frame and every keystroke. On a CPU slowed 6x, typing in a ticket took about 150 ms per key and dialogs opened in a few stuttering frames. Without it, typing takes about 30 ms per key and the open animation gets about twice as many frames. The dim scrim stays (slightly darker in light themes). Packs that want blur can still add it with `effects.backdrop` or glass.
- **Saving while you type is batched.** Every change to tickets, notes or custom tools used to rewrite the whole saved document to browser storage straight away, once per keystroke. Changes still apply at once but are written about 250 ms after you stop, and always when the tab is hidden or closed. The linked data file is unchanged.
- **Switching tabs doesn't rebuild the tab bar.** Clicking a tool or tab only moves the highlight unless tabs were opened, closed or renamed.

### 2.0.1

UI/UX polish, Style Pack & core reliability fixes, and comprehensive open-source documentation.

#### UI & UX Polish

- **Global dropdowns:** Replaced cramped native `<select>` carets with a crisp, theme-aware inline SVG chevron and balanced padding across `select.input`, `.sm`, and Home layout controls (preserving backgrounds across material wells presets).
- **Expanding search bars & suggestions:** Added a shared `src/lib/search-bar.js` control (`initSearchBox`, `attachSearchSuggestions`) with compact default widths, smooth focus-expand transitions, inline clear (`×`), and staggered animated filter/query chips across Tasks, JSON filter, Error & status codes, Cheat sheets, Logs, Routes, Profile viewer, Lockfile inspector, and Snippets.
- **Customize → Tools declutter:** Unified the tools list chrome, replaced bright accent `Shown` buttons with calm status pills, revealed bulk actions contextually on selection, distinguished `Import tool` from `Export setup` / `Restore setup…`, and moved CLI `Build config` (`devhub.config.json`) under a plain-English collapsible **Advanced: Custom HTML build (CLI)** section.

#### Fixes

- **Security, trust & sync:** Audited and fixed per-scheme `customCss` capability gating and stripping (`capabilities.js`, `pack-engine.js`, `customize-ui.js`, `themes.js`), remote sync retry recovery after transient `'error'` states (`connection.js`), `isLocalUrl(URL)` handling, `rest` URL validation without stranding Online mode, stale `dataBase` cleanup in `dataFile.unlink()`, and `Hub.exportBuildConfig()` fallback to `'system'` when a custom pack is active.
- **Core shell & merge:** Redirected to Home when the active tool is removed, preserved hash `arg` on `Hub.reload()`, fixed stale split-pane headers and hidden-tool filtering plus Enter/Space keyboard tab activation (`workbench.js`), guarded non-ID arrays and escaped task prefixes in `mergeDocs()` / `mergeTasks()`, moved `tasks`/`git`/`snippets` Command Palette providers cleanly into `DevHub.register({ palette })`, cleaned up `Regex` tester `ResizeObserver` / worker URL disposal, fixed `new-tool --register` CRLF handling on Windows, fixed `filter-lines` `g`-flag statefulness and `Ctrl+Enter` / `ImageBitmap` transfers in sandboxed script tools, and updated `Tool Builder` starters and CLI help flags.
- **Style engine & JSON Schema:** Preserved per-scheme v3 blocks across `extends` inheritance, allowed registered custom skins/shells in `appearance.js`, honored pack `materials.radius` presets when untouched, aligned stacked `micro-grid` layers in `pack-v3.js`, implemented `tactile` motion and `glow`/`bloom` `strength`, fixed Painter/Liquid Glass cache invalidation and `validateDesignDraft` external-asset warnings, and synced `schema/devhub-pack.schema.json` with runtime v3 validation.

#### Documentation

- Added a complete open-source `docs/` suite with Mermaid architecture/sequence/flow diagrams covering [`docs/architecture.md`](docs/architecture.md), [`docs/storage-sync-security.md`](docs/storage-sync-security.md), [`docs/building-tools.md`](docs/building-tools.md), [`docs/building-themes.md`](docs/building-themes.md), [`docs/development-and-testing.md`](docs/development-and-testing.md), [`docs/README.md`](docs/README.md), and refreshed `README.md`.

### 2.0.0

Unified Style Model, explicit CSS `@layer` cascade, extensible effect/material/capability plugins, and major Style Pack performance improvements.

#### Performance & Rendering

- **Faster startup:** Validated custom packs stay cached in memory instead of being re-parsed on every lookup, IndexedDB reuses one memoised connection, and pack fonts + assets hydrate together in a single batch before painting.
- **Smooth live editing:** Style Studio sliders coalesce to one animation frame and debounce draft saves (300 ms). Token edits diff live CSSOM `:root` properties in place without re-parsing stylesheets or touching `dh-pack-fonts`, and unchanged style tags and attributes are skipped.
- **Effect budgets & animation hygiene:** Liquid Glass reuses existing displacement lenses across repaints, filters DOM observers, caps active lenses, and targets floating overlays (`modal`, `menu`, `toast`) by default unless `effects.glass.refract` opts in. Glow-pulse animates compositor-friendly pseudo-element opacity, and animations pause automatically when the tab is hidden.

#### Unified Style Model & Extensibility

- **Explicit CSS `@layer` cascade:** Declared layer order (`base`, `primitives`, `app`, `tool`, `materials`, `pack`, `effects`, `user`, `responsive`), automatic layering for imported tool/library CSS in Vite, `dynamic.kitAccents` directly on `:root`, and complete removal of selector specificity (`BOOST`) and `body` hacks.
- **One `Design` model & declarative materials:** v1 tokens, v2 materials/textures/chrome/typography, skins, and v3 components/effects lower into one canonical `Design` object. Material presets compile on demand for the active look only.
- **Plugin registries & per-tool skins:** Added extensible registries for visual/runtime effects (`registerEffect`, `attachEffectRuntime`), DOM paint hooks (`registerPaintHook`), and component targets (`registerComponentPart`, plus `"tool:<id>"` per-tool component styling in packs).
- **Consolidated core & tool runtime:** Shared colour (OKLab parity across palette expressions and CSS `color-mix`), pattern, and guard primitives; one shared `createSandbox` Web Worker runner for the Regex tester and script tools; and pushed `ThemeSnapshot` updates for live canvas tools (no DOM style probing or polling).
- **Scoped storage, portable backups & unified trust:** File-scoped IndexedDB asset keys with transparent legacy migration, custom packs included in backup exports without secrets or auto-trusted custom CSS, one unified capability review & digest-pinned local trust store (`capability-trust`) for packs and script tools, and optional `styleStudio`/`liquidGlass` build flags keeping the Minimal offline build under 350 KB.
- **Regression harnesses:** Added `npm run perf` and `npm run visual` with showcase pack fixtures.

### 1.4.0

Style Packs can be made of liquid glass.

- New Style Pack v3 effect `effects.glass`: target surfaces refract whatever sits behind them. DevHub generates a Snell's-law displacement map for each surface size and uses it as an SVG `backdrop-filter`, with chromatic aberration, frost and a lit rim. Settings: `targets`, `refraction`, `aberration`, `bevel`, `frost`, `saturate`, `brightness`, `specular`, `fallbackBlur`, `opaque`, `scrim`, and per-part overrides in `parts`.
- Refraction runs in Chromium browsers (Chrome, Edge). Other browsers get frosted glass, and `prefers-reduced-transparency` gets solid surfaces. Safe style mode turns it off.
- When modals are glass, the overlay behind them no longer blurs, so the modal bends the page underneath instead of a flat scrim.
- Fix: gradient backgrounds in pack components and zones were dropped when a stored pack was loaded again (after a reload or switching packs), so packs like Patchbay lost their gradient buttons and panels.

### 1.3.0

Live script tools can save and copy images, take pasted or dropped images, remember their work, and match the active theme or Style Pack.

- Live tools get the active theme in `info.theme` (colours as hex, radii in px, font stacks, re-read about twice a second so switching theme or pack restyles a running tool). Fonts a Style Pack bundles are loaded into the tool's worker, so canvas text can use them.
- A live frame can return `download` (save a PNG, JPEG or WebP, or any Blob, with a safe file name), `copy` (copy an image to the clipboard), `keep` (one image per tool kept in this browser and handed back as `info.kept` next time) and `cursor`.
- Smoother input: every sampled pointer point while a button is held arrives as a `move` event with pen pressure, `down`/`up` carry Shift/Ctrl/Alt, held keys repeat, and Ctrl/Cmd+Z, Y, S and C go to the focused canvas instead of the page.
- Images pasted into a focused live canvas or dropped on it reach the tool as `image` events with an `ImageBitmap`.
- Script tools can be up to 256 KB (was 64 KB).
- Deleting a custom tool also deletes the image it kept.

### 1.2.0

Script tools can draw, animate and take mouse and keyboard input, and get slider and colour fields.

#### Script tools can draw and animate

- Script tools can return a canvas: `helpers.canvas(w, h)` gives an `OffscreenCanvas`, and returning it shows the image.
- New live mode: return `{ live: { width, height, frame(ctx, info) } }` and DevHub runs it every animation frame on a real canvas (2D, WebGL or WebGL2) inside the same sandboxed worker, with mouse, wheel and keyboard input, Pause and Fullscreen, an fps counter and a status line. Field and input edits reach the running tool without a restart. Each frame has a 1 s budget.
- New field types for template and script tools: `range` (slider with min/max/step and a live value) and `color`. `number` fields accept min/max/step too.
- Tool Builder: script tools now have a Parameters editor (same as template fields), and the field editor offers Slider and Colour.

### 1.1.2

Style Pack schema v3, plus fixes for pack fields that were accepted but did nothing.

#### Fixes

- **Per-kit accents work again:** `dynamic.kitAccents` (and the Style Studio "Per-kit dynamic accents" box) had no effect for any pack, because pack colours are set inline on `<html>` and beat the kit rules. The kit accent is now declared on `<body>`, along with a matching `--accent-weak` and focus ring.
- **`chrome.density` applies:** It was validated but never used. Picking or importing a pack now uses it as the density when the pack has no `appearance.density`.
- **Three bundled fonts:** A pack (and Style Studio) can now bundle one WOFF2 font per role (sans, mono and display) instead of two. Font entries take optional `weight` (`400` or a range such as `"100 900"` for variable fonts, so bold is real instead of synthesized) and `style`.
- **Pack tokens win over defaults:** `--border-w`, `--depth` and `--label-tracking` set in a pack's tokens are no longer overwritten when the pack leaves `materials.borders`, `materials.depth` or `typography.labelTracking` at their defaults.
- **Custom CSS anchored at `:root`:** Pack CSS runs inside `@scope`, so rules such as `:root[data-theme='dark'] .x` or `:root { --x: … }` never matched. Selectors that start at `:root`, `html` or `body` are now routed through `:scope`.
- **Text overflow:** Tool Index descriptions no longer run outside their cards in the Matrix layout (they wrap to two lines), and long unbroken text in Error & status codes wraps inside its panel.

#### Style Pack schema v3

Packs get far more control from JSON alone, without `customCss`. v1 and v2 packs import unchanged.

- **Lenient import with warnings:** A bad or unknown entry no longer rejects the whole pack. Import drops it, applies the rest and lists every warning in a dialog. Built-in and stored packs stay strict.
- **JSON Schema:** `schema/devhub-pack.schema.json` (generated by `npm run pack-schema`) gives autocomplete and inline errors in editors. Point a pack's `$schema` at it.
- **Palette and colour functions:** Name colours once in `palette` and use `{name}`, `mix(a, b, 30%)`, `alpha(a, 0.4)`, `lighten(a, 10%)` and `darken(a, 10%)` in tokens, seeds, components and effects.
- **Per-scheme everything:** `schemes.dark` / `schemes.light` can override palette, accent, materials, textures, typography, chrome, components, backgrounds, effects and motion. `appearance.accent` takes `{ "dark": …, "light": … }`.
- **Components:** Style about 30 named parts (sidebar, nav item, tabs, panels, slots, buttons, inputs, chips, modal, toast and more) and their hover, active, focus, on and disabled states with background, border, radius, shadow, font, spacing, lift, glow and animation props.
- **Assets and backgrounds:** Bundle up to 12 images (`data:` PNG, JPEG, WebP, AVIF, GIF or script-free SVG). They are stored in IndexedDB like fonts and used as layered backgrounds per zone (canvas, sidebar, tab bar, panels, cards, modal) or as the logo.
- **Effects:** glow, bloom, film grain, vignette and backdrop blur.
- **Motion:** transition duration and easing, hover lift, press depth and seven keyframe animations, all off under reduced motion.
- **Wider tokens:** selection, scrollbar, syntax colours and diff colours.
- **Kit accent map:** `dynamic.kitAccents` can map each kit to its own colour.
- **Brand:** rename the app, use text or an image logo, or hide the name.
- **Style Studio:** a "Pack Design JSON (v3)" box edits these blocks live with warnings, and saved packs keep them. Export writes them back out, assets included.
- The minimal build budget in `npm run verify` is now 380 KB (the v3 engine adds about 40 KB).

### 1.1.1

Each DevHub file now keeps its own theme and tool setup.

- **Separate Setup per File:** Browsers share one storage area across every page opened from disk, so a newly downloaded DevHub.html used to show the same theme, deleted tools and themes, pins and layout as your other copies. That setup is now kept per file (by its path). Tasks, notes, custom tools, sync settings and tool options stay shared. Setup saved before this change moves to the first file you open afterwards.

### 1.1.0

Zero-CLI Custom Tools & visual Tool Builder, permanent deletes for theme packs and tools, conflict-free build-time `customTools` authoring, and rail/chip material polish. This is the first release since 0.9.2, so it also ships everything listed under 1.0.1 and 1.0.0 below.

- **Zero-CLI Custom Tools & Visual Tool Builder:** Create, edit, live-preview, export, and import Tool Pack v1 tools directly inside `DevHub.html` (**Customize → Tools → New tool** or `Ctrl/Cmd+K` → **Create custom tool**) across four modes: **Template Form** (`{{field}}` placeholders + filters), **Cheat Sheet / Lookup** (`Ctrl+K`-indexed), **Text Pipeline** (24 chainable transforms), and **Sandboxed JS Script** (ephemeral `blob:` Web Worker with no DOM/storage/network access, 2 s timeout, and local-only SHA-256 trust confirmation on import/sync). Stored in `DevHub.data` for backup and three-way sync, and tree-shaken out of the `minimal` preset via `runtimeCustomTools: false`.
- **Dynamic Tool Registry (`Hub.register` / `Hub.unregister`):** Post-boot tool registration with live sorting and sidebar refresh, clean unregistration of custom tools (detectors, palette sources, home widgets, workbench tabs/split pane), and exclusion of runtime custom tools from exported `devhub.config.json`.
- **Conflict-Free Build-Time Authoring (`customTools` & CLI):** Added `customTools` support in `devhub.config.json` and `--custom-tools` in `npm run devhub` for private gitignored tools (`custom-tools/`), updated `npm run new-tool` with kit-matched sidebar groups plus `--custom` and `--register` flags, added `npm run devhub -- icons`, and added catalog-to-tool metadata parity tests.
- **Material, Chip & Rail Status Polish:** Unified chip, segmented control, Tasks board/card radii, and sidebar rail status badge borders/materials (`crisp`, `bold`, `none`, `keycap`, `outlined`, `pill`, `hard-press`, `mono-stencil`) across themes (`src/styles/app.css`, `src/styles/base.css`, `src/styles/materials.css`, `src/tools/tasks/tasks.css`).
- **CI Smoke Test Fix:** The smoke test now looks for the current first-run storage banner text, which was renamed in 1.0.0 and kept the 1.0.0 and 1.0.1 builds from releasing.
- **Permanent Deletes for Theme Packs & Tools:** Deleting a theme pack or a tool (built-in or custom) now asks for confirmation and then removes it for good, with no Removed list, Restore chips or Undo. To get one back, re-import its pack or tool JSON (built-in tools export a small reference JSON that re-adds them). DevHub always keeps at least one dark and one light theme and explains why when you try to delete the last one.

### 1.0.1

Surface override unification, Layer Mixer persistence, hidden-tool-aware search, and Workbench tab closing improvements.

- **Unified Surface Overrides:** Removed the redundant `Braun Retro` button from `Workspace Look → Surface`, added a `Pack` surface button when a Style Pack v2 pack defines custom materials, and made `Track`, `Modules`, and `Frosted` immediately override any active Style Pack v2 pack (with granular Style Studio edits materializing active surface overrides cleanly).
- **Style Studio Layer Mixer Persistence:** Persisted Layer Mixer selections (`Palette`, `Materials`, `Typography`, `Chrome`) across re-renders and reloads, added an `Active pack (<name>)` reset option per layer, and cleared conflicting seed/token overrides when mixing palettes so the chosen pack takes effect immediately.
- **Hidden-Tool-Aware Search & Command Palette:** Home Smart Input placeholders and the open-tasks pill now adapt to currently visible tools, and the Command Palette hides `"or find a ticket"` and tool-registered search sources for hidden tools.
- **Workbench Tab Bar UX:** Standardized open tool tabs to uniform widths (`min-width: 96px`, `max-width: 144px`) so close buttons stay under the pointer during rapid clicking, and added a contextual `Close all` button (when 2+ tool tabs are open) with an `Undo` toast and a `"Close all tabs"` Command Palette action.

### 1.0.0

Modular Track workbench, Style Packs v2 engine, and Live Docked Style Studio.

- **Modular Track Workbench & Multi-Tab / Split-Pane Shell:** Redesigned Command Stage Home with 12-column Modular Track slots (`Notes`, `Up Next`, `Standup`), Quick Launch strip, compact Tool Index, Workbench multi-tab bar, and resizable side-by-side split pane (`Alt+S`).
- **Style Packs v2 Engine & 12 Built-In Packs (6 Dark / 6 Light):** Portable dual-scheme Style Pack v2 schema with orthogonal parametric materials (enclosures, keycaps, icon buttons, recessed wells, tabs, borders, indicators, motion), pure-CSS zone textures, typography voices, chrome/sidebar positioning (`left`/`right`/`top`), per-kit dynamic accents, and pack inheritance (`extends`). Ships 12 built-in packs adding `Wild Braun Dark`, `Wild Braun Light`, `CRT Phosphor`, `Swiss Broadsheet`, `Polar Daylight`, and `Catppuccin Latte`.
- **Live Docked Style Studio:** Non-blocking right-side Studio drawer with OKLCH seed-to-ramp auto-derivation, live WCAG 2.1 contrast audit & one-click `Auto-fix AA`, Layer Mixer, offline Photo → Pack palette extractor, self-contained WOFF2 font bundling (stored in IndexedDB & portable in exports), Undo/Redo, Before/After compare, Token Inspector, and opt-in sanitized Scoped Custom CSS with `Ctrl+Shift+Alt+R` / `?safe-style=1` Safe Mode recovery.
- **Unified Customize Hub & Hardening:** Unified 4-section Settings modal (`Appearance`, `Tools`, `Workspace`, `Data & Sync`), preserved offline-first CSP invariants, and 185 Vitest unit tests.

### 0.9.2

Modular platform revamp, runtime customization, and instant Offline/Online toggle.

- **Modular Kits & Custom Single-File Builds:** Tools are organized into 8 kits (`work`, `debug`, `transform`, `inspect`, `web`, `generate`, `reference`, `node`) with a CLI (`npm run devhub`) and `devhub.config.json` / presets (`full`, `minimal`, `web`, `node`, `connected-gist`) that tree-shake unused tools, shared libs, themes, and adapters into one self-contained `DevHub.html` with dynamic Content-Security-Policy.
- **Customize Modal (Themes, Tools & Kits, Connection & Sync):** Switch between 6 built-in themes (`dark`, `light`, `nord`, `catppuccin-mocha`, `solarized-light`, `high-contrast`), import/export Schema v1 JSON themes, configure your paired Dark/Light themes for the sidebar toggle and `Follow system`, filter tools by kit or search with `Select all` + bulk `Show selected` / `Hide selected`, apply or save custom runtime View Presets, and export/import profiles or `devhub.config.json`.
- **Instant Offline / Online Toggle & Guided Sync:** Default `DevHub.html` starts in **Offline mode** with a runtime network guard blocking outbound `fetch`, `XHR`, `WebSocket`, `EventSource`, and `sendBeacon`, and a one-click sidebar toggle to switch Online when needed. Simplified Connection & Sync screen with **Local file (`.json`)**, guided **GitHub Gist** sync (with three-way merge), and **Custom HTTP / WebDAV** + technical details tucked under Advanced.

### 0.9.1

UI fixes.

- Error & status codes: the code column now fits the longest code in each list, so long Node.js codes like `ERR_REQUIRE_ASYNC_MODULE` no longer run into the title. Very long codes wrap instead of overlapping.
- Regex tester: match highlights line up with the test text again, including wrapped lines, scrolling, resizing and a visible scrollbar. The test box was picking up the padding of the Tasks/Notes editor, which shared its class name.

### 0.9.0

Daily-work tools, safer sync, and a proper test setup.

- New **Git helpers** (Work): pick a ticket (the one you're working on is chosen for you) and get a branch name (`fix/T-12-login-redirect-loop`) and a Conventional Commit message with scope, wrapped body, breaking change and `Refs:` footer. Copy either, or the `git checkout -b` / `git commit -m` command. A linter checks any commit message: subject length, imperative mood ("Add", not "Added"), trailing period, blank line after the subject, body width, WIP/fixup commits and, optionally, Conventional Commits. Ctrl+K offers it for the ticket you're working on.
- New **Markdown preview** (Transform): write or paste Markdown (or Slack/Jira syntax) and see it rendered side by side, with an outline, word count and copy as HTML, Markdown, Slack, Jira or plain text. Pasting a formatted web page turns it into Markdown. The draft is kept in this browser.
- New **World clock** (Reference): the time in each zone you add (name them after teammates or offices), and a meeting planner that lines up everyone's hours for a day, marks the hours inside everyone's working hours, and copies a chosen time for every zone or as UTC. Handles DST days and half-hour zones.
- Home: **Notes**, one note per day with the same formatting as tickets (checklists, `#` ticket links, code). Step back through earlier days with ‹ ›. Notes are saved with your data and in the data file. Ctrl+K → "Today's notes".
- Home: a **Standup**, written from your tickets: what you finished and worked on since the last working day (with your latest note on each), what's in progress or due today, and what's blocked and on what. Copy it for Slack, Jira or Markdown, optionally with today's notes. Pick your work week (Mon–Fri, Sun–Thu, Mon–Sat, every day); the default follows the browser's locale. Ctrl+K → "Copy standup for Slack".
- JSON: a **Tree** view (Text/Tree switch) with collapsible objects and arrays, keyboard navigation, Expand/Collapse all, and big documents drawn 200 items at a time. Click a value to see its path and copy it as JSONPath, jq or JavaScript, or copy the value.
- JSON: a **filter** box. JSONPath and jq-style paths (`$.items[*].name`, `.items[].name`, `$..id`, slices, `[?(@.age > 30)]`, `=~ /regex/`, `| length`, `| keys`) show the matches beside the text, or as the tree. Matches keep big numbers exactly; "Use as input" replaces the text with the result.
- JSON: line numbers, with the line of a syntax error marked in red.
- Tasks: deleting, archiving, archiving all done tickets and dragging a card to another column can be undone for a few seconds, with the Undo button on the message or Ctrl+Z. Delete no longer asks for confirmation.
- Data file on two PCs: when the file changed on another machine and this browser changed too, the two are merged instead of the newer one replacing the other. Tickets and snippets merge one by one, notes and context from both sides are kept, and a ticket created with the same ID on both machines is renumbered rather than lost. DevHub also checks the file before each save, so it no longer writes over changes that arrived from another PC.
- Developer: the code is formatted with Prettier and checked with ESLint. 91 unit tests (Vitest) cover paste detection, semver, the markup renderer, JSON/JSONC, Convert, Diff, Cron, lockfiles and the Tasks data. CI runs lint, the format check and the unit tests before building.

### 0.8.0

Fixes from a full audit of 0.6.0.

- Regex tester: a pattern that backtracks catastrophically stops after 1.5 s instead of freezing the tab, including when DevHub reopens it on the next start.
- .env tools: "Mask for sharing" now masks multi-line values such as private keys, and a key named `constructor` no longer breaks the tool.
- Ctrl+K: typing a tool's name and pressing Enter opens that tool. Results are ranked by name.
- Numbers & bits: `5 + 0` and similar work; huge powers are rejected instead of freezing.
- JSON: Format, Minify and Sort keys keep big numbers, `1e999` and duplicate keys exactly as written, and warn about numbers JavaScript can't hold.
- Log analyzer handles logs of any length (it failed above about 125,000 lines).
- Cron: an out-of-range year is an inline error instead of a crash that survived reloads.
- A data file created or opened during a session now syncs when you leave and return to the tab, without a reload.
- Route mapper: curl commands are safely shell-quoted.
- A malformed `%` in the address (or in the URL inspector) no longer breaks the app.
- package.json doctor, .env tools, npm scripts and tsconfig handle names like `constructor` and `toString`, and tsconfig explains input that isn't an object.
- Tasks: a ticket without an id in an imported backup gets the next free id instead of breaking every ticket.
- Snippets: tags saved as text are read correctly, and typing a new `{{placeholder}}` keeps the cursor in place.
- If DevHub's saved data in the browser can't be read, a copy is kept and you're told, instead of it being overwritten.
- Data & about no longer opens twice.
- `npm test` fails when Playwright is missing instead of skipping silently (`SKIP_SMOKE=1` skips on purpose).
- Big integers stay exact in Diff ("Compare as JSON"), the HTTP request builder (generated code and Format body) and Convert (JSON to YAML, CSV, SQL and the rest).
- Paste detection: prose is no longer called YAML or CSV, `{GUID}` isn't broken JSON, `404` is an HTTP status before file permissions, and `2024`, `<3`, `0b1010`, `999.999.999.999`, MD5 hashes and phone numbers are no longer mislabelled.
- Phones: the top bar, Tasks and the tools that scrolled sideways at 375 px fit the screen. In the icon rail the group labels are hidden.
- Sidebar and dialogs: folding the active tool's group works, focus returns where it was, dialogs are named and take focus, the palette is a proper listbox for screen readers, the pin star's label follows its state, and single-key shortcuts work while a checkbox is focused. An unknown address goes home with a notice.
- Tasks: notes added to one ticket in two tabs are both kept, removing an older attachment keeps a newer one's history, Link context only opens http(s) links, CSV export neutralises spreadsheet formulas, `@name` search no longer matches `@name.other`, and a full storage warns once instead of on every keystroke.
- HTTP request builder: `-d @file`, Chrome's "Copy as cURL (cmd)", short-flag clusters like `-sSL` and options that take a value (`--max-redirs 5`) are read correctly.
- Colour contrast accounts for transparency. Cron reads lists that mix values and steps, and rejects empty list items. Diff patches have correct hunk headers, and `__proto__` keys are compared.
- JSON: very deep input no longer crashes the formatter or validator.
- Convert: XML pretty-print with 2 or 4 spaces, JS strings with backslashes, YAML dates kept as text, CSV values like `1.10` kept as written, duplicate CSV headers, repeated query keys, empty strings in SQL, and the XML DOCTYPE.
- SQL: `\'` in strings, Postgres operators (`::`, `->>`, `@>`), `$$` bodies, and fewer false lint warnings. Timestamps no longer read arbitrary text as a date, and local ISO strings round historic offsets and pad years.
- Text inspector detects CRLF and CR line endings. Numbers & bits: the IEEE-754 stored value is right for large and small numbers, `-2 ** 2` is `-4`, and ISO durations with months or years are rejected.
- .env check matches dotenv on `#` and escaped quotes. Semver: "Means" uses the tightest bounds, Bump matches `npm version`, and validation rejects leading zeros like node-semver. Lockfile inspector: pnpm v5 peer suffixes, yarn `npm:` aliases, and readable errors for malformed files.
- Route mapper finds routes on routers named `api` or `client` when the paste creates them, lists `app.get(['/a', '/b'])` and RegExp paths, and handles thousands of unclosed calls quickly.
- JWT: invalid time claims and non-object headers show a message instead of crashing, and nothing from the previous token stays on screen. Hash compare is case-sensitive for Base64. Passwords with emoji are valid text, and Copy copies the password.
- Certificates: multi-valued names (`CN=a + OU=b`), ECDSA/DSA with SHA-1 (with the weak-hash warning) and the "Expired N days ago" count. ID inspector rejects KSUIDs above the maximum.
- Profile viewer: deep stacks (thousands of frames) draw, zero-sample profiles show no NaN, and malformed profiles get a clear message.
- npm scripts, package.json doctor, tsconfig (commas inside strings), Regex (group labels, JS and Python code export, empty matches with `u`), JSON → types (date-only strings, clashing field names, reserved words, unions of objects, array roots), Text tools (non-Latin case conversion, emoji reversal, `007` in SQL IN), URL inspector (`localhost:3000`, Strip tracking keeps other parameters as written), chmod (`000`, setuid in symbolic form) and Mock data (same seed, same dates) got smaller fixes.

### 0.6.0

The ticket view, reworked.

- Descriptions and notes format as you type, like Slack and Jira. `*bold*`, `_italic_`, `~strike~` and `` `code` `` apply once you close them; `-`, `1.`, `[ ]`, `>` and `#` followed by Space start a list, checklist, quote or heading; ```` ``` ```` and Enter starts a code block. Typing a ticket ID or URL turns it into a link. There is no Write/Preview switch any more, and descriptions are still saved as the same markup as before.
- Ctrl+K adds or edits a link (it no longer opens the command palette while you're typing in a description). Backspace at the start of a heading, quote or checklist item turns it back into text. Enter on an empty line leaves a code block or list.
- The formatting toolbar sits under the text and only shows while you edit the description. The note box has it always, with the Add note button.
- Side panel: properties as a compact list (status, priority, due, tags, time spent). Linking a ticket and attaching context sit behind a + button, attachments wrap instead of being cut off, and they show their full path under the name.
- Activity: notes are cards; the history between them folds into one line ("4 updates"). The same event twice in a row is kept once, a start/stop under a minute leaves no trace, removing something you just attached removes its history line, and snippets show their name instead of an ID.
- The title wraps onto more lines, Copy and Archive/Delete moved into the header menus, and the parent ticket shows as a breadcrumb.

### 0.5.0

Tasks got rich text, links and context.

- **Formatting** in descriptions and work-log notes, with a toolbar, Write/Preview and a `?` cheat sheet. Markdown plus the Slack and Jira syntax you type out of habit: `*bold*`/`**bold**`, `_italic_`, `~strike~`, `` `code` ``/`{{code}}`, `==highlight==`, `||spoiler||`, headings (`#` or `h2.`), quotes (`>` or `bq.`), `> [!WARNING]` callouts, lists, clickable `- [ ]` checklists, tables, code blocks (```` ``` ```` or `{code:js}`) with a Copy button, links (`[a](url)`, `[a|url]`, `<url|a>`, bare URLs), `@mentions` and `:emoji:`.
- Descriptions show formatted, Jira style: click to edit, Esc or click away to finish. `Ctrl+B/I/E`, `Ctrl+Shift+X`, `Ctrl+K` (with text selected) for links, pasting a URL over selected text makes a link, lists continue on Enter and indent with Tab. Pasting from Jira, Confluence, Slack or a web page keeps the formatting.
- Rendering is offline and safe: text is escaped first and only http(s)/mailto links are allowed.
- **Ticket references**: type `#` for a ticket picker. `T-12`, `#T-12` and `[[T-12]]` become links that open the ticket (struck through when done), and each ticket lists the tickets that mention it.
- **Linked tickets**: subtasks/parent, blocks/blocked by, relates to, duplicates, causes, stored on both tickets. Add a subtask by typing its title, turn a checklist step into a subtask, or link to a title that doesn't exist yet to create it. Cards show blockers, subtask progress and parent; hovering a card highlights what it's linked to; finishing a ticket tells you which tickets it unblocked. Moving between linked tickets has a Back button.
- **Context** on each ticket: attach PR and doc links, files and folders, branches and commits, commands and saved Snippets (shown with a preview and Copy). DevHub guesses what you pasted; GitHub, GitLab and Jira links get short names. A command can be saved to Snippets in one click, and Snippets shows which tickets use each snippet.
- **Working on**: Start working on a ticket to pin it in the sidebar with a timer. Ctrl+K then offers "Add a note to T-12", copy its context, or stop; time spent is kept on the ticket.
- **Copy context** as Markdown (for AI chats, docs, PR descriptions), for Slack, or for Jira: the ticket, checklist, links, context items, snippet code and latest notes.
- Notes can be edited. Search understands `is:blocked`, `is:working`, `is:open`, `is:done`, `is:subtask`, `has:subtasks`, `has:links`, `links:T-12`, `@name`, `#tag`, `p:1`, and also searches notes and context. CSV export has parent and links columns.
- Existing tickets and data files load unchanged; the new fields are added on first load.

### 0.4.0

- New **Node.js** section with 9 tools, all offline:
  - **package.json doctor**: invalid or risky semver ranges (`*`, `latest`, no upper bound), the same dependency listed twice or in two sections, missing `engines`/`type`, ESM vs CommonJS mix-ups and broken `exports` maps (condition order, `./` targets, `require` pointing at ESM).
  - **Semver playground**: test ranges against versions with npm's exact rules (checked against node-semver), see what `^`, `~` and `x` allow, sort and bump versions.
  - **Lockfile inspector**: package-lock (v1–v3), yarn.lock (classic and Berry) and pnpm-lock (v5–v9). Dependency tree, duplicate versions, install scripts, sources, and "why is this installed?".
  - **.env tools**: validate (duplicates, quoting, undefined `${VAR}` references, names that break in shells or Docker), compare with `.env.example`, and make a masked copy for sharing. Nothing is saved.
  - **npm scripts**: what `npm run x` really runs, including pre/post hooks and `npm run`/`run-s`/`run-p`/`concurrently` chains, and the commands that break on Windows or under pnpm/Yarn 2+.
  - **Route mapper**: Express, Fastify, Koa, Hono and NestJS routes as a table with mount prefixes and a curl for each route.
  - **Profile viewer**: `.cpuprofile` and `.heapprofile` as a zoomable flame graph with hot functions; `.heapsnapshot` summarised by constructor.
  - **tsconfig explainer**: every option explained, typos caught, TypeScript 6.0 deprecations and the module/moduleResolution/target combinations that break, plus working presets.
  - **Node cheat sheets**: fs/path/stream snippets, node CLI and `--inspect` flags, and the event loop phases (also in Cheat sheets).
- Error lens knows 28 more Node.js and npm errors (ERR_REQUIRE_ESM, ERR_MODULE_NOT_FOUND, ERR_PACKAGE_PATH_NOT_EXPORTED, heap out of memory, unhandled rejections, EADDRINUSE, localhost on IPv6, fetch failed, native module ABI mismatch, lockfile out of sync and more). Error & status codes has a Node.js ERR_* list.
- Paste anything recognises package.json, lockfiles, tsconfig, .cpuprofile and heap snapshots, router code, semver ranges and Node error codes; .env files now open in .env tools first.

### 0.3.0

- **Paste anything**: paste with nothing focused, into Ctrl+K, or into the new box on Home, and DevHub recognises about 40 kinds of text and opens the right tool with it filled in.
- New Debug tools: Error lens (stack-trace analyzer with root cause, app frames and ~80 known errors with fixes), Log analyzer, Text inspector, Diff, Regex tester, Error & status codes.
- New Transform tools: Convert data, SQL format & lint, JSON to types, Text tools, Numbers & bits.
- New Inspect / Web tools: ID inspector, HTTP request builder (curl to code), URL inspector, Subnet calculator, Certificate decoder, Colour.
- New Work / Generate / Reference tools: Snippets with placeholders (saved to your data file), Mock data, Cron, chmod, Cheat sheets.
- Pin tools to the top of the sidebar (star or `P`), fold sidebar sections, `?` shows keyboard shortcuts.
- JWT, JSON, Encode and Timestamps accept text handed over from other tools; Encode guesses the encoding.

### 0.2.0

- Split the single-file prototype into a Vite project: one folder per tool in `src/tools/`, shared code in `src/core/`. `npm run build` still produces one offline `DevHub.html`.
- Data file: all app data (not just tasks) can be saved to a `.json` file you pick. DevHub reconnects to it on start, offers to reopen it if browser data was wiped, picks up newer changes made elsewhere when you return to the tab, and flushes pending saves when you leave. Old `devhub-tasks.json` files and browser data from the prototype are read automatically.
- Version number in the sidebar, with a "Data & about" dialog (storage, backups, how to update).
- `npm run new-tool` scaffolds a new tool.
- Fix: event handlers piled up each time you revisited a tool (for example, Export backup downloaded twice after opening Tasks twice).
