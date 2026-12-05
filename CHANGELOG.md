# Changelog

## 0.4.0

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

## 0.3.0

- **Paste anything**: paste with nothing focused, into Ctrl+K, or into the new box on Home, and DevHub recognises about 40 kinds of text and opens the right tool with it filled in.
- New Debug tools: Error lens (stack-trace analyzer with root cause, app frames and ~80 known errors with fixes), Log analyzer, Text inspector, Diff, Regex tester, Error & status codes.
- New Transform tools: Convert data, SQL format & lint, JSON to types, Text tools, Numbers & bits.
- New Inspect / Web tools: ID inspector, HTTP request builder (curl to code), URL inspector, Subnet calculator, Certificate decoder, Colour.
- New Work / Generate / Reference tools: Snippets with placeholders (saved to your data file), Mock data, Cron, chmod, Cheat sheets.
- Pin tools to the top of the sidebar (star or `P`), fold sidebar sections, `?` shows keyboard shortcuts.
- JWT, JSON, Encode and Timestamps accept text handed over from other tools; Encode guesses the encoding.

## 0.2.0

- Split the single-file prototype into a Vite project: one folder per tool in `src/tools/`, shared code in `src/core/`. `npm run build` still produces one offline `DevHub.html`.
- Data file: all app data (not just tasks) can be saved to a `.json` file you pick. DevHub reconnects to it on start, offers to reopen it if browser data was wiped, picks up newer changes made elsewhere when you return to the tab, and flushes pending saves when you leave. Old `devhub-tasks.json` files and browser data from the prototype are read automatically.
- Version number in the sidebar, with a "Data & about" dialog (storage, backups, how to update).
- `npm run new-tool` scaffolds a new tool.
- Fix: event handlers piled up each time you revisited a tool (for example, Export backup downloaded twice after opening Tasks twice).
