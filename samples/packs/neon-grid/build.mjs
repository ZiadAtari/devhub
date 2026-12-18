/* Neon Grid: a synthwave arcade cabinet for DevHub.
   Run: node samples/packs/neon-grid/build.mjs   (writes devhub-pack-neon-grid.json next to this file)

   What this pack shows off
   - palette + colour expressions (alpha/mix) reused across both schemes
   - dynamic.kitAccents: every tool group gets its own neon tube colour
   - an SVG asset (the striped sun) layered into the Home stage with `backgrounds`
   - effects: glow, bloom, grain, vignette and the pointer light
   - built-in motion (glow-pulse) plus customCss keyframes for the scrolling grid floor,
     the neon-sign flicker, the CRT refresh roll and the staggered "boot" of the tool grid
   Everything that moves lives in customCss or motion, so Low graphics and
   prefers-reduced-motion switch it all off and leave a static (still neon) cabinet. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { css, font, stagger, svgUri, writePack } from '../_kit/kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const P = {
  dark: {
    bg: '#0a0614',
    rail: '#07040f',
    panel: '#120a22',
    panel2: '#1a0f30',
    ink: '#f6ecff',
    muted: '#a995c8',
    mag: '#ff2fd0',
    cyan: '#19e6ff',
    violet: '#8a3dff',
    sun: '#ffd23a',
    orange: '#ff6b2c',
    lime: '#a6ff3d',
    sky1: '#12052b',
    sky2: '#3b0a55',
    floor: '#ff2fd0',
  },
  light: {
    bg: '#fbf4ff',
    rail: '#170930',
    panel: '#ffffff',
    panel2: '#f5eafe',
    ink: '#22103d',
    muted: '#6c5a8a',
    mag: '#d4109d',
    cyan: '#0093b8',
    violet: '#6a24e0',
    sun: '#ffb000',
    orange: '#f0521b',
    lime: '#4f9a00',
    sky1: '#ffe9f6',
    sky2: '#ffd3e0',
    floor: '#b91cc0',
  },
};

/* The striped retro sun: a gradient disc cut by horizontal bands that thicken towards the horizon. */
const sun = (top, bottom) =>
  svgUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
 <defs>
  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
  <mask id="m"><rect width="200" height="200" fill="#fff"/>
   ${[
     [66, 2],
     [80, 3],
     [94, 4],
     [108, 6],
     [122, 8],
     [138, 10],
     [156, 12],
     [174, 14],
   ]
     .map(([y, h]) => `<rect x="0" y="${y}" width="200" height="${h}" fill="#000"/>`)
     .join('')}
  </mask>
 </defs>
 <circle cx="100" cy="100" r="96" fill="url(#g)" mask="url(#m)"/>
</svg>`);

/* Brand mark: a tiny wireframe mountain range on a horizon line. */
const logo = svgUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
 <defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23a"/><stop offset=".55" stop-color="#ff6b2c"/><stop offset="1" stop-color="#ff2fd0"/></linearGradient></defs>
 <rect width="32" height="32" rx="7" fill="#12052b"/>
 <circle cx="16" cy="15" r="8" fill="url(#l)"/>
 <path d="M3 22 L10 14 L14 19 L19 11 L29 22 Z" fill="#12052b" stroke="#19e6ff" stroke-width="1.3" stroke-linejoin="round"/>
 <path d="M3 25 H29 M6 28 H26" stroke="#ff2fd0" stroke-width="1.2"/>
</svg>`);

const EASE = 'cubic-bezier(.2,.8,.1,1)';

