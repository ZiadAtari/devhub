/* =============================================================================
   MATERIAL PRESET REGISTRY: declarative `@layer materials` & `@layer effects`
   presets compiled on demand from the active Design (replacing monolithic
   [data-mat-*] attribute selector cascades).
   ============================================================================= */

const registry = new Map();

function ensureDim(dim) {
  let m = registry.get(dim);
  if (!m) {
    m = new Map();
    registry.set(dim, m);
  }
  return m;
}

export function registerMaterialPreset(dimension, name, cssOrFn) {
  if (!dimension || !name || (typeof cssOrFn !== 'string' && typeof cssOrFn !== 'function')) {
    throw new Error('Material preset requires (dimension, name, cssStringOrFn)');
  }
  ensureDim(dimension).set(name, cssOrFn);
}

export function getMaterialPresetCss(dimension, name, design) {
  const entry = registry.get(dimension)?.get(name);
  if (!entry) return '';
  return typeof entry === 'function' ? entry(design) : entry;
}

export function listMaterialDimensions() {
  return [...registry.keys()];
}

const RAIL_GHOST_RULES =
  '#sidebar .btn.ghost{color:var(--rail-muted,var(--muted))}#sidebar .btn.ghost:hover{color:var(--rail-text,var(--text))}';

/* ---------- 1. Borders ---------- */
const CRISP_OR_BOLD_BORDERS = [
  '.panel,.hm-slot-card,.tool-card,.input,.btn,.chip,.cust-kit,.cust-bulk,.out,pre.code,.code-out,.stat,.mini,.seg{border-width:var(--border-w);border-color:var(--border2)}',
  '.cust-kit.on{border-color:var(--accent)}',
  'button.offline,#storage-status .chip{border-width:var(--border-w);border-color:color-mix(in srgb,var(--rail-status,var(--rail-text,var(--text))) 55%,var(--rail-border,var(--border)))}',
  '.modal,.menu,.dh-sug,.hsmart{border-width:2px;border-color:var(--border2)}',
].join('\n');

registerMaterialPreset(
  'borders',
  'none',
  '.panel,.hm-slot-card,.tool-card,.chip,.badge,.stat,.mini,.cust-kit,button.offline,#storage-status .chip{border-color:transparent}',
);
registerMaterialPreset('borders', 'crisp', CRISP_OR_BOLD_BORDERS);
registerMaterialPreset('borders', 'bold', CRISP_OR_BOLD_BORDERS);

/* ---------- 2. Enclosures ---------- */
registerMaterialPreset('enclosure', 'flat', '.panel,.hm-slot-card,.tool-card{box-shadow:none}');
registerMaterialPreset(
  'enclosure',
  'elevated',
  '.panel,.hm-slot-card,.hsmart{box-shadow:0 3px calc(12px * var(--depth)) rgba(0,0,0,calc(0.2 * var(--depth)))}',
);
registerMaterialPreset(
  'enclosure',
  'beveled',
  [
    '.panel,.hm-slot-card,.hm-launch-chip,.tool-card{border-color:var(--border2);box-shadow:inset 0 1px 0 var(--bevel-hi),0 2px 0 var(--border)}',
    '.hm-slot-head{background:var(--slot-head-bg,var(--panel2));border-bottom-color:var(--border2)}',
    '.hsmart{box-shadow:inset 0 2px 5px var(--well-shadow),0 2px 0 var(--border)}',
  ].join('\n'),
);
registerMaterialPreset(
  'enclosure',
  'inset-tray',
  [
    '#app{background:var(--bg2);padding:10px;gap:10px}',
    '#sidebar,main{border:1px solid var(--border);border-radius:var(--radius-lg);background:var(--bg);overflow:hidden}',
    '#sidebar{background:var(--rail-bg,var(--bg2));border-color:var(--rail-border,var(--border))}',
  ].join('\n'),
);
registerMaterialPreset(
  'enclosure',
  'frosted',
  [
    '#app{background:linear-gradient(155deg,var(--bg) 0%,var(--bg2) 100%)}',
    '#sidebar{background:color-mix(in srgb,var(--rail-bg,var(--bg2)) 88%,transparent);backdrop-filter:blur(18px) saturate(1.2);-webkit-backdrop-filter:blur(18px) saturate(1.2)}',
    '#tabbar,.topbar,.split-head{background:color-mix(in srgb,var(--bg2) 84%,transparent);backdrop-filter:blur(16px) saturate(1.2);-webkit-backdrop-filter:blur(16px) saturate(1.2)}',
    '.panel,.hm-slot-card,.tool-card,.hsmart{background:color-mix(in srgb,var(--panel) 90%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}',
    '.modal,.menu,.dh-sug,.modal.palette{background:color-mix(in srgb,var(--panel) 97%,transparent);backdrop-filter:blur(20px) saturate(1.15);-webkit-backdrop-filter:blur(20px) saturate(1.15);border:1px solid var(--border2);box-shadow:var(--shadow)}',
  ].join('\n'),
);
registerMaterialPreset(
  'enclosure',
  'wireframe',
  [
    '.panel,.hm-slot-card,.tool-card,.hsmart{background:transparent;border-color:var(--border2);box-shadow:none}',
    '.hm-slot-head{background:color-mix(in srgb,var(--accent) 8%,transparent);border-bottom-color:var(--border2)}',
  ].join('\n'),
);
registerMaterialPreset(
  'enclosure',
  'hard-offset',
  [
    '.panel,.hm-slot-card,.hsmart,.modal,.menu,.dh-sug{border-color:var(--text);box-shadow:3px 3px 0 var(--border2)}',
    '.tool-card:hover{box-shadow:2px 2px 0 var(--accent)}',
  ].join('\n'),
);

