# Building Themes & Style Packs

DevHub uses a CSS `@layer` cascade, an OKLCH/OKLab color engine, declarative Style Pack schemas (`v1`, `v2`, `v3`), and an incremental CSSOM painter. Style Packs work offline with bundled WOFF2 fonts and data-URI assets in IndexedDB. You can write packs in JSON with IDE autocomplete, or design them in **Live Style Studio**.

For complete examples, see the sample packs in [`samples/`](../samples/README.md) (Neon Grid, Botanica, Prism). Each sample includes the pack JSON, the generator script, and a feature table.

---

## 1. CSS `@layer` Cascade & Rendering Pipeline

Source files: [`src/styles/layers.css`](../src/styles/layers.css), [`src/core/design-model.js`](../src/core/design-model.js), [`src/core/painter.js`](../src/core/painter.js), [`src/core/material-presets.js`](../src/core/material-presets.js).

### 1.1 Exact Layer Order (`src/styles/layers.css`)

```css
@layer base, primitives, app, tool, materials, pack, effects, user, responsive;
```

```mermaid
flowchart LR
  P["Pack JSON (v1 / v2 / v3)\n+ User Overrides / Studio Draft"] --> V["theme-schema.js\nvalidatePack (strict or lenient)"]
  V --> C["design-model.js\nresolvePackChain (extends <= 4)\n-> packForScheme -> lowerPackToDesign()"]
  C --> D["Canonical Design Object"]
  D --> PN["painter.js: paintDesign(design)"]

  PN --> T1["<style id='dh-pack-fonts'> (@font-face WOFF2)"]
  PN --> T2["<style id='dh-pack-tokens'> (@layer pack :root CSSOM diff)"]
  PN --> T3["<style id='dh-pack-materials'> (@layer materials + kitAccents)"]
  PN --> T4["<style id='dh-pack-v3'> (@layer pack zones/components/motion)"]
  PN --> T5["<style id='dh-pack-effects'> (@layer effects CSS vars & rules)"]
  PN --> T6["<style id='dh-pack-custom-css'> (@layer user @scope)"]
  PN --> RT["syncEffectRuntimes() -> Liquid Glass lenses & Pointer light"]
  PN --> HK["paintHooks -> Brand logo/name update"]
```

- **Zero Inline Token Pollution:** Runtime tokens compile into `#dh-pack-tokens` (`@layer pack { :root { ... } }`). Live sliders update rules in place with `CSSStyleDeclaration` diff comparisons. DevHub writes no inline `--*` styles on `<html>`. It does not parse stylesheets again during drags, and it ignores unchanged tags.
- **Scheme & Token Precedence inside `lowerPackToDesign()`:**
  `OKLCH seed-derived ramp` < `schemes[s].tokens` < `accentTokens(schemes[s].accent)` < `schemes[s].overrides` < `Studio draft seeds/tokens` < `liveTokens` < `User Appearance accentOverride` < `dynamic.kitAccents` (via `@layer effects` on `:root[data-kit-accents='true']`).

---

## 2. Schema Versions & Editor Autocomplete

Generate or validate the JSON Schema at [`schema/devhub-pack.schema.json`](../schema/devhub-pack.schema.json) with `npm run pack-schema`. Add `$schema` to any pack for autocomplete and inline validation in VS Code or JetBrains:

```json
{
  "$schema": "https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json",
  "schemaVersion": 3,
  "id": "my-pack",
  "name": "My Style Pack",
  "colorScheme": "dual"
}
```

| Version  | Target Use Case                     | Key Capabilities                                                                                                                                                                                                                                                                                                    |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`v1`** | Simple light/dark color palettes    | Top-level `tokens` + `colorScheme: 'dark' \| 'light'`. DevHub normalizes this to `{ schemes: { [colorScheme]: { tokens } } }`.                                                                                                                                                                                      |
| **`v2`** | Parametric hardware / tactile looks | Adds `schemes.dark`/`light` (`seed`, `tokens`, `overrides`), `materials`, `textures`, `typography`, `chrome`, `dynamic`, `appearance`, `fonts`, `extends`, and optional `customCss`.                                                                                                                                |
| **`v3`** | Full theme packs with no CSS        | Adds `palette` + OKLab expressions (`mix`, `alpha`, `lighten`, `darken`), `assets`, `backgrounds` (10 zones × 4 layers), `components` (41 parts + `"tool:<id>"` × 5 states × 24 props), `effects` (including Liquid Glass), `motion` (7 keyframes), `brand`, `workspace`, and per-scheme overrides for every block. |

