/* Botanica: a herbarium by day, a greenhouse at night.
   Run: node samples/packs/botanica/build.mjs   (writes devhub-pack-botanica.json next to this file)

   What this pack shows off
   - assets: every illustration (fern, sprig, vine, sprout logo) is an SVG drawn by this script,
     with a day and a night version, placed through `backgrounds`, `components` and `brand`
   - three bundled fonts: Fraunces (display), Figtree (sans), DM Mono (mono)
   - per-scheme palettes, `tool:<id>` components (Tasks gets ruled specimen paper), pattern layers
   - effects: grain (paper fibre), vignette, pointer light (dappled sunlight / a lantern at night)
   - customCss motion: the sprig sways in the breeze, the vine under the date grows in, cards sprout
     and morph their leaf corners on hover, pollen drifts by day and fireflies blink at night.
     A pseudo-element can't load an image itself (url() is not allowed in customCss), so the swaying
     sprig and the growing vine borrow their pack asset with `background-image: inherit`.
   Low graphics and prefers-reduced-motion keep the illustrations and drop all motion. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { css, font, stagger, svgUri, writePack } from '../_kit/kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const P = {
  light: {
    bg: '#f3eee1',
    rail: '#ebe3cf',
    panel: '#fbf8f0',
    ink: '#1d2a20',
    muted: '#5f6b5a',
    moss: '#4a7a3a',
    fern: '#2f5d46',
    clay: '#bf5f38',
    saffron: '#c98f22',
    rose: '#b0506a',
    sky: '#4f7f9a',
    line: '#2f5d46',
    leaf: '#9bbf7a',
    glow: '#e9c46a',
  },
  dark: {
    bg: '#0c1510',
    rail: '#09110d',
    panel: '#132019',
    ink: '#e8efe0',
    muted: '#90a28c',
    moss: '#8fd16a',
    fern: '#5fbf8f',
    clay: '#e48a5f',
    saffron: '#f2cf5b',
    rose: '#e58aa2',
    sky: '#7fb8d6',
    line: '#6fcf9a',
    leaf: '#2a5a3e',
    glow: '#f4e27a',
  },
};

/* ---------- Procedural illustrations ---------- */
const f = n => +n.toFixed(1);
// A pointed leaf of length L and half-width w, drawn along +x from the origin.
const leafPath = (L, w) => `M0 0Q${f(L * 0.45)} ${f(-w)} ${f(L)} 0Q${f(L * 0.45)} ${f(w)} 0 0Z`;
const bez = (p0, p1, p2, t) => [0, 1].map(i => (1 - t) ** 2 * p0[i] + 2 * (1 - t) * t * p1[i] + t * t * p2[i]);
const bezAngle = (p0, p1, p2, t) => {
  const d = [0, 1].map(i => 2 * (1 - t) * (p1[i] - p0[i]) + 2 * t * (p2[i] - p1[i]));
  return (Math.atan2(d[1], d[0]) * 180) / Math.PI;
};

function fern({ line, leaf }) {
  const p0 = [60, 470],
    p1 = [40, 220],
    p2 = [150, 20];
  let leaves = '';
  for (let i = 0; i < 26; i++) {
    const t = 0.06 + (i / 26) * 0.9;
    const [x, y] = bez(p0, p1, p2, t);
    const a = bezAngle(p0, p1, p2, t);
    const L = 18 + 62 * Math.sin(Math.PI * (1 - t) * 0.9) * (1 - t * 0.55);
    for (const side of [-1, 1]) {
      leaves += `<path d="${leafPath(L, L * 0.2)}" transform="translate(${f(x)} ${f(y)}) rotate(${f(a + side * 62)})"/>`;
    }
  }
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 480">
   <g fill="${leaf}" fill-opacity=".35" stroke="${line}" stroke-width="1.3" stroke-linejoin="round">${leaves}</g>
   <path d="M${p0} Q${p1} ${p2}" fill="none" stroke="${line}" stroke-width="2" stroke-linecap="round"/></svg>`);
}

function sprig({ line, leaf }) {
  const p0 = [250, 250],
    p1 = [150, 170],
    p2 = [40, 30];
  let leaves = '';
  for (let i = 0; i < 13; i++) {
    const t = 0.08 + i * 0.07;
    const [x, y] = bez(p0, p1, p2, t);
    const a = bezAngle(p0, p1, p2, t);
    const r = 21 - i * 1.05;
    const side = i % 2 ? 1 : -1;
    const ox = x + Math.cos(((a + side * 90) * Math.PI) / 180) * r * 0.9;
    const oy = y + Math.sin(((a + side * 90) * Math.PI) / 180) * r * 0.9;
    leaves += `<ellipse cx="${f(ox)}" cy="${f(oy)}" rx="${f(r)}" ry="${f(r * 0.82)}" transform="rotate(${f(a)} ${f(ox)} ${f(oy)})"/>`;
    leaves += `<path d="M${f(x)} ${f(y)}L${f(ox)} ${f(oy)}" fill="none"/>`;
  }
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 260">
   <path d="M${p0} Q${p1} ${p2}" fill="none" stroke="${line}" stroke-width="2.2" stroke-linecap="round"/>
   <g fill="${leaf}" fill-opacity=".55" stroke="${line}" stroke-width="1.3">${leaves}</g></svg>`);
}

