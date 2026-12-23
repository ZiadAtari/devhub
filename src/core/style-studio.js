/* =============================================================================
   STYLE STUDIO: non-blocking live docked Style Pack v2 editor (Seeds & OKLCH
   contrast, Material/Texture/Typography/Chrome craft, Photo Extractor, WOFF2
   Fonts, Layer Mixer, Undo/Redo, Before/After compare, Portable Export).
   ============================================================================= */
import Hub from './hub.js';
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast, copy, download } from './ui.js';
import { themes } from './themes.js';
import { appearance } from './appearance.js';
import { renderPackCard } from './pack-picker.js';
import '../styles/style-studio.css';
import {
  CHROME_OPTIONS,
  DYNAMIC_OPTIONS,
  MATERIAL_OPTIONS,
  TEXTURE_OPTIONS,
  TYPOGRAPHY_OPTIONS,
  sanitizeCustomCss,
  validateFontEntry,
  validatePack,
  MAX_PACK_FONTS,
} from './theme-schema.js';
import { auditPaletteContrast, ensureContrast, extractSeedsFromImage, parseHex } from './color-engine.js';
import { isSafeStyleMode, setSafeStyleMode } from './pack-engine.js';
import { KIT_IDS } from './pack-v3.js';

const FONT_STACK_PRESETS = {
  sans: [
    ['System UI', "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"],
    ['Swiss Grotesque', "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif"],
    ['Geometric', "'Inter', 'Avenir Next', 'Segoe UI', system-ui, sans-serif"],
    ['Editorial Serif', "Georgia, 'Iowan Old Style', 'Times New Roman', serif"],
  ],
  mono: [
    ['Platform Mono', "ui-monospace, 'SF Mono', 'Cascadia Code', 'JetBrains Mono', Menlo, Consolas, monospace"],
    ['Technical', "'IBM Plex Mono', 'SF Mono', 'Fira Code', Consolas, monospace"],
    ['Classic Courier', "'Courier New', ui-monospace, monospace"],
  ],
};

const SEED_FIELDS = [
  ['canvas', 'Canvas'],
  ['rail', 'Rail'],
  ['panel', 'Panel'],
  ['ink', 'Ink'],
  ['accent', 'Accent'],
  ['accent2', 'Accent 2'],
];

const TOKEN_GROUPS = [
  [
    'Surfaces',
    ['--bg', '--bg2', '--panel', '--panel2', '--slot-bg', '--hover', '--input-bg', '--slot-head-bg', '--tabbar-bg'],
  ],
  ['Rail', ['--rail-bg', '--rail-border', '--rail-text', '--rail-muted']],
  ['Borders & Ink', ['--border', '--border2', '--track-tick', '--text', '--muted', '--faint']],
  ['Accents & LEDs', ['--accent', '--accent2', '--on-accent', '--accent-1', '--accent-2', '--accent-3', '--accent-4']],
  ['Status & Syntax', ['--ok', '--warn', '--err', '--j-k', '--j-s', '--j-n', '--j-l']],
  [
    'Code, Diff & Selection',
    [
      '--syn-keyword',
      '--syn-string',
      '--syn-number',
      '--syn-function',
      '--syn-comment',
      '--diff-ins-bg',
      '--diff-del-bg',
      '--selection-bg',
      '--scrollbar-thumb',
    ],
  ],
  ['Kit Accents', KIT_IDS.map(k => `--kit-${k}`)],
];

// Tokens that fall back to another token in the app CSS, so the swatch can start from what shows.
const TOKEN_FALLBACK = {
  '--syn-keyword': '--j-l',
  '--syn-string': '--j-s',
  '--syn-number': '--j-n',
  '--syn-function': '--j-k',
  '--syn-comment': '--faint',
  '--diff-ins-bg': '--ok',
  '--diff-del-bg': '--err',
  '--selection-bg': '--accent',
  '--scrollbar-thumb': '--border2',
  '--kit-work': '--accent-1',
  '--kit-debug': '--err',
  '--kit-transform': '--accent2',
  '--kit-inspect': '--j-l',
  '--kit-web': '--ok',
  '--kit-generate': '--warn',
  '--kit-reference': '--j-k',
  '--kit-node': '--ok',
};

let studioEl = null;
let studioTab = 'craft';
let photoSwatches = [];
let tokenFilter = '';
let fontRole = 'sans';
let exportOpts = { paired: true, fonts: true, layout: false, customCss: true };
let designWarnings = [];
let designDraft = null; // Design JSON that did not apply, kept so you can fix it
let designError = '';
let designFor = ''; // theme id the draft and messages belong to
const DESIGN_BLOCKS = ['palette', 'components', 'backgrounds', 'effects', 'motion', 'brand'];

function designText(compiled) {
  const d = appearance.getDraft().design;
  const src = d || compiled;
  const out = {};
  for (const k of DESIGN_BLOCKS) {
    const v = src?.[k];
    if (v && typeof v === 'object' && Object.keys(v).length) out[k] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out, null, 2) : '';
}

