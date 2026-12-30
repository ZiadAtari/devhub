/* =============================================================================
   JSON
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { keepFields } from '../../lib/keep.js';
import { replaceText } from '../../lib/textarea.js';
import { parseLossless, sortLossless, stringifyLossless, inexactNumbers } from './lossless.js';
import { query, formatPath, toValue } from './query.js';
import { attachSearchSuggestions } from '../../lib/search-bar.js';
import './json.css';

const { $, $$, esc, icon, copy, hlJSON } = DevHub;
// defineProperty, not o[k] = …, so a "__proto__" key is kept as an own key
const sortKeys = v =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === 'object'
      ? Object.keys(v)
          .sort()
          .reduce(
            (o, k) =>
              Object.defineProperty(o, k, {
                value: sortKeys(v[k]),
                enumerable: true,
                writable: true,
                configurable: true,
              }),
            {},
          )
      : v;
// Small strict JSON scanner: finds the first syntax error and where it is, with a readable message.
function findError(s) {
  let i = 0;
  const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const ws = () => {
    while (i < s.length && ' \t\n\r'.includes(s[i])) i++;
  };
  const fail = m => {
    throw {
      pos: Math.min(i, s.length),
      msg: i >= s.length ? 'Unexpected end of input (a closing }, ] or " is missing)' : m,
    };
  };
  const str = () => {
    i++;
    while (i < s.length) {
      const c = s[i];
      if (c === '"') {
        i++;
        return;
      }
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c < ' ') fail('Raw line break or control character inside a string');
      i++;
    }
    fail('Unterminated string');
  };
  const key = () => {
    ws();
    if (s[i] !== '"') fail(s[i] === "'" ? 'Keys need double quotes, not single quotes' : 'Expected a "quoted" key');
    str();
    ws();
    if (s[i] !== ':') fail('Expected ":" after the key');
    i++;
  };
  const val = () => {
    // iterative with an explicit stack, so deeply nested input cannot overflow the call stack
    const st = [];
    for (;;) {
      ws();
      const c = s[i];
      if (c === '{' || c === '[') {
        i++;
        ws();
        if (s[i] !== (c === '{' ? '}' : ']')) {
          st.push(c);
          if (c === '{') key();
          continue;
        }
        i++;
      } else scalar(c);
      for (;;) {
        // a value is complete: handle "," or the closing bracket of each open container
        if (!st.length) return;
        const o = st[st.length - 1] === '{',
          close = o ? '}' : ']';
        ws();
        if (s[i] === ',') {
          i++;
          ws();
          if (s[i] === close) fail(`Trailing comma before "${close}"`);
          if (o) key();
          break;
        }
        if (s[i] === close) {
          i++;
          st.pop();
          continue;
        }
        fail(`Expected "," or "${close}" (missing comma?)`);
      }
    }
  };
  const scalar = c => {
    if (c === '"') return str();
    if (c === "'") fail('Strings need double quotes, not single quotes');
    const start = i,
      unquoted = () => {
        i = start;
        fail('Unquoted value: text must be wrapped in "double quotes"');
      };
    NUM.lastIndex = i;
    const m = NUM.exec(s);
    if (m && m[0] !== '-') {
      i += m[0].length;
      if (/[A-Za-z_$]/.test(s[i] || '')) unquoted();
      return;
    }
    for (const w of ['true', 'false', 'null'])
      if (s.startsWith(w, i) && !/[A-Za-z0-9_$]/.test(s[i + w.length] || '')) {
        i += w.length;
        return;
      }
    if (/[A-Za-z_$]/.test(c)) unquoted();
    fail(i >= s.length ? 'Unexpected end of input (unclosed { or [ ?)' : `Unexpected ${JSON.stringify(c)}`);
  };
  try {
    val();
    ws();
    if (i < s.length) fail('Unexpected content after the end of the JSON');
  } catch (e) {
    if (e && e.pos != null) return e;
    throw e;
  }
  return null;
}
function locate(e, text) {
  const f = findError(text);
  const pos = f ? f.pos : null,
    msg = f ? f.msg : e.message;
  if (pos == null) return { msg };
  const before = text.slice(0, pos);
  return { msg, pos, line: before.split('\n').length, col: pos - before.lastIndexOf('\n') };
}

/* ---- tree view ----
   Built from the lossless nodes, so big numbers show as written. Children are drawn when a node is
   opened, and long arrays/objects 200 at a time, so a 50 MB file doesn't build a million rows up front. */
