/* =============================================================================
   BUILT-IN THEMES GENERATOR
   Writes every built-in theme in src/themes/*.json (Style Pack Schema v3).
   Run: node scripts/themes/build.mjs           (writes src/themes/*.json)
        node scripts/themes/build.mjs --check   (exits 1 if a committed file is stale)

   DevHub Dark and DevHub Light are the reference: every other built-in is held to
   the same bar, which this script checks and enforces:
   - WCAG AA: --text 7:1, --muted / --faint / status colours 4.5:1 on bg, panel and
     panel2; --border2 3:1 (control boundaries, WCAG 1.4.11); --on-accent 4.5:1.
     Colours that miss are nudged toward the ink (same hue) until they pass.
   - The full v3 token set: syntax colours from the theme's own palette, selection
     and scrollbar, so code, JSON and diffs use the palette instead of fallbacks.
   - Built-ins ship inside every DevHub.html (Minimal too): system fonts only, no
     bundled fonts, images, customCss or keyframe animations.
   Every theme is validated with DevHub's importer: any warning fails the build.
   ============================================================================= */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { validatePack } from '../../src/core/theme-schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/themes');
const CHECK = process.argv.includes('--check');

/* ---------- colour helpers ---------- */
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = c =>
  '#' +
  c
    .map(v =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** p% of a, the rest b. */
const mix = (a, b, p) => {
  const B = hex2rgb(b);
  return rgb2hex(hex2rgb(a).map((v, i) => (v * p + B[i] * (100 - p)) / 100));
};
const rgba = (h, a) => `rgba(${hex2rgb(h).join(',')},${a})`;
const lum = h =>
  hex2rgb(h)
    .map(v => v / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Move fg toward `ink` in 1% steps until it reaches `min` contrast on every background. */
function ensure(fg, bgs, min, ink) {
  for (let p = 100; p >= 0; p--) {
    const c = mix(fg, ink, p);
    if (bgs.every(b => contrast(c, b) >= min)) return c;
  }
  return ink;
}

/* ---------- the original hand-tuned tokens (DevHub 1.0.0) ---------- */
const BASE = {
  dark: {
    '--bg': '#131518',
    '--bg2': '#0e1013',
    '--rail-bg': '#0a0b0d',
    '--rail-border': '#20232a',
    '--rail-text': '#f1f0ec',
    '--rail-muted': '#8f95a0',
    '--panel': '#1a1d22',
    '--panel2': '#21252b',
    '--slot-bg': '#1a1d22',
    '--hover': '#282c34',
    '--border': '#262b33',
    '--border2': '#67707e',
    '--track-tick': '#3a414d',
    '--text': '#f1f0ec',
    '--muted': '#969ca8',
    '--faint': '#878e9c',
    '--accent': '#ff6b35',
    '--accent2': '#6b9bd2',
    '--accent-weak': 'rgba(255,107,53,.15)',
    '--on-accent': '#111214',
    '--ok': '#3fb67f',
    '--ok-weak': 'rgba(63,182,127,.13)',
    '--warn': '#e2a23b',
    '--warn-weak': 'rgba(226,162,59,.13)',
    '--err': '#eb6767',
    '--err-weak': 'rgba(235,103,103,.13)',
    '--p1': '#eb6767',
    '--p2': '#e2a23b',
    '--p3': '#6b9bd2',
    '--p4': '#6c727e',
    '--j-k': '#7aa8de',
    '--j-s': '#64c798',
    '--j-n': '#e5ab56',
    '--j-l': '#c294e8',
    '--shadow': '0 18px 48px rgba(0,0,0,.52)',
  },
  light: {
    '--bg': '#f2f0ea',
    '--bg2': '#e6e3da',
    '--rail-bg': '#1b1d21',
    '--rail-border': '#2c3037',
    '--rail-text': '#f2f0ea',
    '--rail-muted': '#9ca2ad',
    '--panel': '#faf9f5',
    '--panel2': '#edeae1',
    '--slot-bg': '#faf9f5',
    '--hover': '#e4e0d5',
    '--border': '#d7d3c8',
    '--border2': '#8a857a',
    '--track-tick': '#b5b0a2',
    '--text': '#16181b',
    '--muted': '#4f5359',
    '--faint': '#5e626a',
    '--accent': '#bf3d10',
    '--accent2': '#294c73',
    '--accent-weak': 'rgba(191,61,16,.10)',
    '--on-accent': '#ffffff',
    '--ok': '#16794f',
    '--ok-weak': 'rgba(22,121,79,.10)',
    '--warn': '#9e5c0a',
    '--warn-weak': 'rgba(158,92,10,.11)',
    '--err': '#c53030',
    '--err-weak': 'rgba(197,48,48,.10)',
    '--p1': '#c53030',
    '--p2': '#9e5c0a',
    '--p3': '#294c73',
    '--p4': '#747880',
    '--j-k': '#234a78',
    '--j-s': '#16794f',
    '--j-n': '#9e5c0a',
    '--j-l': '#7b3fa0',
    '--shadow': '0 16px 40px rgba(22,24,27,.14)',
  },
  nord: {
    '--bg': '#222832',
    '--bg2': '#1b2028',
    '--rail-bg': '#1b2028',
    '--rail-border': '#2e3644',
    '--rail-text': '#eceff4',
    '--rail-muted': '#9aa6bc',
    '--panel': '#2a313e',
    '--panel2': '#323a49',
    '--slot-bg': '#2a313e',
    '--hover': '#3c4557',
    '--border': '#394254',
    '--border2': '#4c566a',
    '--track-tick': '#4c566a',
    '--text': '#eef2f8',
    '--muted': '#b5c0d4',
    '--faint': '#7f8ba1',
    '--accent': '#88c0d0',
    '--accent2': '#81a1c1',
    '--accent-weak': 'rgba(136,192,208,.16)',
    '--on-accent': '#1b2028',
    '--ok': '#a3be8c',
    '--ok-weak': 'rgba(163,190,140,.14)',
    '--warn': '#ebcb8b',
    '--warn-weak': 'rgba(235,203,139,.14)',
    '--err': '#bf616a',
    '--err-weak': 'rgba(191,97,106,.16)',
    '--p1': '#bf616a',
    '--p2': '#ebcb8b',
    '--p3': '#88c0d0',
    '--p4': '#7f8ba1',
    '--j-k': '#88c0d0',
    '--j-s': '#a3be8c',
    '--j-n': '#ebcb8b',
    '--j-l': '#b48ead',
    '--shadow': '0 18px 50px rgba(0,0,0,.46)',
  },
  'nord-light': {
    '--bg': '#f4f6fa',
    '--bg2': '#e2e7ef',
    '--rail-bg': '#e2e7ef',
    '--rail-border': '#ccd4e0',
    '--rail-text': '#1d2635',
    '--rail-muted': '#526075',
    '--panel': '#ffffff',
    '--panel2': '#eaeff5',
    '--slot-bg': '#ffffff',
    '--hover': '#dce3ed',
    '--border': '#d4dce7',
    '--border2': '#bcc7d6',
    '--track-tick': '#bcc7d6',
    '--text': '#1d2635',
    '--muted': '#4f5e73',
    '--faint': '#768499',
    '--accent': '#2b608c',
    '--accent2': '#5e81ac',
    '--accent-weak': 'rgba(43,96,140,.11)',
    '--on-accent': '#ffffff',
    '--ok': '#3d7a47',
    '--ok-weak': 'rgba(61,122,71,.11)',
    '--warn': '#9e6b16',
    '--warn-weak': 'rgba(158,107,22,.11)',
    '--err': '#b83b46',
    '--err-weak': 'rgba(184,59,70,.10)',
    '--p1': '#b83b46',
    '--p2': '#9e6b16',
    '--p3': '#2b608c',
    '--p4': '#768499',
    '--j-k': '#2b608c',
    '--j-s': '#3d7a47',
    '--j-n': '#9e6b16',
    '--j-l': '#6c5385',
    '--shadow': '0 16px 40px rgba(29,38,53,.13)',
  },
  'catppuccin-mocha': {
    '--bg': '#181825',
    '--bg2': '#11111b',
    '--rail-bg': '#11111b',
    '--rail-border': '#252637',
    '--rail-text': '#cdd6f4',
    '--rail-muted': '#9399b2',
    '--panel': '#1e1e2e',
    '--panel2': '#262739',
    '--slot-bg': '#1e1e2e',
    '--hover': '#313244',
    '--border': '#2f3146',
    '--border2': '#45475a',
    '--track-tick': '#45475a',
    '--text': '#e2e8fb',
    '--muted': '#a6adc8',
    '--faint': '#747992',
    '--accent': '#89b4fa',
    '--accent2': '#cba6f7',
    '--accent-weak': 'rgba(137,180,250,.15)',
    '--on-accent': '#11111b',
    '--ok': '#a6e3a1',
    '--ok-weak': 'rgba(166,227,161,.14)',
    '--warn': '#f9e2af',
    '--warn-weak': 'rgba(249,226,175,.14)',
    '--err': '#f38ba8',
    '--err-weak': 'rgba(243,139,168,.15)',
    '--p1': '#f38ba8',
    '--p2': '#fab387',
    '--p3': '#89b4fa',
    '--p4': '#747992',
    '--j-k': '#89b4fa',
    '--j-s': '#a6e3a1',
    '--j-n': '#fab387',
    '--j-l': '#cba6f7',
    '--shadow': '0 18px 50px rgba(0,0,0,.52)',
  },
  'catppuccin-latte': {
    '--bg': '#eff1f5',
    '--bg2': '#e6e9ef',
    '--rail-bg': '#e6e9ef',
    '--rail-border': '#ccd0da',
    '--rail-text': '#2c3045',
    '--rail-muted': '#5c5f77',
    '--panel': '#ffffff',
    '--panel2': '#e8ebf0',
    '--slot-bg': '#ffffff',
    '--hover': '#dce0e8',
    '--border': '#d2d6e0',
    '--border2': '#bcc0cc',
    '--track-tick': '#bcc0cc',
    '--text': '#2c3045',
    '--muted': '#5c5f77',
    '--faint': '#7c7f93',
    '--accent': '#1e66f5',
    '--accent2': '#8839ef',
    '--accent-weak': 'rgba(30,102,245,.10)',
    '--on-accent': '#ffffff',
    '--ok': '#2e8b3d',
    '--ok-weak': 'rgba(46,139,61,.11)',
    '--warn': '#b86b0f',
    '--warn-weak': 'rgba(184,107,15,.11)',
    '--err': '#d20f39',
    '--err-weak': 'rgba(210,15,57,.10)',
    '--p1': '#d20f39',
    '--p2': '#cf5a17',
    '--p3': '#1e66f5',
    '--p4': '#7c7f93',
    '--j-k': '#1e66f5',
    '--j-s': '#2e8b3d',
    '--j-n': '#cf5a17',
    '--j-l': '#8839ef',
    '--shadow': '0 16px 40px rgba(44,48,69,.14)',
  },
  'solarized-light': {
    '--bg': '#f8f4e8',
    '--bg2': '#ece6d6',
    '--rail-bg': '#ece6d6',
    '--rail-border': '#d5ccb4',
    '--rail-text': '#09343f',
    '--rail-muted': '#4d666e',
    '--panel': '#fffdf7',
    '--panel2': '#f1ecdd',
    '--slot-bg': '#fffdf7',
    '--hover': '#e4dcc7',
    '--border': '#dbd3be',
    '--border2': '#c4baa0',
    '--track-tick': '#c4baa0',
    '--text': '#09343f',
    '--muted': '#496269',
    '--faint': '#74898f',
    '--accent': '#1b74b8',
    '--accent2': '#6c71c4',
    '--accent-weak': 'rgba(27,116,184,.12)',
    '--on-accent': '#ffffff',
    '--ok': '#1e857d',
    '--ok-weak': 'rgba(30,133,125,.12)',
    '--warn': '#9c6d00',
    '--warn-weak': 'rgba(156,109,0,.12)',
    '--err': '#cc2e2b',
    '--err-weak': 'rgba(204,46,43,.11)',
    '--p1': '#cc2e2b',
    '--p2': '#b54313',
    '--p3': '#1b74b8',
    '--p4': '#74898f',
    '--j-k': '#1b74b8',
    '--j-s': '#1e857d',
    '--j-n': '#b54313',
    '--j-l': '#6c71c4',
    '--shadow': '0 16px 40px rgba(9,52,63,.15)',
  },
  'high-contrast': {
    '--bg': '#000000',
    '--bg2': '#0a0a0a',
    '--rail-bg': '#000000',
    '--rail-border': '#525252',
    '--rail-text': '#ffffff',
    '--rail-muted': '#d4d4d4',
    '--panel': '#111111',
    '--panel2': '#1a1a1a',
    '--slot-bg': '#0e0e0e',
    '--hover': '#262626',
    '--border': '#404040',
    '--border2': '#666666',
    '--track-tick': '#666666',
    '--text': '#ffffff',
    '--muted': '#d4d4d4',
    '--faint': '#a3a3a3',
    '--accent': '#5cb8ff',
    '--accent2': '#c49bff',
    '--accent-weak': 'rgba(92,184,255,.22)',
    '--on-accent': '#000000',
    '--ok': '#4ee49d',
    '--ok-weak': 'rgba(78,228,157,.2)',
    '--warn': '#ffd166',
    '--warn-weak': 'rgba(255,209,102,.2)',
    '--err': '#ff6b7a',
    '--err-weak': 'rgba(255,107,122,.22)',
    '--p1': '#ff6b7a',
    '--p2': '#ffd166',
    '--p3': '#5cb8ff',
    '--p4': '#a3a3a3',
    '--j-k': '#7ec8ff',
    '--j-s': '#6ef0b0',
    '--j-n': '#ffd166',
    '--j-l': '#d6b4ff',
    '--shadow': '0 18px 50px rgba(0,0,0,.75)',
  },
  'braun-dark': {
    '--bg': '#151513',
    '--bg2': '#0e0e0c',
    '--rail-bg': '#0a0a09',
    '--rail-border': '#282722',
    '--rail-text': '#f2ede2',
    '--rail-muted': '#9d988b',
    '--panel': '#1d1c19',
    '--panel2': '#262520',
    '--slot-bg': '#1d1c19',
    '--hover': '#2f2d27',
    '--border': '#302e28',
    '--border2': '#49463d',
    '--track-tick': '#5c584c',
    '--text': '#f2ede2',
    '--muted': '#a9a395',
    '--faint': '#8c8678',
    '--accent': '#ff5c26',
    '--accent2': '#6ea8d6',
    '--accent-weak': 'rgba(255,92,38,.16)',
    '--on-accent': '#12110f',
    '--ok': '#3ac475',
    '--ok-weak': 'rgba(58,196,117,.14)',
    '--warn': '#eab308',
    '--warn-weak': 'rgba(234,179,8,.15)',
    '--err': '#f25757',
    '--err-weak': 'rgba(242,87,87,.14)',
    '--p1': '#f25757',
    '--p2': '#eab308',
    '--p3': '#6ea8d6',
    '--p4': '#8c8678',
    '--j-k': '#7ab5e3',
    '--j-s': '#52d488',
    '--j-n': '#f2c144',
    '--j-l': '#e582a3',
    '--accent-1': '#ff5c26',
    '--accent-2': '#eab308',
    '--accent-3': '#3ac475',
    '--accent-4': '#6ea8d6',
    '--shadow': '0 18px 46px rgba(0,0,0,.62)',
  },
  'braun-light': {
    '--bg': '#e9e3d5',
    '--bg2': '#ddd6c5',
    '--rail-bg': '#1b1a18',
    '--rail-border': '#33312c',
    '--rail-text': '#f4efe4',
    '--rail-muted': '#ada798',
    '--panel': '#f5f1e7',
    '--panel2': '#e3dccb',
    '--slot-bg': '#f5f1e7',
    '--hover': '#dcd4c1',
    '--border': '#c8bfa9',
    '--border2': '#9f9680',
    '--track-tick': '#8f8672',
    '--text': '#181714',
    '--muted': '#4c483f',
    '--faint': '#6a6457',
    '--accent': '#c6370b',
    '--accent2': '#1e5b88',
    '--accent-weak': 'rgba(198,55,11,.12)',
    '--on-accent': '#ffffff',
    '--ok': '#1b7843',
    '--ok-weak': 'rgba(27,120,67,.12)',
    '--warn': '#965e04',
    '--warn-weak': 'rgba(150,94,4,.13)',
    '--err': '#bf2626',
    '--err-weak': 'rgba(191,38,38,.11)',
    '--p1': '#bf2626',
    '--p2': '#965e04',
    '--p3': '#1e5b88',
    '--p4': '#6a6457',
    '--j-k': '#1e5b88',
    '--j-s': '#1b7843',
    '--j-n': '#965e04',
    '--j-l': '#8c2b56',
    '--accent-1': '#c6370b',
    '--accent-2': '#d99b06',
    '--accent-3': '#1f8a4c',
    '--accent-4': '#1e5b88',
    '--shadow': '0 16px 38px rgba(24,23,20,.20)',
  },
  'crt-phosphor': {
    '--bg': '#080d09',
    '--bg2': '#050906',
    '--rail-bg': '#050906',
    '--rail-border': '#1b3322',
    '--rail-text': '#d6f7df',
    '--rail-muted': '#7eb58f',
    '--panel': '#0d150f',
    '--panel2': '#121f15',
    '--slot-bg': '#0c140e',
    '--hover': '#182b1d',
    '--border': '#1b3322',
    '--border2': '#2a5236',
    '--track-tick': '#366945',
    '--text': '#d6f7df',
    '--muted': '#92c9a2',
    '--faint': '#75ad85',
    '--accent': '#3ae68c',
    '--accent2': '#f5b82e',
    '--accent-weak': 'rgba(58,230,140,.14)',
    '--on-accent': '#050906',
    '--ok': '#3ae68c',
    '--ok-weak': 'rgba(58,230,140,.14)',
    '--warn': '#f5b82e',
    '--warn-weak': 'rgba(245,184,46,.15)',
    '--err': '#ff6b6b',
    '--err-weak': 'rgba(255,107,107,.15)',
    '--p1': '#ff6b6b',
    '--p2': '#f5b82e',
    '--p3': '#58d1f5',
    '--p4': '#649974',
    '--j-k': '#58d1f5',
    '--j-s': '#3ae68c',
    '--j-n': '#f5b82e',
    '--j-l': '#d494ff',
    '--shadow': '0 18px 48px rgba(0,0,0,.72)',
  },
  'swiss-editorial': {
    '--bg': '#f6f3ec',
    '--bg2': '#ebe6da',
    '--rail-bg': '#141414',
    '--rail-border': '#2e2e2e',
    '--rail-text': '#f6f3ec',
    '--rail-muted': '#a8a49c',
    '--panel': '#fffdf8',
    '--panel2': '#f0ece1',
    '--slot-bg': '#fffdf8',
    '--hover': '#e6e0d2',
    '--border': '#cfc9ba',
    '--border2': '#111111',
    '--track-tick': '#8c8679',
    '--text': '#111111',
    '--muted': '#45433e',
    '--faint': '#69655d',
    '--accent': '#cc2929',
    '--accent2': '#1c4d8c',
    '--accent-weak': 'rgba(204,41,41,.11)',
    '--on-accent': '#ffffff',
    '--ok': '#176e43',
    '--ok-weak': 'rgba(23,110,67,.11)',
    '--warn': '#9c5c00',
    '--warn-weak': 'rgba(156,92,0,.12)',
    '--err': '#cc2929',
    '--err-weak': 'rgba(204,41,41,.11)',
    '--p1': '#cc2929',
    '--p2': '#9c5c00',
    '--p3': '#1c4d8c',
    '--p4': '#69655d',
    '--j-k': '#1c4d8c',
    '--j-s': '#176e43',
    '--j-n': '#9c5c00',
    '--j-l': '#7a2c7a',
    '--shadow': '0 14px 36px rgba(17,17,17,.18)',
  },
};

/* ---------- new built-ins ---------- */
BASE['solarized-dark'] = {
  '--bg': '#002b36',
  '--bg2': '#00222b',
  '--rail-bg': '#00222b',
  '--rail-border': '#0b3945',
  '--rail-text': '#eee8d5',
  '--rail-muted': '#93a1a1',
  '--panel': '#073642',
  '--panel2': '#0b3e4b',
  '--slot-bg': '#073642',
  '--hover': '#104856',
  '--border': '#0f4351',
  '--border2': '#587a82',
  '--track-tick': '#4b6b73',
  '--text': '#eee8d5',
  '--muted': '#a7b4b3',
  '--faint': '#93a1a1',
  '--accent': '#268bd2',
  '--accent2': '#2aa198',
  '--accent-weak': 'rgba(38,139,210,.18)',
  '--on-accent': '#001f27',
  '--ok': '#859900',
  '--ok-weak': 'rgba(133,153,0,.16)',
  '--warn': '#b58900',
  '--warn-weak': 'rgba(181,137,0,.16)',
  '--err': '#dc322f',
  '--err-weak': 'rgba(220,50,47,.18)',
  '--p1': '#dc322f',
  '--p2': '#cb4b16',
  '--p3': '#268bd2',
  '--p4': '#839496',
  '--j-k': '#268bd2',
  '--j-s': '#2aa198',
  '--j-n': '#cb4b16',
  '--j-l': '#6c71c4',
  '--shadow': '0 18px 50px rgba(0,0,0,.5)',
};
BASE['high-contrast-light'] = {
  '--bg': '#ffffff',
  '--bg2': '#f2f2f2',
  '--rail-bg': '#ffffff',
  '--rail-border': '#8c8c8c',
  '--rail-text': '#000000',
  '--rail-muted': '#262626',
  '--panel': '#ffffff',
  '--panel2': '#f0f0f0',
  '--slot-bg': '#ffffff',
  '--hover': '#e3e3e3',
  '--border': '#8c8c8c',
  '--border2': '#595959',
  '--track-tick': '#595959',
  '--text': '#000000',
  '--muted': '#262626',
  '--faint': '#474747',
  '--accent': '#0050b8',
  '--accent2': '#6b2fb3',
  '--accent-weak': 'rgba(0,80,184,.14)',
  '--on-accent': '#ffffff',
  '--ok': '#006b38',
  '--ok-weak': 'rgba(0,107,56,.14)',
  '--warn': '#874f00',
  '--warn-weak': 'rgba(135,79,0,.14)',
  '--err': '#b8001c',
  '--err-weak': 'rgba(184,0,28,.12)',
  '--p1': '#b8001c',
  '--p2': '#874f00',
  '--p3': '#0050b8',
  '--p4': '#474747',
  '--j-k': '#0050b8',
  '--j-s': '#006b38',
  '--j-n': '#874f00',
  '--j-l': '#6b2fb3',
  '--shadow': '0 18px 50px rgba(0,0,0,.22)',
};

/* ---------- theme list ----------
   syn: syntax colours from each palette's own guide (keyword, string, number, function).
   Comments use --faint. Anything not listed falls back to the JSON colours. */
const THEMES = [
  {
    id: 'dark',
    name: 'DevHub Dark',
    scheme: 'dark',
    pairWith: 'light',
    description: 'The house theme: warm graphite, an ember accent and a filled active item.',
    tags: ['default', 'dark', 'warm'],
    reference: true,
  },
  {
    id: 'light',
    name: 'DevHub Light',
    scheme: 'light',
    pairWith: 'dark',
    description: 'The house theme in daylight: warm paper, a graphite sidebar and an ember accent.',
    tags: ['default', 'light', 'warm'],
    reference: true,
  },
  {
    id: 'nord',
    name: 'Nord',
    scheme: 'dark',
    pairWith: 'nord-light',
    description: 'Polar Night surfaces with Frost accents and Aurora status colours, from the Nord palette.',
    tags: ['dark', 'cool', 'nord'],
    syn: { keyword: '#81a1c1', string: '#a3be8c', number: '#b48ead', function: '#88c0d0' },
  },
  {
    id: 'nord-light',
    name: 'Polar Daylight',
    scheme: 'light',
    pairWith: 'nord',
    description: 'Nord in daylight: Snow Storm surfaces, deep Frost blue and Polar Night ink.',
    tags: ['light', 'cool', 'nord'],
    syn: { keyword: '#5e81ac', string: '#a3be8c', number: '#b48ead', function: '#4c7a8f' },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    scheme: 'dark',
    pairWith: 'catppuccin-latte',
    description: 'The darkest Catppuccin flavour: soothing pastels on Base, with a Blue accent.',
    tags: ['dark', 'pastel', 'catppuccin'],
    syn: { keyword: '#cba6f7', string: '#a6e3a1', number: '#fab387', function: '#89b4fa' },
  },
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    scheme: 'light',
    pairWith: 'catppuccin-mocha',
    description: 'The light Catppuccin flavour: creamy Base, crisp Text and a Blue accent.',
    tags: ['light', 'pastel', 'catppuccin'],
    syn: { keyword: '#8839ef', string: '#40a02b', number: '#fe640b', function: '#1e66f5' },
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    scheme: 'dark',
    pairWith: 'solarized-light',
    description: 'Solarized on base03: precise, low-glare teal surfaces with a blue accent.',
    tags: ['dark', 'solarized', 'low-glare'],
    syn: { keyword: '#859900', string: '#2aa198', number: '#d33682', function: '#268bd2' },
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    scheme: 'light',
    pairWith: 'solarized-dark',
    description: 'Solarized on base3: warm cream, precise colours and a blue accent.',
    tags: ['light', 'solarized', 'low-glare'],
    syn: { keyword: '#859900', string: '#2aa198', number: '#d33682', function: '#268bd2' },
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    scheme: 'dark',
    pairWith: 'high-contrast-light',
    description: 'Pure black, white text and bright status colours, for low vision and dim rooms.',
    tags: ['dark', 'accessible', 'high-contrast'],
    strong: true,
  },
  {
    id: 'high-contrast-light',
    name: 'High Contrast Light',
    scheme: 'light',
    pairWith: 'high-contrast',
    description: 'Pure white, black text and deep status colours, for low vision, glare and bright rooms.',
    tags: ['light', 'accessible', 'high-contrast'],
    strong: true,
  },
  {
    id: 'braun-dark',
    name: 'Wild Braun Dark',
    scheme: 'dark',
    pairWith: 'braun-light',
    description: 'Black anodised hardware console: keycap controls, tri-LED indicators and a digital clock.',
    tags: ['dark', 'hardware', 'retro', 'braun'],
    accents: ['#ff5c26', '#eab308', '#3ac475', '#6ea8d6'],
    materials: {
      enclosure: 'beveled',
      controls: 'keycap',
      iconButtons: 'circle',
      wells: 'recessed',
      tabs: 'rocker',
      borders: 'crisp',
      indicator: 'tri-led',
      motion: 'tactile',
      radius: { sm: 2, md: 3, lg: 4 },
      depth: 0.85,
    },
    textures: [{ zone: 'rail-top', pattern: 'speaker-grille', pitch: 6, opacity: 0.22, height: 12 }],
    typography: {
      labelStyle: 'mono-stencil',
      labelTracking: 0.12,
      brandStyle: 'uppercase',
      clockStyle: 'digital-readout',
    },
    chrome: { brandMark: 'bar-bottom', sidebarPosition: 'left', toolCards: 'tile', showToolDescriptions: true },
  },
  {
    id: 'braun-light',
    name: 'Wild Braun Light',
    scheme: 'light',
    pairWith: 'braun-dark',
    description: 'Warm ABS putty console in the SK 4 / ET 66 spirit: keycaps, tri-LEDs and a digital clock.',
    tags: ['light', 'hardware', 'retro', 'braun'],
    accents: ['#c6370b', '#d99b06', '#1f8a4c', '#1e5b88'],
  },
  {
    id: 'crt-phosphor',
    name: 'CRT Phosphor',
    scheme: 'dark',
    description: 'Green and amber phosphor terminal with wireframe bezels, scanlines and a glowing clock.',
    tags: ['dark', 'terminal', 'crt', 'retro'],
    accents: ['#3ae68c', '#f5b82e', '#58d1f5', '#ff6b6b'],
    materials: {
      enclosure: 'wireframe',
      controls: 'outlined',
      iconButtons: 'square',
      wells: 'terminal',
      tabs: 'underline',
      borders: 'hairline',
      indicator: 'bar',
      motion: 'snappy',
      radius: { sm: 1, md: 2, lg: 2 },
      depth: 0.3,
    },
    textures: [{ zone: 'canvas', pattern: 'scanlines', pitch: 4, opacity: 0.08 }],
    typography: { labelStyle: 'mono-stencil', labelTracking: 0.11, brandStyle: 'mono', clockStyle: 'digital-readout' },
    chrome: { brandMark: 'outline', sidebarPosition: 'left', toolCards: 'tile', showToolDescriptions: true },
    effects: { bloom: { radius: 8, strength: 0.55, targets: ['clock', 'stage.title'] } },
  },
  {
    id: 'swiss-editorial',
    name: 'Swiss Broadsheet',
    scheme: 'light',
    description: 'Archival newsprint grid: bold rules, a vermilion accent and offset press depth.',
    tags: ['light', 'editorial', 'swiss', 'print'],
    accents: ['#cc2929', '#b36b00', '#176e43', '#1c4d8c'],
    materials: {
      enclosure: 'hard-offset',
      controls: 'hard-press',
      iconButtons: 'square',
      wells: 'flat',
      tabs: 'rocker',
      borders: 'bold',
      indicator: 'notch',
      motion: 'snappy',
      radius: { sm: 0, md: 1, lg: 2 },
      depth: 0.75,
    },
    textures: [{ zone: 'slot-head', pattern: 'dot-paper', pitch: 7, opacity: 0.16 }],
    typography: { labelStyle: 'uppercase', labelTracking: 0.1, brandStyle: 'uppercase', clockStyle: 'inline' },
    chrome: { brandMark: 'solid', sidebarPosition: 'left', toolCards: 'tile', showToolDescriptions: true },
  },
];
const byId = Object.fromEntries(THEMES.map(t => [t.id, t]));
for (const k of ['materials', 'textures', 'typography', 'chrome']) byId['braun-light'][k] = byId['braun-dark'][k];

/* ---------- tokens ---------- */
const STATUS_WEAK = { '--ok': '--ok-weak', '--warn': '--warn-weak', '--err': '--err-weak' };

/** Bring a theme's tokens up to the DevHub Dark/Light bar. Returns [tokens, list of changes]. */
export function polish(t) {
  const tok = { ...BASE[t.id] };
  const changes = [];
  const dark = t.scheme === 'dark';
  const ink = tok['--text'];
  const surfaces = [tok['--bg'], tok['--panel'], tok['--panel2']];
  const set = (k, v, why) => {
    if (tok[k] !== v) changes.push(`${k} ${tok[k]} -> ${v} (${why})`);
    tok[k] = v;
  };
  // The references are kept exactly as tuned by hand.
  if (t.reference) return [tok, changes];
  for (const k of ['--muted', '--faint']) set(k, ensure(tok[k], surfaces, 4.5, ink), '4.5:1');
  set('--rail-muted', ensure(tok['--rail-muted'], [tok['--rail-bg']], 4.5, tok['--rail-text']), '4.5:1 on rail');
  set('--border2', ensure(tok['--border2'], [tok['--bg'], tok['--panel']], 3, ink), '3:1 control edge');
  for (const [k, weak] of Object.entries(STATUS_WEAK)) {
    const v = ensure(tok[k], [tok['--panel'], tok['--bg']], 4.5, ink);
    if (v !== tok[k]) {
      for (const p of ['--p1', '--p2', '--p3', '--p4']) if (tok[p] === tok[k]) tok[p] = v;
      set(k, v, '4.5:1');
      const a = (/,\s*([\d.]+)\)$/.exec(tok[weak]) || [])[1] || (dark ? '.15' : '.11');
      tok[weak] = rgba(v, a);
    }
  }
  if (contrast(tok['--on-accent'], tok['--accent']) < 4.5) {
    set('--on-accent', ensure(tok['--on-accent'], [tok['--accent']], 4.5, dark ? '#000000' : '#ffffff'), '4.5:1');
  }
  for (const k of ['--j-k', '--j-s', '--j-n', '--j-l'])
    set(k, ensure(tok[k], [tok['--panel'], tok['--bg2']], 4.5, ink), '4.5:1 code');
  set('--p4', ensure(tok['--p4'], [tok['--panel']], 3, ink), '3:1 marker');
  if (tok['--track-tick'] && contrast(tok['--track-tick'], tok['--bg']) < 1.8)
    set('--track-tick', ensure(tok['--track-tick'], [tok['--bg']], 1.8, ink), 'visible tick');

  // v3 tokens. Dark and Light already look right with the fallbacks, so only palettes with their own
  // syntax guide set them.
  if (t.syn) {
    const code = [tok['--panel'], tok['--bg2']];
    tok['--syn-keyword'] = ensure(t.syn.keyword, code, 4.5, ink);
    tok['--syn-string'] = ensure(t.syn.string, code, 4.5, ink);
    tok['--syn-number'] = ensure(t.syn.number, code, 4.5, ink);
    tok['--syn-function'] = ensure(t.syn.function, code, 4.5, ink);
    tok['--syn-comment'] = tok['--faint'];
    tok['--selection-bg'] = rgba(tok['--accent'], dark ? 0.3 : 0.22);
    tok['--scrollbar-thumb'] = mix(tok['--border2'], tok['--panel'], 70);
  }
  if (t.strong) {
    tok['--selection-bg'] = tok['--accent'];
    tok['--selection-text'] = tok['--on-accent'];
  }
  if (t.accents) t.accents.forEach((a, i) => (tok[`--accent-${i + 1}`] = a));
  return [tok, changes];
}

