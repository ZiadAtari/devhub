/* Prism: holographic foil and pearl, or black opal after dark.
   Run: node samples/packs/prism/build.mjs   (writes devhub-pack-prism.json next to this file)

   What this pack shows off
   - effects.glass: real refraction with strong chromatic aberration on the palette, menus and toasts
     (prismatic fringes), with a scrim and an opaque fallback for Low graphics / reduced transparency
   - effects.pointer driving a foil sheen: tool cards turn holographic where the pointer is
   - customCss that spins a conic gradient ring around the smart input (transform only, so it
     stays on the compositor), plus an opal aurora that slowly turns behind everything
   - gradient paint layers in components (iridescent nav pill, buttons, toasts) and an SVG prism logo
   - three bundled fonts: Unbounded (display), Manrope (sans), Martian Mono (mono)
   Motion is customCss + motion.animations only, so Low graphics leaves a still, opaque pearl. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { css, font, stagger, svgUri, writePack } from '../_kit/kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const P = {
  light: {
    bg: '#eceef6',
    rail: '#f6f6fb',
    panel: '#ffffff',
    ink: '#15152b',
    muted: '#62647e',
    iris: '#5b4cf0',
    cyan: '#22c7d8',
    lilac: '#a77bff',
    pink: '#ff6fcf',
    peach: '#ffb36b',
    mint: '#4fe3a6',
    blue: '#5c82ff',
  },
  dark: {
    bg: '#07070d',
    rail: '#0b0b14',
    panel: '#11111c',
    ink: '#f1f0ff',
    muted: '#9a98b8',
    iris: '#8f84ff',
    cyan: '#5ef0ff',
    lilac: '#c3a2ff',
    pink: '#ff8ee0',
    peach: '#ffc68f',
    mint: '#7dffc6',
    blue: '#7f9dff',
  },
};
const holo = p => [p.cyan, p.lilac, p.pink, p.peach, p.mint, p.blue, p.cyan];

const logo = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
 <defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="0">
  ${['#5ef0ff', '#7dffc6', '#ffe27a', '#ffb36b', '#ff6fcf', '#a77bff'].map((c, i) => `<stop offset="${(i / 5).toFixed(2)}" stop-color="${c}"/>`).join('')}
 </linearGradient>
 <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9c6ff"/></linearGradient></defs>
 <rect width="32" height="32" rx="9" fill="#15152b"/>
 <path d="M1 17 L12 15" stroke="#ffffff" stroke-width="1.4"/>
 <path d="M18 14 L31 9 L31 23 Z" fill="url(#b)" opacity=".95"/>
 <path d="M15 6 L23 23 H7 Z" fill="url(#g)" stroke="#ffffff" stroke-width=".8" stroke-linejoin="round"/>
</svg>`);

const EASE = 'cubic-bezier(.2,.8,.2,1)';

function customCss(s, dark) {
  const p = P[s];
  const a = (c, pct) => `color-mix(in srgb,${c} ${pct}%,transparent)`;
  const rainbow = holo(p).join(',');
  return css(`

/* Opal aurora: big soft colour fields that slowly turn behind the whole app */
:scope#app{isolation:isolate;background:linear-gradient(160deg,${p.bg},${dark ? '#0d0b18' : '#f4eef9'})}
:scope#app::before{content:"";position:fixed;inset:-25%;pointer-events:none;z-index:-1;opacity:${dark ? 0.75 : 0.85};
 background:radial-gradient(30% 26% at 30% 32%,${a(p.lilac, dark ? 55 : 60)},transparent 70%),
  radial-gradient(26% 24% at 72% 30%,${a(p.cyan, dark ? 45 : 55)},transparent 70%),
  radial-gradient(30% 26% at 66% 70%,${a(p.pink, dark ? 45 : 50)},transparent 70%),
  radial-gradient(24% 22% at 34% 70%,${a(p.mint, dark ? 35 : 45)},transparent 70%)}
#view,#workbench,#tabbar,.topbar{background:transparent}