function vine({ line, leaf }) {
  let d = 'M2 12';
  let leaves = '';
  for (let x = 2, i = 0; x < 300; x += 24, i++) {
    d += ` Q${x + 12} ${i % 2 ? 20 : 4} ${x + 24} 12`;
    const side = i % 2 ? 1 : -1;
    leaves += `<path d="${leafPath(11, 3.4)}" transform="translate(${x + 12} ${12 + side * -3}) rotate(${side * -38})"/>`;
  }
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 24">
   <path d="${d}" fill="none" stroke="${line}" stroke-width="1.4"/>
   <g fill="${leaf}" stroke="${line}" stroke-width="1">${leaves}</g></svg>`);
}

const logo = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
 <circle cx="16" cy="16" r="15" fill="#2f5d46"/>
 <path d="M16 26V14" stroke="#f3eee1" stroke-width="1.8" stroke-linecap="round"/>
 <path d="M16 16C10 16 7.5 12 7.5 8c5 0 8.5 2.5 8.5 8z" fill="#9bbf7a"/>
 <path d="M16 13c0-5 3-7.5 8.5-7.5 0 5-3 8.5-8.5 7.5z" fill="#e9c46a"/>
 <path d="M11 26h10" stroke="#f3eee1" stroke-width="1.8" stroke-linecap="round"/></svg>`);

/* ---------- Motion and the hand-made bits ---------- */
const EASE = 'cubic-bezier(.22,.9,.2,1)';
// Each mote is a bright core with a soft halo.
const dots = (list, core, halo) =>
  list
    .map(
      ([x, y, r]) => `radial-gradient(${r * 3}px ${r * 3}px at ${x}% ${y}%,${core},${halo} ${r * 0.6}px,transparent)`,
    )
    .join(',');

