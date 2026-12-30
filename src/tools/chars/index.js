/* =============================================================================
   TEXT INSPECTOR: shows what you can't see. Zero-width characters, non-breaking
   spaces, smart quotes, CRLF vs LF, tabs vs spaces, BOMs, look-alike letters,
   bidi overrides and mojibake. One click cleans them.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './chars.css';

const { $, esc, icon, utf8enc, toHex } = DevHub;
let last = '';

const NAMES = {
  0x00: 'NULL',
  0x09: 'TAB',
  0x0a: 'LINE FEED (LF)',
  0x0d: 'CARRIAGE RETURN (CR)',
  0x0b: 'VERTICAL TAB',
  0x0c: 'FORM FEED',
  0x1b: 'ESCAPE',
  0x7f: 'DELETE',
  0xa0: 'NO-BREAK SPACE',
  0xad: 'SOFT HYPHEN',
  0x200b: 'ZERO WIDTH SPACE',
  0x200c: 'ZERO WIDTH NON-JOINER',
  0x200d: 'ZERO WIDTH JOINER',
  0x200e: 'LEFT-TO-RIGHT MARK',
  0x200f: 'RIGHT-TO-LEFT MARK',
  0x2028: 'LINE SEPARATOR',
  0x2029: 'PARAGRAPH SEPARATOR',
  0x202a: 'LTR EMBEDDING',
  0x202b: 'RTL EMBEDDING',
  0x202c: 'POP DIRECTIONAL FORMATTING',
  0x202d: 'LTR OVERRIDE',
  0x202e: 'RTL OVERRIDE',
  0x2060: 'WORD JOINER',
  0x2066: 'LTR ISOLATE',
  0x2067: 'RTL ISOLATE',
  0x2068: 'FIRST STRONG ISOLATE',
  0x2069: 'POP DIRECTIONAL ISOLATE',
  0xfeff: 'BYTE ORDER MARK / ZWNBSP',
  0xfffd: 'REPLACEMENT CHARACTER',
  0x2018: 'LEFT SINGLE QUOTE',
  0x2019: 'RIGHT SINGLE QUOTE',
  0x201c: 'LEFT DOUBLE QUOTE',
  0x201d: 'RIGHT DOUBLE QUOTE',
  0x2013: 'EN DASH',
  0x2014: 'EM DASH',
  0x2026: 'ELLIPSIS',
  0x2212: 'MINUS SIGN',
  0x2002: 'EN SPACE',
  0x2003: 'EM SPACE',
  0x2009: 'THIN SPACE',
  0x202f: 'NARROW NO-BREAK SPACE',
  0x3000: 'IDEOGRAPHIC SPACE',
  0x00b4: 'ACUTE ACCENT',
  0x02bc: 'MODIFIER APOSTROPHE',
  0x0430: 'CYRILLIC a',
  0x0435: 'CYRILLIC e',
  0x043e: 'CYRILLIC o',
  0x0440: 'CYRILLIC p',
  0x0441: 'CYRILLIC c',
  0x0445: 'CYRILLIC x',
  0x0443: 'CYRILLIC y',
  0x0410: 'CYRILLIC A',
  0x0415: 'CYRILLIC E',
  0x041e: 'CYRILLIC O',
  0x0420: 'CYRILLIC P',
  0x0421: 'CYRILLIC C',
  0x03bf: 'GREEK omicron',
  0x0391: 'GREEK Alpha',
  0x039f: 'GREEK Omicron',
};
const ZW = /[​-‍⁠﻿­]/;
const BIDI = /[‎‏‪-‮⁦-⁩]/;
const SPACES = /[  -   　]/;
const SMART = /[‘’“”–—…−´ʼ]/;
const CONFUSABLE = /[аеорсхуАЕОРСοΑΟΒΕΗΙΚΜΝΡΤΧіј]/;
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const MOJIBAKE = /Ã[\u0080-¿]|Â[ -¿]|â€[™œ\u009D˜”“¦¢]|ï»¿|Ã©|Ã¨|Ã¼|Ã¶|Ã¤/;

function kind(c, cp) {
  if (c === '\t') return 'tab';
  if (c === '\r') return 'cr';
  if (c === '\n') return 'lf';
  if (CTRL.test(c)) return 'ctrl';
  if (ZW.test(c)) return 'zw';
  if (BIDI.test(c)) return 'bidi';
  if (SPACES.test(c)) return 'nbsp';
  if (SMART.test(c)) return 'smart';
  if (CONFUSABLE.test(c)) return 'conf';
  if (cp === 0xfffd) return 'bad';
  if (cp > 0x7e) return 'uni';
  return '';
}
const LABEL = {
  tab: 'Tabs',
  cr: 'Carriage returns (CR)',
  ctrl: 'Control characters',
  zw: 'Zero-width / invisible',
  bidi: 'Bidirectional controls',
  nbsp: 'Unusual spaces',
  smart: 'Smart quotes / dashes',
  conf: 'Look-alike letters (Cyrillic/Greek)',
  bad: 'Replacement characters (�)',
  uni: 'Other non-ASCII',
};
const WHY = {
  zw: 'Invisible characters break string comparisons, identifiers, URLs and passwords. Often pasted from Slack, Teams, Word or web pages.',
  bidi: 'Can make code display differently from how it runs ("Trojan Source"). Never expected in source code.',
  nbsp: 'Look like spaces but are not: YAML/Python indentation errors, failed splits, "command not found".',
  smart: 'Curly quotes and dashes from Word/Outlook/macOS break JSON, shell commands and code.',
  conf: "Letters from other alphabets that look Latin: a variable or domain that looks right but isn't.",
  ctrl: 'Control characters are usually corruption or a copy from a terminal.',
  cr: 'Windows (CRLF) line endings break shell scripts on Linux ("\\r: command not found") and cause noisy diffs.',
  bad: '� means bytes were decoded with the wrong encoding somewhere earlier and the original data is lost.',
};

function analyse(s) {
  const chars = Array.from(s),
    counts = {},
    uniq = new Map();
  for (const c of chars) {
    const cp = c.codePointAt(0),
      k = kind(c, cp);
    if (k) counts[k] = (counts[k] || 0) + 1;
    if (k && k !== 'lf') {
      const u = uniq.get(c) || { c, cp, k, n: 0 };
      u.n++;
      uniq.set(c, u);
    }
  }
  const crlf = (s.match(/\r\n/g) || []).length,
    lf = (s.match(/\n/g) || []).length - crlf,
    lone = (s.match(/\r(?!\n)/g) || []).length;
  const indTab = (s.match(/^\t/gm) || []).length,
    indSp = (s.match(/^ {2,}/gm) || []).length;
  let graphemes = chars.length;
  try {
    graphemes = [...new Intl.Segmenter().segment(s)].length;
  } catch (e) {}
  const trailing = (s.match(/[ \t]+$/gm) || []).length;
  return {
    chars,
    counts,
    uniq: [...uniq.values()].sort((a, b) => b.n - a.n),
    crlf,
    lf,
    lone,
    indTab,
    indSp,
    graphemes,
    trailing,
    bytes: utf8enc.encode(s).length,
    units: s.length,
    lines: s ? s.split(/\r\n|\r|\n/).length : 0,
    bom: s.charCodeAt(0) === 0xfeff,
    moji: MOJIBAKE.test(s),
  };
}
function fixMojibake(s) {
  // text that was UTF-8, decoded as Windows-1252/Latin-1
  try {
    const cp1252 = {
      0x20ac: 0x80,
      0x201a: 0x82,
      0x0192: 0x83,
      0x201e: 0x84,
      0x2026: 0x85,
      0x2020: 0x86,
      0x2021: 0x87,
      0x02c6: 0x88,
      0x2030: 0x89,
      0x0160: 0x8a,
      0x2039: 0x8b,
      0x0152: 0x8c,
      0x017d: 0x8e,
      0x2018: 0x91,
      0x2019: 0x92,
      0x201c: 0x93,
      0x201d: 0x94,
      0x2022: 0x95,
      0x2013: 0x96,
      0x2014: 0x97,
      0x02dc: 0x98,
      0x2122: 0x99,
      0x0161: 0x9a,
      0x203a: 0x9b,
      0x0153: 0x9c,
      0x017e: 0x9e,
      0x0178: 0x9f,
    };
    const bytes = Uint8Array.from(Array.from(s), c => {
      const cp = c.codePointAt(0);
      if (cp < 256) return cp;
      if (cp1252[cp] != null) return cp1252[cp];
      throw new Error('not mojibake');
    });
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return null;
  }
}
// The zero-width joiner and non-joiner are part of the text in emoji and in scripts such as Persian or Hindi.
const EMOJI_JOIN = /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})/u;
const SCRIPT_JOIN =
  /(?<=(?![\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}])[\p{L}\p{M}])[\u200C\u200D](?=(?![\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}])[\p{L}\p{M}])/u;
const KEPT_JOIN = new RegExp(`${EMOJI_JOIN.source}|${SCRIPT_JOIN.source}`, 'yu');
const isKeptJoin = (s, i) => {
  KEPT_JOIN.lastIndex = i;
  return KEPT_JOIN.test(s);
};
export function clean(s, o) {
  if (o.bom) s = s.replace(/^﻿/, '');
  if (o.zw) s = s.replace(/[​-‍⁠﻿­]/g, (c, at, all) => (isKeptJoin(all, at) ? c : ''));
  if (o.bidi) s = s.replace(/[‎‏‪-‮⁦-⁩]/g, '');
  if (o.nbsp) s = s.replace(/[  -   　]/g, ' ');
  if (o.smart)
    s = s
      .replace(/[‘’´ʼ]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—−]/g, '-')
      .replace(/…/g, '...');
  if (o.ctrl) s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (o.eol) s = s.replace(/\r\n?/g, '\n');
  if (o.trail) s = s.replace(/[ \t]+$/gm, '');
  return s;
}
// A <textarea> turns \r\n and \r into \n in .value, so line endings could never be seen. The original text
// (from ctx.input, a paste or the Example) is kept in `last`, and edits are merged into it: the part that
// changed comes from the textarea (or from the clipboard, if it is what was just pasted), the rest stays raw.
const norm = s => s.replace(/\r\n?/g, '\n');
const rawIdx = (r, n) => {
  let i = 0;
  for (let j = 0; j < n && i < r.length; j++) i += r[i] === '\r' && r[i + 1] === '\n' ? 2 : 1;
  return i;
};
function merge(raw, v, pasted) {
  const nv = norm(raw);
  if (nv === v) return raw;
  let p = 0;
  while (p < nv.length && p < v.length && nv[p] === v[p]) p++;
  let q = 0;
  while (q < nv.length - p && q < v.length - p && nv[nv.length - 1 - q] === v[v.length - 1 - q]) q++;
  const mid = v.slice(p, v.length - q);
  return (
    raw.slice(0, rawIdx(raw, p)) +
    (pasted != null && norm(pasted) === mid ? pasted : mid) +
    raw.slice(rawIdx(raw, nv.length - q))
  );
}
const SYM = { tab: '→', cr: '␍', lf: '↵', zw: '∅', bidi: '⇄', nbsp: '⍽', ctrl: '¿' };

DevHub.register({
  id: 'chars',
  order: 22,
  name: 'Text inspector',
  group: 'Debug',
  icon: 'eye',
  kit: 'debug',
  desc: 'Reveal invisible characters, smart quotes, CRLF, BOMs, look-alikes and mojibake',
  keywords:
    'invisible zero width nbsp unicode bom crlf line endings tabs spaces smart quotes homoglyph mojibake encoding utf8 bytes length count characters',
  detect: [
    {
      id: 'chars-hidden',
      priority: 60,
      test: ({ raw }) =>
        /[\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\uFEFF\u00A0\u00AD]|[\u2018\u2019\u201C\u201D]/.test(
          raw,
        ) && { what: 'text with hidden characters', label: 'Reveal hidden characters' },
    },
    {
      id: 'chars-fallback',
      priority: 70,
      test: () => ({ what: 'text', label: 'Inspect characters and encoding' }),
    },
  ],
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    el.innerHTML = `<div class="split">
      <div><div class="field-row"><label>Text</label><button class="btn sm ghost" id="ch-sample">Example</button></div><textarea class="input mono" id="ch-in" spellcheck="false" style="min-height:220px" placeholder="Paste text that behaves strangely: a config value, a password that won't match, a command copied from a chat or a document…"></textarea>
        <div class="lbl" style="margin-top:14px">How it really looks</div><div class="ch-view" id="ch-view"></div></div>
      <div id="ch-side"></div></div>`;
    const inp = $('#ch-in', el),
      side = $('#ch-side', el),
      view = $('#ch-view', el);
    let pasted = null;
    const setText = t => {
      last = t;
      inp.value = t;
      render();
    };
    function render() {
      last = merge(last, inp.value, pasted);
      pasted = null;
      const s = last,
        a = analyse(s);
      // visual
      let h = '';
      for (const c of a.chars) {
        const cp = c.codePointAt(0),
          k = kind(c, cp);
        if (k === 'lf') h += `<span class="ch-m lf">↵</span>\n`;
        else if (k === 'tab') h += `<span class="ch-m tab">→\t</span>`;
        else if (k && SYM[k])
          h += `<span class="ch-m ${k}" title="U+${cp.toString(16).toUpperCase().padStart(4, '0')} ${esc(NAMES[cp] || '')}">${SYM[k]}</span>`;
        else if (k === 'smart' || k === 'conf' || k === 'bad')
          h += `<span class="ch-m ${k}" title="U+${cp.toString(16).toUpperCase().padStart(4, '0')} ${esc(NAMES[cp] || '')}">${esc(c)}</span>`;
        else if (c === ' ') h += '<span class="ch-sp"> </span>';
        else h += esc(c);
      }
      view.innerHTML = h || '<span class="faint">Nothing yet.</span>';
      const issues = ['zw', 'bidi', 'nbsp', 'smart', 'conf', 'ctrl', 'bad'].filter(k => a.counts[k]);
      const eols = [
        [a.crlf, 'CRLF'],
        [a.lf, 'LF'],
        [a.lone, 'CR'],
      ].filter(x => x[0]);
      if (eols.length > 1) issues.push('mixed');
      else if (a.crlf || a.lone) issues.push('cr');
      const moji = a.moji ? fixMojibake(s) : null;
      side.innerHTML = `<div class="panel"><div class="panel-head"><h3>Counts</h3></div><div class="cards">
          ${[
            ['Characters', a.graphemes],
            ['Code points', a.chars.length],
            ['UTF-16 units', a.units],
            ['UTF-8 bytes', a.bytes],
            ['Lines', a.lines],
            ['Words', (s.match(/\S+/g) || []).length],
          ]
            .map(([k, v]) => `<div class="mini"><div class="lbl">${k}</div><div class="v">${v}</div></div>`)
            .join('')}</div>
        <div class="row" style="margin-top:12px;gap:6px">
          <span class="chip ${eols.length > 1 ? 'warn' : ''}">Line endings: ${eols.length > 1 ? `mixed (${eols.map(([n, k]) => n + ' ' + k).join(', ')})` : a.crlf ? 'CRLF (Windows)' : a.lone ? 'CR (old Mac)' : a.lf ? 'LF (Unix)' : 'none'}</span>
          <span class="chip ${a.indTab && a.indSp ? 'warn' : ''}">Indent: ${a.indTab && a.indSp ? `mixed (${a.indTab} tab, ${a.indSp} space)` : a.indTab ? 'tabs' : a.indSp ? 'spaces' : '—'}</span>
          ${a.bom ? '<span class="chip warn">Starts with a BOM</span>' : ''}${a.trailing ? `<span class="chip">${a.trailing} lines with trailing spaces</span>` : ''}
          ${a.chars.length && !a.uniq.some(u => u.k !== 'tab' && u.k !== 'cr') ? '<span class="chip ok">Plain ASCII</span>' : ''}</div></div>
        ${moji ? `<div class="panel" style="border-color:var(--warn)"><div class="panel-head">${icon('alert', 16)}<h3>Looks like mojibake</h3></div><p class="muted" style="margin:0 0 10px">This text was UTF-8 but got read as Windows-1252/Latin-1 (so "é" shows as "Ã©"). Decoded properly it reads:</p><div class="out" id="ch-moji">${esc(moji.slice(0, 600))}</div><div class="row" style="margin-top:8px"><button class="btn sm primary" id="ch-fixmoji">Use the fixed text</button></div></div>` : ''}
        ${
          issues.length
            ? `<div class="panel"><div class="panel-head"><h3>Found</h3></div>${issues.map(k => (k === 'mixed' ? `<div class="ch-issue"><span class="chip warn">mixed</span><div><b>Mixed line endings</b><div class="muted">${esc(WHY.cr)}</div></div></div>` : `<div class="ch-issue"><span class="chip ${['bidi', 'zw', 'bad', 'ctrl', 'conf'].includes(k) ? 'err' : 'warn'}">${a.counts[k]}×</span><div><b>${LABEL[k]}</b><div class="muted">${esc(WHY[k] || '')}</div></div></div>`)).join('')}
          <div class="lbl" style="margin-top:14px">Clean up</div>
          <div class="ch-opts">${[
            ['zw', 'Remove zero-width & BOM', true],
            ['bidi', 'Remove bidi controls', true],
            ['nbsp', 'Unusual spaces → space', true],
            ['smart', 'Smart quotes/dashes → ASCII', true],
            ['ctrl', 'Remove control chars', true],
            ['eol', 'Line endings → LF', !!(a.crlf || a.lone)],
            ['trail', 'Trim trailing spaces', false],
          ]
            .map(
              ([k, l, on]) =>
                `<label class="check"><input type="checkbox" data-o="${k}" ${on ? 'checked' : ''}> ${l}</label>`,
            )
            .join('')}</div>
          <div class="row" style="margin-top:10px"><button class="btn primary" id="ch-clean">${icon('wand', 14)} Clean text</button><button class="btn" id="ch-copyclean">${icon('copy', 14)} Copy cleaned</button></div></div>`
            : s
              ? `<div class="msg ok">${icon('check', 14)} No hidden or look-alike characters found.</div>`
              : ''
        }
        ${
          a.uniq.length
            ? `<div class="panel"><div class="panel-head"><h3>Special characters</h3></div><table class="tbl"><tr><th>Char</th><th>Code point</th><th>UTF-8</th><th>Name / kind</th><th>Count</th></tr>
          ${a.uniq
            .slice(0, 60)
            .map(
              u =>
                `<tr><td class="mono">${u.k === 'tab' || u.k === 'cr' || u.k === 'zw' || u.k === 'bidi' || u.k === 'ctrl' ? SYM[u.k] : esc(u.c)}</td><td class="mono">U+${u.cp.toString(16).toUpperCase().padStart(4, '0')}</td><td class="mono">${toHex(utf8enc.encode(u.c)).replace(/(..)/g, '$1 ').trim()}</td><td>${esc(NAMES[u.cp] || LABEL[u.k] || '')}</td><td>${u.n}</td></tr>`,
            )
            .join('')}</table></div>`
            : ''
        }`;
      const opts = () =>
        Object.fromEntries(
          [...side.querySelectorAll('[data-o]')].map(c => [c.dataset.o, c.checked]).concat([['bom', true]]),
        );
      const cl = $('#ch-clean', side);
      if (cl)
        cl.onclick = () => {
          setText(clean(last, opts()));
          DevHub.toast('Cleaned');
        };
      const cc = $('#ch-copyclean', side);
      if (cc) cc.onclick = () => DevHub.copy(clean(last, opts()), 'Cleaned text copied');
      const fm = $('#ch-fixmoji', side);
      if (fm) fm.onclick = () => setText(moji);
    }
    inp.addEventListener('input', DevHub.debounce(render, 100));
    inp.addEventListener('paste', e => {
      const t = e.clipboardData && e.clipboardData.getData('text/plain');
      if (t) pasted = t;
    });
    $('#ch-sample', el).onclick = () =>
      setText(
        'export API_URL=“https://api.example.com” \r\nconst pаssword = "hunter2​";\r\nif (isAdmin‮ ⁦// check later⁩ ⁦) {\nCafÃ© costs â‚¬5',
      );
    inp.value = last;
    render();
    inp.focus();
  },
});
