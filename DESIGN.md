---
name: DevHub
description: Anodized, track-mounted modular engineering workbench in a single self-contained HTML file.
colors:
  signal-orange-dark: '#ff6b35'
  signal-orange-light: '#bf3d10'
  graphite-canvas: '#131518'
  iron-rail-dark: '#0a0b0d'
  graphite-panel: '#1a1d22'
  graphite-panel-recessed: '#21252b'
  chalk-canvas: '#f2f0ea'
  anodized-rail-light: '#1b1d21'
  chalk-panel: '#faf9f5'
  bone-ink: '#f1f0ec'
  graphite-ink: '#16181b'
  steel-accent: '#6b9bd2'
  slate-accent: '#294c73'
  status-ok: '#3fb67f'
  status-warn: '#e2a23b'
  status-err: '#eb6767'
typography:
  stage-heading:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: '21px'
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: '-0.025em'
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: '14px'
    fontWeight: 400
    lineHeight: 1.45
  mono:
    fontFamily: "ui-monospace, 'SF Mono', SFMono-Regular, 'Cascadia Code', 'JetBrains Mono', Menlo, Consolas, monospace"
    fontSize: '13px'
    fontWeight: 500
    lineHeight: 1.5
  slot-header:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: '11px'
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: '0.08em'
  caption:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: '12px'
    fontWeight: 400
    lineHeight: 1.35
rounded:
  sm: '4px'
  md: '6px'
  lg: '8px'
spacing:
  sm: '6px'
  md: '14px'
  lg: '22px'
components:
  button-primary:
    backgroundColor: '{colors.signal-orange-dark}'
    textColor: '{colors.graphite-canvas}'
    rounded: '{rounded.md}'
    height: '34px'
    padding: '0 13px'
  button-secondary:
    backgroundColor: '{colors.graphite-panel-recessed}'
    textColor: '{colors.bone-ink}'
    rounded: '{rounded.md}'
    height: '34px'
    padding: '0 13px'
  input-field:
    backgroundColor: '{colors.graphite-panel}'
    textColor: '{colors.bone-ink}'
    rounded: '{rounded.md}'
    height: '34px'
    padding: '0 11px'
  slot-card:
    backgroundColor: '{colors.graphite-panel}'
    textColor: '{colors.bone-ink}'
    rounded: '{rounded.lg}'
    padding: '10px 12px'
---

# Design System: DevHub

## Overview

**Creative North Star: "Modular Track"**

DevHub is an anodized, track-mounted engineering workbench built for daily use in a pinned browser tab. Every navigation item, machined folder tab, Home slot, and tool panel snaps onto a calibrated structural grid with 1px hairline seams, zero prose bloat, and zero decorative chrome.

The visual system rejects generic SaaS card walls, gradient brand badges, and translucent dialog mud. `DevHub Light` pairs a high-contrast anodized graphite rail (`#1b1d21`) with a warm aluminum-chalk canvas (`#f2f0ea`), while `DevHub Dark` pairs an obsidian spine (`#0a0b0d`) with machined carbon (`#131518`). All 14 built-in Style Packs (7 Dark, 7 Light) are Schema v3 packs that share the rail/slot token contract and parametric material engine.

**Key Characteristics:**