const PAGE = 200;
const scalarHTML = n => {
  const r = n.raw;
  const cls = r[0] === '"' ? 'j-s' : r === 'true' || r === 'false' || r === 'null' ? 'j-l' : 'j-n';
  return `<span class="${cls}">${esc(r.length > 400 ? r.slice(0, 400) + '…' : r)}</span>`;
};
const summary = n =>
  n.t === 'o'
    ? `{${n.e.length} key${n.e.length === 1 ? '' : 's'}}`
    : `[${n.e.length} item${n.e.length === 1 ? '' : 's'}]`;
const childrenOf = n => (n.t === 'o' ? n.e.map(([, k, v]) => [k, v]) : n.t === 'a' ? n.e.map((v, i) => [i, v]) : []);

function makeTree(host, onSelect) {
  let rows = []; // row id → { n, p }
  let selected = null;
  const rowHTML = (key, n, p, depth) => {
    const id = rows.push({ n, p }) - 1,
      box = n.t !== 'v';
    const k =
      key == null
        ? '<span class="jt-k faint">root</span>'
        : typeof key === 'number'
          ? `<span class="jt-i">${key}</span>`
          : `<span class="jt-k">${esc(key)}</span>`;
    return `<div class="jt-node${box ? '' : ' leaf'}" data-r="${id}">
      <div class="jt-row" style="--d:${depth}" tabindex="-1">${box && n.e.length ? `<span class="jt-tog has"></span>` : '<span class="jt-tog"></span>'}${k}<span class="jt-sep">:</span>${box ? `<span class="jt-sum faint">${summary(n)}</span>` : scalarHTML(n)}</div>
      ${box ? '<div class="jt-kids" hidden></div>' : ''}</div>`;
  };
  const fill = (kidsEl, r, from, depth) => {
    const list = childrenOf(r.n);
    const html = list
      .slice(from, from + PAGE)
      .map(([k, v]) => rowHTML(k, v, r.p.concat(k), depth))
      .join('');
    kidsEl.querySelector(':scope > .jt-more')?.remove();
    kidsEl.insertAdjacentHTML('beforeend', html);
    if (list.length > from + PAGE)
      kidsEl.insertAdjacentHTML(
        'beforeend',
        `<button class="btn sm jt-more" style="--d:${depth}" data-from="${from + PAGE}">Show ${Math.min(PAGE, list.length - from - PAGE)} more of ${list.length - from - PAGE}</button>`,
      );
  };
  const depthOf = node => +node.querySelector('.jt-row').style.getPropertyValue('--d');
  const toggle = (node, open) => {
    const kids = node.querySelector(':scope > .jt-kids');
    if (!kids) return;
    open = open == null ? kids.hidden : open;
    if (open && !kids.childElementCount) fill(kids, rows[node.dataset.r], 0, depthOf(node) + 1);
    kids.hidden = !open;
    node.classList.toggle('open', open);
  };
  host.addEventListener('click', e => {
    const more = e.target.closest('.jt-more');
    if (more) {
      const node = more.closest('.jt-node');
      fill(more.parentElement, rows[node.dataset.r], +more.dataset.from, depthOf(node) + 1);
      return;
    }
    const row = e.target.closest('.jt-row');
    if (!row) return;
    const node = row.parentElement;
    if (e.target.closest('.jt-tog')) return toggle(node);
    select(node);
  });
  host.addEventListener('dblclick', e => {
    const row = e.target.closest('.jt-row');
    if (row) toggle(row.parentElement);
  });
  host.addEventListener('keydown', e => {
    if (!selected) return;
    const vis = $$('.jt-row', host).filter(r => r.offsetParent);
    const i = vis.indexOf(selected.querySelector('.jt-row'));
    const go = j => vis[j] && select(vis[j].parentElement);
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'ArrowRight') toggle(selected, true);
    else if (e.key === 'ArrowLeft') {
      if (selected.classList.contains('open')) toggle(selected, false);
      else {
        const parent = selected.parentElement.closest('.jt-node');
        if (parent) select(parent);
      }
    } else return;
    e.preventDefault();
  });
  function select(node) {
    if (selected) selected.classList.remove('sel');
    selected = node;
    node.classList.add('sel');
    const row = node.querySelector('.jt-row');
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
    onSelect(rows[node.dataset.r]);
  }
  return {
    // roots: [[label, node, path]]
    show(roots) {
      rows = [];
      selected = null;
      host.innerHTML = roots.map(([k, n, p]) => rowHTML(k, n, p, 0)).join('');
      $$(':scope > .jt-node', host).forEach(n => toggle(n, true));
      onSelect(null);
    },
    expandAll(open) {
      let budget = 5000; // rows; beyond that, open the rest by hand
      const walk = node => {
        if (budget <= 0) return;
        toggle(node, open);
        if (open) budget -= childrenOf(rows[node.dataset.r].n).length;
        $$(':scope > .jt-kids > .jt-node', node).forEach(walk);
      };
      $$(':scope > .jt-node', host).forEach(n => {
        walk(n);
        if (!open) toggle(n, true);
      });
    },
  };
}