function customCss(s, dark) {
  const p = P[s];
  const a = (c, pct) => `color-mix(in srgb,${c} ${pct}%,transparent)`;
  const motes = dark
    ? [
        [8, 22, 4],
        [17, 68, 3],
        [31, 40, 5],
        [44, 84, 3],
        [58, 18, 4],
        [66, 58, 5],
        [79, 33, 3],
        [88, 76, 4],
        [94, 12, 3],
      ]
    : [
        [12, 30, 5],
        [26, 74, 4],
        [39, 18, 6],
        [53, 62, 4],
        [67, 28, 5],
        [76, 80, 6],
        [90, 46, 4],
      ];
  const motes2 = dark
    ? [
        [22, 12, 3],
        [37, 57, 4],
        [51, 90, 3],
        [73, 8, 4],
        [84, 52, 3],
      ]
    : [
        [18, 50, 4],
        [47, 10, 5],
        [61, 86, 4],
        [85, 22, 5],
      ];
  const core = dark ? '#fff6b0' : a('#fff3c4', 90);
  const halo = dark ? a(p.glow, 45) : a(p.saffron, 18);
  return css(`
/* Home stage: a pressed-specimen sheet with a sprig that sways (asset via background-image: inherit) */
.hm-stage{position:relative;isolation:isolate;overflow:clip;padding:30px 34px 26px;border-radius:4px 28px 4px 28px;
 background-color:${dark ? '#112019' : '#fbf8f0'};background-size:0 0;
 border:1px solid ${a(p.line, dark ? 35 : 28)};box-shadow:0 1px 0 ${a('#fff', dark ? 4 : 60)} inset,0 18px 40px -26px ${a(dark ? '#000' : p.fern, dark ? 90 : 45)}}
.hm-stage::before{content:"";position:absolute;right:-6px;bottom:-10px;width:128px;height:128px;z-index:-1;pointer-events:none;
 background-image:inherit;background-size:contain;background-repeat:no-repeat;background-position:100% 100%;
 transform-origin:96% 96%;opacity:${dark ? 0.75 : 0.9}}
.hm-stage-date h2{letter-spacing:-.02em}
.hm-stage-date h2::after{content:"";display:block;height:16px;margin-top:6px;background-image:inherit;background-repeat:no-repeat;background-size:auto 16px;
 clip-path:inset(0 0 0 0)}
.hm-stage-date h2{background-size:0 0}
.hm-clock{font-style:italic}
.hm-stage-meta .hm-meta-pill,.hm-stage-meta .hm-meta-stat,.hm-stage-meta .btn{background:${dark ? '#112019' : '#fbf8f0'};border-radius:999px}
.hm-stage-meta .hm-meta-stat{padding:2px 8px}

/* Leaf-cut corners that flip on hover */
.tool-card{border-radius:3px 16px 3px 16px;transition:border-radius .5s ${EASE},transform .4s ${EASE},box-shadow .4s,background .3s}
.tool-card:hover{border-radius:16px 3px 16px 3px}
.tool-card .tool-ic{border-radius:50% 50% 50% 4px;transition:transform .6s ${EASE},background .3s,color .3s}
.tool-card:hover .tool-ic{transform:rotate(-12deg) scale(1.08);background:${p.moss};color:${dark ? '#0c1510' : '#fbf8f0'}}
.hm-slot-card{border-radius:3px 22px 3px 22px}
.hm-slot-card,.tool-card,.hsmart{position:relative}
.hm-slot-card::after,.tool-card::after,.hsmart::after{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;
 background:radial-gradient(180px circle at var(--lx) var(--ly),${a(dark ? p.glow : p.saffron, dark ? 4 : 5)},transparent 70%)}

/* Faint dappled sunlight (day) or lantern (night) following the pointer: kept barely visible */
:scope#app::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:40;mix-blend-mode:${dark ? 'screen' : 'multiply'};
 background:radial-gradient(${dark ? 380 : 300}px circle at var(--mx) var(--my),${a(dark ? p.glow : '#f2d58a', dark ? 3 : 8)},transparent 70%)${
   dark
     ? ''
     : `,
  radial-gradient(90px circle at calc(var(--mx) + 120px) calc(var(--my) - 70px),${a('#f2d58a', 6)},transparent 70%),
  radial-gradient(70px circle at calc(var(--mx) - 110px) calc(var(--my) + 90px),${a('#f2d58a', 5)},transparent 70%)`
 }}

/* Pollen (day) and fireflies (night): two layers that drift at different speeds */
:scope#app::before{content:"";position:fixed;inset:-40px;pointer-events:none;z-index:39;background:${dots(motes, core, halo)}}
#sidebar{position:relative;isolation:isolate}
#sidebar::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:-1;background:${dots(motes2, core, halo)}}

/* Sidebar: active item is a leaf-shaped pill with a sprouting marker */
#sidebar .nav-item{transition:background .3s,color .3s,transform .4s ${EASE}}
#sidebar .nav-item:hover{transform:translateX(3px)}
#sidebar .nav-item.active{border-radius:3px 14px 3px 14px}
#sidebar .nav-item.active::after{content:"";width:8px;height:8px;margin-left:auto;flex:none;background:${p.moss};border-radius:0 8px 0 8px}
.btn.primary{border-radius:3px 12px 3px 12px}

@media (prefers-reduced-motion:no-preference){
 .hm-stage::before{animation:bt-sway 7s ease-in-out infinite}
 @keyframes bt-sway{0%,100%{transform:rotate(0)}30%{transform:rotate(-3.5deg)}62%{transform:rotate(2deg)}}
 .hm-stage-date h2{animation:bt-ink 1.2s ${EASE} backwards}
 @keyframes bt-ink{from{opacity:0;filter:blur(6px);letter-spacing:.06em}to{opacity:1;filter:none}}
 .hm-stage-date h2::after{animation:bt-grow 2.2s .4s ${EASE} backwards}
 @keyframes bt-grow{from{clip-path:inset(0 100% 0 0)}}
 .tool-card{animation:bt-sprout .7s ${EASE} backwards}
 ${stagger('.tool-card', 42, 16, 220)}
 .hm-slot-card{animation:bt-sprout .8s ${EASE} backwards}
 ${stagger('.hm-slot-card', 4, 100, 60)}
 @keyframes bt-sprout{from{opacity:0;transform:translateY(10px) scale(.96) rotate(-.6deg)}}
 :scope#app::before{animation:bt-drift 26s ease-in-out infinite alternate,bt-blink ${dark ? '3.4s' : '6s'} ease-in-out infinite}
 #sidebar::after{animation:bt-drift2 19s ease-in-out infinite alternate,bt-blink 4.6s 1.2s ease-in-out infinite}
 @keyframes bt-drift{0%{transform:translate(0,0)}50%{transform:translate(28px,-36px)}100%{transform:translate(-22px,-70px)}}
 @keyframes bt-drift2{0%{transform:translate(0,0)}100%{transform:translate(14px,-60px)}}
 @keyframes bt-blink{0%,100%{opacity:${dark ? 0.25 : 0.5}}50%{opacity:1}}
 #sidebar .nav-item.active::after{animation:bt-bud .6s ${EASE} backwards}
 @keyframes bt-bud{from{transform:scale(0) rotate(-90deg)}}
 #view *:not(#view * *){animation:bt-fade .45s ease-out backwards}
 @keyframes bt-fade{from{opacity:0;transform:translateY(5px)}}
}
`);
}