/* ---------- 3. Controls & Keycaps ---------- */
registerMaterialPreset(
  'controls',
  'keycap',
  [
    '.btn{background:var(--btn-bg,var(--panel2));border-color:var(--btn-border,var(--border2));color:var(--btn-text,var(--text));box-shadow:inset 0 1px 0 var(--bevel-hi),inset 0 -2px 0 var(--bevel-lo),0 1px 0 var(--bevel-lo)}',
    '.btn:active{transform:translateY(1px);box-shadow:inset 0 2px 3px var(--bevel-lo)}',
    '.btn.ghost{background:transparent;border-color:transparent;box-shadow:none}',
    '.btn.ghost:hover{background:var(--hover);border-color:var(--border);box-shadow:inset 0 1px 0 var(--bevel-hi)}',
    '.btn.primary{background:var(--accent);color:var(--on-accent);border-color:color-mix(in srgb,var(--accent) 80%,#000);box-shadow:inset 0 1px 0 rgba(255,255,255,0.32),inset 0 -2px 0 rgba(0,0,0,0.28),0 1px 0 rgba(0,0,0,0.22);font-weight:650}',
    '.btn.primary:active{box-shadow:inset 0 2px 4px rgba(0,0,0,0.36)}',
    '.seg button.on{box-shadow:inset 0 1px 0 var(--bevel-hi),0 1px 2px var(--bevel-lo),0 0 0 1px var(--border2);border-bottom:2px solid var(--accent)}',
    '.kbd{box-shadow:inset 0 1px 0 var(--bevel-hi),0 1px 0 var(--border2)}',
    '.tool-card:active{transform:translateY(1px)}',
    '.chip{border-color:var(--border2);box-shadow:inset 0 1px 0 var(--bevel-hi),0 1px 0 var(--bevel-lo)}',
    '.cust-kit{border-color:var(--border2);box-shadow:inset 0 1px 0 var(--bevel-hi),inset 0 -1px 0 var(--bevel-lo),0 1px 0 var(--bevel-lo)}',
    '.cust-kit.on{border-color:var(--accent)}',
    '.cust-kit:active{transform:translateY(1px);box-shadow:inset 0 2px 3px var(--bevel-lo)}',
    'button.offline,#storage-status .chip{border-color:color-mix(in srgb,var(--rail-status,var(--rail-text,var(--text))) 50%,var(--rail-border,var(--border)));box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),inset 0 -2px 0 rgba(0,0,0,0.36),0 1px 0 rgba(0,0,0,0.36)}',
    'button.offline:active,#storage-status .chip.is-link:active{transform:translateY(1px);box-shadow:inset 0 2px 3px rgba(0,0,0,0.45)}',
  ].join('\n'),
);
registerMaterialPreset(
  'controls',
  'outlined',
  [
    '.btn{background:transparent;border-color:var(--border2)}',
    '.btn.primary{background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--accent);border-color:var(--accent)}',
    '.btn.primary:hover{background:var(--accent);color:var(--on-accent)}',
    '.chip,.cust-kit,button.offline,#storage-status .chip{background:transparent}',
    '.cust-kit.on{background:var(--accent-weak);border-color:var(--accent);color:var(--accent)}',
  ].join('\n'),
);
registerMaterialPreset(
  'controls',
  'pill',
  '.btn,.dh-select-trigger.input,.seg,.seg button,.hm-launch-chip,.chip,.badge,.cust-kit,.cust-pair-tag,.tb-chip,button.offline,#storage-status .chip,.nav-count{border-radius:999px}',
);
registerMaterialPreset(
  'controls',
  'hard-press',
  [
    '.btn{border-color:var(--text);box-shadow:2px 2px 0 var(--border2)}',
    '.btn.primary{border-color:var(--text);box-shadow:2px 2px 0 var(--text)}',
    '.btn:active{transform:translate(1px,1px);box-shadow:1px 1px 0 var(--border2)}',
    '.btn.ghost{border-color:transparent;box-shadow:none}',
    '.chip{background:var(--panel);border-color:var(--text);box-shadow:2px 2px 0 var(--border2)}',
    '.cust-kit{background:var(--panel);border-color:var(--text);box-shadow:2px 2px 0 var(--border2)}',
    '.cust-kit.on{background:var(--accent-weak);border-color:var(--accent);color:var(--text);box-shadow:2px 2px 0 var(--accent)}',
    '.cust-kit:active{transform:translate(1px,1px);box-shadow:1px 1px 0 var(--border2)}',
    'button.offline,#storage-status .chip{background:color-mix(in srgb,var(--rail-status,var(--rail-text,var(--text))) 12%,var(--rail-bg,var(--bg2)));border-color:color-mix(in srgb,var(--rail-status,var(--rail-text,var(--text))) 68%,var(--rail-border,var(--border)));box-shadow:2px 2px 0 var(--rail-border,var(--border2))}',
    'button.offline:active,#storage-status .chip.is-link:active{transform:translate(1px,1px);box-shadow:1px 1px 0 var(--rail-border,var(--border2))}',
  ].join('\n'),
);

