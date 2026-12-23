/* =============================================================================
   SNIPPETS: your own library of commands, queries and code you keep looking up.
   Tags, search, and {{placeholders}} that turn a snippet into a little form
   (e.g. kubectl logs {{pod}} -n {{namespace}}). Saved with your data file and
   searchable from Ctrl+K.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { initSearchBox } from '../../lib/search-bar.js';
import './snippets.css';
import { confirmDialog } from '../../core/ui.js';

const { $, $$, esc, icon, store, data } = DevHub;
const KEY = 'snippets';
const LANGS = [
  'shell',
  'powershell',
  'sql',
  'javascript',
  'typescript',
  'python',
  'csharp',
  'java',
  'go',
  'yaml',
  'json',
  'http',
  'text',
];
const EXAMPLES = [
  { title: 'Undo the last commit, keep the changes', lang: 'shell', tags: ['git'], body: 'git reset --soft HEAD~1' },
  {
    title: 'Tail logs of a pod',
    lang: 'shell',
    tags: ['k8s'],
    body: 'kubectl logs -f {{pod}} -n {{namespace}} --since={{since=15m}}',
  },
  {
    title: 'Who is using a port (Windows)',
    lang: 'powershell',
    tags: ['network', 'windows'],
    body: 'Get-Process -Id (Get-NetTCPConnection -LocalPort {{port=3000}}).OwningProcess',
  },
  {
    title: 'Find duplicate rows',
    lang: 'sql',
    tags: ['sql'],
    body: 'SELECT {{column}}, COUNT(*)\nFROM {{table}}\nGROUP BY {{column}}\nHAVING COUNT(*) > 1\nORDER BY COUNT(*) DESC;',
  },
  {
    title: 'Free disk space Docker is using',
    lang: 'shell',
    tags: ['docker'],
    body: 'docker system df\ndocker system prune --volumes',
  },
];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Imported or hand-edited data may have odd shapes (tags as a string, no body); clean it so the tool can't crash on it.
const clean = s => ({
  ...s,
  id: s.id != null ? String(s.id) : uid(),
  title: typeof s.title === 'string' ? s.title : '',
  body: typeof s.body === 'string' ? s.body : '',
  lang: typeof s.lang === 'string' ? s.lang : 'shell',
  tags: Array.isArray(s.tags)
    ? s.tags.map(String)
    : typeof s.tags === 'string'
      ? s.tags
          .split(',')
          .map(t => t.trim().toLowerCase())
          .filter(Boolean)
      : [],
});
const load = () => {
  const d = data.get(KEY, null);
  return d && Array.isArray(d.items)
    ? d.items.filter(s => s && typeof s === 'object').map(clean)
    : EXAMPLES.map((s, i) => ({ ...s, id: 'ex' + i, updated: 0, example: true }));
};
const save = items =>
  data.set(KEY, {
    items: items.map(s => {
      const c = { ...s };
      delete c.example;
      return c;
    }),
  });
const vars = body => {
  const seen = new Map();
  for (const m of body.matchAll(/\{\{\s*([\w.-]+)(?:\s*=\s*([^}]*))?\s*\}\}/g))
    if (!seen.has(m[1])) seen.set(m[1], (m[2] || '').trim());
  return [...seen];
};
const fill = (body, vals) =>
  body.replace(/\{\{\s*([\w.-]+)(?:\s*=\s*([^}]*))?\s*\}\}/g, (m, k, d) =>
    vals[k] != null && vals[k] !== '' ? vals[k] : (d || '').trim() || m,
  );

DevHub.register({
  id: 'snippets',
  order: 12,
  name: 'Snippets',
  group: 'Work',
  icon: 'snippet',
  kit: 'work',
  desc: 'Your commands, queries and code, with {{placeholders}}; searchable from Ctrl+K',
  keywords: 'snippets library commands cheat notes saved code templates placeholders bookmarks',
  palette(q) {
    return !q
      ? [
          {
            section: 'Actions',
            label: 'New snippet',
            icon: 'snippet',
            kw: 'add create snippet',
            run: () => DevHub.go('snippets'),
          },
        ]
      : load().map(s => ({
          section: 'Snippets',
          label: s.title || s.body.split('\n')[0].slice(0, 60),
          hint: (s.tags || []).join(' '),
          icon: 'snippet',
          searchOnly: true,
          kw: s.body.slice(0, 300) + ' ' + s.lang,
          run: () => DevHub.go('snippets', s.id),
        }));
  },
  render(el, ctx) {
    let items = load(),
      sel = ctx.arg || store.get('snip-sel', items[0] && items[0].id),
      q = '',
      tag = '';
    const vals = {};
    el.innerHTML = `<div class="sn-wrap"><div class="sn-side"><div class="row" style="gap:6px;margin-bottom:10px"><div class="dh-search dh-search-full">${icon('search', 14)}<input class="input sm" id="sn-q" placeholder="Search snippets…"></div><button class="btn sm primary" id="sn-new" title="New snippet (N)">${icon('plus', 14)}</button></div>
        <div id="sn-tags" class="row" style="gap:4px;margin-bottom:8px"></div><div id="sn-list" class="sn-list"></div>
        <div class="row" style="gap:6px;margin-top:10px"><button class="btn sm ghost" id="sn-exp">${icon('download', 13)} Export</button><button class="btn sm ghost" id="sn-imp">${icon('upload', 13)} Import</button></div></div>
      <div id="sn-main"></div></div>`;
    function persist() {
      items.forEach(x => {
        x.example = false;
      });
      save(items);
    }
    function drawList() {
      const tags = [...new Set(items.flatMap(s => s.tags || []))].sort();
      $('#sn-tags', el).innerHTML = tags
        .map(
          t =>
            `<button class="chip${t === tag ? ' ok' : ''}" data-tag="${esc(t)}" style="cursor:pointer">${esc(t)}</button>`,
        )
        .join('');
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const shown = items
        .filter(
          s =>
            (!tag || (s.tags || []).includes(tag)) &&
            words.every(w =>
              (s.title + ' ' + s.body + ' ' + (s.tags || []).join(' ') + ' ' + s.lang).toLowerCase().includes(w),
            ),
        )
        .sort((a, b) => (b.updated || 0) - (a.updated || 0));
      $('#sn-list', el).innerHTML =
        shown
          .map(
            s =>
              `<button type="button" class="sn-item${s.id === sel ? ' on' : ''}" data-id="${esc(s.id)}"><b>${esc(s.title || 'Untitled')}</b><span class="mono">${esc(s.body.split('\n')[0].slice(0, 70))}</span><div class="row" style="gap:4px"><span class="faint" style="font-size:11px">${esc(s.lang)}</span>${(s.tags || []).map(t => `<span class="sn-tag">${esc(t)}</span>`).join('')}${s.example ? '<span class="sn-tag">example</span>' : ''}</div></button>`,
          )
          .join('') || '<div class="faint" style="padding:10px;font-size:13px">No snippets match.</div>';
    }
    function drawMain() {
      const s = items.find(x => x.id === sel);
      if (!s) {
        $('#sn-main', el).innerHTML =
          `<div class="err-empty">${icon('snippet', 28)}<div><b>Keep the commands you always look up.</b><br><span class="muted">Press <span class="kbd">N</span> for a new snippet. Use <code>{{name}}</code> or <code>{{name=default}}</code> for parts that change.</span></div></div>`;
        return;
      }
      const vs = vars(s.body);
      $('#sn-main', el).innerHTML =
        `<div class="panel"><div class="row" style="gap:8px;margin-bottom:10px"><input class="input" id="sn-title" aria-label="Snippet title" style="flex:1;font-weight:600" placeholder="Title" value="${esc(s.title)}"><select class="input" id="sn-lang" aria-label="Snippet language" style="width:130px">${LANGS.map(l => `<option ${l === s.lang ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="btn ghost icon danger" id="sn-del" title="Delete" aria-label="Delete snippet">${icon('trash', 15)}</button></div>
          <input class="input sm" id="sn-tagsin" aria-label="Snippet tags" style="width:100%;margin-bottom:10px" placeholder="Tags, comma separated (git, k8s, sql…)" value="${esc((s.tags || []).join(', '))}">
          <textarea class="input mono" id="sn-body" aria-label="Snippet body" spellcheck="false" style="width:100%;min-height:220px" placeholder="Paste the command or code. {{placeholder}} or {{placeholder=default}} for parts that change.">${esc(s.body)}</textarea>
          ${s.example ? '<div class="faint" style="font-size:12.5px;margin-top:6px">This is an example. Edit it or add your own; examples disappear once you save a snippet.</div>' : ''}</div>
        <div class="panel"><div class="panel-head"><h3>${vs.length ? 'Fill in and copy' : 'Copy'}</h3><div class="spacer"></div><button class="btn primary" id="sn-copy">${icon('copy', 14)} Copy</button></div>
          ${vs.length ? `<div class="sn-vars">${vs.map(([k, d]) => `<label><span>${esc(k)}</span><input class="input sm mono" data-var="${esc(k)}" placeholder="${esc(d)}" value="${esc(vals[k] || '')}"></label>`).join('')}</div>` : ''}
          <pre class="code-out" id="sn-out" style="min-height:0"></pre></div>`;
      const out = () => {
        $('#sn-out', el).textContent = fill(s.body, vals);
      };
      out();
      // tickets this snippet is attached to, and a shortcut to attach it to the ticket you're working on
      const T = DevHub.tasks;
      if (T && !s.example) {
        const used = T.usingSnippet(s.id),
          act = T.active();
        if (used.length || act) {
          $('#sn-main', el).insertAdjacentHTML(
            'beforeend',
            `<div class="panel sn-used"><div class="row" style="gap:6px">${icon('tasks', 14)}<b style="font-size:13px">Tickets</b>
            ${used.map(t => `<a class="tref" href="#/tasks/${esc(encodeURIComponent(t.id))}" title="${esc(t.title)}">${esc(t.id)}</a>`).join(' ') || '<span class="faint" style="font-size:12.5px">Not attached to a ticket yet</span>'}
            <div class="spacer"></div>${act && !used.includes(act) ? `<button class="btn sm" id="sn-attach">${icon('link', 13)} Attach to ${esc(act.id)}</button>` : ''}</div></div>`,
          );
          const b = $('#sn-attach', el);
          if (b)
            b.onclick = () => {
              T.attachSnippet(act.id, s.id);
              drawMain();
            };
        }
      }
      const keep = patch => {
        Object.assign(s, patch, { updated: Date.now() });
        persist();
      };
      const upd = patch => {
        keep(patch);
        drawList();
      };
      // Typing is saved at once; only the redraw waits, so a reload cannot drop it.
      const listSoon = DevHub.debounce(drawList, 300);
      $('#sn-title', el).oninput = e => {
        keep({ title: e.target.value });
        listSoon();
      };
      $('#sn-lang', el).onchange = e => upd({ lang: e.target.value });
      $('#sn-tagsin', el).onchange = e =>
        upd({
          tags: e.target.value
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(Boolean),
        });
      const bodySoon = DevHub.debounce(() => {
        drawList();
        const nv = vars(s.body)
          .map(v => v[0])
          .join();
        if (nv !== vs.map(v => v[0]).join()) {
          // new placeholder: redraw, then put the cursor back where it was so typing continues
          const b = $('#sn-body', el),
            had = document.activeElement === b,
            a = b.selectionStart,
            z = b.selectionEnd;
          drawMain();
          const nb = $('#sn-body', el);
          if (had && nb) {
            nb.focus();
            nb.setSelectionRange(a, z);
          }
        } else out();
      }, 300);
      $('#sn-body', el).oninput = e => {
        keep({ body: e.target.value });
        bodySoon();
      };
      $$('[data-var]', el).forEach(
        i =>
          (i.oninput = () => {
            vals[i.dataset.var] = i.value;
            out();
          }),
      );
      $('#sn-copy', el).onclick = () => {
        DevHub.copy(fill(s.body, vals), 'Snippet copied');
        s.uses = (s.uses || 0) + 1;
        if (!s.example) save(items);
      };
      $('#sn-del', el).onclick = () =>
        confirmDialog({
          title: 'Delete snippet?',
          message: `"${s.title || 'Untitled'}" is removed.`,
          onConfirm: () => {
            items = items.filter(x => x.id !== s.id);
            sel = items[0] && items[0].id;
            persist();
            drawList();
            drawMain();
          },
        });
    }
    function select(id) {
      sel = id;
      store.set('snip-sel', id);
      drawList();
      drawMain();
    }
    function newSnippet() {
      const s = { id: uid(), title: '', lang: 'shell', tags: tag ? [tag] : [], body: '', updated: Date.now() };
      items = items.filter(x => !x.example);
      items.unshift(s);
      persist();
      select(s.id);
      $('#sn-title', el).focus();
    }
    $('#sn-list', el).onclick = e => {
      const it = e.target.closest('[data-id]');
      if (it) select(it.dataset.id);
    };
    $('#sn-tags', el).onclick = e => {
      const t = e.target.closest('[data-tag]');
      if (t) {
        tag = tag === t.dataset.tag ? '' : t.dataset.tag;
        drawList();
      }
    };
    initSearchBox($('#sn-q', el));
    $('#sn-q', el).oninput = e => {
      q = e.target.value;
      drawList();
    };
    $('#sn-new', el).onclick = newSnippet;
    $('#sn-exp', el).onclick = () =>
      DevHub.download(
        `devhub-snippets-${DevHub.todayStr()}.json`,
        JSON.stringify({ app: 'devhub', kind: 'snippets', items: items.filter(s => !s.example) }, null, 2),
      );
    $('#sn-imp', el).onclick = async () => {
      const f = await DevHub.pickFile('.json');
      if (!f) return;
      try {
        const d = JSON.parse(f.text),
          // clean() fixes wrong types first, so a bad file cannot save data the list cannot draw
          inc = (d.items || d).filter(s => s && typeof s.body === 'string').map(clean);
        const have = new Set(items.map(s => s.title + '\n' + s.body));
        const add = inc
          .filter(s => !have.has(s.title + '\n' + s.body))
          .map(s => ({ ...s, id: uid(), updated: Date.now() }));
        items = items.filter(s => !s.example).concat(add);
        persist();
        drawList();
        drawMain();
        DevHub.toast(`Imported ${add.length} snippet${add.length === 1 ? '' : 's'}`);
      } catch (e) {
        DevHub.toast('Not a snippets file', 'error');
      }
    };
    ctx.onKey(e => {
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        newSnippet();
      } else if (e.key === '/') {
        e.preventDefault();
        $('#sn-q', el).focus();
      }
    });
    const off = data.on(KEY, ({ external }) => {
      if (external) {
        items = load();
        drawList();
        drawMain();
      }
    });
    if (ctx.arg) DevHub.clearArg();
    if (ctx.input != null) {
      const s = { id: uid(), title: '', lang: 'shell', tags: [], body: ctx.input, updated: Date.now() };
      items = items.filter(x => !x.example);
      items.unshift(s);
      persist();
      sel = s.id;
    }
    drawList();
    drawMain();
    return off;
  },
});
