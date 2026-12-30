/* =============================================================================
   CHMOD: permissions as a checkbox grid ⇄ octal ⇄ rwx string, with special bits,
   the matching commands, and what common modes are for.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './chmod.css';

const { $, $$, esc, icon, store } = DevHub;
const WHO = ['Owner', 'Group', 'Others'],
  WHAT = [
    ['r', 'Read', 4],
    ['w', 'Write', 2],
    ['x', 'Execute', 1],
  ];
const COMMON = [
  ['644', 'Regular files: owner edits, everyone reads'],
  ['600', 'Secrets: SSH private keys, .env, kubeconfig (ssh refuses keys readable by others)'],
  ['700', 'Private directories, ~/.ssh'],
  ['755', 'Directories and executables/scripts'],
  ['775', 'Shared group directories'],
  ['664', 'Group-editable files'],
  ['400', 'Read-only for owner (AWS .pem keys)'],
  ['777', 'Everyone can do everything: almost never what you want'],
  ['1777', 'Shared temp directory (/tmp): sticky bit'],
  ['2775', 'Group project directory: new files inherit the group (setgid)'],
  ['4755', 'setuid executable (runs as the file owner, e.g. passwd)'],
];

function fromOctal(s) {
  s = s.trim().replace(/^0o/i, '');
  if (/^0[0-7]{4}$/.test(s)) s = s.slice(1); // 0755 / 00644, but 000 and 044 stay 3 digits
  if (!/^[0-7]{3,4}$/.test(s)) throw new Error('Use 3 or 4 octal digits, like 755 or 2775');
  return parseInt(s, 8);
}
function fromSym(s) {
  s = s.trim();
  if (s.length === 10) s = s.slice(1);
  if (!/^([r-][w-][xsS-])([r-][w-][xsS-])([r-][w-][xtT-])$/.test(s))
    throw new Error('Use 9 characters like rwxr-xr-x (or 10 with the file type)');
  let m = 0;
  [0, 1, 2].forEach(i => {
    const p = s.slice(i * 3, i * 3 + 3);
    if (p[0] === 'r') m |= 4 << (6 - i * 3);
    if (p[1] === 'w') m |= 2 << (6 - i * 3);
    if (/[xst]/.test(p[2])) m |= 1 << (6 - i * 3);
    if (/[sStT]/.test(p[2])) m |= [0o4000, 0o2000, 0o1000][i];
  });
  return m;
}
function toSym(m) {
  return [0, 1, 2]
    .map(i => {
      const b = (m >> (6 - i * 3)) & 7,
        sp = m & [0o4000, 0o2000, 0o1000][i];
      return (
        (b & 4 ? 'r' : '-') +
        (b & 2 ? 'w' : '-') +
        (sp ? (b & 1 ? (i === 2 ? 't' : 's') : i === 2 ? 'T' : 'S') : b & 1 ? 'x' : '-')
      );
    })
    .join('');
}
const oct = m => (m > 0o777 ? m.toString(8).padStart(4, '0') : m.toString(8).padStart(3, '0'));

DevHub.register({
  id: 'chmod',
  order: 71,
  name: 'chmod',
  group: 'Reference',
  icon: 'shield',
  kit: 'reference',
  desc: 'File permissions: checkboxes ⇄ 755 ⇄ rwxr-xr-x, with the commands',
  keywords: 'chmod permissions unix linux octal rwx 755 644 600 umask setuid setgid sticky file mode',
  detect: {
    priority: 48,
    test: ({ raw, one }) =>
      one &&
      ((/^[0-7]{3,4}$/.test(raw) && !/^(19|20)\d\d$/.test(raw)) ||
        /^[-dlbcps]?([r-][w-][xsS-]){2}[r-][w-][xtT-]$/.test(raw)) && {
        what: 'file permissions',
        label: 'Explain these permissions',
      },
  },
  render(el, ctx) {
    let mode = 0o755;
    try {
      if (ctx.input != null)
        mode = /^[0-7]+$/.test(ctx.input.trim()) ? fromOctal(ctx.input.trim()) : fromSym(ctx.input.trim());
      else mode = store.get('chmod', 0o755);
    } catch (e) {}
    el.innerHTML = `<div class="narrow" style="max-width:900px"><div class="panel">
        <div class="ch-grid"><div></div>${WHO.map(w => `<div class="lbl" style="text-align:center">${w}</div>`).join('')}
          ${WHAT.map(([k, n, v]) => `<div class="lbl" style="align-self:center">${n}</div>${WHO.map((w, i) => `<label class="ch-cell"><input type="checkbox" data-bit="${v << (6 - i * 3)}"><span>${k}</span></label>`).join('')}`).join('')}
          <div class="lbl" style="align-self:center">Special</div><label class="ch-cell sm"><input type="checkbox" data-bit="${0o4000}"><span>setuid</span></label><label class="ch-cell sm"><input type="checkbox" data-bit="${0o2000}"><span>setgid</span></label><label class="ch-cell sm"><input type="checkbox" data-bit="${0o1000}"><span>sticky</span></label></div>
        <div class="grid2" style="margin-top:16px"><div><div class="lbl">Octal</div><input class="input mono" id="cm-oct" style="width:100%;font-size:22px;height:48px;text-align:center"></div><div><div class="lbl">Symbolic</div><input class="input mono" id="cm-sym" style="width:100%;font-size:22px;height:48px;text-align:center"></div></div>
        <div id="cm-err"></div><div class="lbl" style="margin-top:16px">Commands</div><div id="cm-cmd" class="kv" style="grid-template-columns:120px 1fr auto"></div><div id="cm-warn"></div></div>
      <div class="panel"><div class="panel-head"><h3>Common modes</h3></div><div class="cd-rows">${COMMON.map(([m, d]) => `<div class="cd-row" style="grid-template-columns:60px 120px 1fr;cursor:pointer" data-m="${m}" role="button" tabindex="0"><code>${m}</code><span class="mono">${toSym(parseInt(m, 8))}</span><span>${esc(d)}</span></div>`).join('')}</div></div></div>`;
    function draw(src) {
      store.set('chmod', mode);
      $$('[data-bit]', el).forEach(c => (c.checked = !!(mode & +c.dataset.bit)));
      if (src !== 'oct') $('#cm-oct', el).value = oct(mode);
      if (src !== 'sym') $('#cm-sym', el).value = toSym(mode);
      const u = [(mode >> 6) & 7, (mode >> 3) & 7, mode & 7].map(
        (b, i) =>
          (b & 4 ? 'r' : '') +
          (b & 2 ? 'w' : '') +
          (b & 1 ? 'x' : '') +
          (mode & [0o4000, 0o2000, 0o1000][i] ? (i === 2 ? 't' : 's') : ''),
      );
      const cmds = [
        ['Octal', `chmod ${oct(mode)} file`],
        ['Symbolic', `chmod u=${u[0]},g=${u[1]},o=${u[2]} file`],
        ['Recursive dirs', `find . -type d -exec chmod ${oct(mode)} {} +`],
        ['umask', `umask ${(0o777 & ~mode).toString(8).padStart(3, '0')}`],
        ['Git', `git update-index --chmod=${mode & 0o111 ? '+' : '-'}x file`],
        ['Windows (icacls)', mode & 0o077 ? '' : 'icacls file /inheritance:r /grant:r "%USERNAME%:F"'],
      ].filter(c => c[1]);
      $('#cm-cmd', el).innerHTML = cmds
        .map(
          ([k, v]) =>
            `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" aria-label="Copy value">${icon('copy', 13)}</button>`,
        )
        .join('');
      const w = [];
      if (mode & 0o002) w.push('Everyone can write to this. Anyone on the machine can change or replace it.');
      if (mode & 0o4000)
        w.push("setuid: the program runs with its owner's rights. A security risk on anything writable or scriptable.");
      if (mode & 0o077 && mode & 0o400)
        w.push('If this is an SSH private key, ssh will refuse it ("UNPROTECTED PRIVATE KEY FILE"). Use 600.');
      $('#cm-warn', el).innerHTML = w.map(x => `<div class="msg warn">${esc(x)}</div>`).join('');
    }
    el.addEventListener('change', e => {
      const c = e.target.closest('[data-bit]');
      if (c) {
        mode = c.checked ? mode | +c.dataset.bit : mode & ~+c.dataset.bit;
        draw();
      }
    });
    el.addEventListener('click', e => {
      const r = e.target.closest('[data-m]');
      if (r) {
        mode = parseInt(r.dataset.m, 8);
        draw();
      }
    });
    el.addEventListener('keydown', e => {
      const r = e.target.closest('[data-m]');
      if (r && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        r.click();
      }
    });
    const tryIn = (fn, src) => e => {
      $('#cm-err', el).innerHTML = '';
      try {
        mode = fn(e.target.value);
        draw(src);
      } catch (err) {
        $('#cm-err', el).innerHTML = `<div class="msg err">${esc(err.message)}</div>`;
      }
    };
    $('#cm-oct', el).oninput = tryIn(fromOctal, 'oct');
    $('#cm-sym', el).oninput = tryIn(fromSym, 'sym');
    draw();
  },
});
