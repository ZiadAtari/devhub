# Easing Lab

Design CSS easing curves by hand, watch them move, and copy the CSS.

![Easing Lab, dark theme](screenshots/1-bezier-dark.png)

## What it's for

Picking an easing by staring at four numbers doesn't work. Easing Lab shows the curve, plays it on five real UI motions (move, scale, fade-and-rise, rotate, a sliding drawer) and gives you the line to paste:

- **Bezier:** drag the two handles, or start from one of 12 presets (`out-back`, `out-expo`, `emphasized`…). The plot grows to fit overshoot and pull-back, and says how much there is.
- **Spring:** set stiffness, damping, mass and start velocity in the fields. Easing Lab finds how long the spring takes to settle and turns it into a CSS `linear()` easing and a duration, so you get spring motion without a JS library.
- **Imported:** paste any CSS easing into the input (`cubic-bezier()`, `steps()`, `linear()`, or a keyword) and it's drawn and played. DevHub's paste detection also offers Easing Lab when you paste one into Home.
- **Compare with** draws `ease`, `linear` and friends as a grey ghost on the curve and the Move lane.
- **Use it:** click a row to copy it as CSS `transition`, Web Animations `el.animate()` options, or Tailwind arbitrary values. `Ctrl+C` copies the bare easing value.

| Keys | |
| --- | --- |
| Drag a handle | Move it (snaps to 0.01) |
| Arrows / Shift+arrows | Nudge the picked handle by 0.01 / 0.1 |
| Tab | Pick the other handle |
| B / S | Bezier / Spring |
| Space, R | Pause, replay |
| Ctrl+C | Copy the easing value |

![Spring tab](screenshots/2-spring-dark.png)

## DevHub features it shows

- `script` mode returning `{ live: { … } }`: a 60 fps 2D canvas drawn in the sandboxed Worker, with its own hit-testing for buttons, chips and handles.
- **Pointer events** (`down`/`move`/`up`) for dragging, plus `info.mouse` as a fallback, and **keyboard events** for nudging and shortcuts.
- **Params editor:** `range` and `select` fields change the running tool live, without restarting it.
- **`info.input`:** the input box is read every frame, so typing an easing redraws it at once.
- **`info.theme`:** every colour, radius and font comes from the active theme or Style Pack, so a pack restyles the whole tool.
- **Text copy from a live frame** (`return { copy: 'text' }`, new in DevHub 2.3.0).
- **`detect`:** a paste-detection rule for CSS easings.

![In the app, light theme](screenshots/3-in-app-light.png)

## Files

- `easing-lab.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/easing-lab/build.mjs`.
- `devhub-tool-easing-lab.json`: import this in DevHub (**Customize → Tools → Import tool**).