/* ---------- components ----------
   Built-ins lean on the app's own styles (that is what makes Dark and Light look finished); components
   only add what a theme's identity needs and the parts the materials system doesn't reach. */
function componentsFor(t) {
  const k = {};
  if (t.strong) {
    // High Contrast: every surface and control gets a visible edge, selection is a solid block.
    k['nav.item:on'] = { background: '{accent}', color: '{on-accent}', weight: 700 };
    k['menu.item:on'] = { background: '{accent}', color: '{on-accent}', weight: 700 };
    k['menu'] = { border: '2px solid {border2}' };
    k['modal'] = { border: '2px solid {border2}' };
    k['input:focus'] = { border: '2px solid {accent}', shadow: '0 0 0 2px {accent}' };
    k['smart-input:focus'] = { border: '2px solid {accent}', shadow: '0 0 0 2px {accent}' };
    k['select:on'] = { border: '2px solid {accent}', shadow: '0 0 0 2px {accent}' };
    k['segment:on'] = { background: '{accent}', color: '{on-accent}', weight: 700 };
    k['tab:on'] = { weight: 700, shadow: 'inset 0 -3px 0 {accent}' };
    k['card:hover'] = { border: '1px solid {accent}' };
    k['ticket:hover'] = { border: '1px solid {accent}' };
    k['table.head'] = { color: '{text}', weight: 700 };
  }
  if (t.id === 'crt-phosphor') {
    k['menu.item:on'] = { background: '{accent}', color: '{on-accent}', weight: 700 };
    k['table.head'] = { color: '{accent}' };
    k.kbd = { color: '{accent}' };
  }
  if (t.id === 'swiss-editorial') {
    k['menu.item:on'] = { background: '{text}', color: '{bg}', weight: 700 };
    k['table.head'] = { color: '{text}', weight: 700, case: 'upper', tracking: 0.08 };
  }
  if (t.id.startsWith('braun-')) {
    k['menu.item:on'] = { color: '{accent}', weight: 700 };
    k['table.head'] = { font: 'mono', case: 'upper', tracking: 0.1 };
  }
  return k;
}

