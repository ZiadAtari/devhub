# Pixel Inspector

Check a screenshot against the design: measure gaps, pick colours, test contrast.

![Pixel Inspector with pinned measurements, light theme](screenshots/1-snap-gaps-light.png)

## What it's for

"Is that 16 or 18 px?" and "Does that grey pass AA?" come up in every UI review. Paste a screenshot (`Ctrl+V` with the canvas focused) or drop an image file on it, then:

- **Snap gaps (`G`):** hover anywhere and the tool runs out from that pixel in all four directions until the colour changes, showing the gap's width and height. Click to pin it. *Edge tolerance* decides how different a pixel must be to count as an edge, so antialiasing and gradients don't stop the run early.
- **Measure (`M`):** drag a box to read its size.
- **Pick (`I`):** click picks colour A (text), Shift+click (or right click) picks B (background). The panel shows hex, rgb and hsl, the WCAG contrast ratio, AA / AAA / large text / UI component results, and a text sample in those colours. Click a swatch to copy its hex.
- **Loupe:** a 13×13 pixel magnifier follows the cursor with the hex under it. `Ctrl+C` copies that hex.
- **Zoom** with the wheel (whole-number steps once you're past 100%, so pixels stay square), with a pixel grid from 800%. Space-drag, middle-drag or **Hand (`H`)** pans; `0` fits, `1` is actual size.
- **Screenshot scale:** set 2x for Retina / HiDPI screenshots and every number is in CSS pixels.
- **Save (`Ctrl+S`)** downloads the screenshot at full size with your pinned measurements drawn on it, ready for a bug report.
- The last screenshot is **kept on this device** (IndexedDB, never synced or exported), so it's still there next time. *Demo* goes back to the built-in sample screen.

![Contrast check on the demo's helper text: 2.54:1 fails AA](screenshots/2-contrast-dark.png)

## DevHub features it shows

- **Pasted and dropped images** arrive as `{ type: 'image', bitmap }` events in the Worker.
- **`keep` and `info.kept`:** one image saved per tool in local IndexedDB and handed back to `setup()` on the next run.
- **`download`** of a generated Blob (the annotated PNG) and **text `copy`** (new in DevHub 2.3.0).
- **Pointer events** with buttons and modifiers (Shift, right click, middle drag), **wheel** and **keyboard** events, and the **`cursor`** return value (crosshair, grab, pointer).
- **Params editor:** `select`, `range`, `color` and `checkbox` fields.
- **`info.theme`** for every colour and font of the chrome around the screenshot.

## Files

- `pixel-inspector.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/pixel-inspector/build.mjs`.
- `devhub-tool-pixel-inspector.json`: import this in DevHub (**Customize → Tools → Import tool**).
