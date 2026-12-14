# Flame Graph

Paste a CPU profile, find where the time goes.

![Flame Graph, dark theme](screenshots/1-overview-dark.png)

## What it's for

A flame graph shows every call stack in a profile as a row of boxes, each as wide as the time spent in it. The wide boxes are where to look. This one runs entirely offline inside DevHub, so you can open a production profile without uploading it anywhere.

It reads:

- **Collapsed stacks**, one per line: `main;handle;parse 42`. That's the output of Brendan Gregg's `stackcollapse-*` scripts, `py-spy record -f raw`, async-profiler's `collapsed` output, `perf script | stackcollapse-perf.pl`, and many more. Frames written `name [file:line]` keep their file.
- **`.cpuprofile` JSON** from `node --cpu-prof`, Chrome DevTools' JavaScript Profiler, or anything else that writes `{ nodes, samples, timeDeltas }`. Times are real milliseconds.
- **Chrome Performance panel exports** (*Save profile…*): the CPU samples in its `ProfileChunk` events are stitched back into one profile.
- **Any trace-event JSON** with `X` (complete) or `B`/`E` duration events, nested per thread.

Then:

- **Click** a frame to zoom to it (the breadcrumb takes you back up), **wheel** to zoom around the cursor, **drag** to pan across and down.
- **`/`** starts a search (plain text or regex). Matches are outlined, everything else fades, and the box shows what share of the profile the matches cover.
- **Heaviest self time** lists the functions that burn the most time themselves, summed over every call site. Click one to light up all its call sites.
- **Colour by** package (from `node_modules/<pkg>` or the frame's file), the classic warm palette, or self time.
- **Layout:** icicle (root on top) or flame (root at the bottom). `F` flips it.
- **`Ctrl+C`** copies the full stack under the cursor as text. **`Ctrl+S`** or *Save PNG* saves the view.

![Zoomed into listOrders, searching for JSON](screenshots/2-zoom-search-dark.png)

## Try it

The sample is a busy Express + Postgres API. To profile your own Node app:

```sh
node --cpu-prof --cpu-prof-dir=./profiles server.js
# stop it, then paste the .cpuprofile from ./profiles into the input box
```

![A real node --cpu-prof profile, flame layout, warm colours](screenshots/3-cpuprofile-flame-light.png)

## DevHub features it shows

- `script` mode with a **live 2D canvas** that only redraws when something changes (zoom animation, hover, a key), so it costs almost nothing when idle.
- **Big input:** the parser handles multi-megabyte profiles from the input box (up to DevHub's 2,000,000 character limit) and re-parses only when the text or a parse option changes.
- **Pointer, wheel and keyboard events**, including typing into an in-canvas search box.
- **Params editor:** `select` and `checkbox` fields for layout, colours and idle filtering.
- **`info.theme`** for every colour and font, so packs restyle it.
- **`download`** of the canvas as PNG and **text `copy`** of a stack (new in DevHub 2.3.0).
- **`detect`:** pasting collapsed stacks or a profile into Home offers to open it here.

## Files

- `flame-graph.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script and the sample profile into the importable tool. Run `node samples/tools/flame-graph/build.mjs`.
- `devhub-tool-flame-graph.json`: import this in DevHub (**Customize → Tools → Import tool**).