/* ---------- assemble ---------- */
function packFor(t, tok) {
  const palette = {
    bg: tok['--bg'],
    panel: tok['--panel'],
    border2: tok['--border2'],
    text: tok['--text'],
    accent: tok['--accent'],
    'on-accent': tok['--on-accent'],
  };
  const scheme = { palette };
  // Seeds derive extra tokens (buttons, inputs, bevels); only the material themes were designed with them.
  if (t.materials || t.id === 'braun-light')
    scheme.seed = {
      canvas: tok['--bg'],
      rail: tok['--rail-bg'],
      panel: tok['--panel'],
      ink: tok['--text'],
      accent: tok['--accent'],
      accent2: tok['--accent2'],
      ...(t.accents ? { accents: t.accents } : {}),
    };
  scheme.tokens = tok;
  const components = componentsFor(t);
  if (Object.keys(components).length) scheme.components = components;
  const pack = {
    schemaVersion: 3,
    id: t.id,
    name: t.name,
    colorScheme: t.scheme,
    ...(t.pairWith ? { pairWith: t.pairWith } : {}),
    meta: { author: 'DevHub', version: '3.0.0', description: t.description, tags: ['built-in', ...t.tags].slice(0, 8) },
  };
  for (const k of ['materials', 'textures', 'typography', 'chrome', 'effects']) if (t[k]) pack[k] = t[k];
  pack.schemes = { [t.scheme]: scheme };
  return pack;
}