/* ---------- 4. Icon Buttons ---------- */
registerMaterialPreset('iconButtons', 'square', '.btn.icon,.tool-ic{border-radius:2px}');
registerMaterialPreset('iconButtons', 'rounded', '.btn.icon,.tool-ic{border-radius:8px}');
registerMaterialPreset(
  'iconButtons',
  'circle',
  '.btn.icon,.tool-ic{border-radius:999px}\n.tool-ic{border-color:var(--border2);box-shadow:inset 0 1px 0 var(--bevel-hi),0 1px 1px var(--bevel-lo)}',
);

/* ---------- 5. Wells & Inputs ---------- */
registerMaterialPreset(
  'wells',
  'recessed',
  [
    '.input,textarea.input,.out,pre.code,.code-out,.seg{background-color:var(--input-bg,var(--panel));border-color:var(--border2);box-shadow:inset 0 1px 3px var(--well-shadow)}',
    '.jump{box-shadow:inset 0 1px 3px rgba(0,0,0,0.42)}',
  ].join('\n'),
);
registerMaterialPreset(
  'wells',
  'underlined',
  '.input:not(textarea){background-color:transparent;border-width:0 0 1.5px 0;border-radius:0;padding-left:2px}',
);
registerMaterialPreset(
  'wells',
  'terminal',
  '.input,textarea.input,.out,pre.code,.code-out{background-color:color-mix(in srgb,var(--bg2) 85%,#000);border-color:color-mix(in srgb,var(--accent) 35%,var(--border2));font-family:var(--mono)}',
);