---

## 3. Complete Top-Level & Per-Scheme Reference

Sources: [`src/core/theme-schema.js`](../src/core/theme-schema.js), [`src/core/pack-v3.js`](../src/core/pack-v3.js), [`src/core/effects.js`](../src/core/effects.js).

### 3.1 Top-Level Fields

- **`schemaVersion`** _(required)_: `1 | 2 | 3`
- **`id`** _(required)_: `/^[a-z0-9-]+$/`
- **`name`** _(required)_: Non-empty string
- **`colorScheme`**: `'dark' | 'light' | 'dual'`. Version 1 requires `'dark'` or `'light'`. Versions 2 and 3 default to `'dual'` when both `schemes.dark` and `schemes.light` exist.
- **`pairWith`**: Partner built-in/pack ID (`/^[a-z0-9-]+$/`) for Dark ↔ Light toggle pairing.
- **`extends`**: Parent pack ID (`/^[a-z0-9-]+$/`). DevHub resolves inheritance up to depth 4 and merges per-scheme v3 blocks.
- **`meta`**: `{ author (<=64), version (<=24), description (<=240), tags (<=8 items x <=24 chars) }`
- **`workspace`**: `{ shell: 'workbench'|'sidebar', sidebar: 'expanded'|'compact'|'collapsed', homeSlots: { [id]: { span: 'auto'|'full'|'wide'|'half'|'mid'|'third'|'narrow', hidden: boolean } } }` _(DevHub applies this when `applyWorkspace: true`)_
- **`palette`**: Up to 64 named colors (`^[a-z][a-z0-9-]{0,31}$`)
- **`fonts`**: Up to 3 WOFF2 font entries (`sans`, `mono`, `display`)
- **`assets`**: Up to 12 embedded `data:image/...` images/SVGs
- **`schemes`**: `{ dark?: { ... }, light?: { ... } }` — can override `palette`, `accent`, `seed`, `tokens`, `overrides`, and every v2/v3 layer key (`materials`, `textures`, `typography`, `chrome`, `dynamic`, `components`, `backgrounds`, `effects`, `motion`, `brand`, `customCss`).
- **`appearance.accent`**: Single `#rrggbb` string OR `{ dark: colorExpr, light: colorExpr }`

### 3.2 Palette & Colour Expressions (`palette`, `mix`, `alpha`, `lighten`, `darken`)

Define named tokens once in `palette` (`{ "orange": "#f26a2e" }`) and reference them anywhere inside `tokens`, `components`, `backgrounds`, `effects`, `dynamic.kitAccents`, or scheme `seed`/`accent`:

- **`{name}`** — Lookup from `palette` (per-scheme palette merged over root `palette`).
- **`mix(a, b[, pct])`** — Compiles to `color-mix(in oklab, a pct%, b)`, or exact OKLab hex in `evalHex()` for seeds and accents. Default is `50%`. Decimals `<= 1` scale by `100`.
- **`alpha(a, pct)`** — `color-mix(in srgb, a pct%, transparent)` (decimals `<= 1` scale by `100`).
- **`lighten(a, pct)` / `darken(a, pct)`** — OKLab perceptual mix toward `#ffffff` / `#000000`.
- **Direct CSS keywords & refs:** `#rgb`, `#rrggbb`, `#rrggbbaa`, `transparent`, `currentColor`, `white`, `black`, `rgb(...)`, `rgba(...)`, `var(--token)`.

### 3.3 OKLCH `seed` Color Auto-Derivation (`src/core/color-engine.js`)

In `schemes.dark.seed` / `schemes.light.seed`, supply as little as:

```json
"seed": {
  "canvas": "#101011",
  "rail": "#0a0a0b",
  "panel": "#161617",
  "ink": "#f5f5f4",
  "accent": "{orange}",
  "accent2": "{ember}",
  "accents": ["{orange}", "{ember}", "{gold}", "{olive}"]
}
```

