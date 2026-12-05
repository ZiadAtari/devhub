# Changelog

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