/* ---------- 6. Tabs ---------- */
registerMaterialPreset(
  'tabs',
  'rocker',
  [
    '#tabbar{background:var(--tabbar-bg,var(--bg2));border-bottom:2px solid var(--border2)}',
    '.wb-tab.on{border-top:3px solid var(--accent);border-left-color:var(--border2);border-right-color:var(--border2);margin-bottom:-2px;padding-bottom:2px;font-weight:650}',
  ].join('\n'),
);
registerMaterialPreset(
  'tabs',
  'pill',
  [
    '.wb-tabs{align-items:center;gap:5px}',
    '.wb-tab{height:28px;border-radius:999px;border:1px solid transparent;margin-bottom:0;padding:0 11px}',
    '.wb-tab.on{border-color:var(--accent);background:var(--accent-weak);margin-bottom:0;padding-bottom:0}',
  ].join('\n'),
);
registerMaterialPreset(
  'tabs',
  'underline',
  [
    '.wb-tab{border:0;border-radius:0}',
    '.wb-tab.on{background:transparent;border:0;border-bottom:2px solid var(--accent);margin-bottom:-1px;padding-bottom:1px}',
  ].join('\n'),
);

/* ---------- 7. Indicators & Latched Nav ---------- */
const LED_BASE = [
  '.hm-slot-notch{width:9px;height:9px;border-radius:50%;box-shadow:inset 0 1px 1px rgba(255,255,255,0.35),0 1px 1px rgba(0,0,0,0.28)}',
  ".nav-item.active::before{content:'';width:5px;height:5px;border-radius:50%;background:var(--accent);flex:none}",
  "[data-sidebar='collapsed'] .nav-item.active::before{display:none}",
].join('\n');

registerMaterialPreset('indicator', 'led', LED_BASE);
registerMaterialPreset(
  'indicator',
  'tri-led',
  [
    LED_BASE,
    '.hm-slot:nth-child(3n + 3) .hm-slot-notch{background:var(--accent-2,var(--warn))}',
    '.hm-slot:nth-child(3n + 4) .hm-slot-notch{background:var(--accent-3,var(--ok))}',
  ].join('\n'),
);
registerMaterialPreset('indicator', 'bar', '.hm-slot-notch{width:12px;height:3px;border-radius:1px}');
registerMaterialPreset('indicator', 'none', '.hm-slot-notch{display:none}');

/* ---------- 8. Motion Profiles ---------- */
registerMaterialPreset('motion', 'instant', '*{transition-duration:0ms !important;animation-duration:0ms !important}');
registerMaterialPreset(
  'motion',
  'tactile',
  ':root{--dh-menu-dur:120ms}\n.btn,.nav-item,.tool-card,.wb-tab,.cust-kit,.dh-select-trigger{transition-duration:0.09s}',
);
registerMaterialPreset(
  'motion',
  'smooth',
  ':root{--dh-menu-dur:240ms}\n.btn,.nav-item,.tool-card,.dh-select-trigger{transition-duration:0.22s}',
);

/* ---------- 9. Typography Voices ---------- */
registerMaterialPreset(
  'labelStyle',
  'normal',
  '.nav-label,.hm-slot-title,.lbl,.field>label,.settings-sec-head h3{text-transform:none;letter-spacing:0.01em}',
);
registerMaterialPreset(
  'labelStyle',
  'mono-stencil',
  [
    '.nav-label,.hm-slot-title,.settings-sec-head h3,.chip,button.offline,.cust-kit,.cust-presets-lbl{font-family:var(--mono);text-transform:uppercase;letter-spacing:var(--label-tracking,0.12em)}',
    '.cust-kit{font-size:11px;letter-spacing:0.05em}',
    '.sidebar-foot .offline,#storage-status .chip{font-size:10.5px;letter-spacing:0.05em}',
    '.nav-label{font-size:10px}',
    '.hm-slot-title{font-size:10.5px}',
  ].join('\n'),
);

registerMaterialPreset(
  'brandStyle',
  'uppercase',
  '.brand{text-transform:uppercase;letter-spacing:0.08em;font-size:13px;font-weight:700}',
);
registerMaterialPreset('brandStyle', 'mono', '.brand{font-family:var(--mono);letter-spacing:0.04em;font-size:13.5px}');