- **Command Stage & Asymmetric Track Grid:** Home opens straight into a bold date/clock stage, tactile Quick Paste deck, and single-row Quick Launch strip above an asymmetric 5 / 4 / 3 slot row (`Notes`, `Up Next`, `Standup`) and compact Tool Index.
- **Equal 7 Dark / 7 Light Style Packs:** `DevHub Dark`, `Nord`, `Catppuccin Mocha`, `Solarized Dark`, `High Contrast`, `Wild Braun Dark`, `CRT Phosphor` paired with `DevHub Light`, `Polar Daylight`, `Catppuccin Latte`, `Solarized Light`, `High Contrast Light`, `Wild Braun Light`, and `Swiss Broadsheet`.
- **Parametric Materials & Live Style Studio:** Orthogonal `data-mat-*`, `data-type-*`, and `data-chrome-*` axes (enclosures, keycaps, wells, tabs, borders, indicators, pure-CSS zone textures, WOFF2 font bundling, OKLCH seed-to-ramp derivation, offline photo palette extraction, and live docked Style Studio drawer) replace rigid hardcoded skins while preserving zero-CLI portability. Workspace Look offers 3 base Surfaces (`Track`, `Modules`, `Frosted`) plus a `Pack` surface option whenever a Style Pack (v2/v3) defines its own materials.
- **CSS Cascade Layers & Customize Sections:** Core stylesheets follow the 9-layer cascade in `src/styles/layers.css` (`@layer base, primitives, app, tool, materials, pack, effects, user, responsive`), with `src/lib/` in `@layer primitives` and tool styles in `@layer tool`. Customize exposes up to 7 sections: `Appearance`, `Tools`, `Workspace`, `Data & Sync`, `Permissions`, `Secrets`, and `Network`.

## Colors

Restrained neutral surfaces carry 95% of the screen while Signal Orange owns active track state and primary actions.

### Primary

- **Signal Orange (Dark / Light)** (`#ff6b35` / `#bf3d10`): Active workbench folder-tab cap, active navigation item accent, focus rings, slot index notches, and primary action buttons.

### Secondary

- **Steel / Slate Accent** (`#6b9bd2` / `#294c73`): Secondary data highlights and syntax key tokens (`--accent2`, `--j-k`).

### Neutral

- **Graphite Canvas / Chalk Canvas** (`#131518` / `#f2f0ea`): Primary workspace background (`--bg`).
- **Iron Rail / Anodized Light Rail** (`#0a0b0d` / `#1b1d21`): Navigation rail surface (`--rail-bg`, paired with `--rail-text` and `--rail-muted`).
- **Graphite Panel / Chalk Panel** (`#1a1d22` / `#faf9f5`): Home slots, tool cells, and elevated panels (`--panel`, `--slot-bg`).

### Named Rules

**The Rail Isolation Rule.** Navigation rail components inside `#sidebar` consume `--rail-bg`, `--rail-border`, `--rail-text`, and `--rail-muted` so two-tone light themes (dark rail + chalk canvas) maintain high legibility across every rail control.

**The Single Active Layer Rule.** Only the active navigation item, active folder-tab top cap, slot index notch, focus ring, and primary CTA carry `--accent`.

## Typography

DevHub uses the platform's native sans-serif stack (`--sans`) for UI chrome and tabular monospace (`--mono`) exclusively for code, payloads, counts, and timestamps.

### Hierarchy

- **Stage Heading** (`700`, `21px`, `-0.025em` tracking): Home Command Stage date headline.
- **Body** (`400`, `14px`, `1.45` line-height): Standard UI copy, tool inputs, and descriptions.
- **Monospace Data** (`500`, `13px`, `1.5` line-height): Code editors, Quick Paste input, tabular counters (`font-variant-numeric: tabular-nums`), and keyboard badges.
- **Caption / Meta** (`400`, `12px`, `1.35` line-height): Secondary tool hints, metadata labels, and table subtitles.
- **Slot & Section Headers** (`700`, `11px`, `0.08em` uppercase tracking): Slot titles (`NOTES`, `UP NEXT`, `STANDUP`, `TOOL INDEX`) and navigation group labels.

## Layout

