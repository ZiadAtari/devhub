# Changelog

## 0.2.0

- Split the single-file prototype into a Vite project: one folder per tool in `src/tools/`, shared code in `src/core/`. `npm run build` still produces one offline `DevHub.html`.
- Data file: all app data (not just tasks) can be saved to a `.json` file you pick. DevHub reconnects to it on start, offers to reopen it if browser data was wiped, picks up newer changes made elsewhere when you return to the tab, and flushes pending saves when you leave. Old `devhub-tasks.json` files and browser data from the prototype are read automatically.
- Version number in the sidebar, with a "Data & about" dialog (storage, backups, how to update).
- `npm run new-tool` scaffolds a new tool.
- Fix: event handlers piled up each time you revisited a tool (for example, Export backup downloaded twice after opening Tasks twice).