registerMaterialPreset(
  'clockStyle',
  'digital-readout',
  [
    '.hm-clock{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:var(--radius-sm);background:var(--rail-bg);color:var(--rail-text);border:1px solid var(--border2);box-shadow:inset 0 1px 3px rgba(0,0,0,0.5);letter-spacing:0.08em}',
    ".hm-clock::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--accent);flex:none}",
  ].join('\n'),
);
registerMaterialPreset(
  'clockStyle',
  'pill',
  '.hm-clock{padding:2px 9px;border-radius:999px;background:var(--panel2);border:1px solid var(--border)}',
);
registerMaterialPreset('clockStyle', 'hidden', '.hm-clock{display:none}');

/* ---------- 10. Chrome & Layout Presets ---------- */
registerMaterialPreset('brandMark', 'solid', '.logo{background:var(--accent);color:var(--on-accent);border-bottom:0}');
registerMaterialPreset(
  'brandMark',
  'outline',
  '.logo{background:transparent;color:var(--rail-text);border:1.5px solid var(--accent)}',
);
registerMaterialPreset(
  'brandMark',
  'dot',
  '.logo{border-radius:999px;background:var(--accent);color:var(--on-accent);border-bottom:0}',
);
registerMaterialPreset('brandMark', 'hidden', '.logo{display:none}');

registerMaterialPreset(
  'sidebarPosition',
  'right',
  '#app{grid-template-columns:minmax(0,1fr) var(--sidebar-w)}\n#sidebar{order:2;border-right:0;border-left:1px solid var(--rail-border,var(--border))}\nmain{order:1}',
);
registerMaterialPreset(
  'sidebarPosition',
  'top',
  [
    '@media(min-width:901px){',
    '#app{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}',
    '#sidebar{flex-direction:row;align-items:center;gap:10px;padding:8px 14px;border-right:0;border-bottom:1px solid var(--rail-border,var(--border));overflow-x:auto;overflow-y:hidden}',
    '#sidebar::before{display:none}',
    '.brand{padding:0 4px 0 0;flex:none}',
    '.sidebar-toggle,.nav-label{display:none}',
    '.jump{width:auto;min-width:170px;flex:none}',
    '#nav{display:flex;align-items:center;gap:4px;flex:1 1 0%;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}',
    '#nav::-webkit-scrollbar{display:none}',
    '.nav-group{margin-top:0;display:flex;align-items:center;flex:none}',
    '.nav-group.closed .nav-items{display:flex}',
    '.nav-items{display:flex;align-items:center;gap:2px}',
    '.nav-item{white-space:nowrap;margin-bottom:0;padding:5px 8px;font-size:12.5px}',
    '.sidebar-dock{margin-top:0;padding-top:0;border-top:0;flex-direction:row;align-items:center;flex:none;position:relative;z-index:2;background:var(--rail-bg,var(--bg2));padding-left:8px;border-left:1px solid var(--rail-border,var(--border))}',
    '#storage-status,#version,.offline span{display:none}',
    '}',
  ].join(''),
);

registerMaterialPreset('toolCards', 'list', '.tools{grid-template-columns:1fr;gap:3px}');
registerMaterialPreset(
  'toolCards',
  'matrix',
  [
    '.tools{grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:8px}',
    '.tool-card{flex-direction:column;align-items:flex-start;padding:10px;gap:7px}',
    '.tool-meta{align-self:stretch;width:100%}',
    '.tool-card span{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}',
    '.tool-card-acts{position:absolute;top:6px;right:6px}',
  ].join('\n'),
);
registerMaterialPreset('hideToolDesc', 'true', '.tool-card span{display:none}');
registerMaterialPreset('compactHome', 'true', '.hm-stage-top{gap:6px}\n.hm-launch{display:none}');