function customCss(s, dark) {
  const p = P[s];
  const a = (c, pct) => `color-mix(in srgb,${c} ${pct}%,transparent)`;
  return css(`
/* --- Home stage becomes a synthwave horizon: sky + sun come from backgrounds.stage, the floor is drawn here --- */
.hm-stage{position:relative;isolation:isolate;overflow:clip;padding:44px 28px 24px;border-radius:8px;
 border:1px solid ${a(p.mag, dark ? 45 : 35)};box-shadow:0 0 0 1px ${a('#000', dark ? 60 : 4)},0 24px 70px -30px ${a(p.mag, dark ? 70 : 45)}}
.hm-stage::after{content:"";position:absolute;left:-100%;right:-100%;top:58%;height:230px;z-index:-1;pointer-events:none;
 background:linear-gradient(${a(p.floor, dark ? 90 : 60)} 2px,transparent 2px) 0 0/100% 40px,
  linear-gradient(90deg,${a(p.floor, dark ? 90 : 60)} 2px,transparent 2px) 50% 0/72px 100%,
  linear-gradient(${dark ? '#1a0633' : '#ffe0f1'},${dark ? '#0a0614' : '#fbf4ff'} 60%);
 transform-origin:50% 0;transform:rotateX(76deg) translateY(-40px);
 -webkit-mask:linear-gradient(transparent,#000 30%);mask:linear-gradient(transparent,#000 30%)}
.hm-stage{perspective:260px;perspective-origin:50% 58%}
.hm-stage::before{content:"";position:absolute;left:0;right:0;top:58%;height:2px;z-index:-1;pointer-events:none;
 background:linear-gradient(90deg,transparent,${p.mag} 20%,${p.cyan} 50%,${p.mag} 80%,transparent);
 box-shadow:0 0 16px 3px ${a(p.mag, dark ? 70 : 40)}}
.hm-stage-date h2{background:${
    dark
      ? `linear-gradient(180deg,#fff 0 28%,${p.sun} 42%,${p.orange} 62%,${p.mag} 88%)`
      : `linear-gradient(180deg,${p.violet} 0 34%,${p.mag} 62%,#b4235a 90%)`
  };
 -webkit-background-clip:text;background-clip:text;color:transparent;
 filter:drop-shadow(0 0 ${dark ? 10 : 4}px ${a(p.mag, dark ? 65 : 35)})}
.hm-stage-meta .hm-meta-pill,.hm-stage-meta .btn{background:${a(dark ? '#07040f' : '#fff', 70)}}
.hm-launch-chip,.hm-launch-split{background:${a(dark ? '#07040f' : '#fff', 92)};border-radius:4px}
.hm-launch-lbl{background:${a(dark ? '#07040f' : '#fff', 92)};padding:2px 6px;border-radius:3px}

/* --- Tool grid: neon tubes that light up under the pointer (--lx/--ly from effects.pointer) --- */
.tool-card{position:relative}
.tool-card::before{content:"";position:absolute;inset:-1px;padding:1px;border-radius:inherit;pointer-events:none;
 background:radial-gradient(140px circle at var(--lx) var(--ly),${a(p.cyan, 55)},${a(p.mag, 30)} 45%,transparent 75%);
 -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;
 mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
.tool-card:hover .tool-ic{background:linear-gradient(135deg,${p.mag},${p.violet});color:#fff;border-color:transparent;box-shadow:0 0 14px ${a(p.mag, 70)}}
.tool-card b{transition:color .2s,text-shadow .2s}
.tool-card:hover b{color:${p.cyan};text-shadow:0 0 8px ${a(p.cyan, 60)}}
.hm-slot-card,.hsmart{position:relative}
.hm-slot-card::before{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;
 background:radial-gradient(260px circle at var(--lx) var(--ly),${a(p.violet, dark ? 5 : 3)},transparent 70%)}

/* --- Faint pointer glow over the whole cabinet (kept barely visible) --- */
:scope#app::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:40;mix-blend-mode:${dark ? 'screen' : 'multiply'};
 background:radial-gradient(420px circle at var(--mx) var(--my),${a(dark ? p.cyan : p.mag, dark ? 3 : 2)},transparent 70%)}

/* --- Sidebar neon tubes --- */
#sidebar .nav-item{transition:color .2s,background .2s,box-shadow .25s,padding-left .25s ${EASE}}
#sidebar .nav-item:hover{padding-left:16px}
#sidebar .nav-item:hover .ic{color:${p.cyan};filter:drop-shadow(0 0 4px ${p.cyan})}
#sidebar .nav-item.active{box-shadow:inset 3px 0 0 var(--accent),0 0 22px -8px var(--accent)}
#sidebar .nav-item.active .ic{filter:drop-shadow(0 0 5px var(--accent))}
.btn{position:relative;overflow:hidden}
.btn::after{content:"";position:absolute;inset:0;pointer-events:none;transform:translateX(-120%);
 background:linear-gradient(100deg,transparent 30%,${a('#fff', dark ? 22 : 45)} 50%,transparent 70%)}
.btn:hover::after{transform:translateX(120%);transition:transform .6s ${EASE}}

@media (prefers-reduced-motion:no-preference){
 .hm-stage::after{animation:ng-floor 1.15s linear infinite}
 @keyframes ng-floor{from{transform:rotateX(76deg) translateY(-40px)}to{transform:rotateX(76deg) translateY(0)}}
 .hm-stage::before{animation:ng-hum 3.2s ease-in-out infinite}
 @keyframes ng-hum{0%,100%{opacity:1}50%{opacity:.55}}
 .hm-stage-date h2{animation:ng-flicker 2.4s linear backwards}
 @keyframes ng-flicker{0%{opacity:0}6%{opacity:1}9%{opacity:.15}12%{opacity:1}26%{opacity:1}28%{opacity:.3}31%{opacity:1}100%{opacity:1}}
 .tool-card{animation:ng-boot .55s ${EASE} backwards}
 ${stagger('.tool-card', 42, 18, 200)}
 @keyframes ng-boot{0%{opacity:0;transform:scale(.94) translateY(8px)}60%{opacity:1}100%{opacity:1;transform:none}}
 .hm-slot-card{animation:ng-boot .6s ${EASE} backwards}
 ${stagger('.hm-slot-card', 4, 90, 40)}
 :scope#app::before{content:"";position:fixed;left:0;right:0;top:0;height:140px;pointer-events:none;z-index:41;
  background:linear-gradient(transparent,${a(dark ? p.cyan : p.violet, dark ? 5 : 4)} 70%,transparent);
  animation:ng-roll 7s linear infinite}
 @keyframes ng-roll{from{transform:translateY(-160px)}to{transform:translateY(100vh)}}
 #view *:not(#view * *){animation:ng-in .35s ease-out backwards}
 @keyframes ng-in{from{opacity:0;transform:translateY(6px)}}
}
`);
}

function components(s, dark) {
  const p = P[s];
  const al = (c, n) => `alpha(${c}, ${n}%)`;
  return {
    app: { background: p.bg },
    sidebar: {
      background: [
        { pattern: 'scanlines', patternColor: al(dark ? '#000000' : '#000000', 30), pitch: 3 },
        `linear(180deg, ${p.rail}, ${dark ? '#140726' : '#2a0c4d'})`,
      ],
      borderRight: `1px solid ${al('{mag}', dark ? 40 : 60)}`,
    },
    'brand.name': {
      font: 'display',
      weight: 800,
      size: 16,
      case: 'upper',
      tracking: 0.12,
      color: '#ffffff',
      textShadow: `0 0 10px ${al('{mag}', 80)}`,
    },
    'nav.group': { font: 'mono', size: 10.5, case: 'upper', tracking: 0.22, color: al('{cyan}', dark ? 75 : 90) },
    'nav.item': { radius: 4, color: dark ? '#cbb9e8' : '#d9c8f2', font: 'sans', weight: 500 },
    'nav.item:hover': { background: al('{mag}', 12), color: '#ffffff' },
    'nav.item:on': {
      background: `linear(90deg, ${al('{mag}', 30)}, ${al('{violet}', 0)})`,
      color: '#ffffff',
      weight: 700,
      textShadow: `0 0 8px ${al('{mag}', 80)}`,
    },
    tabbar: { background: dark ? '#08050f' : '#f6ebff', borderBottom: `1px solid ${al('{violet}', 35)}` },
    tab: { font: 'mono', size: 11.5, case: 'upper', tracking: 0.08, radius: 0 },
    'tab:on': {
      background: 'transparent',
      color: '{cyan}',
      borderBottom: '2px solid {cyan}',
      textShadow: dark ? `0 0 8px ${al('{cyan}', 70)}` : 'none',
    },
    topbar: { background: dark ? '#0a0614' : '#fbf4ff', borderBottom: `1px solid ${al('{violet}', 25)}` },
    'stage.title': { font: 'display', weight: 900, size: 34, case: 'upper', tracking: 0.06 },
    clock: { font: 'mono', size: 15, color: '{cyan}', textShadow: dark ? `0 0 10px ${al('{cyan}', 80)}` : 'none' },
    'smart-input': {
      background: al(dark ? '#07040f' : '#ffffff', dark ? 88 : 90),
      blur: 6,
      border: `1px solid ${al('{cyan}', 55)}`,
      radius: 6,
      shadow: `0 0 0 1px ${al('#000000', 20)}, 0 0 28px -6px ${al('{cyan}', dark ? 45 : 30)}`,
    },
    'smart-input:focus': {
      border: '1px solid {cyan}',
      shadow: `0 0 0 3px ${al('{cyan}', 25)}, 0 0 32px ${al('{cyan}', 40)}`,
    },
    slot: {
      background: dark ? al('{panel}', 88) : '#ffffff',
      border: `1px solid ${al('{violet}', dark ? 45 : 30)}`,
      radius: 6,
      shadow: dark
        ? `inset 0 1px 0 ${al('#ffffff', 6)}, 0 10px 30px -12px #000000`
        : `0 10px 30px -18px ${al('{violet}', 60)}`,
    },
    'slot.head': {
      background: `linear(90deg, ${al('{violet}', dark ? 26 : 12)}, ${al('{violet}', 0)})`,
      borderBottom: `1px solid ${al('{mag}', 28)}`,
    },
    'slot.title': { font: 'display', weight: 700, size: 11, case: 'upper', tracking: 0.2, color: '{mag}' },
    'slot.notch': { background: '{mag}', radius: 99, shadow: `0 0 8px {mag}` },
    card: {
      background: dark ? al('{panel}', 82) : '#ffffff',
      border: `1px solid ${al('{cyan}', dark ? 22 : 30)}`,
      radius: 6,
    },
    'card:hover': {
      border: `1px solid ${al('{cyan}', 70)}`,
      shadow: `0 0 0 1px ${al('{cyan}', 25)}, 0 10px 30px -10px ${al('{mag}', dark ? 60 : 35)}`,
      lift: -2,
    },
    button: {
      radius: 4,
      border: `1px solid ${al('{cyan}', dark ? 40 : 55)}`,
      background: 'transparent',
      color: dark ? '{cyan}' : '{violet}',
      font: 'mono',
      size: 11.5,
      case: 'upper',
      tracking: 0.06,
      weight: 600,
    },
    'button:hover': { background: al('{cyan}', 12), shadow: `0 0 16px ${al('{cyan}', 35)}` },
    'button.primary': {
      background: 'linear(90deg, {mag}, {violet})',
      color: '#ffffff',
      border: '1px solid transparent',
      shadow: `0 0 18px ${al('{mag}', 45)}`,
    },
    'button.primary:hover': { shadow: `0 0 26px ${al('{mag}', 70)}`, lift: -1 },
    'button.ghost': { border: '1px solid transparent', background: 'transparent' },
    'button.danger': { border: `1px solid ${al('{orange}', 60)}`, color: '{orange}' },
    input: { background: dark ? '#07040f' : '#ffffff', border: `1px solid ${al('{violet}', 45)}`, radius: 4 },
    'input:focus': {
      border: '1px solid {cyan}',
      shadow: `0 0 0 3px ${al('{cyan}', 22)}, 0 0 18px ${al('{cyan}', 30)}`,
    },
    code: { background: dark ? '#07040f' : '#fdf8ff', border: `1px solid ${al('{violet}', 35)}`, radius: 4 },
    chip: {
      font: 'mono',
      size: 10.5,
      case: 'upper',
      tracking: 0.08,
      radius: 3,
      border: `1px solid ${al('{cyan}', 35)}`,
    },
    badge: { font: 'mono', size: 10, case: 'upper', tracking: 0.08, radius: 3 },
    segment: { font: 'mono', size: 11, case: 'upper', tracking: 0.06 },
    'segment:on': {
      background: al('{mag}', dark ? 22 : 14),
      color: dark ? '#ffffff' : '{mag}',
      shadow: `inset 0 -2px 0 {mag}`,
    },
    kbd: { font: 'mono', border: `1px solid ${al('{cyan}', 45)}`, color: '{cyan}', background: 'transparent' },
    'table.head': { font: 'mono', size: 10.5, case: 'upper', tracking: 0.12, color: '{cyan}' },
    alert: { border: `1px solid ${al('{violet}', 40)}`, radius: 4 },
    stat: { border: `1px solid ${al('{cyan}', 30)}`, radius: 4 },
    'stat:on': { border: '1px solid {mag}', shadow: `0 0 14px ${al('{mag}', 40)}` },
    editor: { background: dark ? '#07040f' : '#ffffff', border: `1px solid ${al('{violet}', 40)}`, radius: 4 },
    'editor:focus': { border: '1px solid {cyan}', shadow: `0 0 20px ${al('{cyan}', 25)}` },
    ticket: { background: dark ? '{panel2}' : '#ffffff', radius: 4 },
    'ticket:hover': { shadow: `0 0 18px ${al('{cyan}', 30)}`, lift: -2 },
    modal: {
      background: dark ? '#100820' : '#ffffff',
      border: `1px solid ${al('{mag}', 50)}`,
      radius: 10,
      shadow: `0 0 0 1px ${al('#000000', 40)}, 0 30px 90px -20px ${al('{mag}', dark ? 55 : 35)}`,
    },
    menu: { background: dark ? '#100820' : '#ffffff', border: `1px solid ${al('{cyan}', 40)}`, radius: 8 },
    toast: {
      background: 'linear(90deg, {mag}, {violet})',
      color: '#ffffff',
      radius: 6,
      font: 'mono',
      case: 'upper',
      size: 11.5,
      tracking: 0.08,
    },
  };
}