function components(s, dark) {
  const al = (c, n) => `alpha(${c}, ${n}%)`;
  const paper = dark ? '#132019' : '#fbf8f0';
  return {
    sidebar: { borderRight: `1px solid ${al('{line}', dark ? 22 : 25)}` },
    'brand.name': { font: 'display', weight: 600, size: 21, tracking: -0.01, italic: true },
    'nav.group': { font: 'mono', size: 10, case: 'upper', tracking: 0.16, color: '{clay}' },
    'nav.item': { radius: 8, weight: 500 },
    'nav.item:hover': { background: al('{moss}', dark ? 14 : 12) },
    'nav.item:on': { background: al('{moss}', dark ? 22 : 18), color: dark ? '#e8efe0' : '{fern}', weight: 700 },
    tabbar: { background: dark ? '#0a130e' : '#efe8d8', borderBottom: `1px solid ${al('{line}', 20)}` },
    tab: { radius: [10, 10, 0, 0], font: 'sans' },
    'tab:on': {
      background: dark ? '#0c1510' : '#f3eee1',
      color: '{fern}',
      weight: 700,
      shadow: `inset 0 2px 0 {moss}`,
    },
    topbar: { background: dark ? '#0c1510' : '#f3eee1', borderBottom: `1px solid ${al('{line}', 18)}` },
    'stage.title': {
      font: 'display',
      weight: 500,
      size: 46,
      background: [{ image: dark ? 'vine-night' : 'vine', size: 300, repeat: 'no-repeat' }],
    },
    clock: { font: 'display', size: 22, weight: 400, color: '{clay}' },
    'smart-input': {
      background: dark ? '#0c1510' : '#ffffff',
      border: `1px solid ${al('{line}', 30)}`,
      radius: [4, 18, 4, 18],
    },
    'smart-input:focus': { border: '1px solid {moss}', shadow: `0 0 0 4px ${al('{moss}', 18)}` },
    slot: {
      background: paper,
      border: `1px solid ${al('{line}', dark ? 26 : 20)}`,
      shadow: `0 14px 30px -24px ${dark ? '#000000' : al('{fern}', 60)}`,
    },
    'slot.head': { background: 'transparent', borderBottom: `1px dashed ${al('{line}', 35)}` },
    'slot.title': {
      font: 'display',
      size: 16,
      weight: 600,
      italic: true,
      case: 'none',
      tracking: 0,
      color: dark ? '{moss}' : '{fern}',
    },
    'slot.notch': { background: '{clay}', radius: [0, 8, 0, 8] },
    card: { background: paper, border: `1px solid ${al('{line}', dark ? 22 : 18)}` },
    'card:hover': {
      border: `1px solid ${al('{moss}', 60)}`,
      shadow: `0 12px 26px -16px ${dark ? '#000000' : al('{fern}', 50)}`,
      lift: -2,
    },
    button: {
      radius: 8,
      border: `1px solid ${al('{line}', 30)}`,
      background: dark ? '#132019' : '#fbf8f0',
      weight: 600,
    },
    'button:hover': { background: al('{moss}', 14), border: `1px solid ${al('{moss}', 50)}` },
    'button.primary': {
      background: dark ? '{moss}' : '{fern}',
      color: dark ? '#0c1510' : '#fbf8f0',
      border: '1px solid transparent',
    },
    'button.primary:hover': { background: dark ? '#a5df84' : '#3b7058', lift: -1 },
    'button.ghost': { background: 'transparent', border: '1px solid transparent' },
    'button.danger': { color: '{clay}', border: `1px solid ${al('{clay}', 45)}` },
    input: { background: dark ? '#0c1510' : '#ffffff', border: `1px solid ${al('{line}', 28)}`, radius: 8 },
    'input:focus': { border: '1px solid {moss}', shadow: `0 0 0 4px ${al('{moss}', 16)}` },
    code: { background: dark ? '#0a130e' : '#fffdf7', border: `1px solid ${al('{line}', 22)}`, radius: 8 },
    chip: { radius: 999, font: 'sans', weight: 600, size: 11.5, background: al('{moss}', 14), border: 'none' },
    badge: { radius: 999, font: 'mono', size: 10.5 },
    segment: { radius: 999 },
    'segment:on': { background: al('{moss}', 24), color: dark ? '#e8efe0' : '{fern}' },
    'segment.group': { radius: 999 },
    kbd: {
      font: 'mono',
      radius: 6,
      background: al('{saffron}', 18),
      border: `1px solid ${al('{saffron}', 45)}`,
      color: dark ? '{saffron}' : '#7a5410',
    },
    'table.head': { font: 'display', italic: true, weight: 600, size: 13, color: '{fern}' },
    alert: { radius: [3, 14, 3, 14] },
    stat: { radius: [3, 14, 3, 14] },
    editor: { background: dark ? '#0c1510' : '#fffdf7', radius: 8 },
    'editor:focus': { border: '1px solid {moss}' },
    ticket: { background: paper, radius: [3, 14, 3, 14] },
    'ticket:hover': { lift: -2, shadow: `0 10px 22px -14px ${dark ? '#000000' : al('{fern}', 55)}` },
    modal: {
      background: paper,
      radius: [6, 28, 6, 28],
      border: `1px solid ${al('{line}', 30)}`,
      shadow: `0 30px 80px -30px ${dark ? '#000000' : al('{fern}', 70)}`,
    },
    menu: { background: paper, radius: 12, border: `1px solid ${al('{line}', 25)}` },
    toast: {
      background: dark ? '{moss}' : '{fern}',
      color: dark ? '#0c1510' : '#fbf8f0',
      radius: [4, 16, 4, 16],
      font: 'display',
      italic: true,
      size: 15,
    },
    // A per-tool component: the Tasks board sits on ruled specimen paper.
    'tool:tasks': {
      background: [
        { pattern: 'dot-paper', patternColor: al('{line}', dark ? 16 : 18), pitch: 18 },
        dark ? '#0c1510' : '#f3eee1',
      ],
    },
  };
}