`deriveTokensFromSeed()` automatically generates perceptually balanced `panel2`, `hover`, `border`, `border2`, `muted`, `faint`, `accent-weak`, `on-accent` (WCAG AA contrast-picked), semantic colors (`--ok`, `--warn`, `--err`), priority scale (`--p1..--p4`), JSON syntax colors (`--j-k/s/n/l`), and `--accent-1..4`. Explicit `tokens` and `overrides` replace derived values.

### 3.4 All 91 Allowed CSS Tokens (`ALLOWED_TOKENS`)

Token values must be `<= 300` chars without `[;{}<>]|url(|expression(|@import`:

- **Surfaces & Chrome:** `--bg`, `--bg2`, `--rail-bg`, `--rail-border`, `--rail-text`, `--rail-muted`, `--panel`, `--panel2`, `--slot-bg`, `--hover`, `--btn-bg` _(active under `controls: 'keycap'`)_, `--btn-border` _(keycap)_, `--btn-text` _(keycap)_, `--input-bg` _(active under `wells: 'recessed'`)_, `--slot-head-bg` _(beveled / slot-head)_, `--tabbar-bg` _(tabs: `'rocker'` or `zone: 'tabbar'`)_
- **Borders & Ink:** `--border`, `--border2`, `--track-tick`, `--text`, `--muted`, `--faint`
- **Accents & Priorities:** `--accent`, `--accent2`, `--accent-weak`, `--on-accent`, `--focus-ring`, `--accent-1`, `--accent-2`, `--accent-3`, `--accent-4`, `--ok`, `--ok-weak`, `--warn`, `--warn-weak`, `--err`, `--err-weak`, `--p1`, `--p2`, `--p3`, `--p4`
- **Syntax, Selection & Diff (`v1` + `v3`):** `--j-k`, `--j-s`, `--j-n`, `--j-l`, `--selection-bg`, `--selection-text`, `--scrollbar-thumb`, `--syn-keyword`, `--syn-string`, `--syn-number`, `--syn-comment`, `--syn-function`, `--diff-ins-bg`, `--diff-del-bg`, `--diff-ins-mark`, `--diff-del-mark`
- **Per-Kit Accents (8):** `--kit-work`, `--kit-debug`, `--kit-transform`, `--kit-inspect`, `--kit-web`, `--kit-generate`, `--kit-reference`, `--kit-node`
- **Layout, Type & Depth:** `--radius`, `--radius-sm`, `--radius-lg`, `--radius-pill`, `--border-w`, `--sidebar-w`, `--control-h`, `--control-h-sm`, `--panel-pad`, `--grid-gap`, `--view-pad-y`, `--view-pad-x`, `--font-size`, `--code-font-size`, `--label-tracking`, `--display-font`, `--mono`, `--sans`, `--bevel-hi`, `--bevel-lo`, `--well-shadow`, `--grille-color`, `--depth`, `--panel-shadow`, `--card-shadow`, `--shadow`

---

## 4. Materials, Textures, Typography & Chrome Enumerations

### `appearance` (`APPEARANCE_OPTIONS`)

- `density`: `'compact' | 'comfortable' | 'spacious'`
- `surface`: `'clean' | 'bordered' | 'elevated' | 'soft'`
- `radius`: `'sharp' | 'rounded' | 'soft'`
- `sidebar`: `'expanded' | 'compact' | 'collapsed'`
- `fontScale`: `'sm' | 'md' | 'lg'`
- `skin`: `'minimal' | 'glass' | 'bento'`
- `shell`: `'workbench' | 'sidebar'`

### `materials` (`MATERIAL_OPTIONS` + numeric)

- `enclosure`: `'flat' | 'hairline' | 'elevated' | 'beveled' | 'frosted' | 'inset-tray' | 'wireframe' | 'hard-offset'`
- `controls`: `'flat' | 'keycap' | 'outlined' | 'pill' | 'hard-press'`
- `iconButtons`: `'match' | 'square' | 'rounded' | 'circle'`
- `wells`: `'flat' | 'recessed' | 'underlined' | 'terminal'`
- `tabs`: `'folder' | 'rocker' | 'pill' | 'underline'`
- `borders`: `'none' | 'hairline' | 'crisp' | 'bold'`
- `indicator`: `'notch' | 'led' | 'tri-led' | 'bar' | 'none'`
- `motion`: `'snappy' | 'tactile' | 'smooth' | 'instant'`
- `radius`: `'sharp' | 'rounded' | 'soft'` **or** `{ sm: 0..16, md: 0..20, lg: 0..24 }`
- `depth`: `0..1` (default `0.45`)