const scheme = (s, dark) => {
  const p = P[s];
  return {
    palette: Object.fromEntries(Object.entries(p).filter(([k]) => !['bg', 'rail', 'ink', 'muted'].includes(k))),
    seed: {
      canvas: p.bg,
      rail: p.rail,
      panel: p.panel,
      ink: p.ink,
      accent: '{mag}',
      accent2: '{cyan}',
      accents: ['{mag}', '{cyan}', '{sun}', '{lime}'],
    },
    tokens: {
      '--muted': p.muted,
      '--rail-text': dark ? '#e9dcff' : '#efe4ff',
      '--rail-muted': dark ? '#8d77b4' : '#a993d0',
      '--rail-border': `color-mix(in srgb, ${p.mag} 30%, transparent)`,
      '--border': `color-mix(in srgb, ${p.violet} ${dark ? 30 : 22}%, transparent)`,
      '--selection-bg': `color-mix(in srgb, ${p.mag} 35%, transparent)`,
      '--syn-keyword': p.mag,
      '--syn-string': dark ? p.lime : '#2f7d00',
      '--syn-number': p.sun === '#ffb000' ? '#c76a00' : p.sun,
      '--syn-function': p.cyan,
      '--syn-comment': p.muted,
      '--j-k': p.cyan,
      '--j-s': dark ? p.lime : '#2f7d00',
      '--j-n': dark ? p.sun : '#c76a00',
      '--j-l': p.mag,
      '--focus-ring': p.cyan,
    },
    components: components(s, dark),
    backgrounds: {
      canvas: [
        { gradient: `radial(at 50% -10%, alpha(${p.violet}, ${dark ? 28 : 14}), alpha(${p.violet}, 0))` },
        { pattern: 'micro-grid', patternColor: `alpha(${p.violet}, ${dark ? 9 : 7})`, pitch: 40 },
        p.bg,
      ],
      stage: [
        { image: dark ? 'sun' : 'sun-dawn', size: 170, position: '71% 12px', repeat: 'no-repeat' },
        {
          gradient: `linear(180deg, ${p.sky1} 0%, ${p.sky2} 58%, ${dark ? p.bg : '#fff6fb'} 58%, ${dark ? '#12062a' : '#f7e6ff'} 100%)`,
        },
      ],
    },
    dynamic: {
      kitAccents: dark
        ? {
            work: '{mag}',
            debug: '{orange}',
            transform: '{cyan}',
            inspect: '{lime}',
            web: '{violet}',
            generate: '{sun}',
            reference: '#ff8fe8',
            node: '{lime}',
          }
        : {
            work: '{mag}',
            debug: '{orange}',
            transform: '{cyan}',
            inspect: '{lime}',
            web: '{violet}',
            generate: '#c76a00',
            reference: '#b0369b',
            node: '{lime}',
          },
    },
    customCss: customCss(s, dark),
  };
};

