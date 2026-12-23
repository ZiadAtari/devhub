/* =============================================================================
   DIFF: compare two texts side by side or unified, with changes inside lines
   highlighted. Can ignore whitespace/case, and compare JSON by meaning.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { parseLossless, sortLossless, stringifyLossless } from '../json/lossless.js';
import './diff.css';
import { diffArrays } from '../../lib/diff.js';

const { $, esc, icon, store } = DevHub;
let mem = { a: '', b: '' };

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

function inline(a, b) {
  // word-level highlight inside a changed pair of lines
  if (a.length + b.length > 4000) return [esc(a), esc(b)];
  const ta = a.match(/\w+|\s+|[^\w\s]/g) || [],
    tb = b.match(/\w+|\s+|[^\w\s]/g) || [];
  const ops = diffArrays(ta, tb, 400);
  let oa = '',
    ob = '';
  for (const o of ops) {
    if (o.t === '=') {
      oa += esc(ta[o.a]);
      ob += esc(tb[o.b]);
    } else if (o.t === '-') oa += `<del>${esc(ta[o.a])}</del>`;
    else ob += `<ins>${esc(tb[o.b])}</ins>`;
  }
  return [oa, ob];
}

DevHub.register({
  id: 'diff',
  order: 23,
  name: 'Diff',
  group: 'Debug',
  icon: 'diff',
  kit: 'debug',
  desc: 'Compare two texts, configs or JSON, side by side or unified',
  keywords: 'diff compare text difference changes patch json compare merge side by side',
  detect: [
    {
      id: 'diff-patch',
      priority: 10,
      test: ({ raw }) =>
        /^(diff --git|--- a\/|\+\+\+ b\/|@@ -\d)/m.test(raw) && { what: 'a patch', label: 'Open in Diff' },
    },
    {
      id: 'diff-fallback',
      priority: 61,
      test: ({ one, hasMatch }) => !one && !hasMatch() && { what: 'some text', label: 'Compare it with something' },
    },
  ],
  render(el, ctx) {
    if (ctx.input != null) {
      mem.a = ctx.input;
      mem.b = '';
    }
    const o = Object.assign(
      { view: 'split', ws: false, cs: false, json: false, ctx: true },
      store.get('diff-opts', {}),
    );
    el.innerHTML = `<div class="split df-in">
        <div><div class="field-row"><label>Original</label><button class="btn sm ghost" data-open="a">${icon('upload', 13)} Open file</button></div><textarea class="input mono" id="df-a" spellcheck="false" placeholder="Paste the old version…"></textarea></div>
        <div><div class="field-row"><label>Changed</label><button class="btn sm ghost" data-open="b">${icon('upload', 13)} Open file</button></div><textarea class="input mono" id="df-b" spellcheck="false" placeholder="Paste the new version…"></textarea></div></div>
      <div class="toolbar" style="margin-top:12px"><div class="seg" id="df-view"><button data-v="split">Side by side</button><button data-v="unified">Unified</button></div>
        <label class="check"><input type="checkbox" data-o="ws"> Ignore whitespace</label><label class="check"><input type="checkbox" data-o="cs"> Ignore case</label><label class="check"><input type="checkbox" data-o="json"> Compare as JSON (sort keys)</label><label class="check"><input type="checkbox" data-o="ctx"> Only changes + context</label>
        <div class="spacer"></div><button class="btn sm ghost" id="df-swap">${icon('swap', 13)} Swap</button><button class="btn sm" id="df-patch">${icon('copy', 13)} Copy as patch</button></div>
      <div id="df-stat"></div><div id="df-out"></div>`;
    const A = $('#df-a', el),
      B = $('#df-b', el),
      out = $('#df-out', el);
    let lastOps = null,
      la = [],
      lb = [];
    function prep(s, side) {
      if (o.json) {
        // compare the text with sorted keys, not parsed values: parsing rounds big integers (…890 vs …891 looked equal)
        try {
          JSON.parse(s);
        } catch (e) {
          throw new Error(`${side} is not valid JSON: ${e.message}`);
        }
        try {
          s = stringifyLossless(sortLossless(parseLossless(s)), 2);
        } catch (e) {
          s = JSON.stringify(sortKeys(JSON.parse(s)), null, 2);
        }
      }
      return s === '' ? [] : s.replace(/\r\n?/g, '\n').split('\n'); // empty text has no lines (so a patch from it starts at -0,0)
    }
    function run() {
      mem = { a: A.value, b: B.value };
      store.set('diff-opts', o);
      [...$('#df-view', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === o.view));
      el.querySelectorAll('[data-o]').forEach(c => {
        c.checked = !!o[c.dataset.o];
      });
      if (!A.value && !B.value) {
        out.innerHTML = '';
        $('#df-stat', el).innerHTML = '';
        return;
      }
      try {
        la = prep(A.value, 'Original');
        lb = prep(B.value, 'Changed');
      } catch (e) {
        lastOps = null; // no result, so no old summary and no old patch
        $('#df-stat', el).innerHTML = '';
        out.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        return;
      }
      const key = s => {
        if (o.ws) s = s.replace(/\s+/g, ' ').trim();
        if (o.cs) s = s.toLowerCase();
        return s;
      };
      const ops = (lastOps = diffArrays(la.map(key), lb.map(key)));
      const add = ops.filter(x => x.t === '+').length,
        del = ops.filter(x => x.t === '-').length;
      $('#df-stat', el).innerHTML =
        add || del
          ? `<div class="row" style="gap:8px;margin-bottom:10px"><span class="chip ok">+${add}</span><span class="chip err">−${del}</span><span class="faint" style="font-size:12.5px">${la.length} → ${lb.length} lines</span></div>`
          : `<div class="msg ok" style="margin:0 0 10px">${icon('check', 14)} No differences${o.ws || o.cs || o.json ? ' (with the options above)' : ''}.</div>`;
      if (ops.gaveUp)
        $('#df-stat', el).insertAdjacentHTML(
          'beforeend',
          '<div class="msg warn" style="margin:0 0 10px">These texts differ too much for a line-by-line match. The changed block is shown as all removed, then all added.</div>',
        );
      // build rows: pair runs of - and + into "changed" rows
      const rows = [];
      for (let i = 0; i < ops.length;) {
        if (ops[i].t === '=') {
          rows.push({ t: '=', a: ops[i].a, b: ops[i].b });
          i++;
          continue;
        }
        const dels = [],
          ins = [];
        while (i < ops.length && ops[i].t !== '=') {
          (ops[i].t === '-' ? dels : ins).push(ops[i]);
          i++;
        }
        for (let j = 0; j < Math.max(dels.length, ins.length); j++)
          rows.push({ t: 'c', a: dels[j] ? dels[j].a : null, b: ins[j] ? ins[j].b : null });
      }
      // context collapsing
      const keep = rows.map(() => !o.ctx);
      if (o.ctx)
        rows.forEach((r, i) => {
          if (r.t !== '=') for (let k = Math.max(0, i - 3); k <= Math.min(rows.length - 1, i + 3); k++) keep[k] = true;
        });
      let h = '',
        skipped = 0;
      const flush = () => {
        if (skipped) {
          h += `<tr class="df-skip"><td colspan="${o.view === 'split' ? 4 : 3}">⋯ ${skipped} unchanged line${skipped > 1 ? 's' : ''}</td></tr>`;
          skipped = 0;
        }
      };
      rows.slice(0, 20000).forEach((r, i) => {
        if (!keep[i]) {
          skipped++;
          return;
        }
        flush();
        const ta = r.a != null ? la[r.a] : null,
          tb = r.b != null ? lb[r.b] : null;
        let ha = ta != null ? esc(ta) : '',
          hb = tb != null ? esc(tb) : '';
        if (r.t === 'c' && ta != null && tb != null) [ha, hb] = inline(ta, tb);
        if (o.view === 'split') {
          h += `<tr><td class="ln">${r.a != null ? r.a + 1 : ''}</td><td class="${r.t === 'c' ? (ta != null ? 'del' : 'empty') : ''}">${ha}</td><td class="ln">${r.b != null ? r.b + 1 : ''}</td><td class="${r.t === 'c' ? (tb != null ? 'ins' : 'empty') : ''}">${hb}</td></tr>`;
        } else {
          if (r.t === '=')
            h += `<tr><td class="ln">${r.a + 1}</td><td class="ln">${r.b + 1}</td><td>&nbsp;${ha}</td></tr>`;
          else {
            if (ta != null)
              h += `<tr><td class="ln">${r.a + 1}</td><td class="ln"></td><td class="del">−${ha}</td></tr>`;
            if (tb != null)
              h += `<tr><td class="ln"></td><td class="ln">${r.b + 1}</td><td class="ins">+${hb}</td></tr>`;
          }
        }
      });
      flush();
      out.innerHTML =
        add || del || !o.ctx
          ? `<div class="df-wrap"><table class="df df-${o.view}">${o.view === 'split' ? '<colgroup><col style="width:46px"><col><col style="width:46px"><col></colgroup>' : '<colgroup><col style="width:46px"><col style="width:46px"><col></colgroup>'}${h}</table></div>`
          : '';
    }
    function patch() {
      if (!lastOps) return '';
      const lines = ['--- original', '+++ changed'],
        ops = lastOps;
      // group changes closer than 7 lines into one hunk, with 3 lines of context around it
      const ch = ops.map((x, i) => (x.t === '=' ? -1 : i)).filter(i => i >= 0),
        groups = [];
      ch.forEach(i => {
        const g = groups[groups.length - 1];
        if (g && i - g[1] <= 7) g[1] = i;
        else groups.push([i, i]);
      });
      for (const [f, l] of groups) {
        const s0 = Math.max(0, f - 3),
          seg = ops.slice(s0, Math.min(ops.length, l + 4)),
          pre = ops.slice(0, s0);
        const na = seg.filter(x => x.t !== '+').length,
          nb = seg.filter(x => x.t !== '-').length,
          a0 = pre.filter(x => x.t !== '+').length,
          b0 = pre.filter(x => x.t !== '-').length;
        lines.push(`@@ -${a0 + (na ? 1 : 0)},${na} +${b0 + (nb ? 1 : 0)},${nb} @@`); // a side with no lines starts at the line before the hunk
        seg.forEach(x => lines.push(x.t === '=' ? ' ' + la[x.a] : x.t === '-' ? '-' + la[x.a] : '+' + lb[x.b]));
      }
      return lines.join('\n');
    }
    $('#df-view', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        o.view = b.dataset.v;
        run();
      }
    };
    el.querySelectorAll('[data-o]').forEach(
      c =>
        (c.onchange = () => {
          o[c.dataset.o] = c.checked;
          run();
        }),
    );
    el.querySelectorAll('[data-open]').forEach(
      b =>
        (b.onclick = async () => {
          const f = await DevHub.pickFile();
          if (f) {
            (b.dataset.open === 'a' ? A : B).value = f.text;
            run();
          }
        }),
    );
    $('#df-swap', el).onclick = () => {
      [A.value, B.value] = [B.value, A.value];
      run();
    };
    $('#df-patch', el).onclick = () => {
      run(); // the fields may have changed since the last delayed run
      if (!lastOps) return DevHub.toast('Nothing to copy yet', 'error');
      DevHub.copy(patch(), 'Unified patch copied');
    };
    const deb = DevHub.debounce(run, 200);
    A.oninput = deb;
    B.oninput = deb;
    A.value = mem.a;
    B.value = mem.b;
    run();
    (mem.a ? B : A).focus();
  },
});