DevHub.register({
  id: 'json',
  order: 30,
  name: 'JSON',
  group: 'Transform',
  icon: 'braces',
  kit: 'transform',
  desc: 'Format, validate, explore and query JSON',
  keywords: 'json format pretty print beautify minify validate lint sort tree jsonpath jq query filter path',
  detect: {
    priority: 30,
    test({ raw, json }) {
      if (!/^[\[{]/.test(raw)) return null;
      if (json) return { what: 'JSON', label: 'Format this JSON' };
      if (/[\]}]\s*$/.test(raw) && !/^\{[0-9a-f-]{32,36}\}$/i.test(raw)) {
        return { what: 'broken JSON', label: 'Find the JSON error' };
      }
    },
  },
  render(el, ctx) {
    let indent = DevHub.store.get('json-indent', 2);
    let view = DevHub.store.get('json-view', 'text');
    el.innerHTML = `<div class="row" style="margin-bottom:10px">
        <button class="btn primary" data-act="format">Format</button><button class="btn" data-act="minify">Minify</button><button class="btn" data-act="sort">Sort keys</button>
        <div class="seg" id="j-ind"><button data-v="2">2 spaces</button><button data-v="4">4 spaces</button><button data-v="tab">Tab</button></div>
        <div class="seg" id="j-view"><button data-v="text">Text</button><button data-v="tree">Tree</button></div>
        <span id="j-tree-tools" class="row" hidden><button class="btn sm" data-act="expand">Expand all</button><button class="btn sm" data-act="collapse">Collapse all</button></span>
        <div class="spacer"></div><button class="btn" data-copy="#j-ed">${icon('copy')} Copy</button><button class="btn ghost" data-act="clear">Clear</button></div>
      <div class="dh-search dh-search-full j-q"><span class="j-q-ic">${icon('search', 14)}</span><input class="input mono" id="j-q" spellcheck="false" autocomplete="off" placeholder="Filter JSON…">
        <span class="j-q-info faint" id="j-q-info"></span></div>
      <div class="j-main">
        <div class="j-text" id="j-text"><pre class="j-gut" id="j-gut" aria-hidden="true"></pre><textarea class="input mono json-ed" id="j-ed" wrap="off" spellcheck="false" placeholder='Paste JSON here, e.g. {"hello": "world"}'></textarea></div>
        <div class="j-tree" id="j-tree" tabindex="0" hidden></div>
        <div class="j-res" id="j-res" hidden><div class="j-res-h"><b id="j-res-n"></b><div class="spacer"></div><button class="btn sm" id="j-res-copy">${icon('copy', 13)} Copy result</button><button class="btn sm" id="j-res-edit" title="Replace the editor's text with the result">Use as input</button></div><pre class="mono" id="j-res-out"></pre></div>
      </div>
      <div class="j-path" id="j-path" hidden></div>
      <div class="statusbar" id="j-st"></div>`;
    const ed = $('#j-ed', el),
      gut = $('#j-gut', el),
      qIn = $('#j-q', el);
    attachSearchSuggestions(qIn, {
      title: 'Query examples',
      mode: 'replace',
      hideWhenTyping: true,
      items: [
        { token: '$.items[*].name', desc: 'map field' },
        { token: '$..id', desc: 'nested ids' },
        { token: '$.users[?(@.age > 30)]', desc: 'filter' },
        { token: '$.items | length', desc: 'count' },
        { token: '$.items | keys', desc: 'keys' },
      ],
    });
    const ind = () => (indent === 'tab' ? '\t' : +indent);
    const lines = t => {
      let n = 1,
        i = -1;
      while ((i = t.indexOf('\n', i + 1)) !== -1) n++;
      return n;
    };
    let tooDeep = null; // text that could not be formatted because it nests too deeply
    let seenText = null,
      seenResult = null,
      seenKey = '';
    let errLine = 0,
      errMsg = '';
    let doc = null, // lossless nodes of the current valid text
      docText = null;
    const nodes = () => {
      if (docText !== ed.value) {
        docText = ed.value;
        try {
          doc = parseLossless(docText);
        } catch (e) {
          doc = null; // too deep
        }
      }
      return doc;
    };

    /* ---- line numbers, with the error line marked ---- */
    const GUT_MAX = 50000;
    let gutLines = 0,
      gutErr = 0;
    function gutter() {
      const n = lines(ed.value);
      if (n > GUT_MAX) {
        gut.hidden = true;
        return;
      }
      gut.hidden = false;
      if (n === gutLines && errLine === gutErr) return;
      gutLines = n;
      gutErr = errLine;
      let s = '';
      for (let i = 1; i <= n; i++)
        s += i === errLine ? `<span class="j-gut-err" title="${esc(errMsg)}">${i}</span>\n` : i + '\n';
      gut.innerHTML = s;
      gut.scrollTop = ed.scrollTop;
    }
    ed.addEventListener('scroll', () => (gut.scrollTop = ed.scrollTop));

    function status() {
      [...$('#j-ind', el).children].forEach(b => b.classList.toggle('on', b.dataset.v == indent));
      [...$('#j-view', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === view));
      const t = ed.value;
      if (t === seenText && seenKey === String(t === tooDeep)) return seenResult;
      seenText = t;
      seenKey = String(t === tooDeep);
      seenResult = check(t);
      gutter();
      refresh();
      return seenResult;
    }
    function check(t) {
      errLine = 0;
      if (!t.trim()) {
        $('#j-st', el).innerHTML = '<span class="faint">Paste or type JSON. Ctrl+Enter formats it.</span>';
        return null;
      }
      try {
        const v = JSON.parse(t);
        const big = inexactNumbers(t);
        const kind = Array.isArray(v)
          ? `array · ${v.length} item${v.length === 1 ? '' : 's'}`
          : v && typeof v === 'object'
            ? `object · ${Object.keys(v).length} key${Object.keys(v).length === 1 ? '' : 's'}`
            : typeof v;
        $('#j-st', el).innerHTML =
          `<span class="chip ok">${icon('check', 12)} Valid JSON</span><span class="muted">${kind}</span><span class="faint">${(new Blob([t]).size / 1024).toFixed(1)} KB · ${lines(t)} lines</span>` +
          (big.length
            ? `<span style="color:var(--warn)" title="${esc(big.join(', '))}">${icon('alert', 12)} ${big.length >= 20 ? '20+' : big.length} number${big.length === 1 ? '' : 's'} too large for JavaScript, e.g. ${esc(big[0].slice(0, 24))}. Kept exactly as written here; JSON.parse would change ${big.length === 1 ? 'it' : 'them'}.</span>`
            : '') +
          (t === tooDeep
            ? `<span style="color:var(--warn)">${icon('alert', 12)} Too deeply nested to format; the text was left unchanged.</span>`
            : '');
        return { v };
      } catch (e) {
        const L = locate(e, t);
        errLine = L.line || 0;
        errMsg = L.msg;
        $('#j-st', el).innerHTML =
          `<span class="chip err">Invalid</span><span style="color:var(--err)">${esc(L.msg)}</span>${L.line ? `<button class="btn sm" id="j-goto">Go to line ${L.line}, col ${L.col}</button>` : ''}`;
        const g = $('#j-goto', el);
        if (g && L.pos != null)
          g.onclick = () => {
            if (view !== 'text') setView('text');
            ed.focus();
            ed.setSelectionRange(L.pos, L.pos + 1);
            const lh = parseFloat(getComputedStyle(ed).lineHeight) || 20;
            ed.scrollTop = Math.max(0, (L.line - 4) * lh);
          };
        return null;
      }
    }

    /* ---- filter, tree and the path of the selected value ---- */
    const tree = makeTree($('#j-tree', el), showPath);
    let result = null; // { text } of the current filter result
    function refresh() {
      const valid = seenResult,
        q = qIn.value.trim(),
        info = $('#j-q-info', el);
      const n = valid ? nodes() : null;
      let hits = null;
      info.textContent = '';
      qIn.classList.remove('bad');
      if (n && q && q !== '$' && q !== '.') {
        try {
          hits = query(n, q);
          info.textContent = `${hits.nodes.length} match${hits.nodes.length === 1 ? '' : 'es'}`;
        } catch (e) {
          info.innerHTML = `<span style="color:var(--err)">${esc(e.message)}</span>`;
          qIn.classList.add('bad');
        }
      } else if (q && !valid && ed.value.trim()) info.textContent = 'Fix the JSON to filter it';
      // the result panel (text view) or the filtered tree (tree view)
      result = null;
      if (hits) {
        const out = !hits.multi && hits.nodes.length === 1 ? hits.nodes[0] : { t: 'a', e: hits.nodes };
        result = { text: stringifyLossless(out, ind()) };
        $('#j-res-n', el).textContent = info.textContent;
        $('#j-res-out', el).innerHTML = result.text.length > 2e6 ? esc(result.text) : hlJSON(result.text);
      }
      $('#j-res', el).hidden = !(hits && view === 'text');
      if (view === 'tree') {
        if (!n)
          $('#j-tree', el).innerHTML =
            `<div class="faint j-tree-empty">${ed.value.trim() ? 'The tree shows once the JSON is valid.' : 'Paste JSON to explore it as a tree.'}</div>`;
        else if (hits) tree.show(hits.nodes.map((x, i) => [formatPath(hits.paths[i]), x, hits.paths[i]]));
        else tree.show([[null, n, []]]);
      }
    }
    function showPath(r) {
      const bar = $('#j-path', el);
      if (!r) return (bar.hidden = true);
      bar.hidden = false;
      const jp = formatPath(r.p),
        jq = formatPath(r.p, 'jq'),
        js = formatPath(r.p, 'js');
      bar.innerHTML = `<span class="faint">Path</span><code class="mono">${esc(jp)}</code>
        <button class="btn sm" data-cp="${esc(jp)}">Copy JSONPath</button><button class="btn sm" data-cp="${esc(jq)}">jq</button><button class="btn sm" data-cp="${esc(js)}">JavaScript</button>
        <button class="btn sm" id="j-cp-val">${icon('copy', 13)} Copy value</button><button class="btn sm ghost" id="j-filter-here" title="Filter to this value">Filter here</button>`;
      $('#j-cp-val', bar).onclick = () =>
        copy(r.n.t === 'v' && r.n.raw[0] === '"' ? toValue(r.n) : stringifyLossless(r.n, ind()), 'Value');
      $('#j-filter-here', bar).onclick = () => {
        qIn.value = jp;
        refresh();
      };
    }
    $('#j-path', el).addEventListener('click', e => {
      const b = e.target.closest('[data-cp]');
      if (b) copy(b.dataset.cp, 'Path');
    });
    $('#j-res-copy', el).onclick = () => result && copy(result.text, 'Result');
    $('#j-res-edit', el).onclick = () => {
      if (!result) return;
      qIn.value = '';
      replaceText(ed, result.text);
      status();
    };
    qIn.addEventListener('input', DevHub.debounce(refresh, 150));
    qIn.addEventListener('keydown', e => {
      if (e.key === 'Escape' && qIn.value) {
        e.stopPropagation();
        qIn.value = '';
        refresh();
      }
    });
    function setView(v) {
      view = v;
      DevHub.store.set('json-view', v);
      $('#j-text', el).hidden = v !== 'text';
      $('#j-tree', el).hidden = v !== 'tree';
      $('#j-path', el).hidden = true;
      el.querySelector('.j-main').classList.toggle('tree', v === 'tree');
      $('#j-tree-tools', el).hidden = v !== 'tree';
      [...$('#j-view', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === view));
      refresh();
    }
    $('#j-view', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) setView(b.dataset.v);
    });

    function act(a) {
      if (a === 'clear') {
        qIn.value = '';
        replaceText(ed, '');
        status();
        ed.focus();
        return;
      }
      if (a === 'expand' || a === 'collapse') return tree.expandAll(a === 'expand');
      const r = status();
      if (!r) return;
      // Reformat from the text itself so big numbers, 1e999 and duplicate keys survive unchanged.
      let out;
      try {
        const n = parseLossless(ed.value);
        out = stringifyLossless(a === 'sort' ? sortLossless(n) : n, a === 'minify' ? 0 : ind());
      } catch (e) {
        // e.g. nesting too deep to recurse
        try {
          out = a === 'minify' ? JSON.stringify(r.v) : JSON.stringify(a === 'sort' ? sortKeys(r.v) : r.v, null, ind());
        } catch (e2) {
          tooDeep = ed.value;
          status();
          return;
        }
      }
      replaceText(ed, out);
      status();
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b) act(b.dataset.act);
    });
    $('#j-ind', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      indent = b.dataset.v === 'tab' ? 'tab' : +b.dataset.v;
      DevHub.store.set('json-indent', indent);
      act('format');
    });
    const keep = keepFields(el, 'json', ['#j-ed', '#j-q']);
    ed.addEventListener('input', DevHub.debounce(status, 150));
    ed.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        act('format');
      }
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        const s = ed.selectionStart;
        ed.setRangeText(indent === 'tab' ? '\t' : ' '.repeat(+indent), s, ed.selectionEnd, 'end');
      }
    });
    const AUTO_MAX = 1e6;
    const auto = () => {
      if (!status()) return;
      if (ed.value.length <= AUTO_MAX) act('format');
      else
        $('#j-st', el).insertAdjacentHTML(
          'beforeend',
          '<span class="faint">Large document: not formatted automatically. Press Format (Ctrl+Enter).</span>',
        );
    };
    ed.addEventListener('paste', () => setTimeout(auto, 0));
    if (ctx.input != null) {
      ed.value = ctx.input;
      auto();
    }
    setView(view);
    status();
    if (view === 'text') ed.focus();
    return keep;
  },
});
