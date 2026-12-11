/* =============================================================================
   CONVERT: JSON ⇄ YAML ⇄ CSV/TSV ⇄ XML ⇄ .env ⇄ query string ⇄ JS objects,
   plus Markdown tables and SQL INSERTs. Validates input and points at errors.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { FORMATS, guess, formatXML } from '../../lib/formats.js';

const { $, esc, icon, store } = DevHub;
let last = '';

DevHub.register({
  id: 'convert',
  order: 31,
  name: 'Convert data',
  group: 'Transform',
  icon: 'layers',
  kit: 'transform',
  desc: 'JSON, YAML, CSV, XML, .env, query strings, JS objects, Markdown and SQL',
  keywords:
    'yaml json csv tsv xml env dotenv query string convert validate yml format markdown table sql insert json5 js object k8s',
  detect: {
    priority: 33,
    test({ raw, one, lines, json }) {
      if (/^[\[{]/.test(raw) && json) return { what: 'JSON', label: 'Convert to YAML / CSV / …' };
      if (/^\s*</.test(raw) && /<\/?[A-Za-z][\w:.-]*[\s>/]/.test(raw) && />\s*$/.test(raw))
        return { what: 'XML / HTML', label: 'Format or convert this XML' };
      if (
        !one &&
        !/^[\[{<]/.test(raw) &&
        /^[\w"'.-]+:\s/m.test(raw) &&
        lines.filter(l => /^\s*(- |[\w"'.-]+:(\s|$)|#)/.test(l) || !l.trim()).length / lines.length > 0.8 &&
        (/^(\s+\S|- |---)/m.test(raw) ||
          lines.filter(l => /^[\w"'.-]+:/.test(l)).every(l => !/^[A-Z][a-z]+:\s+\S+\s+\S/.test(l)))
      ) {
        return { what: 'YAML', label: 'Convert or validate this YAML' };
      }
      if (
        !one &&
        lines.filter(l => /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.test(l) || /^\s*(#|$)/.test(l)).length ===
          lines.length
      ) {
        return { what: 'a .env file', label: 'Convert this .env' };
      }
      if (
        !one &&
        /,/.test(lines[0]) &&
        lines.length > 1 &&
        lines.slice(0, 5).every(l => (l.match(/,/g) || []).length === (lines[0].match(/,/g) || []).length) &&
        ((lines[0].match(/,/g) || []).length > 1 ||
          !/, [a-z]/.test(raw) ||
          lines.some(l => l.split(',').some(c => /^\s*-?\d+(\.\d+)?\s*$/.test(c))))
      ) {
        return { what: 'CSV', label: 'Convert this CSV to JSON' };
      }
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    const o = Object.assign({ from: 'auto', to: 'yaml', indent: 2, table: 'my_table' }, store.get('conv-opts', {}));
    const opts = (sel, auto) =>
      (auto ? '<option value="auto">Auto-detect</option>' : '') +
      Object.entries(FORMATS)
        .filter(([, f]) => (auto ? f.parse : true))
        .map(([k, f]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${f.name}</option>`)
        .join('');
    el.innerHTML = `<div class="split">
      <div><div class="field-row"><label>From</label><div class="row" style="gap:6px"><select class="input sm" id="cv-from">${opts(o.from, true)}</select><button class="btn sm ghost" id="cv-open">${icon('upload', 13)}</button></div></div>
        <textarea class="input mono" id="cv-in" spellcheck="false" style="min-height:calc(100vh - 260px)" placeholder="Paste JSON, YAML, CSV, XML, a .env file, a query string or a JS object…"></textarea>
        <div class="statusbar" id="cv-st"></div></div>
      <div><div class="field-row"><label>To</label><div class="row" style="gap:6px"><select class="input sm" id="cv-to">${opts(o.to)}</select>
          <select class="input sm" id="cv-ind" title="Indent"><option value="2">2 spaces</option><option value="4">4 spaces</option><option value="tab">Tab</option></select>
          <input class="input sm" id="cv-table" placeholder="table name" style="width:110px" hidden>
          <button class="btn sm" data-copy="#cv-out">${icon('copy', 13)} Copy</button><button class="btn sm ghost" id="cv-use" title="Use output as input">${icon('swap', 13)}</button><button class="btn sm ghost" id="cv-dl" title="Download">${icon('download', 13)}</button></div></div>
        <textarea class="input mono" id="cv-out" readonly spellcheck="false" style="min-height:calc(100vh - 260px)"></textarea></div></div>`;
    const inp = $('#cv-in', el),
      out = $('#cv-out', el),
      st = $('#cv-st', el);
    $('#cv-ind', el).value = String(o.indent);
    $('#cv-table', el).value = o.table;
    const EXT = {
      json: 'json',
      yaml: 'yaml',
      loose: 'js',
      csv: 'csv',
      tsv: 'tsv',
      xml: 'xml',
      env: 'env',
      query: 'txt',
      md: 'md',
      sql: 'sql',
    };
    function run() {
      last = inp.value;
      o.from = $('#cv-from', el).value;
      o.to = $('#cv-to', el).value;
      o.indent = $('#cv-ind', el).value === 'tab' ? 'tab' : +$('#cv-ind', el).value;
      o.table = $('#cv-table', el).value || 'my_table';
      store.set('conv-opts', o);
      $('#cv-table', el).hidden = o.to !== 'sql';
      const t = inp.value;
      if (!t.trim()) {
        out.value = '';
        st.innerHTML = '<span class="faint">Paste something on the left. The format is detected automatically.</span>';
        return;
      }
      const from = o.from === 'auto' ? guess(t) : o.from;
      const ind = o.indent === 'tab' ? '\t' : o.indent;
      try {
        let res;
        if (from === 'xml' && o.to === 'xml') res = formatXML(t, ind);
        else {
          const d = FORMATS[from].parse(t);
          res = FORMATS[o.to].write(d, { indent: ind, table: o.table });
        }
        out.value = res;
        st.innerHTML = `<span class="chip ok">${icon('check', 12)} Valid ${esc(FORMATS[from].name)}</span>${o.from === 'auto' ? '<span class="faint">auto-detected</span>' : ''}<span class="faint">${res.split('\n').length} lines out</span>`;
      } catch (e) {
        out.value = '';
        let line = e.line,
          col = e.col;
        if (e.mark) {
          line = e.mark.line + 1;
          col = e.mark.column + 1;
        }
        if (line == null && /position (\d+)/.test(e.message)) {
          const p = +/position (\d+)/.exec(e.message)[1],
            b = t.slice(0, p);
          line = b.split('\n').length;
          col = p - b.lastIndexOf('\n');
        }
        const msg = (e.reason || e.message || String(e)).split('\n')[0];
        st.innerHTML = `<span class="chip err">Invalid ${esc(FORMATS[from] ? FORMATS[from].name : from)}</span><span style="color:var(--err)">${esc(msg)}</span>${line ? `<button class="btn sm" id="cv-goto">Line ${line}${col ? ', col ' + col : ''}</button>` : ''}`;
        const g = $('#cv-goto', st);
        if (g)
          g.onclick = () => {
            const L = t.split('\n');
            const pos = L.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0) + Math.max(0, (col || 1) - 1);
            inp.focus();
            inp.setSelectionRange(pos, pos + 1);
            inp.scrollTop = Math.max(0, (line - 4) * 20);
          };
      }
    }
    ['#cv-from', '#cv-to', '#cv-ind'].forEach(s => ($(s, el).onchange = run));
    $('#cv-table', el).oninput = DevHub.debounce(run, 200);
    inp.oninput = DevHub.debounce(run, 150);
    $('#cv-use', el).onclick = () => {
      if (!out.value) return;
      inp.value = out.value;
      $('#cv-from', el).value = FORMATS[o.to].parse ? o.to : 'auto';
      run();
    };
    $('#cv-open', el).onclick = async () => {
      const f = await DevHub.pickFile();
      if (f) {
        inp.value = f.text;
        run();
      }
    };
    $('#cv-dl', el).onclick = () => out.value && DevHub.download('converted.' + EXT[o.to], out.value, 'text/plain');
    inp.value = last;
    run();
    inp.focus();
  },
});