/* Pointer: a faint prism of light that follows the cursor (kept barely visible) */
:scope#app::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:40;mix-blend-mode:${dark ? 'screen' : 'soft-light'};
 background:conic-gradient(from 0deg at var(--mx) var(--my),${rainbow}) ;
 -webkit-mask:radial-gradient(240px circle at var(--mx) var(--my),#000,transparent 70%);mask:radial-gradient(240px circle at var(--mx) var(--my),#000,transparent 70%);opacity:${dark ? 0.05 : 0.12}}

/* Holographic foil on tool cards and Home slots: a subtle sheen where the pointer is */
.tool-card,.hm-slot-card{position:relative;isolation:isolate}
.tool-card::after,.hm-slot-card::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:1;
 background:repeating-linear-gradient(115deg,${rainbow} 220px);background-size:200% 100%;background-position:calc(var(--lx) * -1) 0;
 mix-blend-mode:${dark ? 'color-dodge' : 'multiply'};opacity:${dark ? 0.18 : 0.14};
 -webkit-mask:radial-gradient(140px circle at var(--lx) var(--ly),#000,transparent 75%);mask:radial-gradient(140px circle at var(--lx) var(--ly),#000,transparent 75%)}
.tool-card .tool-ic{transition:transform .5s ${EASE},background .3s,color .3s,box-shadow .3s}
.tool-card:hover .tool-ic{background:linear-gradient(135deg,${p.cyan},${p.lilac},${p.pink});color:#fff;border-color:transparent;transform:rotate(-8deg) scale(1.1);
 box-shadow:0 6px 18px -6px ${a(p.lilac, 80)}}

/* Spinning iridescent ring around the smart input: an oversized conic square turns behind a 1.5px gap */
.hsmart{position:relative;isolation:isolate;overflow:hidden;border-color:transparent;background:transparent}
.hsmart::before{content:"";position:absolute;left:50%;top:50%;width:200vmax;height:200vmax;margin:-100vmax 0 0 -100vmax;z-index:-2;pointer-events:none;
 background:conic-gradient(${rainbow})}
.hsmart::after{content:"";position:absolute;inset:1.5px;z-index:-1;border-radius:inherit;pointer-events:none;background:${dark ? '#0c0c16' : '#ffffff'}}
.hm-stage{position:relative;isolation:isolate}

/* Title in polished chrome with a travelling rainbow edge */
.hm-stage-date h2{background:linear-gradient(100deg,${p.ink} 0 40%,${p.cyan} 46%,${p.pink} 52%,${p.peach} 56%,${p.ink} 62% 100%) 100% 0/280% 100% no-repeat;
 -webkit-background-clip:text;background-clip:text;color:transparent}

/* Sidebar: an iridescent edge and a nav pill that catches colour */
#sidebar{position:relative;isolation:isolate}
#sidebar::after{content:"";position:absolute;top:0;bottom:0;right:-1px;width:2px;pointer-events:none;
 background:linear-gradient(180deg,${rainbow});background-size:100% 300%}
#sidebar .nav-item{transition:background .3s,color .3s,transform .35s ${EASE}}
#sidebar .nav-item:hover{transform:translateX(3px)}
.btn.primary{background-size:200% 100%;transition:background-position .6s ${EASE},transform .2s,box-shadow .3s}
.btn.primary:hover{background-position:100% 0;box-shadow:0 8px 24px -8px ${a(p.lilac, 80)}}

@media (prefers-reduced-motion:no-preference){
 :scope#app::before{animation:pr-opal 48s linear infinite}
 @keyframes pr-opal{from{transform:rotate(0) scale(1)}50%{transform:rotate(180deg) scale(1.15)}to{transform:rotate(360deg) scale(1)}}
 .hsmart::before{animation:pr-spin 6s linear infinite}
 @keyframes pr-spin{to{transform:rotate(360deg)}}
 .hm-stage-date h2{animation:pr-shine 1.6s .3s ${EASE} both,pr-shine 1.6s 7s ${EASE} infinite}
 @keyframes pr-shine{from{background-position:100% 0}to{background-position:0 0}}
 #sidebar::after{animation:pr-edge 8s linear infinite}
 @keyframes pr-edge{to{background-position:0 300%}}
 .tool-card{animation:pr-in .6s ${EASE} backwards}
 ${stagger('.tool-card', 42, 15, 160)}
 .hm-slot-card{animation:pr-in .7s ${EASE} backwards}
 ${stagger('.hm-slot-card', 4, 90, 40)}
 @keyframes pr-in{from{opacity:0;transform:translateY(12px) scale(.97);filter:saturate(2.4) hue-rotate(90deg)}}
 #view *:not(#view * *){animation:pr-fade .4s ease-out backwards}
 @keyframes pr-fade{from{opacity:0;transform:translateY(6px)}}
}
`);
}

function components(s, dark) {
  const al = (c, n) => `alpha(${c}, ${n}%)`;
  const surface = dark ? al('{panel}', 78) : al('#ffffff', 72);
  return {
    sidebar: { background: dark ? al('{rail}', 70) : al('#ffffff', 55), blur: 18, borderRight: 'none' },
    'brand.name': { font: 'display', weight: 700, size: 16, tracking: -0.02 },
    'nav.group': { font: 'mono', size: 10, case: 'upper', tracking: 0.14, color: '{muted}' },
    'nav.item': { radius: 999, weight: 500 },
    'nav.item:hover': { background: al('{lilac}', 14) },
    'nav.item:on': {
      background: `linear(100deg, ${al('{cyan}', dark ? 26 : 22)}, ${al('{lilac}', dark ? 28 : 24)}, ${al('{pink}', dark ? 24 : 20)})`,
      color: dark ? '#ffffff' : '#15152b',
      weight: 700,
      shadow: `inset 0 0 0 1px ${al('#ffffff', dark ? 14 : 70)}`,
    },
    tabbar: {
      background: dark ? al('#07070d', 60) : al('#ffffff', 45),
      blur: 14,
      borderBottom: `1px solid ${al('{lilac}', 20)}`,
    },
    tab: { radius: 999, font: 'sans', weight: 600 },
    'tab:on': { background: dark ? al('#ffffff', 10) : '#ffffff', shadow: `0 2px 10px -4px ${al('{iris}', 50)}` },
    topbar: { background: 'transparent', borderBottom: `1px solid ${al('{lilac}', 16)}` },
    'stage.title': { font: 'display', weight: 700, size: 38, tracking: -0.03 },
    clock: { font: 'mono', size: 13, color: '{iris}', background: al('{lilac}', 14), radius: 999, padding: [3, 10] },
    'smart-input': { radius: 18, shadow: `0 14px 40px -18px ${al('{iris}', 60)}` },
    slot: {
      background: surface,
      blur: 16,
      border: `1px solid ${al('#ffffff', dark ? 10 : 80)}`,
      radius: 20,
      shadow: `0 20px 50px -30px ${al('{iris}', dark ? 70 : 45)}`,
    },
    'slot.head': { background: 'transparent', borderBottom: `1px solid ${al('{lilac}', 18)}` },
    'slot.title': { font: 'display', weight: 600, size: 12, tracking: 0.02 },
    'slot.notch': { background: 'linear(135deg, {cyan}, {pink})', radius: 999 },
    card: { background: surface, border: `1px solid ${al('#ffffff', dark ? 10 : 85)}`, radius: 16 },
    'card:hover': { shadow: `0 16px 36px -18px ${al('{iris}', dark ? 80 : 55)}`, lift: -3 },
    button: {
      radius: 999,
      background: dark ? al('#ffffff', 6) : al('#ffffff', 80),
      border: `1px solid ${al('{lilac}', 30)}`,
      weight: 600,
    },
    'button:hover': { background: al('{lilac}', 16) },
    'button.primary': {
      background: 'linear(100deg, {iris}, {pink}, {peach}, {iris})',
      color: '#ffffff',
      border: '1px solid transparent',
    },
    'button.ghost': { background: 'transparent', border: '1px solid transparent' },
    input: {
      radius: 12,
      background: dark ? al('#000000', 30) : al('#ffffff', 85),
      border: `1px solid ${al('{lilac}', 30)}`,
    },
    'input:focus': { border: '1px solid {iris}', shadow: `0 0 0 4px ${al('{lilac}', 22)}` },
    code: {
      radius: 14,
      background: dark ? al('#000000', 35) : al('#ffffff', 85),
      border: `1px solid ${al('{lilac}', 22)}`,
    },
    chip: { radius: 999, font: 'mono', size: 10.5, background: al('{lilac}', 14), border: 'none' },
    badge: { radius: 999, font: 'mono', size: 10 },
    segment: { radius: 999 },
    'segment:on': { background: 'linear(100deg, {cyan}, {lilac})', color: '#ffffff' },
    'segment.group': { radius: 999 },
    kbd: { font: 'mono', radius: 6, background: al('{lilac}', 14), border: `1px solid ${al('{lilac}', 35)}` },
    'table.head': { font: 'mono', size: 10.5, case: 'upper', tracking: 0.1, color: '{iris}' },
    alert: { radius: 14 },
    stat: { radius: 14 },
    'stat:on': { border: '1px solid {iris}' },
    editor: { radius: 12 },
    ticket: { radius: 14, background: surface, border: `1px solid ${al('#ffffff', dark ? 10 : 85)}` },
    'ticket:hover': { lift: -2, shadow: `0 12px 30px -16px ${al('{iris}', 60)}` },
    modal: { radius: 26 },
    menu: { radius: 16 },
    toast: {
      radius: 999,
      background: `linear(100deg, ${al('{cyan}', 85)}, ${al('{lilac}', 85)}, ${al('{pink}', 85)})`,
      color: '#ffffff',
      font: 'display',
      weight: 600,
      size: 13,
    },
  };
}

const scheme = (s, dark) => {
  const p = P[s];
  return {
    palette: Object.fromEntries(Object.entries(p).filter(([k]) => !['bg', 'ink'].includes(k))),
    seed: {
      canvas: p.bg,
      rail: p.rail,
      panel: p.panel,
      ink: p.ink,
      accent: '{iris}',
      accent2: '{pink}',
      accents: ['{iris}', '{cyan}', '{pink}', '{peach}'],
    },
    tokens: {
      '--muted': p.muted,
      '--border': `color-mix(in srgb, ${p.lilac} ${dark ? 22 : 26}%, transparent)`,
      '--selection-bg': `color-mix(in srgb, ${p.lilac} 40%, transparent)`,
      '--syn-keyword': p.iris,
      '--syn-string': dark ? p.mint : '#0f9b6a',
      '--syn-number': dark ? p.peach : '#d46a12',
      '--syn-function': dark ? p.cyan : '#0a8fa0',
      '--syn-comment': p.muted,
      '--j-k': dark ? p.cyan : '#0a8fa0',
      '--j-s': dark ? p.mint : '#0f9b6a',
      '--j-n': dark ? p.peach : '#d46a12',
      '--j-l': p.pink,
    },
    components: components(s, dark),
    customCss: customCss(s, dark),
  };
};

const pack = {
  $schema: 'https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json',
  schemaVersion: 3,
  id: 'prism',
  name: 'Prism',
  colorScheme: 'dual',
  meta: {
    author: 'DevHub samples',
    version: '1.1.1',
    description:
      'Holographic foil on pearl (or black opal): cards turn iridescent under the pointer, a rainbow ring spins round the search box and glass dialogs split light at the edges.',
    tags: ['sample', 'dual', 'v3', 'animated', 'holographic', 'glass', 'pointer-light'],
  },
  appearance: {
    density: 'comfortable',
    surface: 'soft',
    radius: 'soft',
    fontScale: 'md',
    shell: 'workbench',
    sidebar: 'expanded',
  },
  materials: {
    enclosure: 'hairline',
    controls: 'pill',
    iconButtons: 'circle',
    wells: 'flat',
    tabs: 'pill',
    borders: 'hairline',
    indicator: 'none',
    motion: 'smooth',
    radius: { sm: 8, md: 14, lg: 22 },
    depth: 0.25,
  },
  typography: {
    baseSize: 14,
    codeSize: 12.5,
    labelStyle: 'normal',
    labelTracking: 0.02,
    brandStyle: 'normal',
    clockStyle: 'pill',
  },
  chrome: {
    sidebarPosition: 'left',
    sidebarWidth: 236,
    toolCards: 'tile',
    showToolDescriptions: true,
    brandMark: 'solid',
  },
  fonts: [
    font('display', 'Unbounded', '@fontsource-variable/unbounded', 'unbounded-latin-wght-normal.woff2', '200 900'),
    font('sans', 'Manrope', '@fontsource-variable/manrope', 'manrope-latin-wght-normal.woff2', '200 800'),
    font('mono', 'Martian Mono', '@fontsource-variable/martian-mono', 'martian-mono-latin-wght-normal.woff2'),
  ],
  assets: { logo },
  brand: { name: 'Prism', logo: 'asset:logo' },
  effects: {
    glass: {
      targets: ['modal', 'menu', 'toast'],
      refract: 'overlays',
      refraction: 70,
      aberration: 16,
      bevel: 22,
      frost: 1.5,
      saturate: 2.2,
      brightness: 1.05,
      specular: 0.8,
      fallbackBlur: 22,
      opaque: '#ffffff',
      scrim: 'alpha(#15152b, 18%)',
      parts: { toast: { refraction: 30, aberration: 10, bevel: 14 } },
    },
    pointer: { targets: ['card', 'slot', 'smart-input'] },
  },
  motion: {
    duration: 220,
    easing: [0.2, 0.8, 0.2, 1],
    hoverLift: 3,
    pressDepth: 1,
    animations: { 'slot.notch': { name: 'breathe', duration: 2600 } },
  },
  schemes: { light: scheme('light', false), dark: scheme('dark', true) },
};
pack.schemes.dark.effects = {
  glass: { ...pack.effects.glass, opaque: '#11111c', scrim: 'alpha(#000000, 35%)', brightness: 0.9 },
  bloom: { targets: ['stage.title'], radius: 18, color: '{lilac}', strength: 0.35 },
};

await writePack(HERE, pack);