### `textures` (max 5 legacy zones)

- `zone`: `'rail-top' | 'rail-bg' | 'tabbar' | 'canvas' | 'slot-head'`
- `pattern`: `'none' | 'speaker-grille' | 'micro-grid' | 'dot-paper' | 'brushed' | 'scanlines' | 'diagonal-hatch'`
- `pitch`: `3..48` px | `opacity`: `0..0.45` | `height` (`rail-top` only): `4..32` px | `color`: `#rrggbb`

### `typography`, `chrome`, `dynamic`, `brand`

- **`typography`:** `sans`, `mono`, `display` (safe CSS font stacks `<=240` chars), `baseSize` (`12..17`), `codeSize` (`11..16`), `labelTracking` (`0..0.2`), `labelStyle` (`'normal' | 'uppercase' | 'mono-stencil'`), `brandStyle` (`'normal' | 'uppercase' | 'mono'`), `clockStyle` (`'inline' | 'digital-readout' | 'pill' | 'hidden'`).
- **`chrome`:** `brandMark` (`'bar-bottom' | 'solid' | 'outline' | 'dot' | 'hidden'`), `sidebarPosition` (`'left' | 'right' | 'top'`), `sidebarWidth` (`180..320`), `density`, `toolCards` (`'tile' | 'list' | 'matrix'`), `showToolDescriptions` (bool), `compactHomeHeader` (bool), `brandLogo` (1–6 chars).
- **`dynamic`:** `focusDimming` (`'none' | 'subtle' | 'deep'`), `kitAccents` (`boolean` or `{ [kitId]: colorExpr }`).
- **`brand` (`v3`):** `{ name (0..24 chars), logo (1–6 chars OR "asset:<name>"), hideName (boolean) }`.

---

## 5. Style Pack v3: Components, Assets, Backgrounds, Effects & Motion

### 5.1 Components (`components`)

Style **41 built-in parts** or any specific tool via `"tool:<id>"` (targets `[data-tool="<id>"]`):

- **Shell & Nav:** `app`, `sidebar`, `brand`, `brand.logo`, `brand.name`, `nav.group`, `nav.item` _(supports `:on`)_, `tabbar`, `tab` _(supports `:on`)_, `topbar`, `canvas`
- **Containers & Home:** `panel`, `card`, `slot`, `slot.head`, `slot.title`, `slot.notch`, `stage.title`, `clock`, `smart-input`
- **Controls & Overlays:** `button`, `button.primary`, `button.ghost`, `button.danger`, `input`, `select` _(supports `:on` when open, inherits from `input`)_, `code`, `chip`, `segment` _(supports `:on`)_, `kbd`, `modal`, `menu`, `menu.item` _(supports `:on` for selected option)_, `toast`
- **Tool parts:** `badge` (levels, tags, HTTP methods), `alert` (findings, messages, banners), `stat` _(supports `:on`)_ (count tiles, `.mini`), `editor` (rich-text boxes, `:focus` while editing), `ticket` (Tasks cards), `segment.group` (`.seg`), `table.head`

**Inheritance.** Tool parts inherit from a broader part until the pack styles them directly. This lets older packs style every tool:

- `badge` takes `chip`'s radius, borders, font, weight, case, and tracking.
- `alert` takes `panel`'s radius and borders.
- `stat` takes `card`'s shape, background, and shadow.
- `editor` takes `input`, and applies `input:focus` while you edit.
- `ticket` takes all of `card`.
- `segment.group` takes `input`'s radius and borders.

Style the tool part directly to override its inherited values.

**Tones.** `chip`, `badge`, `alert`, and `stat` elements with a tone class (`err`, `warn`, `ok`, `info`, `acc`) keep their meaning colors. The part's `background`, `color`, and `textShadow` apply only to untoned elements. Other properties apply to all elements.