const pack = {
  $schema: 'https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json',
  schemaVersion: 3,
  id: 'neon-grid',
  name: 'Neon Grid',
  colorScheme: 'dual',
  meta: {
    author: 'DevHub samples',
    version: '1.1.1',
    description:
      'Synthwave arcade cabinet: a scrolling perspective grid under a striped sun, neon tubes per tool group, flickering sign type and a CRT refresh roll.',
    tags: ['sample', 'dual', 'v3', 'animated', 'neon', 'kit-accents', 'pointer-light'],
  },
  appearance: {
    density: 'comfortable',
    surface: 'bordered',
    radius: 'rounded',
    fontScale: 'md',
    shell: 'workbench',
    sidebar: 'expanded',
  },
  materials: {
    enclosure: 'hairline',
    controls: 'outlined',
    iconButtons: 'rounded',
    wells: 'flat',
    tabs: 'underline',
    borders: 'hairline',
    indicator: 'led',
    motion: 'snappy',
    radius: { sm: 4, md: 6, lg: 10 },
    depth: 0.3,
  },
  typography: {
    baseSize: 14,
    codeSize: 13,
    labelStyle: 'mono-stencil',
    labelTracking: 0.14,
    brandStyle: 'uppercase',
    clockStyle: 'digital-readout',
  },
  chrome: {
    sidebarPosition: 'left',
    sidebarWidth: 236,
    toolCards: 'tile',
    showToolDescriptions: true,
    brandMark: 'solid',
  },
  fonts: [
    font('display', 'Orbitron', '@fontsource-variable/orbitron', 'orbitron-latin-wght-normal.woff2', '400 900'),
    font('sans', 'Exo 2', '@fontsource-variable/exo-2', 'exo-2-latin-wght-normal.woff2'),
    font('mono', 'Share Tech Mono', '@fontsource/share-tech-mono', 'share-tech-mono-latin-400-normal.woff2', 400),
  ],
  assets: {
    sun: sun('#ffd23a', '#ff2fd0'),
    'sun-dawn': sun('#ffb000', '#e3127f'),
    logo,
  },
  brand: { name: 'DevHub', logo: 'asset:logo' },
  palette: { mag: '#ff2fd0', cyan: '#19e6ff', violet: '#8a3dff' },
  effects: {
    glow: { targets: ['button.primary', 'slot.notch'], radius: 14, color: '{mag}', strength: 0.55 },
    bloom: { targets: ['stage.title', 'brand.name'], radius: 12, color: '{mag}', strength: 0.5 },
    grain: { zones: ['canvas', 'sidebar'], opacity: 0.07, size: 160, frequency: 0.9, blend: 'overlay' },
    vignette: { zones: ['canvas'], opacity: 0.35, color: '#000000' },
    pointer: { targets: ['card', 'slot', 'smart-input'] },
  },
  motion: {
    duration: 160,
    easing: [0.2, 0.8, 0.1, 1],
    hoverLift: 2,
    pressDepth: 1,
    animations: {
      'slot.notch': { name: 'glow-pulse', duration: 1800 },
      'button.primary': { name: 'glow-pulse', duration: 2600 },
    },
  },
  schemes: { dark: scheme('dark', true), light: scheme('light', false) },
};
// The light scheme is "outrun dawn": a dark violet rail and a soft pink sky, so vignette and grain stay subtle.
pack.schemes.light.effects = {
  vignette: { zones: ['canvas'], opacity: 0.12, color: '#6a24e0' },
  grain: { zones: ['canvas'], opacity: 0.05, size: 160, frequency: 0.9, blend: 'multiply' },
  bloom: { targets: ['stage.title'], radius: 6, color: '{mag}', strength: 0.25 },
};

await writePack(HERE, pack);