const scheme = (s, dark) => {
  const p = P[s];
  return {
    palette: Object.fromEntries(
      Object.entries(p).filter(([k]) => !['bg', 'rail', 'panel', 'ink', 'muted'].includes(k)),
    ),
    seed: {
      canvas: p.bg,
      rail: p.rail,
      panel: p.panel,
      ink: p.ink,
      accent: '{moss}',
      accent2: '{clay}',
      accents: ['{moss}', '{clay}', '{saffron}', '{sky}'],
    },
    tokens: {
      '--muted': p.muted,
      '--accent': dark ? p.moss : p.fern,
      '--rail-text': dark ? '#dfe8d6' : '#2a3a2c',
      '--rail-muted': dark ? '#7f937b' : '#6c7766',
      '--border': `color-mix(in srgb, ${p.line} ${dark ? 22 : 18}%, transparent)`,
      '--selection-bg': `color-mix(in srgb, ${p.saffron} 35%, transparent)`,
      '--syn-keyword': p.clay,
      '--syn-string': dark ? p.moss : p.fern,
      '--syn-number': p.rose,
      '--syn-function': p.sky,
      '--syn-comment': p.muted,
      '--j-k': p.sky,
      '--j-s': dark ? p.moss : p.fern,
      '--j-n': p.clay,
      '--j-l': p.rose,
      '--radius-pill': '999px',
    },
    components: components(s, dark),
    backgrounds: {
      canvas: [
        { gradient: `radial(at 85% -5%, alpha(${dark ? p.fern : p.glow}, ${dark ? 12 : 30}), alpha(${p.glow}, 0))` },
        { pattern: 'dot-paper', patternColor: `alpha(${p.line}, ${dark ? 10 : 9})`, pitch: 22 },
        p.bg,
      ],
      sidebar: [
        {
          image: dark ? 'fern-night' : 'fern',
          size: 120,
          position: '116% 90%',
          repeat: 'no-repeat',
          opacity: dark ? 0.32 : 0.38,
        },
        p.rail,
      ],
      stage: [{ image: dark ? 'sprig-night' : 'sprig', size: 250, position: 'right top', repeat: 'no-repeat' }],
    },
    customCss: customCss(s, dark),
  };
};