**5 States:** `hover`, `active`, `focus`, `on` (`nav.item`, `tab`, `segment`, `menu.item`, `select`, `stat`), `disabled`. You can write them as `"button:hover": { ... }` or as nested `{ "button": { "hover": { ... } } }`.

**24 Whitelisted Component Properties:**

- **Paint & borders:** `background` (1–4 layers), `color`, `border`, `borderTop`, `borderRight`, `borderBottom`, `borderLeft` (`"none"` or `"<0..12px> <solid|dashed|dotted|double|none> <color>"`).
- **Shape & shadows:** `radius` (1–4 numbers `0..999`), `shadow` (`"none"` or 1–6 shadows), `textShadow` (`"none"` or 1–6 shadows).
- **Typography:** `font` (`sans|mono|display`), `weight` (`100..900`, step 50), `size` (`8..64`), `case` (`upper|lower|capitalize|none`), `tracking` (`-0.1..0.4` em), `italic`, `underline`.
- **Layout & motion:** `padding` (1–4 numbers `0..64`), `height` (`12..160`), `opacity` (`0..1`), `blur` (`0..40` px), `lift` (`-12..12` px `translateY`), `effect` (`glow|bloom|none`), `animation` (name or `{ name, duration, delay, iterations }`).

### 5.2 Bundled Fonts (`fonts`) & Image Assets (`assets`)

- **`fonts`:** Max **3** entries (`role`: `'sans' | 'mono' | 'display'`), `family` (`/^[a-zA-Z0-9 _-]{1,48}$/`), `dataUri` matching `^data:font/woff2;base64,...` (`<= 350,000` chars, validated WOFF2 header), optional `weight` (`1..1000` or `"100 900"`) and `style` (`normal|italic`). DevHub stores fonts in IndexedDB (`pack/<id>/fonts`) and forwards them to Live Canvas workers.
- **`assets`:** Max **12** entries (`name` `/^[a-z][a-z0-9-]{0,31}$/`), `<= 720,000` chars each / `<= 2,900,000` total. DevHub accepts `png`, `jpeg`, `webp`, `avif`, `gif` (with magic-byte validation), and `svg+xml`. `isSafeSvgDocument` validates SVGs and rejects `<script>`, `<foreignObject>`, `on*`, and external `url()` or `href`. Reference assets with `"image": "<name>"` in `backgrounds` or `components`, or with `"logo": "asset:<name>"` in `brand`.

### 5.3 Layered Zone Backgrounds (`backgrounds`)

**10 Zones:** `canvas`, `sidebar`, `tabbar`, `topbar`, `stage`, `panel`, `slot`, `slot-head`, `card`, `modal`.

Each zone accepts a single paint value or an array of **up to 4 layers** `{ color | gradient | image | pattern, pitch, patternColor, opacity, size, position, repeat, blend, attachment }`:

- **Gradients:** CSS string `'linear(135deg, {orange}, alpha({black}, 0.8))'` or structured `{ type: 'linear'|'radial'|'conic', angle, at, shape, repeating, stops (2..10) }`.
- **Blend Modes (`BLENDS`, 10):** `normal`, `multiply`, `screen`, `overlay`, `soft-light`, `hard-light`, `color-dodge`, `color-burn`, `difference`, `luminosity`.

### 5.4 Visual Effects (`effects`) & Liquid Glass

