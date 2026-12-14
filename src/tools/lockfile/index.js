/* =============================================================================
   LOCKFILE INSPECTOR: paste or open package-lock.json, yarn.lock or
   pnpm-lock.yaml. Dependency tree, duplicate versions, install scripts, and
   "why is this installed?" (the chain from your package.json to it).
   ============================================================================= */
import DevHub from '../../core/hub.js';
import * as semver from '../../lib/semver.js';
import { parseLockfile, analyse } from './parse.js';
import { initSearchBox } from '../../lib/search-bar.js';
import '../../lib/findings.css';
import './lockfile.css';

const { $, esc, icon, store } = DevHub;
let last = '',
  lastName = '';

DevHub.register({
  id: 'lockfile',
  order: 82,
  name: 'Lockfile inspector',
  group: 'Node.js',
  icon: 'tree',
  kit: 'node',
  desc: 'Dependency tree, duplicate versions and why a package is installed',
  keywords:
    'package-lock lockfile yarn.lock pnpm-lock npm ls why dependency tree duplicates dedupe transitive install scripts',
  detect: {
    priority: 20,
    test({ raw, json }) {
      if (json && !Array.isArray(json) && json.lockfileVersion != null && (json.packages || json.dependencies)) {
        return { what: 'a package-lock.json', label: 'Inspect this lockfile' };
      }
      if (
        /^# yarn lockfile v1/m.test(raw) ||
        (/^__metadata:\s*$/m.test(raw) && /^\s+resolution: "/m.test(raw)) ||
        (/^lockfileVersion: ['"]?\d/m.test(raw) && /^(importers|packages|dependencies):/m.test(raw))
      ) {
        return {
          what: /^lockfileVersion/m.test(raw) ? 'a pnpm-lock.yaml' : 'a yarn.lock',
          label: 'Inspect this lockfile',
        };
      }
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    let tab = store.get('lock-tab', 'why'),
      g = null,
      a = null,
      q = lastName;
    el.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn" id="lk-open">${icon('upload', 14)} Open lockfile…</button><button class="btn ghost" id="lk-edit">${icon('note', 14)} Edit text</button><button class="btn ghost" id="lk-clear">Clear</button><div class="spacer"></div><span class="faint" id="lk-name" style="font-size:12.5px"></span></div>
      <textarea class="input mono" id="lk-in" spellcheck="false" placeholder="Paste package-lock.json, yarn.lock or pnpm-lock.yaml (or open the file: large lockfiles are fine)" style="width:100%;min-height:150px"></textarea>
      <div id="lk-out" class="nd"></div>`;
    const inp = $('#lk-in', el),
      out = $('#lk-out', el);
    const label = n => `${esc(n.name)}<span class="faint">@${esc(n.version)}</span>`;

    function load() {
      last = inp.value;
      g = a = null;
      if (!inp.value.trim()) {
        inp.hidden = false;
        out.innerHTML = `<div class="nd-empty" style="margin-top:12px">${icon('tree', 28)}<div><b>Paste or open a lockfile.</b><br><span>npm (v1–v3), Yarn (classic and Berry) and pnpm (v5–v9) lockfiles are read locally.</span></div></div>`;
        return;
      }
      try {
        g = parseLockfile(inp.value);
        a = analyse(g);
      } catch (e) {
        out.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        inp.hidden = false;
        return;
      }
      inp.hidden = inp.value.length > 2000;
      $('#lk-edit', el).hidden = !inp.hidden;
      draw();
    }
    function draw() {
      const N = g.nodes.size,
        names = a.byName.size;
      let h = `<div class="panel" style="margin-top:12px"><div class="nd-sum"><span class="chip">${esc(g.kind)}</span><span class="chip">${N} packages</span><span class="chip">${names} unique</span><span class="chip">${g.roots.length} top-level</span>${a.dev ? `<span class="chip">${a.dev} dev-only</span>` : ''}<span class="chip ${a.dupes.length ? 'warn' : 'ok'}">${a.dupes.length} with several versions</span>${a.scripts.length ? `<span class="chip warn">${a.scripts.length} with install scripts</span>` : ''}${Object.keys(a.hosts).length > 1 ? `<span class="chip">from ${Object.keys(a.hosts).length} sources</span>` : ''}</div>
        ${g.notes.map(n => `<div class="faint" style="font-size:12.5px">${esc(n)}</div>`).join('')}</div>
        <div class="seg" id="lk-tabs" style="margin-bottom:12px">${[
          ['why', 'Why is it installed?'],
          ['dupes', 'Duplicates'],
          ['tree', 'Tree'],
          ['more', 'Scripts & sources'],
        ]
          .map(([k, n]) => `<button data-v="${k}" class="${k === tab ? 'on' : ''}">${n}</button>`)
          .join('')}</div><div id="lk-tab"></div>`;
      out.innerHTML = h;
      drawTab();
    }
    function drawTab() {
      const box = $('#lk-tab', out);
      if (tab === 'why') {
        box.innerHTML = `<div class="panel"><div class="dh-search" style="--search-w:210px;--search-w-open:330px;margin-bottom:12px">${icon('search', 14)}<input class="input mono" id="lk-q" list="lk-names" placeholder="Search packages…" spellcheck="false"><datalist id="lk-names">${[
          ...a.byName.keys(),
        ]
          .sort()
          .slice(0, 3000)
          .map(n => `<option value="${esc(n)}">`)
          .join('')}</datalist></div><div id="lk-why"></div></div>`;
        const qi = $('#lk-q', box);
        qi.value = q;
        initSearchBox(qi);
        qi.oninput = DevHub.debounce(() => {
          q = lastName = qi.value.trim();
          why();
        }, 120);
        why();
        qi.focus();
      } else if (tab === 'dupes') {
        box.innerHTML = a.dupes.length
          ? `<div class="panel"><div class="hint">Several versions of one package get installed when ranges don't overlap. <code>npm dedupe</code> fixes the ones that could share a version.</div><table class="tbl"><thead><tr><th>Package</th><th>Versions</th><th>Copies</th><th></th></tr></thead><tbody>${a.dupes
              .slice(0, 400)
              .map(
                d =>
                  `<tr class="click" data-why="${esc(d.name)}"><td class="mono">${esc(d.name)}</td><td class="mono" style="font-size:12.5px">${semver
                    .sort(d.versions.filter(v => semver.parse(v, true)))
                    .concat(d.versions.filter(v => !semver.parse(v, true)))
                    .map(esc)
                    .join(', ')}</td><td>${d.count}</td><td class="faint" style="font-size:12px">why?</td></tr>`,
              )
              .join('')}</tbody></table></div>`
          : `<div class="fd fd-ok alert ok">${icon('check', 15)}<div><b>Every package is installed in one version only.</b></div></div>`;
      } else if (tab === 'tree') {
        const roots = g.roots.slice().sort((x, y) => x.dev - y.dev || x.name.localeCompare(y.name));
        box.innerHTML = `<div class="panel lk-tree">${roots.map(r => treeRow(r, 0, [])).join('') || '<div class="muted">No top-level packages.</div>'}</div>`;
      } else {
        const hosts = Object.entries(a.hosts).sort((x, y) => y[1] - x[1]);
        box.innerHTML = `<div class="panel"><div class="panel-head"><h3>Packages with install scripts</h3></div>${a.scripts.length ? `<div class="hint">These run code during install (preinstall / install / postinstall). Review them; pnpm 10 and Bun only run them for packages you allow.</div><div class="lk-list">${a.scripts.map(n => `<span class="chip link" data-why="${esc(n.name)}">${label(n)}</span>`).join('')}</div>` : '<div class="muted">None (or this lockfile format does not record them).</div>'}</div>
          <div class="panel"><div class="panel-head"><h3>Where packages come from</h3></div>${hosts.length ? `<table class="tbl"><tbody>${hosts.map(([h, n]) => `<tr><td class="mono">${esc(h)}</td><td>${n}</td><td class="muted" style="font-size:12.5px">${/registry\.(npmjs\.org|yarnpkg\.com)/.test(h) ? 'public npm registry' : /^git|github|gitlab/.test(h) ? 'git: not checked by npm audit' : 'check this is expected'}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">This lockfile format does not record download URLs.</div>'}</div>
          ${a.unresolved ? `<div class="faint" style="font-size:12.5px">${a.unresolved} dependency links could not be matched to an entry (usually optional packages for other platforms).</div>` : ''}`;
      }
    }
    function treeRow(d, depth, anc) {
      const n = d.key && g.nodes.get(d.key);
      const kids = n ? n.deps.length : 0,
        cyc = n && anc.includes(n.key);
      return `<div class="lk-node" style="padding-left:${depth * 18}px" data-key="${esc(d.key || '')}" data-depth="${depth}" data-anc="${esc(anc.join('\u0001'))}">${kids && !cyc ? `<button class="lk-tog">+</button>` : '<span class="lk-tog none"></span>'}<span class="mono">${esc(d.name)}</span><span class="faint mono">${n ? '@' + esc(n.version) : ' (not installed)'}</span><span class="faint" style="font-size:11.5px">${esc(d.range || '')}</span>${d.dev ? '<span class="badge nd-tag">dev</span>' : ''}${n && n.optional ? '<span class="badge nd-tag">optional</span>' : ''}${cyc ? '<span class="badge nd-tag warn">cycle</span>' : ''}${kids && !cyc ? `<span class="faint" style="font-size:11.5px">${kids} dep${kids === 1 ? '' : 's'}</span>` : ''}</div>`;
    }
    function why() {
      const w = $('#lk-why', out);
      if (!w) return;
      if (!q) {
        w.innerHTML = `<div class="muted">Type a package name to see every installed version and the chain of packages that pulls it in (like <code>npm explain</code>).</div>`;
        return;
      }
      const list = a.byName.get(q);
      if (!list) {
        const sug = [...a.byName.keys()].filter(n => n.includes(q.toLowerCase())).slice(0, 12);
        w.innerHTML = `<div class="msg warn">${esc(q)} is not in this lockfile.</div>${sug.length ? `<div class="lk-list" style="margin-top:10px">${sug.map(s => `<span class="chip link" data-why="${esc(s)}">${esc(s)}</span>`).join('')}</div>` : ''}`;
        return;
      }
      w.innerHTML = list
        .map(n => {
          const ch = a.chain(n.key),
            ps = a.parents.get(n.key) || [],
            direct = g.roots.filter(r => r.key === n.key);
          return `<div class="lk-why"><div class="lk-why-h">${label(n)}${n.dev ? '<span class="badge nd-tag">dev</span>' : ''}${n.optional ? '<span class="badge nd-tag">optional</span>' : ''}${n.script ? '<span class="badge nd-tag warn">install script</span>' : ''}${n.license ? `<span class="badge nd-tag">${esc(n.license)}</span>` : ''}</div>
          ${direct.length ? `<div class="lk-direct">${icon('check', 13)} In your package.json${direct.map(r => ` as <code>${esc(r.range)}</code>${r.dev ? ' (dev)' : ''}${r.importer && r.importer !== '.' ? ` in ${esc(r.importer)}` : ''}`).join(',')}</div>` : ''}
          ${
            ch && ch.length > 1
              ? `<div class="lk-chain">${ch
                  .map(k => {
                    const x = g.nodes.get(k);
                    return `<span class="chip link" data-why="${esc(x.name)}">${label(x)}</span>`;
                  })
                  .join(`<span class="faint">→</span>`)}</div>`
              : ''
          }
          ${
            ps.length
              ? `<div class="faint" style="font-size:12px;margin:8px 0 4px">Required by ${ps.length} package${ps.length === 1 ? '' : 's'}:</div><div class="lk-list">${ps
                  .slice(0, 40)
                  .map(p => {
                    const x = g.nodes.get(p.key);
                    return `<span class="chip link" data-why="${esc(x.name)}" title="asks for ${esc(p.range)}">${label(x)} <span class="faint">${esc(p.range)}</span></span>`;
                  })
                  .join('')}${ps.length > 40 ? `<span class="faint">and ${ps.length - 40} more</span>` : ''}</div>`
              : ''
          }
          ${!ch && !direct.length ? '<div class="faint" style="font-size:12.5px">Not reachable from the top-level packages (left over, or only needed on another platform).</div>' : ''}</div>`;
        })
        .join('');
    }
    out.addEventListener('click', e => {
      const t = e.target.closest('#lk-tabs button');
      if (t) {
        tab = t.dataset.v;
        store.set('lock-tab', tab);
        [...t.parentNode.children].forEach(b => b.classList.toggle('on', b === t));
        drawTab();
        return;
      }
      const w = e.target.closest('[data-why]');
      if (w) {
        q = lastName = w.dataset.why;
        if (tab !== 'why') {
          tab = 'why';
          store.set('lock-tab', tab);
          draw();
        } else {
          $('#lk-q', out).value = q;
          why();
        }
        return;
      }
      const tog = e.target.closest('.lk-tog:not(.none)');
      if (tog) {
        const row = tog.parentNode,
          open = tog.textContent === '−';
        if (open) {
          let nx = row.nextElementSibling;
          const d = +row.dataset.depth;
          while (nx && +nx.dataset.depth > d) {
            const r = nx;
            nx = nx.nextElementSibling;
            r.remove();
          }
          tog.textContent = '+';
          return;
        }
        const n = g.nodes.get(row.dataset.key),
          anc = (row.dataset.anc ? row.dataset.anc.split('\u0001') : []).concat(n.key);
        row.insertAdjacentHTML(
          'afterend',
          n.deps
            .slice()
            .sort((x, y) => x.name.localeCompare(y.name))
            .map(d => treeRow(d, +row.dataset.depth + 1, anc))
            .join(''),
        );
        tog.textContent = '−';
      }
    });
    inp.addEventListener('input', DevHub.debounce(load, 250));
    $('#lk-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.json,.lock,.yaml,.yml');
      if (f) {
        inp.value = f.text;
        $('#lk-name', el).textContent = f.name;
        load();
      }
    };
    $('#lk-edit', el).onclick = () => {
      inp.hidden = false;
      $('#lk-edit', el).hidden = true;
      inp.focus();
    };
    $('#lk-clear', el).onclick = () => {
      inp.value = '';
      $('#lk-name', el).textContent = '';
      load();
      inp.focus();
    };
    $('#lk-edit', el).hidden = true;
    inp.value = last;
    load();
  },
});
