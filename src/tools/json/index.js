/* =============================================================================
   JSON
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { parseLossless, sortLossless, stringifyLossless, inexactNumbers } from './lossless.js';

const { $, esc, icon } = DevHub;
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sortKeys(v[k]), o), {}) : v;
// Small strict JSON scanner: finds the first syntax error and where it is, with a readable message.
function findError(s) {
  let i = 0;
  const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
  const fail = m => { throw { pos: Math.min(i, s.length), msg: i >= s.length ? 'Unexpected end of input (a closing }, ] or " is missing)' : m }; };
  const str = () => {
    i++;
    while (i < s.length) { const c = s[i]; if (c === '"') { i++; return; } if (c === '\\') { i += 2; continue; } if (c < ' ') fail('Raw line break or control character inside a string'); i++; }
    fail('Unterminated string');
  };
  const val = () => {
    ws(); const c = s[i];
    if (c === '{') {
      i++; ws(); if (s[i] === '}') { i++; return; }
      for (;;) {
        ws(); if (s[i] !== '"') fail(s[i] === "'" ? 'Keys need double quotes, not single quotes' : 'Expected a "quoted" key');
        str(); ws(); if (s[i] !== ':') fail('Expected ":" after the key'); i++; val(); ws();
        if (s[i] === ',') { i++; ws(); if (s[i] === '}') fail('Trailing comma before "}"'); continue; }
        if (s[i] === '}') { i++; return; }
        fail('Expected "," or "}" (missing comma?)');
      }
    }
    if (c === '[') {
      i++; ws(); if (s[i] === ']') { i++; return; }
      for (;;) {
        val(); ws();
        if (s[i] === ',') { i++; ws(); if (s[i] === ']') fail('Trailing comma before "]"'); continue; }
        if (s[i] === ']') { i++; return; }
        fail('Expected "," or "]" (missing comma?)');
      }
    }
    if (c === '"') return str();
    if (c === "'") fail('Strings need double quotes, not single quotes');
    const start = i, unquoted = () => { i = start; fail('Unquoted value: text must be wrapped in "double quotes"'); };
    NUM.lastIndex = i; const m = NUM.exec(s);
    if (m && m[0] !== '-') { i += m[0].length; if (/[A-Za-z_$]/.test(s[i] || '')) unquoted(); return; }
    for (const w of ['true', 'false', 'null']) if (s.startsWith(w, i) && !/[A-Za-z0-9_$]/.test(s[i + w.length] || '')) { i += w.length; return; }
    if (/[A-Za-z_$]/.test(c)) unquoted();
    fail(i >= s.length ? 'Unexpected end of input (unclosed { or [ ?)' : `Unexpected ${JSON.stringify(c)}`);
  };
  try { val(); ws(); if (i < s.length) fail('Unexpected content after the end of the JSON'); }
  catch (e) { if (e && e.pos != null) return e; throw e; }
  return null;
}
function locate(e, text) {
  const f = findError(text);
  const pos = f ? f.pos : null, msg = f ? f.msg : e.message;
  if (pos == null) return { msg };
  const before = text.slice(0, pos);
  return { msg, pos, line: before.split('\n').length, col: pos - before.lastIndexOf('\n') };
}
DevHub.register({
  id: 'json', order: 30, name: 'JSON', group: 'Transform', icon: 'braces', desc: 'Format, minify, validate and sort JSON',
  keywords: 'json format pretty print beautify minify validate lint sort',
  render(el, ctx) {
    let indent = DevHub.store.get('json-indent', 2);
    el.innerHTML = `<div class="row" style="margin-bottom:12px">
        <button class="btn primary" data-act="format">Format</button><button class="btn" data-act="minify">Minify</button><button class="btn" data-act="sort">Sort keys</button>
        <div class="seg" id="j-ind"><button data-v="2">2 spaces</button><button data-v="4">4 spaces</button><button data-v="tab">Tab</button></div>
        <div class="spacer"></div><button class="btn" data-copy="#j-ed">${icon('copy')} Copy</button><button class="btn ghost" data-act="clear">Clear</button></div>
      <textarea class="input mono json-ed" id="j-ed" spellcheck="false" placeholder='Paste JSON here, e.g. {"hello": "world"}'></textarea>
      <div class="statusbar" id="j-st"></div>`;
    const ed = $('#j-ed', el);
    const ind = () => indent === 'tab' ? '\t' : +indent;
    function status() {
      [...$('#j-ind', el).children].forEach(b => b.classList.toggle('on', b.dataset.v == indent));
      const t = ed.value;
      if (!t.trim()) { $('#j-st', el).innerHTML = '<span class="faint">Paste or type JSON. Ctrl+Enter formats it.</span>'; return null; }
      try {
        const v = JSON.parse(t);
        const big = inexactNumbers(t);
        const kind = Array.isArray(v) ? `array · ${v.length} items` : v && typeof v === 'object' ? `object · ${Object.keys(v).length} keys` : typeof v;
        $('#j-st', el).innerHTML = `<span class="chip ok">${icon('check', 12)} Valid JSON</span><span class="muted">${kind}</span><span class="faint">${(new Blob([t]).size / 1024).toFixed(1)} KB · ${t.split('\n').length} lines</span>`
          + (big.length ? `<span style="color:var(--warn)" title="${esc(big.join(', '))}">${icon('alert', 12)} ${big.length >= 20 ? '20+' : big.length} number${big.length === 1 ? '' : 's'} too large for JavaScript, e.g. ${esc(big[0].slice(0, 24))}. Kept exactly as written here; JSON.parse would change ${big.length === 1 ? 'it' : 'them'}.</span>` : '');
        return { v };
      } catch (e) {
        const L = locate(e, t);
        $('#j-st', el).innerHTML = `<span class="chip err">Invalid</span><span style="color:var(--err)">${esc(L.msg)}</span>${L.line ? `<button class="btn sm" id="j-goto">Go to line ${L.line}, col ${L.col}</button>` : ''}`;
        const g = $('#j-goto', el); if (g && L.pos != null) g.onclick = () => { ed.focus(); ed.setSelectionRange(L.pos, L.pos + 1); const lh = parseFloat(getComputedStyle(ed).lineHeight) || 20; ed.scrollTop = Math.max(0, (L.line - 4) * lh); };
        return null;
      }
    }
    function act(a) {
      if (a === 'clear') { ed.value = ''; status(); ed.focus(); return; }
      const r = status(); if (!r) return;
      // Reformat from the text itself so big numbers, 1e999 and duplicate keys survive unchanged.
      let out;
      try { const n = parseLossless(ed.value); out = stringifyLossless(a === 'sort' ? sortLossless(n) : n, a === 'minify' ? 0 : ind()); }
      catch (e) { out = a === 'minify' ? JSON.stringify(r.v) : JSON.stringify(a === 'sort' ? sortKeys(r.v) : r.v, null, ind()); } // e.g. nesting too deep to recurse
      ed.value = out;
      status();
    }
    el.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });
    $('#j-ind', el).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; indent = b.dataset.v === 'tab' ? 'tab' : +b.dataset.v; DevHub.store.set('json-indent', indent); act('format'); });
    ed.addEventListener('input', DevHub.debounce(status, 150));
    ed.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); act('format'); }
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const s = ed.selectionStart; ed.setRangeText(indent === 'tab' ? '\t' : ' '.repeat(+indent), s, ed.selectionEnd, 'end'); }
    });
    ed.addEventListener('paste', () => setTimeout(() => { if (status()) act('format'); }, 0));
    if (ctx.input != null) { ed.value = ctx.input; if (status()) act('format'); }
    status(); ed.focus();
  }
});