/* ---------- 11. Focus Atmosphere & Kit Accents ---------- */
registerMaterialPreset(
  'focusDimming',
  'subtle',
  [
    '#sidebar:has(#tk-focus:not([hidden])) .nav-group{opacity:0.72;transition:opacity 0.16s}',
    '#sidebar:has(#tk-focus:not([hidden])) .nav-group:hover,#sidebar:has(#tk-focus:not([hidden])) .nav-group:has(.nav-item.active){opacity:1}',
  ].join('\n'),
);
registerMaterialPreset(
  'focusDimming',
  'deep',
  [
    '#sidebar:has(#tk-focus:not([hidden])) .nav-group:not(:has(.nav-item.active)){opacity:0.45;transition:opacity 0.16s}',
    '#sidebar:has(#tk-focus:not([hidden])) .nav-group:hover{opacity:1}',
  ].join('\n'),
);

const KIT_ACCENT_RULES = [
  ":root[data-kit-accents='true'][data-active-kit='work'] { --accent: var(--kit-work, var(--accent-1, #e07a38)); }",
  ":root[data-kit-accents='true'][data-active-kit='debug'] { --accent: var(--kit-debug, var(--err, #eb6767)); }",
  ":root[data-kit-accents='true'][data-active-kit='transform'] { --accent: var(--kit-transform, var(--accent2, #6b9bd2)); }",
  ":root[data-kit-accents='true'][data-active-kit='inspect'] { --accent: var(--kit-inspect, var(--j-l, #c294e8)); }",
  ":root[data-kit-accents='true'][data-active-kit='web'] { --accent: var(--kit-web, var(--ok, #3fb67f)); }",
  ":root[data-kit-accents='true'][data-active-kit='generate'] { --accent: var(--kit-generate, var(--warn, #e2a23b)); }",
  ":root[data-kit-accents='true'][data-active-kit='reference'] { --accent: var(--kit-reference, var(--j-k, #7aa8de)); }",
  ":root[data-kit-accents='true'][data-active-kit='node'] { --accent: var(--kit-node, var(--ok, #3ac475)); }",
  ":root[data-kit-accents='true'][data-active-kit]:not([data-active-kit='']) { --accent-weak: color-mix(in srgb, var(--accent) 15%, transparent); --focus-ring: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent); }",
].join('\n');

export function compileMaterialsCss(design = {}, opts = {}) {
  const m = design.materials || {};
  const ty = design.typography || {};
  const ch = design.chrome || {};
  const dyn = design.dynamic || {};

  const parts = [
    getMaterialPresetCss('borders', m.borders, design),
    getMaterialPresetCss('enclosure', m.enclosure, design),
    getMaterialPresetCss('controls', m.controls, design),
    getMaterialPresetCss('iconButtons', m.iconButtons, design),
    getMaterialPresetCss('wells', m.wells, design),
    getMaterialPresetCss('tabs', m.tabs, design),
    getMaterialPresetCss('indicator', m.indicator, design),
    getMaterialPresetCss('motion', m.motion, design),
    getMaterialPresetCss('labelStyle', ty.labelStyle, design),
    getMaterialPresetCss('brandStyle', ty.brandStyle, design),
    getMaterialPresetCss('clockStyle', ty.clockStyle, design),
    getMaterialPresetCss('brandMark', ch.brandMark, design),
    getMaterialPresetCss('sidebarPosition', ch.sidebarPosition, design),
    getMaterialPresetCss('toolCards', ch.toolCards, design),
    ch.showToolDescriptions === false ? getMaterialPresetCss('hideToolDesc', 'true', design) : '',
    ch.compactHomeHeader ? getMaterialPresetCss('compactHome', 'true', design) : '',
    getMaterialPresetCss('focusDimming', dyn.focusDimming, design),
  ].filter(Boolean);

  // Ghost buttons in the dark rail keep rail colours: control presets colour .btn for the canvas.
  if (parts.length) parts.push(RAIL_GHOST_RULES);
  const out = [];
  if (parts.length) out.push(`@layer materials {\n${parts.join('\n')}\n}`);
  // Kit accents override `--accent` directly on `:root` in `@layer effects` (which cleanly beats `@layer pack` tokens).
  if (dyn.kitAccents && !opts.safeMode) out.push(`@layer effects {\n${KIT_ACCENT_RULES}\n}`);
  return out.join('\n');
}
