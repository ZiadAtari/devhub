/* =============================================================================
   TICKET DIALOG: details, rich description, checklist, notes and history,
   and the side panel (properties, linked tickets, context, mentions).
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { confirmDialog, promptDialog } from '../../core/ui.js';
import { createEditor, wireMarkup } from '../../lib/editor.js';
import { render, toSlack, toJira, safeUrl } from '../../lib/markup.js';
import {
  DB,
  PRI,
  LINKS,
  LINK_ORDER,
  RES,
  statusName,
  guessKind,
  resTitle,
  fmtDur,
  snippets,
  contextMarkdown,
  normalizePeople,
} from './db.js';

const { $, esc, icon, toast, modal, fmtDate, go } = DevHub;

export const hooks = { refresh() {} };
// Text typed into a ticket but not added yet. Kept while the page is open, so closing the dialog loses nothing.
export const drafts = new Map();
const DRAFT_INPUTS = ['#cl-add', '#tk-subadd input', '#ln-target', '#res-in', '#res-name'];
const mdOpts = () => ({ refs: id => DB.ref(id), refPattern: DB.refPattern() });
export const renderMd = src => render(src, mdOpts());
export const editorOpts = extra =>
  Object.assign(
    {
      refs: id => DB.ref(id),
      refPattern: () => DB.refPattern(),
      tickets: q => {
        q = q.toLowerCase();
        return DB.all()
          .filter(t => !t.archived && (!q || t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)))
          .sort((a, b) => DB.isDone(a) - DB.isDone(b) || b.updated - a.updated)
          .map(t => DB.ref(t.id));
      },
      mentions: () => DB.mentions(),
    },
    extra,
  );

export function chipFor(t) {
  return `<button type="button" class="tk-chip${DB.isDone(t) ? ' done' : ''}" data-open="${esc(t.id)}" title="${esc(t.id + ' · ' + statusName(t.status))}"><span class="sdot s-${esc(t.status)} sr-${esc(DB.roleOf(t))}"></span><span class="tid">${esc(t.id)}</span><span class="tk-chip-t">${esc(t.title || 'Untitled')}</span></button>`;
}

export function copyContext(t, fmt) {
  const md = contextMarkdown(t);
  DevHub.copy(
    fmt === 'slack' ? toSlack(md) : fmt === 'jira' ? toJira(md) : md,
    `Copied ${t.id} ${fmt === 'slack' ? 'for Slack' : fmt === 'jira' ? 'for Jira' : 'as Markdown'}`,
  );
}

// "3 updates" lines that open to show the history between notes
function historyHTML(evs) {
  if (evs.length === 1)
    return `<div class="hist one"><span class="hist-dot"></span>${esc(evs[0].text)} <span class="faint">· ${esc(DevHub.relTime(evs[0].at))}</span></div>`;
  const latest = evs[evs.length - 1];
  return `<details class="hist"><summary><span class="hist-dot"></span>${evs.length} updates <span class="faint">· latest ${esc(DevHub.relTime(latest.at))}: ${esc(latest.text)}</span></summary>
    ${evs
      .slice()
      .reverse()
      .map(e => `<div class="hist-row">${esc(e.text)} <span class="faint">· ${esc(fmtDate(e.at))}</span></div>`)
      .join('')}</details>`;
}

export function openTicket(id, isNew, trail) {
  const t = DB.get(id);
  if (!t) return toast('Ticket ' + id + ' not found', 'error');
  trail = trail || [];
  let jumping = false,
    saveDraft = () => {},
    unwatch = () => {};
  const opened = JSON.stringify([t.status, t.priority, t.due, t.tags]);
  const m = modal({
    cls: 'tk-modal',
    onClose() {
      unwatch();
      saveDraft();
      const empty =
        !drafts.has(t.id) &&
        JSON.stringify([t.status, t.priority, t.due, t.tags]) === opened &&
        !t.title.trim() &&
        !t.desc.trim() &&
        !t.checklist.length &&
        !t.people.length &&
        !t.log.some(l => l.kind === 'note') &&
        !t.links.length &&
        !t.resources.length;
      if (isNew && empty && DB.get(t.id) === t) DB.remove(t.id);
      if (!jumping) hooks.refresh();
    },
  });
  // open another ticket in place of this one, with a way back
  const jump = to => {
    if (!DB.get(to)) return toast('Ticket ' + to + ' not found', 'error');
    const back = trail[trail.length - 1] === to;
    jumping = true;
    m.close();
    hooks.refresh();
    openTicket(to, false, back ? trail.slice(0, -1) : trail.concat(t.id));
  };
  const prev = trail[trail.length - 1];
  // .tk-boot keeps the side panel and the checklist/activity sections out of the first frame, so
  // the title and description paint (and take typing) about 60 ms sooner at 6x CPU. They appear
  // in the next frame, under the dialog's fade-in.
  m.box.innerHTML = `<div class="tk tk-boot">
    <div class="tk-head">
      ${prev ? `<button class="btn ghost sm" id="tk-back" title="Back to ${esc(prev)}">← ${esc(prev)}</button><span class="tk-crumb-sep">/</span>` : ''}
      <span id="tk-parent"></span><span class="tid tk-id">${esc(t.id)}</span><span id="tk-arch-chip"></span>
      <div class="spacer"></div>
      <button class="btn tk-work" id="tk-work"></button>
      <div class="menu-wrap"><button type="button" class="btn ghost sm icon" id="tk-copy-btn" title="Copy" aria-label="Copy ticket" aria-haspopup="menu" aria-expanded="false">${icon('copy', 15)}</button>
        <div class="menu" id="tk-copy-pop" role="menu" hidden>
          <div class="menu-note">Copy with links, context and recent notes</div>
          <button data-c="md">${icon('text')} As Markdown</button>
          <button data-c="slack">${icon('send')} For Slack</button>
          <button data-c="jira">${icon('tasks')} For Jira</button><hr>
          <button data-c="id">${icon('tag')} ID and title</button>
          <button data-c="link">${icon('link')} Link to this ticket</button>
        </div></div>
      <div class="menu-wrap"><button type="button" class="btn ghost sm icon" id="tk-more-btn" title="More" aria-label="More ticket actions" aria-haspopup="menu" aria-expanded="false">${icon('more', 15)}</button>
        <div class="menu" id="tk-more-pop" role="menu" hidden>
          <button id="tk-archive">${icon('archive')} <span></span></button>
          <button id="tk-delete" class="danger">${icon('trash')} Delete</button>
        </div></div>
      <button type="button" class="btn ghost sm icon" data-close title="Close (Esc)" aria-label="Close">${icon('x', 16)}</button></div>
    <textarea class="tk-title" placeholder="Untitled" maxlength="300" rows="1"></textarea>
    <div class="tk-grid">
      <div class="tk-main">
        <div id="tk-desc" class="tk-desc"></div>
        <section class="tk-sec" id="cl-sec"><div class="tk-sec-h"><span class="lbl">Checklist</span><span class="cl-progress"><div></div></span><span class="faint tk-count" id="cl-count"></span></div>
          <div id="cl-list"></div>
          <input class="tk-inline-add" id="cl-add" placeholder="+ Add a step"></section>
        <section class="tk-sec"><div class="tk-sec-h"><span class="lbl">Activity</span></div>
          <div id="note-ed"></div>
          <div id="log-list"></div></section>
      </div>
      <aside class="tk-side">
        <div class="props">
          <label class="prop"><span>Status</span><select class="ghost-in" data-f="status">${DB.columns()
            .map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`)
            .join('')}</select></label>
          <label class="prop"><span>Priority</span><select class="ghost-in" data-f="priority">${Object.entries(PRI)
            .map(([k, v]) => `<option value="${k}">${v}</option>`)
            .join('')}</select></label>
          <label class="prop"><span>Due</span><input class="ghost-in" type="date" data-f="due"></label>
          <label class="prop"><span>Tags</span><input class="ghost-in" data-f="tags" placeholder="None" list="tk-taglist"></label>
          <label class="prop"><span>People</span><input class="ghost-in" data-f="people" placeholder="None" list="tk-peoplelist"></label>
          <div class="prop" id="tk-time-row" hidden><span>Time</span><b id="tk-time"></b></div>
        </div>
        <datalist id="tk-taglist">${[...new Set(DB.all().flatMap(x => x.tags))]
          .sort()
          .map(g => `<option value="${esc(g)}">`)
          .join('')}</datalist>
        <datalist id="tk-peoplelist">${DB.people()
          .map(p => `<option value="${esc(p)}">`)
          .join('')}</datalist>

        <section class="side-sec"><div class="side-h"><span>Linked tickets</span><button type="button" class="btn ghost sm icon" data-toggle="tk-addlink" title="Link a ticket" aria-label="Link a ticket">${icon('plus', 15)}</button></div>
          <form class="side-form" id="tk-addlink" hidden>
            <select class="input sm" id="ln-type">${LINK_ORDER.map(k => `<option value="${k}">${esc(k === 'child' ? 'has subtask' : LINKS[k].verb)}</option>`).join('')}</select>
            <div class="side-form-row"><input class="input sm" id="ln-target" list="tk-ticketlist" placeholder="T-12 or a new title" autocomplete="off"><button class="btn sm primary">Link</button></div>
          </form>
          <datalist id="tk-ticketlist"></datalist>
          <div id="tk-links"></div>
          <form id="tk-subadd"><input class="tk-inline-add" placeholder="+ Add a subtask" maxlength="300"></form>
        </section>

        <section class="side-sec"><div class="side-h"><span>Context</span><button type="button" class="btn ghost sm icon" data-toggle="tk-addres" title="Attach a link, file, branch, command or snippet" aria-label="Attach context">${icon('plus', 15)}</button></div>
          <form class="side-form" id="tk-addres" hidden>
            <div class="side-form-row"><input class="input sm" id="res-in" placeholder="URL, path, branch, command…" list="tk-sniplist" autocomplete="off"><button class="btn sm primary">Add</button></div>
            <div class="side-form-row"><select class="input sm" id="res-kind"><option value="">Detect type</option>${Object.entries(
              RES,
            )
              .map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`)
              .join('')}</select><input class="input sm" id="res-name" placeholder="Name (optional)"></div>
          </form>
          <datalist id="tk-sniplist"></datalist>
          <div id="tk-res"></div>
        </section>

        <section class="side-sec" id="tk-backrefs-sec"><div class="side-h"><span>Mentioned in</span></div><div id="tk-backrefs"></div></section>
        <div class="faint tk-dates" id="tk-dates"></div>
      </aside>
    </div>
  </div>`;
  const B = m.box,
    title = $('.tk-title', B);
  const growTitle = () => {
    title.style.height = 'auto';
    title.style.height = title.scrollHeight + 'px';
  };
  title.value = t.title;
  requestAnimationFrame(growTitle);
  $('[data-f=status]', B).value = t.status;
  $('[data-f=priority]', B).value = t.priority;
  $('[data-f=due]', B).value = t.due;
  $('[data-f=tags]', B).value = t.tags.join(', ');
  $('[data-f=people]', B).value = t.people.join(', ');
  $('[data-f=people]', B).title = t.people.join(', ');
  const upd = patch => {
    DB.update(t.id, patch);
    renderMeta();
  };
  title.addEventListener('input', () => {
    title.value = title.value.replace(/\n/g, ' ');
    growTitle();
    upd({ title: title.value });
  });
  title.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      desc.focus();
    }
  });
  $('[data-f=status]', B).addEventListener('change', e => {
    upd({ status: e.target.value });
    renderLog();
    renderWork();
  });
  $('[data-f=priority]', B).addEventListener('change', e => {
    upd({ priority: +e.target.value });
    renderLog();
  });
  const dueEl = $('[data-f=due]', B),
    dueEmpty = () => dueEl.classList.toggle('empty', !dueEl.value);
  dueEl.addEventListener('change', e => {
    upd({ due: e.target.value });
    dueEmpty();
  });
  dueEmpty();
  $('[data-f=tags]', B).addEventListener('change', e => {
    const tags = [
      ...new Set(
        e.target.value
          .split(',')
          .map(s => s.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    e.target.value = tags.join(', ');
    upd({ tags });
  });
  $('[data-f=people]', B).addEventListener('change', e => {
    const people = normalizePeople(e.target.value);
    e.target.value = people.join(', ');
    e.target.title = people.join(', ');
    upd({ people });
  });
  if (prev) $('#tk-back', B).addEventListener('click', () => jump(prev));

  // anything rendered with data-open="ID" opens that ticket
  B.addEventListener('click', e => {
    const o = e.target.closest('[data-open]');
    if (o && !e.target.closest('button[data-unlink],button[data-link-mention]')) {
      e.preventDefault();
      jump(o.dataset.open);
    }
  });
  // "+" buttons open their small forms
  B.addEventListener('click', e => {
    const b = e.target.closest('[data-toggle]');
    if (!b) return;
    const f = $('#' + b.dataset.toggle, B);
    f.hidden = !f.hidden;
    b.classList.toggle('on', !f.hidden);
    if (!f.hidden) $('input', f).focus();
  });
  // menus
  const menus = [
    ['#tk-copy-btn', '#tk-copy-pop'],
    ['#tk-more-btn', '#tk-more-pop'],
  ];
  const syncMenuAria = () => {
    menus.forEach(([btn, pop]) => {
      const b = $(btn, B),
        p = $(pop, B);
      if (b && p) b.setAttribute('aria-expanded', String(!p.hidden));
    });
  };
  B.addEventListener('click', e => {
    menus.forEach(([btn, pop]) => {
      const p = $(pop, B);
      if (e.target.closest(btn)) p.hidden = !p.hidden;
      else if (!e.target.closest(pop)) p.hidden = true;
    });
    syncMenuAria();
  });
  B.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape') return;
      const open = menus.find(([, pop]) => {
        const p = $(pop, B);
        return p && !p.hidden;
      });
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      $(open[1], B).hidden = true;
      syncMenuAria();
      $(open[0], B)?.focus();
    },
    true,
  );

  /* ---- description ---- */
  let shownDesc = t.desc;
  const desc = createEditor(
    $('#tk-desc', B),
    editorOpts({
      value: t.desc,
      placeholder: 'Add a description…  Type # to link a ticket, - for a list, [ ] for a checklist',
      onChange: v => {
        shownDesc = v;
        upd({ desc: v });
      },
      onRef: id => jump(id),
      onMention: name => {
        m.close();
        DevHub.tasks.search('@' + name);
      },
    }),
  );

  /* ---- copy menu ---- */
  $('#tk-copy-pop', B).addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    $('#tk-copy-pop', B).hidden = true;
    syncMenuAria();
    const c = b.dataset.c;
    if (c === 'id') DevHub.copy(`${t.id}: ${t.title}`);
    else if (c === 'link')
      DevHub.copy(
        location.href.split('#')[0] + '#/tasks/' + encodeURIComponent(t.id),
        'Link copied. It opens this ticket in DevHub on this computer.',
      );
    else copyContext(t, c);
  });

  /* ---- working on ---- */
  function renderWork() {
    const a = DB.active(),
      on = a && a.t === t;
    const w = $('#tk-work', B);
    w.classList.toggle('on', !!on);
    w.innerHTML = on
      ? `<span class="pulse"></span><span>${fmtDur(Date.now() - a.since)}</span><span class="tk-work-stop">Stop</span>`
      : `${icon('zap', 14)}<span>Start working</span>`;
    w.title = on ? 'Stop the timer' : 'Pin this ticket in the sidebar and track time on it';
    const spent = DB.timeOn(t);
    $('#tk-time-row', B).hidden = spent < 6e4;
    $('#tk-time', B).textContent = fmtDur(spent);
  }
  $('#tk-work', B).addEventListener('click', () => {
    const a = DB.active();
    if (a && a.t === t) DB.stopWork();
    else DB.startWork(t.id);
    $('[data-f=status]', B).value = t.status;
    renderWork();
    renderLog();
  });

  function renderMeta() {
    $('#tk-dates', B).textContent = `Created ${fmtDate(t.created)} · updated ${DevHub.relTime(t.updated)}`;
    $('#tk-archive span', B).textContent = t.archived ? 'Unarchive' : 'Archive';
    $('#tk-arch-chip', B).innerHTML = t.archived ? '<span class="chip">Archived</span>' : '';
    const p = DB.parentOf(t);
    $('#tk-parent', B).innerHTML = p
      ? `<a class="tk-crumb" data-open="${esc(p.id)}" href="#" title="${esc(p.title)}"><span class="tid">${esc(p.id)}</span> ${esc((p.title || 'Untitled').slice(0, 40))}</a><span class="tk-crumb-sep">/</span>`
      : '';
  }

  /* ---- checklist ---- */
  function renderChecklist() {
    const done = t.checklist.filter(c => c.done).length;
    $('#cl-count', B).textContent = t.checklist.length ? `${done}/${t.checklist.length}` : '';
    $('.cl-progress', B).style.display = t.checklist.length ? '' : 'none';
    $('.cl-progress div', B).style.width = (t.checklist.length ? (done / t.checklist.length) * 100 : 0) + '%';
    $('#cl-list', B).innerHTML = t.checklist
      .map(
        (c, i) =>
          `<div class="cl-item${c.done ? ' done' : ''}" data-i="${i}"><input type="checkbox" ${c.done ? 'checked' : ''}><input class="cl-text" value="${esc(c.text)}"><button type="button" class="btn ghost sm icon" title="Make it a subtask" aria-label="Make subtask" data-sub>${icon('tree', 14)}</button><button type="button" class="btn ghost sm icon" title="Remove" aria-label="Remove checklist item" data-rm>${icon('x', 14)}</button></div>`,
      )
      .join('');
  }
  $('#cl-list', B).addEventListener('change', e => {
    const row = e.target.closest('.cl-item');
    if (!row) return;
    const c = t.checklist[+row.dataset.i];
    if (e.target.type === 'checkbox') c.done = e.target.checked;
    else c.text = e.target.value;
    upd({ checklist: t.checklist });
    renderChecklist();
  });
  $('#cl-list', B).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const i = +b.closest('.cl-item').dataset.i,
      c = t.checklist[i];
    if (b.hasAttribute('data-sub')) {
      // promote to a linked subtask
      const n = DB.create({
        title: c.text,
        status: c.done ? DB.defaultStatus('done') : DB.defaultStatus('todo'),
        priority: t.priority,
        tags: t.tags.slice(),
      });
      DB.link(n.id, 'parent', t.id);
      t.checklist.splice(i, 1);
      upd({ checklist: t.checklist });
      renderChecklist();
      renderLinks();
      renderLog();
      toast(`${n.id} created as a subtask`);
      return;
    }
    t.checklist.splice(i, 1);
    upd({ checklist: t.checklist });
    renderChecklist();
  });
  $('#cl-list', B).addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.classList.contains('cl-text')) {
      e.preventDefault();
      e.target.blur();
    }
  });
  $('#cl-add', B).addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    t.checklist.push({ text: e.target.value.trim(), done: false });
    e.target.value = '';
    upd({ checklist: t.checklist });
    renderChecklist();
  });

  /* ---- activity: notes, with the history between them folded ---- */
  const addNote = () => {
    const v = noteEd.value.trim();
    if (!v) return;
    t.log.push({ at: Date.now(), kind: 'note', text: v });
    noteEd.set('');
    upd({ log: t.log });
    renderLog();
    renderBackrefs();
  };
  const noteEd = createEditor(
    $('#note-ed', B),
    editorOpts({
      bar: 'always',
      submitLabel: 'Add note',
      placeholder: 'Add a note: what you found, tried or decided',
      onSubmit: addNote,
      onRef: id => jump(id),
    }),
  );
  let editing = -1;
  function renderLog() {
    const out = [];
    let run = [];
    const flush = () => {
      if (run.length) out.push(historyHTML(run));
      run = [];
    };
    t.log
      .map((l, i) => ({ l, i }))
      .reverse()
      .forEach(({ l, i }) => {
        if (l.kind !== 'note') {
          run.unshift(l);
          return;
        }
        flush();
        out.push(
          `<div class="note" data-i="${i}"><div class="note-meta">${esc(fmtDate(l.at))}${l.edited ? ' · edited' : ''}<span class="spacer"></span><button type="button" class="btn ghost sm icon" data-edit title="Edit" aria-label="Edit note">${icon('note', 13)}</button><button type="button" class="btn ghost sm icon" data-del title="Delete" aria-label="Delete note">${icon('trash', 13)}</button></div><div class="note-body md">${i === editing ? '' : renderMd(l.text)}</div></div>`,
        );
      });
    flush();
    $('#log-list', B).innerHTML = out.join('');
    if (editing >= 0) {
      const box = $(`.note[data-i="${editing}"] .note-body`, B);
      if (!box) {
        editing = -1;
        return;
      }
      box.classList.remove('md');
      const i = editing,
        holder = document.createElement('div');
      box.appendChild(holder);
      const ed = createEditor(
        holder,
        editorOpts({ value: t.log[i].text, bar: 'always', submitLabel: 'Save', onSubmit: save }),
      );
      box.insertAdjacentHTML('beforeend', `<button class="btn sm ghost note-cancel" data-cancel>Cancel</button>`);
      function save() {
        const v = ed.value.trim();
        if (v) {
          t.log[i].text = v;
          t.log[i].edited = Date.now();
          upd({ log: t.log });
        }
        editing = -1;
        renderLog();
        renderBackrefs();
      }
      $('[data-cancel]', box).onclick = () => {
        editing = -1;
        renderLog();
      };
      ed.focus();
    }
  }
  $('#log-list', B).addEventListener('click', e => {
    const b = e.target.closest('button[data-edit],button[data-del]');
    if (!b) return;
    const i = +b.closest('.note').dataset.i;
    if (b.hasAttribute('data-edit')) {
      editing = i;
      return renderLog();
    }
    const entry = t.log[i];
    confirmDialog({
      title: 'Delete this note?',
      message: 'The note is removed from the ticket.',
      onConfirm: () => {
        const at = t.log.indexOf(entry);
        if (at < 0) return;
        t.log.splice(at, 1);
        upd({ log: t.log });
        renderLog();
        renderBackrefs();
      },
    });
  });
  wireMarkup($('#log-list', B), { onRef: id => jump(id) });
  $('#log-list', B).addEventListener('change', e => {
    // checkboxes inside notes
    const cb = e.target.closest('input[data-line]');
    if (!cb) return;
    const i = +cb.closest('.note').dataset.i,
      lines = t.log[i].text.split('\n'),
      n = +cb.dataset.line;
    lines[n] = lines[n].replace(/\[[ xX]\]/, cb.checked ? '[x]' : '[ ]');
    t.log[i].text = lines.join('\n');
    upd({ log: t.log });
  });

  /* ---- linked tickets ---- */
  function renderLinks() {
    const groups = LINK_ORDER.map(type => [type, DB.linked(t, type).map(x => x.t)]).filter(([, ts]) => ts.length);
    const subs = DB.subtasks(t),
      subDone = subs.filter(s => DB.isDone(s)).length;
    $('#tk-links', B).innerHTML = groups
      .map(
        ([
          type,
          ts,
        ]) => `<div class="ln-group"><div class="ln-type">${esc(LINKS[type].label)}${type === 'child' ? `<span class="ln-prog"><i style="width:${(subDone / subs.length) * 100}%"></i></span><span class="faint">${subDone}/${subs.length}</span>` : ''}</div>
        ${ts.map(o => `<div class="ln-row">${chipFor(o)}<button type="button" class="btn ghost sm icon" data-unlink="${esc(type)}" data-id="${esc(o.id)}" title="Remove link" aria-label="Remove link">${icon('x', 13)}</button></div>`).join('')}</div>`,
      )
      .join('');
    $('#tk-ticketlist', B).innerHTML = DB.all()
      .filter(o => o !== t && !o.archived)
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 300)
      .map(o => `<option value="${esc(o.id)}">${esc(o.title || 'Untitled')} · ${esc(statusName(o.status))}</option>`)
      .join('');
  }
  $('#tk-links', B).addEventListener('click', e => {
    const b = e.target.closest('button[data-unlink]');
    if (!b) return;
    e.stopPropagation();
    DB.unlink(t.id, b.dataset.unlink, b.dataset.id);
    renderLinks();
    renderLog();
    renderMeta();
  });
  $('#tk-subadd', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('input', e.target),
      v = inp.value.trim();
    if (!v) return;
    const n = DB.create({ title: v, status: DB.defaultStatus('todo'), priority: t.priority, tags: t.tags.slice() });
    DB.link(n.id, 'parent', t.id);
    inp.value = '';
    renderLinks();
    renderLog();
    inp.focus();
  });
  $('#tk-addlink', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#ln-target', B),
      type = $('#ln-type', B).value,
      v = inp.value.trim();
    if (!v) return;
    const id = (v.match(new RegExp('^#?(' + DB.refPattern() + ')\\b', 'i')) || [])[1];
    let target = id && DB.get(id);
    if (!target) {
      if (id) return toast('No ticket ' + id, 'error');
      target = DB.create({ title: v, status: DB.defaultStatus('todo') });
      toast(`${target.id} created`);
    }
    const err = DB.link(t.id, type, target.id);
    if (err) return toast(err, 'error');
    inp.value = '';
    renderLinks();
    renderLog();
    renderMeta();
  });

  /* ---- context ---- */
  function renderRes() {
    $('#tk-sniplist', B).innerHTML = snippets
      .all()
      .map(s => `<option value="${esc(s.title || s.id)}">Snippet · ${esc(s.lang || '')}</option>`)
      .join('');
    $('#tk-res', B).innerHTML =
      t.resources
        .map(r => {
          const tools = extra =>
            `<span class="res-tools">${extra || ''}<button type="button" class="btn ghost sm icon" data-copy-v title="Copy" aria-label="Copy attachment">${icon('copy', 13)}</button><button type="button" class="btn ghost sm icon" data-rm title="Remove" aria-label="Remove attachment">${icon('x', 13)}</button></span>`;
          if (r.kind === 'snippet') {
            const s = snippets.get(r.value);
            if (!s)
              return `<div class="res" data-r="${esc(r.id)}"><span class="res-ic">${icon('snippet', 14)}</span><div class="res-main faint">Deleted snippet</div><span class="res-tools"><button type="button" class="btn ghost sm icon" data-rm title="Remove" aria-label="Remove attachment">${icon('x', 13)}</button></span></div>`;
            return `<div class="res" data-r="${esc(r.id)}"><span class="res-ic">${icon('snippet', 14)}</span><div class="res-main"><a href="#" data-snip="${esc(s.id)}" class="res-name">${esc(s.title || 'Untitled snippet')}</a>
          <pre class="res-code">${esc((s.body || '').split('\n').slice(0, 4).join('\n'))}${(s.body || '').split('\n').length > 4 ? '\n…' : ''}</pre></div>${tools()}</div>`;
          }
          const name = r.title || resTitle(r.kind, r.value);
          const sub = r.title || name !== r.value ? r.value : '';
          const main =
            r.kind === 'url' && safeUrl(r.value)
              ? `<a class="res-name" href="${esc(safeUrl(r.value))}" target="_blank" rel="noopener noreferrer">${esc(name)}</a>`
              : `<span class="res-name${r.kind === 'text' ? '' : ' mono'}">${esc(name)}</span>`;
          return `<div class="res" data-r="${esc(r.id)}" title="${esc(r.value)}"><span class="res-ic">${icon(RES[r.kind].icon, 14)}</span><div class="res-main">${main}${sub && r.kind !== 'url' ? `<span class="res-sub">${esc(sub)}</span>` : ''}</div>
        ${tools((r.kind === 'cmd' || r.kind === 'text' ? `<button type="button" class="btn ghost sm icon" data-tosnip title="Save to Snippets" aria-label="Save to Snippets">${icon('snippet', 13)}</button>` : '') + `<button type="button" class="btn ghost sm icon" data-rename title="Rename" aria-label="Rename attachment">${icon('note', 13)}</button>`)}</div>`;
        })
        .join('') || '<div class="side-empty">Nothing attached</div>';
  }
  $('#tk-res', B).addEventListener('click', e => {
    const sn = e.target.closest('[data-snip]');
    if (sn) {
      e.preventDefault();
      m.close();
      go('snippets', sn.dataset.snip);
      return;
    }
    const b = e.target.closest('button');
    if (!b) return;
    const r = t.resources.find(x => x.id === b.closest('[data-r]').dataset.r);
    if (!r) return;
    if (b.hasAttribute('data-rm')) {
      DB.removeResource(t.id, r.id);
      renderRes();
      renderLog();
      return;
    }
    if (b.hasAttribute('data-copy-v')) {
      const s = r.kind === 'snippet' && snippets.get(r.value);
      return DevHub.copy(s ? s.body : r.value.replace(/^\$\s+/, ''));
    }
    if (b.hasAttribute('data-rename')) {
      return promptDialog({
        title: 'Name this context item',
        message: 'Leave empty to show the value.',
        value: r.title || '',
        onConfirm: v => {
          r.title = v.trim();
          upd({ resources: t.resources });
          renderRes();
        },
      });
    }
    if (b.hasAttribute('data-tosnip')) {
      const s = snippets.add({
        title: r.title || `${t.id}: ${resTitle(r.kind, r.value).slice(0, 60)}`,
        lang: r.kind === 'cmd' ? 'shell' : 'text',
        tags: t.tags.slice(),
        body: r.value.replace(/^\$\s+/, ''),
      });
      r.kind = 'snippet';
      r.value = s.id;
      r.title = '';
      upd({ resources: t.resources });
      renderRes();
      toast('Saved to Snippets');
    }
  });
  $('#tk-addres', B).addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#res-in', B),
      v = inp.value.trim();
    if (!v) return;
    let kind = $('#res-kind', B).value;
    const all = snippets.all(),
      snip =
        (!kind || kind === 'snippet') &&
        (all.find(x => x.title === v) ||
          (kind === 'snippet' && all.find(x => (x.title || '').toLowerCase().includes(v.toLowerCase()))));
    if (kind === 'snippet' && !snip) return toast('No snippet called ' + v, 'error');
    const r = snip ? { kind: 'snippet', value: snip.id } : { value: v, kind, title: $('#res-name', B).value };
    if (DB.addResource(t.id, r)) {
      inp.value = '';
      $('#res-name', B).value = '';
      $('#res-kind', B).value = '';
      $('#res-kind', B).options[0].textContent = 'Detect type';
      renderRes();
      renderLog();
    }
  });
  $('#res-in', B).addEventListener('input', e => {
    const v = e.target.value.trim(),
      isSnip = snippets.all().some(x => x.title === v);
    $('#res-kind', B).options[0].textContent = v
      ? `Detected: ${isSnip ? 'Snippet' : RES[guessKind(v)].label}`
      : 'Detect type';
  });

  /* ---- backlinks ---- */
  function renderBackrefs() {
    const linkedIds = new Set(t.links.map(l => l.id));
    const refs = DB.mentionedIn(t.id);
    $('#tk-backrefs-sec', B).hidden = !refs.length;
    $('#tk-backrefs', B).innerHTML = refs
      .map(
        o =>
          `<div class="ln-row">${chipFor(o)}${linkedIds.has(o.id) ? '' : `<button type="button" class="btn ghost sm icon" data-link-mention="${esc(o.id)}" title="Link as related" aria-label="Link as related">${icon('link', 13)}</button>`}</div>`,
      )
      .join('');
  }
  $('#tk-backrefs', B).addEventListener('click', e => {
    const b = e.target.closest('[data-link-mention]');
    if (!b) return;
    e.stopPropagation();
    const err = DB.link(t.id, 'relates', b.dataset.linkMention);
    if (err) toast(err, 'error');
    renderLinks();
    renderBackrefs();
    renderLog();
  });

  $('#tk-archive', B).addEventListener('click', () => {
    DB.checkpoint();
    upd({ archived: !t.archived });
    m.close();
    DB.offerUndo(`${t.archived ? 'Archived' : 'Unarchived'} ${t.id}`);
  });
  $('#tk-delete', B).addEventListener('click', () => {
    const n = t.links.length;
    DB.checkpoint();
    DB.remove(t.id);
    m.close();
    DB.offerUndo(`Deleted ${t.id}${n ? ` and its ${n} link${n === 1 ? '' : 's'}` : ''}`);
  });

  renderMeta();
  renderChecklist();
  renderLog();
  renderLinks();
  renderRes();
  renderBackrefs();
  renderWork();
  const tick = setInterval(() => {
    if (!document.body.contains(B)) return clearInterval(tick);
    renderWork();
  }, 30000);
  if (isNew) title.focus();

  /* ---- unsent text ---- */
  const draft = drafts.get(t.id);
  if (draft) {
    if (draft.note) noteEd.set(draft.note);
    DRAFT_INPUTS.forEach((q, i) => {
      if (!draft.inputs[i]) return;
      const el = $(q, B);
      el.value = draft.inputs[i];
      const form = el.closest('.side-form');
      if (form) form.hidden = false;
    });
  }
  saveDraft = () => {
    const note = noteEd.value.trim() ? noteEd.value : '';
    const inputs = DRAFT_INPUTS.map(q => $(q, B)?.value || '');
    if (note || inputs.some(v => v.trim())) drafts.set(t.id, { note, inputs });
    else drafts.delete(t.id);
  };
  // Esc in a field with text in it leaves the field; a second Esc closes the ticket.
  B.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !DRAFT_INPUTS.some(q => e.target.matches(q)) || !e.target.value) return;
      e.preventDefault();
      e.stopPropagation();
      e.target.blur();
      m.box.focus();
    },
    true,
  );

  /* ---- changes from outside: another tab, the data file, a backup or an Undo ---- */
  const syncOutside = () => {
    if (DB.get(t.id) !== t) {
      m.close();
      toast(`${t.id} was deleted`, 'error');
      return;
    }
    const busy = el => el === document.activeElement;
    if (title.value !== t.title) {
      title.value = t.title;
      growTitle();
    }
    if (shownDesc !== t.desc) {
      shownDesc = t.desc;
      desc.set(t.desc);
    }
    const status = $('[data-f=status]', B);
    status.innerHTML = DB.columns()
      .map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
      .join('');
    status.value = t.status;
    $('[data-f=priority]', B).value = t.priority;
    dueEl.value = t.due;
    dueEmpty();
    for (const [f, v] of [
      ['tags', t.tags.join(', ')],
      ['people', t.people.join(', ')],
    ]) {
      const el = $(`[data-f=${f}]`, B);
      if (!busy(el)) el.value = v;
    }
    renderMeta();
    renderChecklist();
    if (editing < 0) renderLog();
    renderLinks();
    renderRes();
    renderBackrefs();
    renderWork();
  };
  DB.reloaded.add(syncOutside);
  unwatch = () => DB.reloaded.delete(syncOutside);
  requestAnimationFrame(() => setTimeout(() => B.firstElementChild?.classList.remove('tk-boot'), 0));
}