- **Shell Grid:** `grid-template-columns: var(--sidebar-w) minmax(0, 1fr)` (`232px` expanded, `204px` compact, `58px` collapsed icon rail). When `Home` is active in `Workbench` shell, the redundant `.topbar` collapses cleanly so the Command Stage owns the first viewport.
- **12-Column Home Track (`#hm-modules.hm-track`):** `repeat(12, minmax(0, 1fr))` with `14px` gap. Supports `full` (12), `half` (6), `wide` (5), `third`/`mid` (4), and `narrow` (3) spans.
- **Container Breakpoints (`@container pane`):**
  - `<= 960px`: Home `wide`/`mid`/`third` reflow to `span 6`; `narrow` spans `12`.
  - `<= 680px`: All Home slots (`half`/`wide`/`mid`/`third`/`narrow`) stack to `span 12`.
  - `<= 640px`: Tool `.io`, `.grid2`, and `.checks` grids collapse to a single column inside narrow split panes.
  - `<= 460px`: Home `.stats` KPI strip wraps to 2×2.
- **Viewport Breakpoints (`@media`):**
  - `<= 900px`: Sidebar collapses to `60px` icon rail; split panes stack vertically.
  - `<= 760px`: Replaces the rail with a `min(280px, 85vw)` slide-over drawer, disables Split Pane chrome, and raises touch targets to `44px`.
  - `<= 700px`: Customize `.settings-shell` switches to a top horizontal tab strip.
  - `<= 600px`: Tool split grids collapse to single column with zero horizontal overflow.

## Elevation & Depth

Flat tonal layering with 1px structural hairlines (`--border`, `--border2`) replaces drop shadows on panels and cards (`--panel-shadow: none`, `--card-shadow: none`). Floating overlays (`.modal`, `.menu`, `.toast`, `.dh-sug`, `.studio-drawer`) use `--shadow` (`0 18px 48px rgba(0, 0, 0, 0.52)` in dark; `0 16px 40px rgba(22, 24, 27, 0.14)` in light); `.modal`, `.menu`, `.dh-sug`, and `.studio-drawer` stay 97% opaque in `Frosted` mode while `.toast` stays solid.

## Shapes

Architectural corners with tight radii (`--radius-sm: 4px`, `--radius: 6px`, `--radius-lg: 8px`) by default, scaling cleanly via `[data-radius='sharp']` (`2px / 3px / 4px`) and `[data-radius='soft']` (`8px / 10px / 14px`).

## Components

- **Buttons (`.btn`):** `34px` height (`28px` `.sm`), `6px` radius, `1px solid var(--border2)`, hover shifts to `--hover`, `:focus-visible` shows `2px solid var(--accent)`, `:disabled` drops to `0.45` opacity. Destructive `.btn.danger` stays outlined until hover/focus.
- **Machined Folder Tabs (`.wb-tab`):** `38px` recessed trough (`--bg2`); active tab connects to `--bg` with `1px` side borders and a `2px` top `--accent` cap.
- **Home Slots (`.hm-slot-card`):** `1px solid var(--border)` container with a `36px` `--panel2` header bar, `5px` `--accent` index notch (`.hm-slot-notch`), and `10px 12px 12px` body padding.
- **Inputs (`.input`):** `34px` height (`28px` `.sm`), `--panel` background, `1px solid var(--border2)`, `--accent` border + `--focus-ring` on focus.

## Do's and Don'ts

### Do:

- **Do** use Schema v1 CSS tokens (`--bg`, `--rail-bg`, `--rail-text`, `--panel`, `--accent`, `--border`) so every built-in and user-imported Theme Pack themes both the rail and workspace uniformly.
- **Do** register new Home modules via `Hub.registerHomeWidget` / `homeWidgets` and settings panels via `Hub.registerSettingsSection`.
- **Do** keep UI copy concise and action-oriented, tucking technical diagnostics under collapsible **Advanced** disclosures.

### Don't:

- **Don't** add gradients to the brand badge, decorative shadows to cards, low-opacity muddy modal fills, or one-sided accent bars down rounded boxes.
- **Don't** duplicate bulk actions (e.g., adding a separate `Show all` button alongside `All` checkbox + `Show`/`Hide`).
- **Don't** gate everyday customization (themes, slot visibility, slot width, tool visibility) behind CLI commands.
