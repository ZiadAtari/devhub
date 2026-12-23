/* =============================================================================
   GIT HELPERS: a branch name and a Conventional Commit message from a ticket,
   and a commit message linter.
   ============================================================================= */
import { keepFields } from '../../lib/keep.js';
import DevHub from '../../core/hub.js';
import './git.css';
import { TYPES, branchName, commitMessage, commitCommand, lintCommit } from './commit.js';

const { $, esc, icon, store, copy } = DevHub;

DevHub.register({
  id: 'git',
  order: 13,
  name: 'Git helpers',
  group: 'Work',
  icon: 'diff',
  kit: 'work',
  desc: 'Branch names and commit messages from a ticket, and a commit message linter',
  keywords: 'git branch commit message conventional commits lint checkout semantic changelog',
  palette() {
    const a = DevHub.tasks && DevHub.tasks.active && DevHub.tasks.active();
    return a
      ? [
          {
            section: 'Working on ' + a.id,
            label: `Branch name and commit message for ${a.id}`,
            icon: 'diff',
            kw: 'git branch commit message checkout',
            run: () => DevHub.go('git', a.id),
          },
        ]
      : [];
  },
  render(el, ctx) {
    const T = DevHub.tasks;
    const open = T
      ? T.all()
          .filter(t => !t.archived && (T.isDone ? !T.isDone(t) : t.status !== 'done'))
          .sort((a, b) => (T.active() && T.active().id === a.id ? -1 : 0) || b.updated - a.updated)
      : [];
    const pref = store.get('git', { type: 'feat', style: 'prefix', conventional: true });
    const typeOpts = Object.entries(TYPES)
      .map(([k, d]) => `<option value="${k}" title="${esc(d)}">${k}: ${esc(d)}</option>`)
      .join('');
    el.innerHTML = `<div class="narrow git">
      <div class="panel"><div class="panel-head"><h3>From a ticket</h3><div class="spacer"></div>
          <select class="input" id="g-ticket" style="max-width:360px"><option value="">No ticket (type a title)</option>${open
            .map(t => `<option value="${esc(t.id)}">${esc(t.id)}  ${esc(t.title || 'Untitled')}</option>`)
            .join('')}</select></div>
        <div class="git-grid g3">
          <div class="field"><label>Type</label><select class="input" id="g-type">${typeOpts}</select></div>
          <div class="field"><label>Scope <span class="faint">(optional)</span></label><input class="input" id="g-scope" placeholder="auth, api, ui…" spellcheck="false"></div>
          <div class="field wide"><label>Summary</label><input class="input" id="g-subject" placeholder="handle expired tokens" spellcheck="false"></div>
        </div>
        <div class="field"><label>Body <span class="faint">(optional: why, not what)</span></label><textarea class="input" id="g-body" rows="3" placeholder="Explain why this change is needed. Wrapped at 72 characters."></textarea></div>
        <div class="git-grid g2">
          <div class="field wide"><label>Breaking change <span class="faint">(optional)</span></label><input class="input" id="g-break" placeholder="What breaks, and how to migrate"></div>
          <div class="field"><label>Refs</label><input class="input mono" id="g-refs" placeholder="T-12" spellcheck="false"></div>
        </div>
        <div class="lbl" style="margin-top:4px">Branch</div>
        <div class="git-out"><code class="mono" id="g-branch"></code>
          <div class="seg" id="g-style"><button data-v="prefix">type/ID-title</button><button data-v="plain">ID-title</button></div>
          <button class="btn sm" id="g-cp-branch">${icon('copy', 13)} Copy</button><button class="btn sm" id="g-cp-checkout">git checkout -b</button></div>
        <div class="lbl" style="margin-top:14px">Commit message</div>
        <pre class="git-msg mono" id="g-msg"></pre>
        <div class="row"><button class="btn sm primary" id="g-cp-msg">${icon('copy', 13)} Copy message</button><button class="btn sm" id="g-cp-cmd">Copy git commit command</button><div class="spacer"></div><span id="g-msg-lint"></span></div>
      </div>
      <div class="panel"><div class="panel-head"><h3>Check a commit message</h3><div class="spacer"></div><label class="check"><input type="checkbox" id="g-cc"> Require Conventional Commits</label></div>
        <textarea class="input mono" id="g-lint-in" rows="6" style="width:100%" spellcheck="false" placeholder="Paste a commit message (git log -1 --format=%B)"></textarea>
        <div id="g-lint-out" class="git-lint"></div>
      </div>
    </div>`;
    const v = id => $(id, el).value;
    $('#g-type', el).value = pref.type;
    $('#g-cc', el).checked = pref.conventional !== false;
    let style = pref.style || 'prefix';
    const save = () => store.set('git', { type: v('#g-type'), style, conventional: $('#g-cc', el).checked });

    let branch = '',
      msg = '';
    function update() {
      [...$('#g-style', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === style));
      const t = open.find(x => x.id === v('#g-ticket'));
      const subject = v('#g-subject').trim();
      branch = branchName({ type: v('#g-type'), id: t ? t.id : '', title: subject || (t ? t.title : ''), style });
      $('#g-branch', el).textContent = branch || '…';
      msg = commitMessage({
        type: v('#g-type'),
        scope: v('#g-scope'),
        subject: subject || '…',
        body: v('#g-body'),
        breaking: v('#g-break'),
        refs: v('#g-refs'),
      });
      $('#g-msg', el).textContent = msg;
      const issues = subject ? lintCommit(msg, { conventional: true }).filter(r => r.level !== 'ok') : [];
      $('#g-msg-lint', el).innerHTML = issues.length
        ? `<span class="chip warn" title="${esc(issues.map(i => i.text).join('\n'))}">${icon('alert', 12)} ${esc(issues[0].text)}</span>`
        : '';
    }
    function pickTicket() {
      const t = open.find(x => x.id === v('#g-ticket'));
      if (!t) return update();
      // a sensible summary from the ticket title: lower-case first letter, no trailing period
      $('#g-subject', el).value = (t.title || '').replace(/\.$/, '').replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
      $('#g-refs', el).value = t.id;
      const tags = (t.tags || []).map(s => String(s).toLowerCase());
      if (tags.includes('bug') || /\b(bug|fix|crash|error|broken)\b/i.test(t.title)) $('#g-type', el).value = 'fix';
      else if (tags.includes('docs')) $('#g-type', el).value = 'docs';
      update();
    }
    $('#g-ticket', el).addEventListener('change', pickTicket);
    ['#g-type', '#g-scope', '#g-subject', '#g-body', '#g-break', '#g-refs'].forEach(id =>
      $(id, el).addEventListener('input', () => {
        update();
        if (id === '#g-type') save();
      }),
    );
    $('#g-style', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      style = b.dataset.v;
      save();
      update();
    });
    $('#g-cp-branch', el).onclick = () => copy(branch, 'Branch name');
    $('#g-cp-checkout', el).onclick = () => copy('git checkout -b ' + branch, 'Command');
    $('#g-cp-msg', el).onclick = () => copy(msg, 'Commit message');
    $('#g-cp-cmd', el).onclick = () => copy(commitCommand(msg), 'Command');

    const lin = $('#g-lint-in', el);
    function lint() {
      const s = lin.value;
      $('#g-lint-out', el).innerHTML = s.trim()
        ? lintCommit(s, { conventional: $('#g-cc', el).checked })
            .map(
              r =>
                `<div class="gl gl-${r.level}">${icon(r.level === 'ok' ? 'check' : 'alert', 13)}<span>${r.line ? `<span class="faint">Line ${r.line}</span> ` : ''}${esc(r.text)}</span></div>`,
            )
            .join('')
        : '';
    }
    lin.addEventListener('input', DevHub.debounce(lint, 120));
    $('#g-cc', el).addEventListener('change', () => {
      save();
      lint();
    });

    // the ticket being worked on, or the one in the address (#/git/T-12), is picked by default
    const fields = ['#g-ticket', '#g-scope', '#g-subject', '#g-body', '#g-break', '#g-refs', '#g-lint-in'];
    const want = (ctx.arg && String(ctx.arg).toUpperCase()) || (T && T.active && T.active() && T.active().id);
    if (want && open.some(t => t.id === want)) {
      $('#g-ticket', el).value = want;
      pickTicket();
    }
    // What you typed wins over the text filled in from the ticket. It is kept per ticket, so starting work
    // on another one fills in that ticket again.
    const keep = keepFields(el, 'git/' + (want || ''), fields);
    update();
    lint();
    if (ctx.input != null) {
      lin.value = ctx.input;
      lint();
      lin.focus();
    }
    return keep;
  },
});