1. **`glow`:** `{ targets, radius (0..48), color, strength (0..1) }` — Drop-shadow glow.
2. **`bloom`:** `{ targets, radius (0..48), color, strength (0..1) }` — Soft text-shadow bloom.
3. **`grain`:** `{ zones, opacity (0..0.4), size (64..512), frequency (0.2..2), blend }` — Tileable SVG `<feTurbulence>` film grain.
4. **`vignette`:** `{ zones, opacity (0..0.9), color }` — Radial edge vignette.
5. **`backdrop`:** `{ targets, blur (0..40), saturate (0.5..2) }` — CSS backdrop filter.
6. **`glass` (Liquid Glass Refraction, `src/core/liquid-glass.js`):**
   - Settings: `targets` (defaults `['modal', 'menu']`), `refraction` (`0..120`, default `48`), `aberration` (`0..24`, default `6`), `bevel` (`2..64`, default `18`), `frost` (`0..12`, default `0.5`), `saturate` (`0.5..3`, default `1.8`), `brightness` (`0.5..1.5`, default `1.02`), `specular` (`0..1`, default `0.5`), `fallbackBlur` (`0..40`, default `20`), `opaque` (fill under `prefers-reduced-transparency: reduce`), `scrim` (overlay color when `'modal'` targeted), `refract` (`'overlays'` [default `modal`/`menu`/`toast`] | `'all'` | part list), `parts` (per-part overrides).
   - **Which targets refract (`refract`):** Every target receives frosted glass. Only targets in `refract` receive a lens. The default value `'overlays'` bends only `modal`, `menu`, and `toast`. A pack that lists `sidebar` or `card` in `targets` without `refract` shows plain frost. Set `refract` to `'all'` to bend every target. You can also set a list, such as `["sidebar", "slot", "card", "smart-input", "modal", "menu", "toast"]`. Every entry must also appear in `targets`. Exclude small or opaque parts (such as chips or a solid primary button). A lens on those parts costs a filter pass and shows no visible effect.
   - **Budget:** DevHub assigns lenses only to surfaces on screen or within 200 px of the screen. The limit is 48 lenses at one time. DevHub assigns overlays first, then follows `targets` order. Surfaces off screen or over the limit keep the frost rule until they scroll into view. Elements of the same size share one lens. A grid of equal cards costs one displacement map.
   - **Runtime Modes:** On Chromium, DevHub generates Snell's-law SVG displacement lenses (`#dh-lg-defs`, that DevHub caches by geometry) for `refract` mode. Other browsers degrade to `backdrop-filter: blur(...)` (`frost`). Under `prefers-reduced-transparency` or **Low graphics**, surfaces use the solid `opaque` color. Safe Mode disables the effect (`off`).
   - **Text on glass:** `toast` defaults to inverted colors (`--text` on `--bg`). If a pack gives toasts a light glass background, also set `"toast": { "color": "{ink}" }` (or similar) so the text stays visible. Error toasts (`.toast.error`) keep their red background and white text even if the pack sets another color.
7. **`pointer` (Pointer light, `src/core/pointer-light.js`):** `{ targets }` (parts, default `['card', 'slot', 'smart-input', 'panel', 'button']`). This effect tells pack CSS where the pointer is. Pack CSS can draw spotlights, crosshairs, or lit edges:
   - `--mx` / `--my` on `#app`: pointer position in viewport px. Read them in `#app::before` or `#app::after`. In `customCss`, write `:scope#app::after`.
   - `--lx` / `--ly` on the target surface under the pointer (px inside it) and a `data-lit` attribute on that surface (read them in its `::before` / `::after`, or style `.tool-card[data-lit]`).
   - DevHub registers these properties as non-inheriting `<length>` values with an initial value of `-9999px`. Gradients remain off-screen until the pointer moves. Each pointer move updates only `#app` and one surface. One passive listener writes at most once per frame. Low graphics and Safe Style mode disable this effect.
   - Example: `#app::after{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(500px circle at var(--mx) var(--my), rgba(255,255,255,.08), transparent 65%)}`.

### 5.5 Motion (`motion`)

`duration` (`0..800` ms), `easing` (`'linear' | 'ease' | 'ease-out' | 'ease-in-out' | 'spring' | 'snap' | [x1,y1,x2,y2]`), `hoverLift` (`0..8` px), `pressDepth` (`0..6` px), and `animations` (max 12 rules using 7 built-in `@keyframes`: `pulse`, `breathe`, `glow-pulse` [GPU-friendly `::after` opacity pulse], `blink`, `float`, `rise`, `sweep`). All motion disables under `prefers-reduced-motion: reduce` and **Low graphics** (Customize → Appearance → Performance, or `?graphics=low`). Motion also pauses when `document.hidden` is true. Low graphics removes `backdrop-filter`, text shadows, and dialog shadows. Do not rely on blur for text contrast. Give glass an `opaque` color.

---

## 6. Scoped Custom CSS, Live Style Studio & Plugin APIs