/** Validate a design JSON object with the real pack validator (lenient), keeping only design blocks. */
export function validateDesignDraft(text) {
  let obj;
  try {
    obj = text.trim() ? JSON.parse(text) : {};
  } catch (e) {
    return { ok: false, error: 'Not valid JSON: ' + e.message };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return { ok: false, error: 'Design must be a JSON object' };
  const probe = {
    schemaVersion: 3,
    id: 'studio-design',
    name: 'Studio design',
    colorScheme: 'dark',
    tokens: { '--bg': '#000000' },
  };
  for (const k of DESIGN_BLOCKS) if (obj[k] !== undefined) probe[k] = obj[k];
  const extra = Object.keys(obj).filter(k => !DESIGN_BLOCKS.includes(k));
  const r = validatePack(probe, { lenient: true, externalAssets: true });
  if (!r.ok) return { ok: false, error: r.error };
  const design = {};
  for (const k of DESIGN_BLOCKS) if (r.pack[k] !== undefined) design[k] = r.pack[k];
  const warnings = [
    ...extra.map(k => `"${k}" is not a design block (${DESIGN_BLOCKS.join(', ')})`),
    ...(r.warnings || []),
  ];
  return { ok: true, design, warnings };
}

export function closeStyleStudio() {
  if (studioEl) {
    studioEl.remove();
    studioEl = null;
  }
  delete document.documentElement.dataset.studioOpen;
  if (appearance.isComparing()) appearance.setComparing(false);
}

export function isStyleStudioOpen() {
  return Boolean(studioEl && studioEl.isConnected);
}

function currentSeeds(compiled) {
  const tk = compiled.tokens || {};
  const s = compiled.seed || {};
  const hexOr = (a, b, fb) => (parseHex(a) ? a : parseHex(b) ? b : fb);
  return {
    canvas: hexOr(s.canvas, tk['--bg'], '#131518'),
    rail: hexOr(s.rail, tk['--rail-bg'], '#0a0b0d'),
    panel: hexOr(s.panel, tk['--panel'], '#1a1d22'),
    ink: hexOr(s.ink, tk['--text'], '#f1f0ec'),
    accent: hexOr(s.accent, tk['--accent'], '#ff6b35'),
    accent2: hexOr(s.accent2, tk['--accent2'], '#6b9bd2'),
  };
}

function contrastHtml(tokens) {
  return auditPaletteContrast(tokens)
    .map(
      c =>
        `<span class="st-cbadge ${c.ok ? 'ok' : 'bad'}" title="${esc(c.label)}: ${c.ratio}:1 (${c.grade})">${esc(c.label.split(' ')[0])} ${c.ratio}:1 · ${c.grade}</span>`,
    )
    .join('');
}

function renderPacksTab(compiled, list) {
  const mixins = appearance.getDraft().mixins || {};
  const optsFor = kind => {
    const cur = mixins[kind] || '';
    return (
      `<option value="">Active pack (${esc(compiled.packName)})</option>` +
      list.map(t => `<option value="${esc(t.id)}"${cur === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')
    );
  };
  return `
    <div class="st-sec">
      <div class="st-sec-title"><span>Layer Mixer (Mix &amp; Match)</span></div>
      <div class="st-field-row"><span>Palette</span><select class="input sm" data-st-mixin="palette">${optsFor('palette')}</select></div>
      <div class="st-field-row"><span>Materials</span><select class="input sm" data-st-mixin="materials">${optsFor('materials')}</select></div>
      <div class="st-field-row"><span>Typography</span><select class="input sm" data-st-mixin="typography">${optsFor('typography')}</select></div>
      <div class="st-field-row"><span>Chrome</span><select class="input sm" data-st-mixin="chrome">${optsFor('chrome')}</select></div>
    </div>
    <div class="st-sec">
      <div class="st-sec-title"><span>Photo → Pack Palette (Offline)</span></div>
      <div class="st-drop" id="st-photo-drop" tabindex="0" role="button">
        Drop any photo, hardware shot, or screenshot — extracts both Light &amp; Dark packs locally
        <input type="file" id="st-photo-file" accept="image/*" hidden>
      </div>
      ${photoSwatches.length ? `<div class="st-swatches">${photoSwatches.map(h => `<i style="background:${esc(h)}" title="${esc(h)}"></i>`).join('')}<span class="faint" style="font-size:11px;margin-left:auto">Applied to Light &amp; Dark</span></div>` : ''}
    </div>
    <div class="st-sec">
      <div class="st-sec-title">
        <span>Switch or Remix Installed Pack</span>
      </div>
      <div class="st-chips">
        ${list.map(t => renderPackCard(t, { variant: 'chip', on: t.id === compiled.packId })).join('')}
      </div>
    </div>
  `;
}

function renderCraftTab(compiled) {
  const seeds = currentSeeds(compiled);
  const m = compiled.materials || {};
  const ty = compiled.typography || {};
  const ch = compiled.chrome || {};
  const dyn = compiled.dynamic || {};
  const tex = (compiled.textures && compiled.textures[0]) || {
    zone: 'rail-top',
    pattern: 'none',
    pitch: 6,
    opacity: 0.2,
  };
  const radiusVal =
    typeof m.radius === 'object' ? m.radius.md : m.radius === 'sharp' ? 3 : m.radius === 'soft' ? 10 : 6;
  const depthPct = Math.round((m.depth ?? 0.45) * 100);
  const chipGroup = (title, attr, key, opts, cur) =>
    `<div class="st-field-row" style="align-items:flex-start;flex-direction:column;gap:5px"><span>${title}</span><div class="st-chips">${opts
      .map(
        v =>
          `<button type="button" class="st-chip${cur === v ? ' on' : ''}" data-${attr}="${key}" data-val="${v}">${v}</button>`,
      )
      .join('')}</div></div>`;

  return `
    <div class="st-sec">
      <div class="st-sec-title">
        <span>Seed Palette (OKLCH Auto-Ramp)</span>
        <button type="button" class="btn ghost sm" id="st-fix-contrast" title="Ensure WCAG AA contrast">Auto-fix AA</button>
      </div>
      <div class="st-seeds">
        ${SEED_FIELDS.map(
          ([k, lbl]) =>
            `<label class="st-seed"><input type="color" data-st-seed="${k}" value="${esc(seeds[k])}"><span>${lbl}</span></label>`,
        ).join('')}
      </div>
      <div class="st-contrast-row" id="st-contrast-strip">${contrastHtml(compiled.tokens)}</div>
    </div>

    <div class="st-sec">
      <div class="st-sec-title"><span>Materials &amp; Physics</span></div>
      ${chipGroup('Enclosure', 'st-mat', 'enclosure', MATERIAL_OPTIONS.enclosure, m.enclosure)}
      ${chipGroup('Controls', 'st-mat', 'controls', MATERIAL_OPTIONS.controls, m.controls)}
      ${chipGroup('Icon buttons', 'st-mat', 'iconButtons', MATERIAL_OPTIONS.iconButtons, m.iconButtons)}
      ${chipGroup('Input wells', 'st-mat', 'wells', MATERIAL_OPTIONS.wells, m.wells)}
      ${chipGroup('Tabs', 'st-mat', 'tabs', MATERIAL_OPTIONS.tabs, m.tabs)}
      ${chipGroup('Borders', 'st-mat', 'borders', MATERIAL_OPTIONS.borders, m.borders)}
      ${chipGroup('Indicators', 'st-mat', 'indicator', MATERIAL_OPTIONS.indicator, m.indicator)}
      ${chipGroup('Motion', 'st-mat', 'motion', MATERIAL_OPTIONS.motion, m.motion)}
      <div class="st-field-row">
        <label for="st-radius">Corner radius</label>
        <input type="range" id="st-radius" min="0" max="14" step="1" value="${radiusVal}" data-st-range="radius" style="flex:1">
        <span class="st-range-val" data-st-rval="radius">${radiusVal}px</span>
      </div>
      <div class="st-field-row">
        <label for="st-depth">Surface depth</label>
        <input type="range" id="st-depth" min="0" max="100" step="5" value="${depthPct}" data-st-range="depth" style="flex:1">
        <span class="st-range-val" data-st-rval="depth">${depthPct}%</span>
      </div>
    </div>

    <div class="st-sec">
      <div class="st-sec-title"><span>Textures (Pure CSS)</span></div>
      <div class="st-field-row">
        <span>Zone</span>
        <select class="input sm" id="st-tex-zone">${TEXTURE_OPTIONS.zone.map(z => `<option value="${z}"${tex.zone === z ? ' selected' : ''}>${z}</option>`).join('')}</select>
      </div>
      <div class="st-field-row">
        <span>Pattern</span>
        <select class="input sm" id="st-tex-pat">${TEXTURE_OPTIONS.pattern.map(p => `<option value="${p}"${tex.pattern === p ? ' selected' : ''}>${p}</option>`).join('')}</select>
      </div>
      <div class="st-field-row">
        <label for="st-tex-pitch">Pitch</label>
        <input type="range" id="st-tex-pitch" min="3" max="24" step="1" value="${tex.pitch || 6}" data-st-range="texPitch" style="flex:1">
        <span class="st-range-val" data-st-rval="texPitch">${tex.pitch || 6}px</span>
      </div>
      <div class="st-field-row">
        <label for="st-tex-op">Opacity</label>
        <input type="range" id="st-tex-op" min="0" max="35" step="1" value="${Math.round((tex.opacity ?? 0.2) * 100)}" data-st-range="texOp" style="flex:1">
        <span class="st-range-val" data-st-rval="texOp">${Math.round((tex.opacity ?? 0.2) * 100)}%</span>
      </div>
    </div>

    <div class="st-sec">
      <div class="st-sec-title"><span>Typography &amp; Offline Fonts</span></div>
      <div class="st-field-row">
        <span>UI font</span>
        <select class="input sm" id="st-font-sans">
          ${FONT_STACK_PRESETS.sans.map(([nm, val]) => `<option value="${esc(val)}"${ty.sans === val ? ' selected' : ''}>${esc(nm)}</option>`).join('')}
        </select>
      </div>
      <div class="st-field-row">
        <span>Mono font</span>
        <select class="input sm" id="st-font-mono">
          ${FONT_STACK_PRESETS.mono.map(([nm, val]) => `<option value="${esc(val)}"${ty.mono === val ? ' selected' : ''}>${esc(nm)}</option>`).join('')}
        </select>
      </div>
      <div class="st-field-row">
        <label for="st-base-sz">Base size</label>
        <input type="range" id="st-base-sz" min="12" max="17" step="1" value="${ty.baseSize || 14}" data-st-range="baseSize" style="flex:1">
        <span class="st-range-val" data-st-rval="baseSize">${ty.baseSize || 14}px</span>
      </div>
      <div class="st-field-row">
        <label for="st-code-sz">Code size</label>
        <input type="range" id="st-code-sz" min="11" max="16" step="1" value="${ty.codeSize || 13}" data-st-range="codeSize" style="flex:1">
        <span class="st-range-val" data-st-rval="codeSize">${ty.codeSize || 13}px</span>
      </div>
      ${chipGroup('Label style', 'st-type', 'labelStyle', TYPOGRAPHY_OPTIONS.labelStyle, ty.labelStyle)}
      ${chipGroup('Brand style', 'st-type', 'brandStyle', TYPOGRAPHY_OPTIONS.brandStyle, ty.brandStyle)}
      ${chipGroup('Clock readout', 'st-type', 'clockStyle', TYPOGRAPHY_OPTIONS.clockStyle, ty.clockStyle)}
      <div class="row" style="gap:6px">
        <select class="input sm" id="st-woff-role" style="width:108px;flex:none">
          <option value="sans"${fontRole === 'sans' ? ' selected' : ''}>UI (.woff2)</option>
          <option value="mono"${fontRole === 'mono' ? ' selected' : ''}>Mono</option>
          <option value="display"${fontRole === 'display' ? ' selected' : ''}>Display</option>
        </select>
        <button type="button" class="btn sm" id="st-woff-pick" style="flex:1">${icon('upload', 13)} Bundle .woff2 font…</button>
        <input type="file" id="st-woff-file" accept=".woff2,font/woff2" hidden>
      </div>
      ${(compiled.fonts || [])
        .map(
          (f, i) =>
            `<div class="st-field-row"><span class="chip">${esc(f.role)}: ${esc(f.family)} (${Math.round((f.dataUri.length * 0.75) / 1024)} KB)</span><button type="button" class="btn ghost sm icon" data-st-rm-font="${i}" title="Remove font" aria-label="Remove font">${icon('x', 13)}</button></div>`,
        )
        .join('')}
    </div>

    <div class="st-sec">
      <div class="st-sec-title"><span>Chrome &amp; Dynamic Behavior</span></div>
      ${chipGroup('Sidebar dock', 'st-chrome', 'sidebarPosition', CHROME_OPTIONS.sidebarPosition, ch.sidebarPosition)}
      <div class="st-field-row">
        <label for="st-sb-w">Rail width</label>
        <input type="range" id="st-sb-w" min="180" max="300" step="4" value="${ch.sidebarWidth || 232}" data-st-range="sidebarWidth" style="flex:1">
        <span class="st-range-val" data-st-rval="sidebarWidth">${ch.sidebarWidth || 232}px</span>
      </div>
      ${chipGroup('Brand badge', 'st-chrome', 'brandMark', CHROME_OPTIONS.brandMark, ch.brandMark)}
      <div class="st-field-row">
        <label for="st-logo-txt">Brand mark text</label>
        <input class="input sm" id="st-logo-txt" maxlength="6" placeholder="</>" value="${esc(ch.brandLogo || '')}" style="width:86px;text-align:center">
      </div>
      ${chipGroup('Tool index', 'st-chrome', 'toolCards', CHROME_OPTIONS.toolCards, ch.toolCards)}
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-tool-desc"${ch.showToolDescriptions !== false ? ' checked' : ''}> Show tool descriptions</label>
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-compact-home"${ch.compactHomeHeader ? ' checked' : ''}> Compact Home header (hide Quick strip)</label>
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-kit-accents"${dyn.kitAccents ? ' checked' : ''}> Per-kit dynamic accents</label>
      ${chipGroup('Focus dimming', 'st-dyn', 'focusDimming', DYNAMIC_OPTIONS.focusDimming, dyn.focusDimming)}
    </div>
  `;
}

function renderLabTab(compiled) {
  if (designFor && designFor !== themes.activeId()) {
    designDraft = null;
    designError = '';
    designWarnings = [];
    designFor = '';
  }
  const q = tokenFilter.trim().toLowerCase();
  const tk = compiled.tokens || {};
  const draftTokens = appearance.getDraft().tokens?.[compiled.scheme] || {};
  const cssVal = compiled.customCss || '';
  const san = sanitizeCustomCss(cssVal);
  const safeOn = isSafeStyleMode();
  const fontKb = Math.round((compiled.fonts || []).reduce((a, f) => a + f.dataUri.length * 0.75, 0) / 1024);

  return `
    <div class="st-sec">
      <div class="st-sec-title"><span>Token Inspector (${esc(compiled.scheme)})</span></div>
      <input class="input sm" id="st-tok-q" placeholder="Filter tokens…" value="${esc(tokenFilter)}">
      ${TOKEN_GROUPS.map(([grp, keys]) => {
        const shown = keys.filter(k => !q || k.includes(q) || grp.toLowerCase().includes(q));
        if (!shown.length) return '';
        return `<div style="margin-top:4px"><div class="faint" style="font-size:10.5px;font-weight:700;margin-bottom:4px">${esc(grp)}</div><div class="tok-grid">${shown
          .map(k => {
            const val = tk[k] || tk[TOKEN_FALLBACK[k]] || '';
            const isHex = parseHex(val);
            const edited = Object.prototype.hasOwnProperty.call(draftTokens, k);
            return `<label class="tok-row" title="${esc(k)}${edited ? ' (edited)' : ''}">${isHex ? `<input type="color" class="tok-swatch" data-st-tok="${esc(k)}" value="${esc(val)}">` : ''}<span style="min-width:74px;overflow:hidden;text-overflow:ellipsis">${esc(k.slice(2))}${edited ? ' •' : ''}</span></label>`;
          })
          .join('')}</div></div>`;
      }).join('')}
    </div>

    <div class="st-sec">
      <div class="st-sec-title">
        <span>Pack Design JSON (v3)</span>
        <button type="button" class="btn ghost sm" id="st-design-reset">Reset</button>
      </div>
      <textarea class="input st-css-ed st-design-ed" id="st-design-ed" spellcheck="false" placeholder='{ "palette": { "teal": "#3fd2c1" }, "components": { "button.primary": { "radius": 999, "background": "{teal}" } } }'>${esc(designDraft ?? designText(compiled))}</textarea>
      <div class="row" style="gap:6px"><button type="button" class="btn sm" id="st-design-apply">Apply design</button><span class="faint" style="font-size:11px">palette · components · backgrounds · effects · motion · brand</span></div>
      ${designError ? `<div class="msg err" style="margin-top:0">${esc(designError)}</div>` : ''}
      ${designWarnings.length ? `<div class="msg warn" style="margin-top:0">${designWarnings.slice(0, 12).map(esc).join('<br>')}</div>` : ''}
    </div>

    <div class="st-sec">
      <div class="st-sec-title">
        <span>Scoped Custom CSS (Advanced)</span>
        <button type="button" class="btn ghost sm" id="st-safe-toggle">${safeOn ? 'Exit Safe Mode' : 'Safe Mode'}</button>
      </div>
      <textarea class="input st-css-ed" id="st-css-ed" spellcheck="false" placeholder="/* Scoped to #app; external url() and @import are stripped */">${esc(cssVal)}</textarea>
      ${san.warnings.length ? `<div class="msg warn" style="margin-top:0">${esc(san.warnings.join(' · '))}</div>` : ''}
      <div class="faint" style="font-size:11px">Emergency bypass shortcut: <span class="kbd">Ctrl+Shift+Alt+R</span></div>
    </div>

    <div class="st-sec">
      <div class="st-sec-title"><span>Save &amp; Export Portable Pack</span></div>
      <input class="input sm" id="st-pack-name" placeholder="Pack name (e.g. Retro Field)…">
      <input class="input sm" id="st-pack-desc" placeholder="Short description (optional)…">
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-exp-pair"${exportOpts.paired ? ' checked' : ''}> Bundle Light + Dark schemes</label>
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-exp-fonts"${exportOpts.fonts ? ' checked' : ''}> Embed WOFF2 fonts${fontKb ? ` (+${fontKb} KB)` : ''}</label>
      <label class="check" style="font-size:12px"><input type="checkbox" id="st-exp-layout"${exportOpts.layout ? ' checked' : ''}> Include workspace shell &amp; Home slots</label>
      <div class="row" style="gap:6px;margin-top:4px">
        <button type="button" class="btn sm primary" id="st-save-pack" style="flex:1">Save Pack</button>
        <button type="button" class="btn sm" id="st-dl-pack" title="Download .devhub-pack.json">${icon('download', 13)} Export</button>
        <button type="button" class="btn sm" id="st-cp-pack" title="Copy pack JSON">${icon('copy', 13)}</button>
      </div>
    </div>
  `;
}

function renderStudio() {
  if (!studioEl) return;
  const body = $('.st-body', studioEl);
  const scrollTop = body ? body.scrollTop : 0;

  const compiled = appearance.compiled();
  const list = themes.list();
  const comparing = appearance.isComparing();
  const scheme = compiled.scheme;
  const activeTheme = themes.get(compiled.packId);

  studioEl.innerHTML = `
    <div class="st-head">
      ${icon('palette', 15)}
      <span class="st-head-title">${esc(compiled.packName)}</span>
      <button type="button" class="btn ghost sm icon" id="st-scheme-flip" title="Preview ${scheme === 'dark' ? 'light' : 'dark'} scheme" aria-label="Preview ${scheme === 'dark' ? 'light' : 'dark'} scheme">${icon(scheme === 'dark' ? 'sun' : 'moon', 14)}</button>
      <button type="button" class="btn ghost sm icon" id="st-undo" title="Undo" aria-label="Undo" ${appearance.canUndo() ? '' : 'disabled'}>${icon('rotate-ccw', 13)}</button>
      <button type="button" class="btn ghost sm icon" id="st-redo" title="Redo" aria-label="Redo" ${appearance.canRedo() ? '' : 'disabled'}>${icon('repeat', 13)}</button>
      <button type="button" class="btn ghost sm icon" id="st-compare" title="Hold or click to compare original" aria-label="Compare with original" aria-pressed="${comparing}">${icon('eye', 14)}</button>
      ${activeTheme ? `<button type="button" class="btn ghost sm icon danger" id="st-del-pack" data-st-del-pack="${esc(activeTheme.id)}" title="Delete pack" aria-label="Delete pack">${icon('trash', 13)}</button>` : ''}
      <button type="button" class="btn ghost sm icon" id="st-close" title="Close Style Studio" aria-label="Close Style Studio">${icon('x', 14)}</button>
    </div>
    <div class="st-tabs">
      <button type="button" data-st-tab="packs" class="${studioTab === 'packs' ? 'on' : ''}">Packs &amp; Mix</button>
      <button type="button" data-st-tab="craft" class="${studioTab === 'craft' ? 'on' : ''}">Craft</button>
      <button type="button" data-st-tab="lab" class="${studioTab === 'lab' ? 'on' : ''}">Lab &amp; Export</button>
    </div>
    <div class="st-body">
      ${studioTab === 'packs' ? renderPacksTab(compiled, list) : studioTab === 'lab' ? renderLabTab(compiled) : renderCraftTab(compiled)}
    </div>
    <div class="st-foot">
      <button type="button" class="btn sm ghost" id="st-reset-draft">Reset</button>
      <div class="spacer"></div>
      <button type="button" class="btn sm" id="st-quick-exp">${icon('download', 13)} Export JSON</button>
      <button type="button" class="btn sm primary" id="st-done">Done</button>
    </div>
  `;

  const nextBody = $('.st-body', studioEl);
  if (nextBody && scrollTop) nextBody.scrollTop = scrollTop;
  const mixins = appearance.getDraft().mixins || {};
  studioEl.querySelectorAll('[data-st-mixin]').forEach(sel => {
    sel.value = mixins[sel.dataset.stMixin] || '';
  });
  bindStudioEvents();
}

function bindStudioEvents() {
  if (!studioEl) return;
  const cmpBtn = $('#st-compare', studioEl);
  if (cmpBtn) {
    let held = false;
    cmpBtn.onpointerdown = () => {
      held = true;
      appearance.setComparing(true);
    };
    const release = () => {
      if (held) {
        held = false;
        appearance.setComparing(false);
      }
    };
    cmpBtn.onpointerup = release;
    cmpBtn.onpointerleave = release;
    cmpBtn.onpointercancel = release;
    cmpBtn.onclick = () => {
      if (!held) {
        appearance.setComparing(!appearance.isComparing());
        renderStudio();
      }
    };
  }

  // One undo step for each edit of a control: taken at its first input, closed by its change event.
  let editing = null;
  const beginEdit = t => {
    if (t === editing || t.id === 'st-tok-q') return;
    if (!(t.dataset.stSeed || t.dataset.stTok || t.dataset.stRange || t.id === 'st-logo-txt' || t.id === 'st-css-ed'))
      return;
    editing = t;
    appearance.checkpoint();
    const undo = $('#st-undo', studioEl);
    if (undo) undo.disabled = false;
  };

  studioEl.oninput = e => {
    const t = e.target;
    const scheme = themes.activeScheme();
    beginEdit(t);
    if (t.dataset.stSeed) {
      appearance.updateDraft(
        'seed',
        { scheme, seed: { [t.dataset.stSeed]: t.value } },
        { recordUndo: false, live: true },
      );
      const strip = $('#st-contrast-strip', studioEl);
      if (strip) {
        const updateStrip = () => {
          const c = themes.compiled() || appearance.compiled();
          strip.innerHTML = contrastHtml(c.tokens);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(updateStrip);
        else updateStrip();
      }
      return;
    }
    if (t.dataset.stTok) {
      appearance.updateDraft(
        'schemeToken',
        { scheme, key: t.dataset.stTok, val: t.value },
        { recordUndo: false, live: true },
      );
      return;
    }
    if (t.dataset.stRange) {
      const k = t.dataset.stRange;
      const v = Number(t.value);
      const valEl = $(`[data-st-rval="${k}"]`, studioEl);
      if (k === 'radius') {
        if (valEl) valEl.textContent = `${v}px`;
        appearance.updateDraft(
          'materials',
          { radius: { sm: Math.max(0, Math.round(v * 0.5)), md: v, lg: v + 2 } },
          { recordUndo: false, live: true },
        );
      } else if (k === 'depth') {
        if (valEl) valEl.textContent = `${v}%`;
        appearance.updateDraft('materials', { depth: Number((v / 100).toFixed(2)) }, { recordUndo: false, live: true });
      } else if (k === 'texPitch' || k === 'texOp') {
        const curTex = (appearance.compiled().textures && appearance.compiled().textures[0]) || {
          zone: 'rail-top',
          pattern: 'speaker-grille',
          pitch: 6,
          opacity: 0.2,
          height: 12,
        };
        const next = {
          ...curTex,
          ...(k === 'texPitch' ? { pitch: v } : { opacity: Number((v / 100).toFixed(2)) }),
        };
        if (valEl) valEl.textContent = k === 'texPitch' ? `${v}px` : `${v}%`;
        appearance.updateDraft('textures', [next], { recordUndo: false, live: true });
      } else if (k === 'baseSize' || k === 'codeSize') {
        if (valEl) valEl.textContent = `${v}px`;
        appearance.updateDraft('typography', { [k]: v }, { recordUndo: false, live: true });
      } else if (k === 'sidebarWidth') {
        if (valEl) valEl.textContent = `${v}px`;
        appearance.updateDraft('chrome', { sidebarWidth: v }, { recordUndo: false, live: true });
      }
      return;
    }
    if (t.id === 'st-logo-txt') {
      appearance.updateDraft('chrome', { brandLogo: t.value.slice(0, 6) }, { recordUndo: false, live: true });
    } else if (t.id === 'st-css-ed') {
      appearance.updateDraft('customCss', t.value, { recordUndo: false, live: true });
    } else if (t.id === 'st-tok-q') {
      tokenFilter = t.value;
      const pos = t.selectionStart;
      renderStudio();
      const nextQ = $('#st-tok-q', studioEl);
      if (nextQ) {
        nextQ.focus();
        nextQ.setSelectionRange(pos, pos);
      }
    }
  };

  studioEl.onchange = async e => {
    const t = e.target;
    appearance.flushPending();
    editing = null;
    if (t.dataset.stSeed || t.dataset.stTok) {
      renderStudio();
      return;
    }
    if (t.dataset.stMixin) {
      appearance.applyLayerMixin(t.dataset.stMixin, t.value);
      toast(t.value ? `Applied ${t.dataset.stMixin} layer` : `Reset ${t.dataset.stMixin} layer`);
      renderStudio();
      return;
    }
    if (t.id === 'st-tex-zone' || t.id === 'st-tex-pat') {
      const zone = $('#st-tex-zone', studioEl)?.value || 'rail-top';
      const pattern = $('#st-tex-pat', studioEl)?.value || 'none';
      const curTex = (appearance.compiled().textures && appearance.compiled().textures[0]) || {
        pitch: 6,
        opacity: 0.2,
        height: 12,
      };
      appearance.updateDraft(
        'textures',
        pattern === 'none' ? [] : [{ ...curTex, zone, pattern, height: zone === 'rail-top' ? 12 : undefined }],
      );
      return renderStudio();
    }
    if (t.id === 'st-font-sans') {
      appearance.updateDraft('typography', { sans: t.value });
      return renderStudio();
    }
    if (t.id === 'st-font-mono') {
      appearance.updateDraft('typography', { mono: t.value });
      return renderStudio();
    }
    if (t.id === 'st-woff-role') {
      fontRole = t.value;
      return;
    }
    if (t.id === 'st-tool-desc') {
      appearance.updateDraft('chrome', { showToolDescriptions: t.checked });
      return renderStudio();
    }
    if (t.id === 'st-compact-home') {
      appearance.updateDraft('chrome', { compactHomeHeader: t.checked });
      return renderStudio();
    }
    if (t.id === 'st-kit-accents') {
      appearance.updateDraft('dynamic', { kitAccents: t.checked });
      return renderStudio();
    }
    if (t.id === 'st-exp-pair') exportOpts.paired = t.checked;
    if (t.id === 'st-exp-fonts') exportOpts.fonts = t.checked;
    if (t.id === 'st-exp-layout') exportOpts.layout = t.checked;
    if (t.id === 'st-photo-file' && t.files?.[0]) {
      try {
        const res = await extractSeedsFromImage(t.files[0]);
        photoSwatches = res.swatches;
        appearance.updateDraft('seed', { scheme: 'light', seed: res.light });
        appearance.updateDraft('seed', { scheme: 'dark', seed: res.dark }, { recordUndo: false });
        toast('Extracted Light & Dark palette from image');
        renderStudio();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (t.id === 'st-woff-file' && t.files?.[0]) {
      const f = t.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        const rawUri = String(reader.result || '').replace(/^data:[^;]+;base64,/, 'data:font/woff2;base64,');
        const family =
          f.name
            .replace(/\.[^.]+$/, '')
            .replace(/[^a-zA-Z0-9 _-]/g, ' ')
            .trim()
            .slice(0, 40) || 'CustomFont';
        const res = validateFontEntry({ role: fontRole, family, dataUri: rawUri });
        if (!res.ok) return toast(res.error, 'error');
        const curFonts = (appearance.compiled().fonts || []).filter(x => x.role !== fontRole);
        appearance.updateDraft('fonts', [...curFonts, res.font].slice(0, MAX_PACK_FONTS));
        toast(`Bundled font "${res.font.family}"`);
        renderStudio();
      };
      reader.readAsDataURL(f);
    }
  };

  const dropEl = $('#st-photo-drop', studioEl);
  if (dropEl) {
    dropEl.ondragover = e => {
      e.preventDefault();
      dropEl.classList.add('over');
    };
    dropEl.ondragleave = () => dropEl.classList.remove('over');
    dropEl.ondrop = async e => {
      e.preventDefault();
      dropEl.classList.remove('over');
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      try {
        const res = await extractSeedsFromImage(file);
        photoSwatches = res.swatches;
        appearance.updateDraft('seed', { scheme: 'light', seed: res.light });
        appearance.updateDraft('seed', { scheme: 'dark', seed: res.dark }, { recordUndo: false });
        toast('Extracted Light & Dark palette from image');
        renderStudio();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  studioEl.onclick = e => {
    const t = e.target;
    if (t.closest('#st-close') || t.closest('#st-done')) return closeStyleStudio();
    if (t.closest('#st-scheme-flip')) {
      themes.toggleLightDark();
      return renderStudio();
    }
    if (t.closest('#st-undo')) {
      appearance.undo();
      return renderStudio();
    }
    if (t.closest('#st-redo')) {
      appearance.redo();
      return renderStudio();
    }
    if (t.closest('#st-reset-draft')) {
      appearance.updateDraft('reset');
      toast('Draft reset');
      return renderStudio();
    }
    if (t.closest('#st-design-apply')) {
      const typed = $('#st-design-ed', studioEl)?.value || '';
      const r = validateDesignDraft(typed);
      designDraft = r.ok ? null : typed;
      designFor = themes.activeId();
      designError = r.ok ? '' : r.error;
      designWarnings = r.ok ? r.warnings : [];
      if (r.ok) {
        appearance.updateDraft('design', r.design);
        toast(r.warnings.length ? `Design applied with ${r.warnings.length} warning(s)` : 'Design applied');
      }
      return renderStudio();
    }
    if (t.closest('#st-design-reset')) {
      designDraft = null;
      designError = '';
      designWarnings = [];
      appearance.updateDraft('design', null);
      toast("Design reset to the pack's own");
      return renderStudio();
    }
    if (t.closest('#st-safe-toggle')) {
      setSafeStyleMode(!isSafeStyleMode());
      appearance.apply();
      toast(isSafeStyleMode() ? 'Safe Mode ON' : 'Safe Mode OFF');
      return renderStudio();
    }
    const tabBtn = t.closest('[data-st-tab]');
    if (tabBtn) {
      studioTab = tabBtn.dataset.stTab;
      return renderStudio();
    }
    const delPack = t.closest('[data-st-del-pack]');
    if (delPack) {
      appearance.confirmDeletePack(delPack.dataset.stDelPack, { onDone: () => renderStudio() });
      return;
    }
    const pickPack = t.closest('[data-st-pick-pack]');
    if (pickPack) {
      appearance.selectPack(pickPack.dataset.stPickPack);
      return renderStudio();
    }
    const matBtn = t.closest('[data-st-mat]');
    if (matBtn) {
      appearance.updateDraft('materials', { [matBtn.dataset.stMat]: matBtn.dataset.val });
      return renderStudio();
    }
    const tyBtn = t.closest('[data-st-type]');
    if (tyBtn) {
      appearance.updateDraft('typography', { [tyBtn.dataset.stType]: tyBtn.dataset.val });
      return renderStudio();
    }
    const chBtn = t.closest('[data-st-chrome]');
    if (chBtn) {
      appearance.updateDraft('chrome', { [chBtn.dataset.stChrome]: chBtn.dataset.val });
      return renderStudio();
    }
    const dynBtn = t.closest('[data-st-dyn]');
    if (dynBtn) {
      appearance.updateDraft('dynamic', { [dynBtn.dataset.stDyn]: dynBtn.dataset.val });
      return renderStudio();
    }
    if (t.closest('#st-fix-contrast')) {
      const comp = appearance.compiled();
      const tk = comp.tokens || {};
      const scheme = comp.scheme;
      const fixedText = ensureContrast(tk['--text'], tk['--panel'], 7.0);
      const fixedMuted = ensureContrast(tk['--muted'], tk['--panel'], 4.6);
      const fixedRail = ensureContrast(tk['--rail-text'], tk['--rail-bg'], 7.0);
      const fixedRailM = ensureContrast(tk['--rail-muted'], tk['--rail-bg'], 4.6);
      appearance.updateDraft('schemeToken', { scheme, key: '--text', val: fixedText });
      appearance.updateDraft('schemeToken', { scheme, key: '--muted', val: fixedMuted }, { recordUndo: false });
      appearance.updateDraft('schemeToken', { scheme, key: '--rail-text', val: fixedRail }, { recordUndo: false });
      appearance.updateDraft('schemeToken', { scheme, key: '--rail-muted', val: fixedRailM }, { recordUndo: false });
      toast('Adjusted contrast to WCAG AA/AAA');
      return renderStudio();
    }
    if (t.closest('#st-photo-drop')) {
      $('#st-photo-file', studioEl)?.click();
      return;
    }
    if (t.closest('#st-woff-pick')) {
      $('#st-woff-file', studioEl)?.click();
      return;
    }
    const rmFont = t.closest('[data-st-rm-font]');
    if (rmFont) {
      const idx = Number(rmFont.dataset.stRmFont);
      const curFonts = (appearance.compiled().fonts || []).slice();
      curFonts.splice(idx, 1);
      appearance.updateDraft('fonts', curFonts);
      return renderStudio();
    }
    const buildExport = () => {
      const nm = ($('#st-pack-name', studioEl)?.value || '').trim() || `${appearance.compiled().packName} Remix`;
      const desc = ($('#st-pack-desc', studioEl)?.value || '').trim();
      return appearance.bakeCurrentPack({
        name: nm,
        description: desc,
        includePair: exportOpts.paired,
        includeFonts: exportOpts.fonts,
        includeLayout: exportOpts.layout,
        includeCustomCss: exportOpts.customCss,
      });
    };
    if (t.closest('#st-save-pack')) {
      const nm = ($('#st-pack-name', studioEl)?.value || '').trim();
      if (!nm) return toast('Enter a pack name', 'error');
      try {
        const saved = appearance.saveLivePack(nm, {
          description: $('#st-pack-desc', studioEl)?.value || '',
          includePair: exportOpts.paired,
          includeFonts: exportOpts.fonts,
          includeLayout: exportOpts.layout,
          includeCustomCss: exportOpts.customCss,
        });
        toast('Saved pack: ' + saved.name);
        renderStudio();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (t.closest('#st-dl-pack') || t.closest('#st-quick-exp')) {
      try {
        const pack = buildExport();
        download(`devhub-pack-${pack.id}.json`, JSON.stringify(pack, null, 2));
        toast('Exported ' + pack.name);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (t.closest('#st-cp-pack')) {
      try {
        const pack = buildExport();
        copy(JSON.stringify(pack, null, 2), 'Copied Style Pack JSON');
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  };
}

export function openStyleStudio(initialTab = 'craft') {
  studioTab = ['packs', 'craft', 'lab'].includes(initialTab) ? initialTab : 'craft';
  if (!studioEl || !studioEl.isConnected) {
    studioEl = document.createElement('aside');
    studioEl.className = 'studio-drawer';
    studioEl.setAttribute('role', 'dialog');
    studioEl.setAttribute('aria-label', 'Style Studio');
    document.body.appendChild(studioEl);
    document.documentElement.dataset.studioOpen = 'true';
  }
  renderStudio();
  return studioEl;
}

let studioFeatureInit = false;
export function initStyleStudioFeature() {
  Hub.openStyleStudio = openStyleStudio;
  if (studioFeatureInit) return;
  studioFeatureInit = true;
  Hub.paletteSources.push(() => [
    {
      section: 'Actions',
      label: 'Open Style Studio',
      icon: 'sparkles',
      kw: 'style studio theme pack builder colors materials textures fonts custom css',
      run: () => openStyleStudio('craft'),
    },
    {
      section: 'Actions',
      label: 'Extract style pack from image…',
      icon: 'palette',
      kw: 'photo image palette extractor theme pack',
      run: () => openStyleStudio('packs'),
    },
  ]);
}