const pack = {
  $schema: 'https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json',
  schemaVersion: 3,
  id: 'botanica',
  name: 'Botanica',
  colorScheme: 'dual',
  meta: {
    author: 'DevHub samples',
    version: '1.1.1',
    description:
      'A herbarium by day and a greenhouse at night: hand-drawn ferns and sprigs that sway, leaf-cut cards, pollen in the light and fireflies in the dark.',
    tags: ['sample', 'dual', 'v3', 'animated', 'illustrated', 'serif', 'organic'],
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
    controls: 'flat',
    iconButtons: 'circle',
    wells: 'flat',
    tabs: 'folder',
    borders: 'hairline',
    indicator: 'bar',
    motion: 'smooth',
    radius: { sm: 6, md: 10, lg: 18 },
    depth: 0.2,
  },
  typography: {
    baseSize: 14,
    codeSize: 13,
    labelStyle: 'normal',
    labelTracking: 0.02,
    brandStyle: 'normal',
    clockStyle: 'inline',
  },
  chrome: {
    sidebarPosition: 'left',
    sidebarWidth: 240,
    toolCards: 'tile',
    showToolDescriptions: true,
    brandMark: 'solid',
  },
  fonts: [
    font('display', 'Fraunces', '@fontsource-variable/fraunces', 'fraunces-latin-wght-normal.woff2'),
    font('sans', 'Figtree', '@fontsource-variable/figtree', 'figtree-latin-wght-normal.woff2'),
    font('mono', 'DM Mono', '@fontsource/dm-mono', 'dm-mono-latin-400-normal.woff2', 400),
  ],
  assets: {
    logo,
    fern: fern(P.light),
    'fern-night': fern(P.dark),
    sprig: sprig(P.light),
    'sprig-night': sprig(P.dark),
    vine: vine(P.light),
    'vine-night': vine(P.dark),
  },
  brand: { name: 'Botanica', logo: 'asset:logo' },
  effects: {
    grain: { zones: ['canvas', 'sidebar', 'slot'], opacity: 0.1, size: 200, frequency: 0.75, blend: 'multiply' },
    vignette: { zones: ['canvas'], opacity: 0.16, color: '#5a4a2a' },
    pointer: { targets: ['card', 'slot', 'smart-input'] },
  },
  motion: {
    duration: 260,
    easing: [0.22, 0.9, 0.2, 1],
    hoverLift: 2,
    pressDepth: 1,
    animations: { 'slot.notch': { name: 'breathe', duration: 3200 } },
  },
  schemes: { light: scheme('light', false), dark: scheme('dark', true) },
};
pack.schemes.dark.effects = {
  grain: { zones: ['canvas', 'sidebar'], opacity: 0.08, size: 200, frequency: 0.75, blend: 'overlay' },
  vignette: { zones: ['canvas'], opacity: 0.45, color: '#000000' },
};

await writePack(HERE, pack);