- **Scoped `customCss`:** DevHub sanitizes `customCss` (`<= 16 KB`, and strips `@import`, `url()`, `expression()`, `behavior`, `<`, and `>`). DevHub compiles it inside `@layer user { @scope (#app, .overlay:not(.dh-safe-overlay)) { ... } }`. `capabilities.js` gates it behind SHA-256 consent. You can recover with **Safe Style Mode** (`Ctrl/Cmd+Shift+Alt+R` or `?safe-style=1`).
- **Live Style Studio (`src/core/style-studio.js`):** Docked drawer with 3 tabs:
  - **Packs & Mix:** Layer Mixer and offline Image-to-Seed palette extractor.
  - **Craft:** Live WCAG AA contrast audit, Auto-fix AA, and WOFF2 uploader.
  - **Lab & Export:** Token Inspector, v3 Design JSON editor, Safe Scoped CSS, Before/After compare, and 30-step Undo/Redo.
- **Theme Engine Plugin APIs (for build-time / core extensions):**
  - `registerMaterialPreset(dimension, name, cssOrFn)` (`src/core/material-presets.js`)
  - `registerEffect(plugin)` and `attachEffectRuntime(id, { update, unmount })` (`src/core/effects.js`). An effect can also define `lowCss(cfg, ctx)`. Under **Low graphics**, DevHub applies `lowCss` instead of `css`/`vars` and unmounts runtimes (for example, glass becomes solid `opaque` surfaces). Effects without `lowCss` disable in Low graphics.
  - `registerPaintHook(id, (design, opts) => ...)` (`src/core/painter.js`)
  - `registerComponentPart(name, { sel, on? })` (`src/core/pack-v3.js`)
  - `appearance.registerSkin(...)`, `appearance.registerShell(...)`, `appearance.registerStylePreset(...)` (`src/core/appearance.js`)

---

## 7. Built-in Themes (`src/themes/`, 14 Packs)

`scripts/themes/build.mjs` generates all built-in Schema v3 theme packs. Run `node scripts/themes/build.mjs` after you edit it. The `--check` flag fails if a committed file is stale. A unit test runs the same validation. DevHub Dark and DevHub Light are the hand-tuned references. The generator enforces their contrast targets on every other built-in theme:

- `--text`: 7:1 contrast.
- `--muted`, `--faint`, status colors, and JSON colors: 4.5:1 on `--bg`, `--panel`, and `--panel2`.
- `--border2`: 3:1 contrast.
- `--on-accent`: 4.5:1 contrast.

When a color misses a target, the generator nudges it toward the ink color (same hue). Built-in themes ship in every build, so they use only system fonts with no images, `customCss`, or keyframe animations.

- **Pairs (dark / light):** `dark` / `light` (DevHub), `nord` / `nord-light` (Nord / Polar Daylight), `catppuccin-mocha` / `catppuccin-latte`, `solarized-dark` / `solarized-light`, `high-contrast` / `high-contrast-light`, `braun-dark` / `braun-light` (Wild Braun)
- **Single scheme:** `crt-phosphor` (CRT Phosphor, dark), `swiss-editorial` (Swiss Broadsheet, light)
- Nord, Catppuccin, and Solarized set `--syn-*` colors from their own palette guides. Braun, CRT, and Swiss keep their materials, textures, and typography.

### Minimal Dual-Scheme v3 Pack Starter

```json
{
  "$schema": "https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json",
  "schemaVersion": 3,
  "id": "sunset-glass",
  "name": "Sunset Glass",
  "colorScheme": "dual",
  "palette": {
    "amber": "#f59e0b",
    "coral": "#f97316"
  },
  "materials": { "tabs": "pill", "borders": "hairline", "radius": { "sm": 6, "md": 10, "lg": 14 } },
  "effects": {
    "glass": {
      "targets": ["sidebar", "card", "modal", "menu"],
      "refract": "all",
      "refraction": 42,
      "aberration": 5,
      "frost": 0.6
    }
  },
  "schemes": {
    "dark": {
      "seed": { "canvas": "#0f1116", "rail": "#090b0e", "panel": "#171a22", "ink": "#f3f4f6", "accent": "{coral}" }
    },
    "light": {
      "seed": { "canvas": "#f5f2eb", "rail": "#17191d", "panel": "#fbfaf7", "ink": "#18191c", "accent": "{coral}" }
    }
  }
}
```
