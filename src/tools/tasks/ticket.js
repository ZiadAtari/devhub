/* =============================================================================
   TICKET DIALOG: details, rich description, checklist, work log, and the
   context panel (links to other tickets, subtasks, snippets, URLs, files,
   branches, commands, and the tickets that mention this one).
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { createEditor, wireMarkup } from '../../core/editor.js';
import { render, taskCount, toSlack, toJira } from '../../core/markup.js';
import { DB, STATUSES, PRI, LINKS, LINK_ORDER, RES, statusName, guessKind, resTitle, fmtDur, snippets, contextMarkdown } from './db.js';

const { $, $$, esc, icon, toast, modal, fmtDate, go } = DevHub;

export const hooks = { refresh() {} };
const mdOpts = () => ({ refs: id => DB.ref(id), refPattern: DB.refPattern() });
export const renderMd = src => render(src, mdOpts());
export const editorOpts = extra => Object.assign({
  refs: id => DB.ref(id), refPattern: () => DB.refPattern(),
  tickets: q => { q = q.toLowerCase(); return DB.all().filter(t => !t.archived && (!q || t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q))).sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.updated - a.updated).map(t => DB.ref(t.id)); },
  mentions: () => DB.mentions(),
}, extra);

export function chipFor(t, extra) {
  return `<span class="tk-chip${t.status === 'done' ? ' done' : ''}" data-open="${esc(t.id)}" title="${esc(statusName(t.status))}"><span class="sdot s-${t.status}"></span><span class="tid">${esc(t.id)}</span><span class="tk-chip-t">${esc(t.title || 'Untitled')}</span>${extra || ''}</span>`;
}

export function copyContext(t, fmt) {
  const md = contextMarkdown(t);
  DevHub.copy(fmt === 'slack' ? toSlack(md) : fmt === 'jira' ? toJira(md) : md, `Copied ${t.id} ${fmt === 'slack' ? 'for Slack' : fmt === 'jira' ? 'for Jira' : 'as Markdown'}`);
}

export function openTicket(id, isNew, trail) {
  const t = DB.get(id); if (!t) return toast('Ticket ' + id + ' not found', 'error');
  trail = trail || [];
  let jumping = false;
  const m = modal({
    cls: 'tk-modal',
    onClose() {
      const empty = !t.title.trim() && !t.desc.trim() && !t.checklist.length && !t.log.some(l => l.kind === 'note') && !t.links.length && !t.resources.length;
      if (isNew && empty && DB.get(t.id)) DB.remove(t.id);
      if (!jumping) hooks.refresh();
    }
  });
  // open another ticket in place of this one, with a way back
  const jump = (to, back) => {
    if (!DB.get(to)) return toast('Ticket ' + to + ' not found', 'error');
    jumping = true; m.close(); hooks.refresh();
    openTicket(to, false, back ? trail.slice(0, -1) : trail.concat(t.id));
  };
  const prev = trail[trail.length - 1];
  m.box.innerHTML = `<div class="tk">
    <div class="tk-head">
      ${prev ? `<button class="btn ghost sm" id="tk-back" title="Back to ${esc(prev)}">← ${esc(prev)}</button>` : ''}
      <span class="tid" style="font-size:12.5px">${esc(t.id)}</span><span id="tk-parent"></span><span id="tk-arch-chip"></span><div class="spacer"></div>
      <button class="btn sm" id="tk-work"></button>
      <div class="menu-wrap"><button class="btn ghost sm" id="tk-copy-btn" title="Copy this ticket with its context">${icon('copy', 14)} Copy</button>
        <div class="menu" id="tk-copy-pop" hidden>
          <button data-c="md">${icon('text')} Context as Markdown <span class="faint">(AI chats, docs, PRs)</span></button>
          <button data-c="slack">${icon('send')} Context for Slack</button>
          <button data-c="jira">${icon('tasks')} Context for Jira</button><hr>
          <button data-c="id">${icon('tag')} ID and title</button>
          <button data-c="link">${icon('link')} Link to this ticket</button>
        </div></div>
      <button class="btn ghost sm icon" data-close title="Close (Esc)">${icon('x')}</button></div>
    <input class="tk-title" placeholder="What needs to be done?" maxlength="300">
    <div class="tk-grid">
      <div class="tk-main">
        <div class="lbl">Description</div>
        <div id="tk-desc"></div>
        <div class="tk-sec"><div class="lbl">Checklist <span class="cl-progress"><div></div></span><span class="faint" id="cl-count" style="text-transform:none;letter-spacing:0"></span></div>
          <div id="cl-list"></div>
          <input class="input sm" id="cl-add" placeholder="+ Add a step and press Enter" style="width:100%;margin-top:4px"></div>
        <div class="tk-sec"><div class="lbl">Work log</div>
          <div id="note-ed"></div>
          <div class="row" style="justify-content:flex-end;margin-top:6px;gap:6px"><span class="faint" style="font-size:12px">Ctrl+Enter to add</span><button class="btn sm primary" id="note-btn">Add note</button></div>
          <div id="log-list" style="margin-top:12px"></div></div>
      </div>
      <aside class="tk-side">
        <div class="tk-fields">
          <label>Status<select class="input sm" data-f="status">${STATUSES.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>
          <label>Priority<select class="input sm" data-f="priority">${Object.entries(PRI).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label>Due<input class="input sm" type="date" data-f="due"></label>
          <label>Tags<input class="input sm" data-f="tags" placeholder="api, bug, infra" list="tk-taglist"></label>
        </div>
        <datalist id="tk-taglist">${[...new Set(DB.all().flatMap(x => x.tags))].sort().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
        <div id="tk-time" class="faint" style="font-size:12px;margin-top:8px"></div>

        <div class="tk-sec"><div class="lbl">${icon('link', 13)} Linked tickets</div>
          <div id="tk-links"></div>
          <form class="tk-addlink" id="tk-addlink">
            <select class="input sm" id="ln-type">${LINK_ORDER.filter(k => k !== 'parent').map(k => `<option value="${k}">${esc(LINKS[k].verb)}</option>`).join('')}<option value="parent">is a subtask of</option></select>
            <input class="input sm" id="ln-target" list="tk-ticketlist" placeholder="T-12 or a new title" autocomplete="off">
            <button class="btn sm" title="Add link">${icon('plus', 14)}</button>
          </form>
          <datalist id="tk-ticketlist"></datalist>
          <div class="faint tk-hint">Typing a title that doesn't exist creates a new ticket. You can also mention tickets in text, like T-12.</div>
        </div>

        <div class="tk-sec"><div class="lbl">${icon('layers', 13)} Context</div>
          <div id="tk-res"></div>
          <form class="tk-addres" id="tk-addres">
            <input class="input sm" id="res-in" placeholder="Paste a URL, path, branch, command…" autocomplete="off">
            <select class="input sm" id="res-kind" title="What is it?"><option value="">Auto</option>${Object.entries(RES).filter(([k]) => k !== 'snippet').map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>
            <button class="btn sm" title="Attach">${icon('plus', 14)}</button>
          </form>
          <form class="tk-addres" id="tk-addsnip" style="margin-top:6px">
            <input class="input sm" id="snip-in" list="tk-sniplist" placeholder="Attach a snippet…" autocomplete="off">
            <button class="btn sm" title="Attach snippet">${icon('snippet', 14)}</button>
          </form>
          <datalist id="tk-sniplist"></datalist>
        </div>

        <div class="tk-sec" id="tk-backrefs-sec"><div class="lbl">${icon('arrow', 13)} Mentioned in</div><div id="tk-backrefs"></div></div>
      </aside>
    </div>
    <div class="tk-foot"><span class="faint" id="tk-dates"></span><div class="spacer"></div>
      <button class="btn ghost sm" id="tk-archive">${icon('archive', 14)} <span></span></button>
      <button class="btn ghost sm danger" id="tk-delete">${icon('trash', 14)} Delete</button></div>
  </div>`;
  const B = m.box, title = $('.tk-title', B);
  title.value = t.title;
  $('[data-f=status]', B).value = t.status; $('[data-f=priority]', B).value = t.priority;
  $('[data-f=due]', B).value = t.due; $('[data-f=tags]', B).value = t.tags.join(', ');
  const upd = patch => { DB.update(t.id, patch); renderMeta(); };
  title.addEventListener('input', () => upd({ title: title.value }));
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); desc.focus(); } });
  $('[data-f=status]', B).addEventListener('change', e => { upd({ status: e.target.value }); renderLog(); renderWork(); });
  $('[data-f=priority]', B).addEventListener('change', e => { upd({ priority: +e.target.value }); renderLog(); });
  $('[data-f=due]', B).addEventListener('change', e => upd({ due: e.target.value }));
  $('[data-f=tags]', B).addEventListener('change', e => {
    const tags = [...new Set(e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
    e.target.value = tags.join(', '); upd({ tags });
  });
  if (prev) $('#tk-back', B).addEventListener('click', () => jump(prev, true));

  // anything rendered with data-open="ID" opens that ticket
  B.addEventListener('click', e => {
    const o = e.target.closest('[data-open]');
    if (o && !e.target.closest('button[data-unlink],button[data-link-mention]')) { e.preventDefault(); jump(o.dataset.open); }
  });

  /* ---- description ---- */
  const desc = createEditor($('#tk-desc', B), editorOpts({
    value: t.desc, mode: 'view', startEditingWhenEmpty: !!isNew, placeholder: 'Context, links, acceptance criteria, commands… Markdown, Slack and Jira formatting all work. Type # to link a ticket.',
    emptyText: 'Add a description…', onChange: v => upd({ desc: v }), onRef: id => jump(id),
    onMention: name => { m.close(); DevHub.tasks.search('@' + name); },
  }));

  /* ---- copy menu ---- */
  const cpop = $('#tk-copy-pop', B);
  $('#tk-copy-btn', B).addEventListener('click', e => { e.stopPropagation(); cpop.hidden = !cpop.hidden; });
  B.addEventListener('click', e => { if (!cpop.hidden && !e.target.closest('#tk-copy-btn')) cpop.hidden = true; });
  cpop.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'id') DevHub.copy(`${t.id}: ${t.title}`);
    else if (c === 'link') DevHub.copy(location.href.split('#')[0] + '#/tasks/' + encodeURIComponent(t.id), 'Link copied (opens this ticket in DevHub on this computer)');
    else copyContext(t, c);
  });

  /* ---- working on ---- */
  function renderWork() {
    const a = DB.active(), on = a && a.t === t;
    const w = $('#tk-work', B);
    w.className = 'btn sm' + (on ? ' tk-working' : '');
    w.innerHTML = on ? `<span class="pulse"></span> Working · ${fmtDur(Date.now() - a.since)} <span class="faint">Stop</span>` : `${icon('zap', 14)} Start working`;
    w.title = on ? 'Stop the timer' : 'Make this your current ticket: it shows in the sidebar, Ctrl+K can add notes to it, and time is tracked';
    const spent = DB.timeOn(t);
    $('#tk-time', B).textContent = spent > 6e4 ? `Time spent: ${fmtDur(spent)}` : '';
  }
  $('#tk-work', B).addEventListener('click', () => {
    const a = DB.active();
    if (a && a.t === t) DB.stopWork(); else DB.startWork(t.id);
    $('[data-f=status]', B).value = t.status; renderWork(); renderLog();
  });

  function renderMeta() {
    $('#tk-dates', B).textContent = `Created ${fmtDate(t.created)} · Updated ${DevHub.relTime(t.updated)}`;
    $('#tk-archive span', B).textContent = t.archived ? 'Unarchive' : 'Archive';
    $('#tk-arch-chip', B).innerHTML = t.archived ? '<span class="chip">Archived</span>' : '';
    const p = DB.parentOf(t);
    $('#tk-parent', B).innerHTML = p ? `<span class="faint">in</span> <a class="tref" data-open="${esc(p.id)}" href="#" title="${esc(p.title)}">${esc(p.id)}</a>` : '';
  }

  /* ---- checklist ---- */
  function renderChecklist() {
    const done = t.checklist.filter(c => c.done).length;
    $('#cl-count', B).textContent = t.checklist.length ? `${done} of ${t.checklist.length}` : '';
    $('.cl-progress', B).style.display = t.checklist.length ? '' : 'none';
    $('.cl-progress div', B).style.width = (t.checklist.length ? done / t.checklist.length * 100 : 0) + '%';
    $('#cl-list', B).innerHTML = t.checklist.map((c, i) => `<div class="cl-item${c.done ? ' done' : ''}" data-i="${i}"><input type="checkbox" ${c.done ? 'checked' : ''}><input class="cl-text" value="${esc(c.text)}"><button class="btn ghost sm icon" title="Turn into a subtask" data-sub>${icon('tree', 14)}</button><button class="btn ghost sm icon" title="Remove" data-rm>${icon('x', 14)}</button></div>`).join('');
  }
  $('#cl-list', B).addEventListener('change', e => {
    const row = e.target.closest('.cl-item'); if (!row) return; const c = t.checklist[+row.dataset.i];
    if (e.target.type === 'checkbox') c.done = e.target.checked; else c.text = e.target.value;
    upd({ checklist: t.checklist }); renderChecklist();
  });
  $('#cl-list', B).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.closest('.cl-item').dataset.i, c = t.checklist[i];
    if (b.hasAttribute('data-sub')) { // promote to a linked subtask
      const n = DB.create({ title: c.text, status: c.done ? 'done' : 'todo', priority: t.priority, tags: t.tags.slice() });
      DB.link(n.id, 'parent', t.id); t.checklist.splice(i, 1); upd({ checklist: t.checklist });
      renderChecklist(); renderLinks(); renderLog(); toast(`Created ${n.id} as a subtask`); return;
    }
    t.checklist.splice(i, 1); upd({ checklist: t.checklist }); renderChecklist();
  });
  $('#cl-list', B).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('cl-text')) { e.preventDefault(); e.target.blur(); } });
  $('#cl-add', B).addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    t.checklist.push({ text: e.target.value.trim(), done: false }); e.target.value = '';
    upd({ checklist: t.checklist }); renderChecklist();
  });

  /* ---- work log (notes use markup too) ---- */
  const addNote = () => {
    const v = noteEd.value.trim(); if (!v) return;
    t.log.push({ at: Date.now(), kind: 'note', text: v }); noteEd.set('');
    upd({ log: t.log }); renderLog(); renderBackrefs();
  };
  const noteEd = createEditor($('#note-ed', B), editorOpts({ mode: 'write', minHeight: 54, placeholder: 'What did you find or do? Paste errors in ``` blocks, mention tickets with #', onSubmit: addNote }));
  $('#note-btn', B).addEventListener('click', addNote);
  let editing = -1;
  function renderLog() {
    $('#log-list', B).innerHTML = t.log.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => l.kind === 'note'
      ? `<div class="log note" data-i="${i}"><div class="log-meta">${esc(fmtDate(l.at))}${l.edited ? ' <span class="faint">· edited</span>' : ''}<span class="spacer"></span><button class="btn ghost sm icon" data-edit title="Edit note">${icon('note', 13)}</button><button class="btn ghost sm icon" data-del title="Delete note">${icon('x', 13)}</button></div><div class="log-text md">${i === editing ? '' : renderMd(l.text)}</div></div>`
      : `<div class="log event"><div class="log-text">${esc(l.text)} <span class="faint">· ${esc(fmtDate(l.at))}</span></div></div>`).join('');
    if (editing >= 0) {
      const box = $(`.log[data-i="${editing}"] .log-text`, B); if (!box) { editing = -1; return; }
      box.classList.remove('md');
      const i = editing, holder = document.createElement('div'); box.appendChild(holder);
      const ed = createEditor(holder, editorOpts({ value: t.log[i].text, mode: 'write', minHeight: 54, onSubmit: save }));
      box.insertAdjacentHTML('beforeend', `<div class="row" style="justify-content:flex-end;gap:6px;margin-top:6px"><button class="btn sm ghost" data-cancel>Cancel</button><button class="btn sm primary" data-save>Save</button></div>`);
      function save() { const v = ed.value.trim(); if (v) { t.log[i].text = v; t.log[i].edited = Date.now(); upd({ log: t.log }); } editing = -1; renderLog(); renderBackrefs(); }
      $('[data-save]', box).onclick = save; $('[data-cancel]', box).onclick = () => { editing = -1; renderLog(); };
      ed.focus();
    }
  }
  $('#log-list', B).addEventListener('click', e => {
    const b = e.target.closest('button[data-edit],button[data-del]'); if (!b) return;
    const i = +b.closest('.log').dataset.i;
    if (b.hasAttribute('data-edit')) { editing = i; return renderLog(); }
    if (!confirm('Delete this note?')) return;
    t.log.splice(i, 1); upd({ log: t.log }); renderLog(); renderBackrefs();
  });
  wireMarkup($('#log-list', B), {
    onRef: id => jump(id),
    onToggle(line, on) { /* checkboxes inside notes */ },
  });
  $('#log-list', B).addEventListener('change', e => {
    const cb = e.target.closest('input[data-line]'); if (!cb) return;
    const i = +cb.closest('.log').dataset.i, lines = t.log[i].text.split('\n'), n = +cb.dataset.line;
    lines[n] = lines[n].replace(/\[[ xX]\]/, cb.checked ? '[x]' : '[ ]'); t.log[i].text = lines.join('\n'); upd({ log: t.log });
  });

  /* ---- linked tickets ---- */
  function renderLinks() {
    const groups = LINK_ORDER.map(type => [type, DB.linked(t, type).map(x => x.t)]).filter(([, ts]) => ts.length);
    const subs = DB.subtasks(t), subDone = subs.filter(s => s.status === 'done').length;
    $('#tk-links', B).innerHTML = groups.map(([type, ts]) => `<div class="ln-group"><div class="ln-type">${esc(LINKS[type].label)}${type === 'child' ? ` <span class="faint">${subDone}/${subs.length}</span>` : ''}</div>
        ${ts.map(o => `<div class="ln-row">${chipFor(o)}<button class="btn ghost sm icon" data-unlink="${esc(type)}" data-id="${esc(o.id)}" title="Remove link">${icon('unlink', 13)}</button></div>`).join('')}</div>`).join('')
      + `<form class="tk-subadd" id="tk-subadd"><input class="input sm" placeholder="+ Add a subtask" maxlength="300"></form>`;
    const tl = $('#tk-ticketlist', B);
    tl.innerHTML = DB.all().filter(o => o !== t && !o.archived).sort((a, b) => b.updated - a.updated).slice(0, 300).map(o => `<option value="${esc(o.id)}">${esc(o.title || 'Untitled')} · ${esc(statusName(o.status))}</option>`).join('');
  }
  $('#tk-links', B).addEventListener('click', e => {
    const b = e.target.closest('button[data-unlink]'); if (!b) return;
    e.stopPropagation();
    DB.unlink(t.id, b.dataset.unlink, b.dataset.id); renderLinks(); renderLog(); renderMeta();
  });
  $('#tk-links', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('input', e.target), v = inp.value.trim(); if (!v) return;
    const n = DB.create({ title: v, status: 'todo', priority: t.priority, tags: t.tags.slice() });
    DB.link(n.id, 'parent', t.id); renderLinks(); renderLog();
    const again = $('#tk-subadd input', B); if (again) again.focus();
    toast(`Created ${n.id}`);
  });
  $('#tk-addlink', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#ln-target', B), type = $('#ln-type', B).value, v = inp.value.trim(); if (!v) return;
    const id = (v.match(new RegExp('^#?(' + DB.refPattern() + ')\\b', 'i')) || [])[1];
    let target = id && DB.get(id);
    if (!target) {
      if (id) return toast('No ticket ' + id, 'error');
      target = DB.create({ title: v, status: 'todo' }); toast(`Created ${target.id}`);
    }
    const err = DB.link(t.id, type, target.id);
    if (err) return toast(err, 'error');
    inp.value = ''; renderLinks(); renderLog(); renderMeta();
  });

  /* ---- context items ---- */
  function renderRes() {
    const all = snippets.all();
    $('#tk-sniplist', B).innerHTML = all.map(s => `<option value="${esc(s.title || s.id)}">${esc((s.lang || '') + ' · ' + (s.body || '').split('\n')[0].slice(0, 60))}</option>`).join('');
    $('#tk-res', B).innerHTML = t.resources.map(r => {
      if (r.kind === 'snippet') {
        const s = snippets.get(r.value);
        if (!s) return `<div class="res-row missing" data-r="${esc(r.id)}">${icon('snippet', 14)}<span class="res-t faint">Snippet was deleted</span><button class="btn ghost sm icon" data-rm title="Remove">${icon('x', 13)}</button></div>`;
        return `<div class="res-snip" data-r="${esc(r.id)}"><div class="res-row">${icon('snippet', 14)}<span class="res-t" title="Open in Snippets"><a href="#" data-snip="${esc(s.id)}">${esc(s.title || 'Untitled snippet')}</a> <span class="faint">${esc(s.lang || '')}</span></span>
          <button class="btn ghost sm icon" data-copy-v title="Copy">${icon('copy', 13)}</button><button class="btn ghost sm icon" data-rm title="Remove">${icon('x', 13)}</button></div>
          <pre class="res-code">${esc((s.body || '').split('\n').slice(0, 6).join('\n'))}${(s.body || '').split('\n').length > 6 ? '\n…' : ''}</pre></div>`;
      }
      const label = r.title || resTitle(r.kind, r.value);
      const main = r.kind === 'url' ? `<a href="${esc(r.value)}" target="_blank" rel="noopener noreferrer" title="${esc(r.value)}">${esc(label)}</a>` : `<span class="${r.kind === 'text' ? '' : 'mono'}" title="${esc(r.value)}">${esc(label)}</span>`;
      return `<div class="res-row" data-r="${esc(r.id)}">${icon(RES[r.kind].icon, 14)}<span class="res-t">${main}</span>
        ${r.kind === 'cmd' || r.kind === 'text' ? `<button class="btn ghost sm icon" data-tosnip title="Save to Snippets">${icon('snippet', 13)}</button>` : ''}
        <button class="btn ghost sm icon" data-rename title="Rename">${icon('note', 13)}</button>
        <button class="btn ghost sm icon" data-copy-v title="Copy ${esc(RES[r.kind].label.toLowerCase())}">${icon('copy', 13)}</button>
        <button class="btn ghost sm icon" data-rm title="Remove">${icon('x', 13)}</button></div>`;
    }).join('') || '<div class="faint tk-hint" style="margin:0 0 6px">PRs, docs, log files, branches, the command that reproduces the bug, saved snippets: keep what you need for this ticket in one place.</div>';
  }
  $('#tk-res', B).addEventListener('click', e => {
    const sn = e.target.closest('[data-snip]'); if (sn) { e.preventDefault(); m.close(); go('snippets', sn.dataset.snip); return; }
    const b = e.target.closest('button'); if (!b) return;
    const r = t.resources.find(x => x.id === b.closest('[data-r]').dataset.r); if (!r) return;
    if (b.hasAttribute('data-rm')) { DB.removeResource(t.id, r.id); return renderRes(); }
    if (b.hasAttribute('data-copy-v')) { const s = r.kind === 'snippet' && snippets.get(r.value); return DevHub.copy(s ? s.body : r.value.replace(/^\$\s+/, '')); }
    if (b.hasAttribute('data-rename')) { const v = prompt('Name for this item (leave empty to show the value):', r.title || ''); if (v == null) return; r.title = v.trim(); upd({ resources: t.resources }); return renderRes(); }
    if (b.hasAttribute('data-tosnip')) {
      const s = snippets.add({ title: r.title || `${t.id}: ${resTitle(r.kind, r.value).slice(0, 60)}`, lang: r.kind === 'cmd' ? 'shell' : 'text', tags: t.tags.slice(), body: r.value.replace(/^\$\s+/, '') });
      r.kind = 'snippet'; r.value = s.id; r.title = ''; upd({ resources: t.resources }); renderRes(); toast('Saved to Snippets');
    }
  });
  $('#tk-addres', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#res-in', B), v = inp.value.trim(); if (!v) return;
    // "label | value" sets a name
    const mm = v.match(/^(.{1,80}?)\s+\|\s+(\S.*)$/);
    if (DB.addResource(t.id, mm ? { title: mm[1], value: mm[2], kind: $('#res-kind', B).value } : { value: v, kind: $('#res-kind', B).value })) { inp.value = ''; renderRes(); renderLog(); }
  });
  $('#res-in', B).addEventListener('input', e => { const k = guessKind(e.target.value); $('#res-kind', B).options[0].textContent = e.target.value.trim() ? `Auto: ${RES[k].label}` : 'Auto'; });
  $('#tk-addsnip', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#snip-in', B), v = inp.value.trim(); if (!v) return;
    const all = snippets.all(), s = all.find(x => x.title === v) || all.find(x => x.id === v) || all.find(x => (x.title || '').toLowerCase().includes(v.toLowerCase()));
    if (!s) return toast(all.length ? 'No snippet called ' + v : 'No saved snippets yet. Add one in Snippets, or use "Save to Snippets" on a command here.', 'error');
    if (DB.addResource(t.id, { kind: 'snippet', value: s.id })) { inp.value = ''; renderRes(); renderLog(); }
  });

  /* ---- backlinks ---- */
  function renderBackrefs() {
    const linkedIds = new Set(t.links.map(l => l.id));
    const refs = DB.mentionedIn(t.id);
    $('#tk-backrefs-sec', B).hidden = !refs.length;
    $('#tk-backrefs', B).innerHTML = refs.map(o => `<div class="ln-row">${chipFor(o)}${linkedIds.has(o.id) ? '' : `<button class="btn ghost sm icon" data-link-mention="${esc(o.id)}" title="Add as a 'relates to' link">${icon('link', 13)}</button>`}</div>`).join('');
  }
  $('#tk-backrefs', B).addEventListener('click', e => {
    const b = e.target.closest('[data-link-mention]'); if (!b) return;
    e.stopPropagation(); const err = DB.link(t.id, 'relates', b.dataset.linkMention); if (err) toast(err, 'error');
    renderLinks(); renderBackrefs(); renderLog();
  });

  $('#tk-archive', B).addEventListener('click', () => { upd({ archived: !t.archived }); toast(t.archived ? 'Archived' : 'Unarchived'); m.close(); });
  $('#tk-delete', B).addEventListener('click', () => {
    const n = t.links.length;
    if (confirm(`Delete ${t.id} permanently?${n ? `\n\nIts ${n} link${n === 1 ? '' : 's'} to other tickets will be removed too.` : ''}`)) { DB.remove(t.id); m.close(); toast('Deleted ' + t.id); }
  });

  renderMeta(); renderChecklist(); renderLog(); renderLinks(); renderRes(); renderBackrefs(); renderWork();
  const tick = setInterval(() => { if (!document.body.contains(B)) return clearInterval(tick); renderWork(); }, 30000);
  if (isNew) title.focus();
}