export function buildAll() {
  return THEMES.map(t => {
    const [tok, changes] = polish(t);
    return { theme: t, pack: packFor(t, tok), changes };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const verbose = process.argv.includes('--verbose');
  let stale = 0;
  const config = (await prettier.resolveConfig(path.join(OUT, 'dark.json'))) || {};
  for (const { theme, pack, changes } of buildAll()) {
    const r = validatePack(JSON.stringify(pack), { lenient: true });
    if (!r.ok) throw new Error(`${theme.id}: ${r.error}`);
    if (r.warnings?.length) throw new Error(`${theme.id} has warnings:\n  ${r.warnings.join('\n  ')}`);
    if (verbose && changes.length) console.log(`${theme.id}:\n  ${changes.join('\n  ')}`);
    const file = path.join(OUT, `${theme.id}.json`);
    const text = await prettier.format(JSON.stringify(pack), { ...config, parser: 'json' });
    if (CHECK) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
        stale++;
        console.error(`stale: ${path.relative(ROOT, file)}`);
      }
    } else {
      fs.writeFileSync(file, text);
      console.log(`${path.relative(ROOT, file)}  ${(text.length / 1024).toFixed(1)} KB`);
    }
  }
  if (CHECK && stale) {
    console.error('Run `node scripts/themes/build.mjs` to regenerate the built-in themes.');
    process.exitCode = 1;
  }
}
