/* =============================================================================
   SEMVER PLAYGROUND: does a range match a version? What do ^, ~ and x allow?
   Uses npm's rules (node-semver), including the prerelease rule that surprises
   everyone. Sort versions, find the highest match, and bump versions.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import * as semver from '../../lib/semver.js';
import '../../lib/findings.css';

const { $, esc, icon, store } = DevHub;
let lastRange = '',
  lastList = '';

const DEFAULT_LIST = '1.2.2\n1.2.3\n1.2.9\n1.3.0\n1.9.4\n2.0.0-beta.1\n2.0.0\n2.0.7\n2.1.0\n3.0.0';
const splitList = t =>
  t
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean);

DevHub.register({
  id: 'semver',
  order: 81,
  name: 'Semver playground',
  group: 'Node.js',
  icon: 'tag',
  kit: 'node',
  desc: 'Test npm version ranges, see what ^ ~ and x allow, sort and bump versions',
  keywords: 'semver range version caret tilde npm satisfies match compare sort bump prerelease',
  detect: {
    priority: 51,
    test: ({ raw, one }) =>
      one &&
      /^(\^|~|[<>]=?|=)?\s*v?\d+(\.(\d+|[xX*]))?(\.(\d+|[xX*]))?(-[\w.]+)?(\s*(\|\||-|\s)\s*(\^|~|[<>]=?|=)?\s*v?\d+(\.(\d+|[xX*])){0,2}(-[\w.]+)?)*$/.test(
        raw,
      ) &&
      /\d\.(\d|[xX*])|[\^~]\s*v?\d|[<>]=?\s*v?\d+\.\d/.test(raw) &&
      !/^\d+\.\d+$/.test(raw) &&
      !/^(\d{1,3}\.){3}\d{1,3}/.test(raw) && {
        what: /^[\^~<>=]|\s/.test(raw) ? 'a version range' : 'a version',
        label: 'Test this version range',
      },
  },
  render(el, ctx) {
    if (ctx.input != null) {
      const t = ctx.input.trim();
      if (/\n/.test(t) && splitList(t).every(v => semver.parse(v, true))) lastList = t;
      else lastRange = t;
    }
    if (ctx.arg) lastRange = ctx.arg;
    let pre = store.get('semver-pre', false);
    el.innerHTML = `<div class="nd">
      <div class="panel"><div class="row" style="gap:10px;align-items:flex-end">
        <div class="field" style="flex:1;margin:0"><label>Range</label><input class="input mono" id="sv-range" spellcheck="false" placeholder="^1.2.3 || ~2.0" style="width:100%;font-size:15px"></div>
        <label class="check" style="margin-bottom:8px"><input type="checkbox" id="sv-pre" ${pre ? 'checked' : ''}> Include prereleases</label>
      </div><div id="sv-explain" style="margin-top:12px"></div></div>
      <div class="grid2" style="align-items:start">
        <div class="panel"><div class="panel-head"><h3>Versions to test</h3><div class="spacer"></div><button class="btn sm ghost" id="sv-sort">Sort</button><button class="btn sm ghost" id="sv-reset">Example list</button></div>
          <div class="row" style="align-items:stretch;gap:12px"><textarea class="input mono" id="sv-list" spellcheck="false" style="width:150px;min-height:280px" placeholder="One per line"></textarea><div id="sv-res" style="flex:1;min-width:0"></div></div></div>
        <div>
          <div class="panel"><div class="panel-head"><h3>What each operator allows</h3></div><div class="field" style="margin-bottom:10px"><input class="input mono sm" id="sv-base" placeholder="1.2.3" style="width:160px"></div><div id="sv-ops"></div></div>
          <div class="panel"><div class="panel-head"><h3>Bump</h3></div><div id="sv-bump"></div></div>
        </div>
      </div></div>`;
    const ri = $('#sv-range', el),
      li = $('#sv-list', el),
      bi = $('#sv-base', el);
    ri.value = lastRange || '^1.2.3';
    li.value = lastList || DEFAULT_LIST;

    function render() {
      lastRange = ri.value;
      lastList = li.value;
      const range = ri.value.trim(),
        sets = semver.parseRange(range),
        kind = semver.specKind(range);
      const ex = $('#sv-explain', el);
      if (!sets)
        ex.innerHTML =
          kind !== 'invalid' && kind !== 'range'
            ? `<div class="msg warn">"${esc(range)}" is ${esc(semver.describe(range))}, not a semver range.</div>`
            : `<div class="msg err">Not a valid range. Examples: <code>^1.2.3</code>, <code>~1.2</code>, <code>1.x</code>, <code>&gt;=1.2.3 &lt;2</code>, <code>1.2.3 - 2.3</code>, <code>^1 || ^2</code>.</div>`;
      else
        ex.innerHTML = `<div class="kv" style="grid-template-columns:110px 1fr">
          <div class="k">Means</div><div>${sets.map(s => esc(semver.describeSet(s))).join('<br><span class="faint">or</span> ')}</div>
          <div class="k">Comparators</div><div class="v">${esc(semver.normalize(range))}</div>
          <div class="k">Lowest match</div><div class="v">${esc(semver.minVersion(range) ? semver.fmt(semver.minVersion(range)) : 'none')}</div></div>`;
      // versions
      const list = splitList(li.value),
        res = $('#sv-res', el);
      if (!sets) {
        res.innerHTML = '';
      } else {
        const valid = list.filter(v => semver.parse(v, true)),
          best = semver.maxSatisfying(valid, sets, pre);
        const n = valid.filter(v => semver.satisfies(v, sets, pre)).length;
        res.innerHTML =
          `<div class="nd-sum"><span class="chip ${n ? 'ok' : 'warn'}">${n} of ${valid.length} match</span>${best ? `<span class="chip">npm installs <b class="mono">${esc(best)}</b></span>` : ''}</div>` +
          list
            .map(v => {
              if (!semver.parse(v, true))
                return `<div class="sv-row"><span class="badge nd-tag err">invalid</span><code>${esc(v)}</code></div>`;
              const c = semver.check(v, sets, pre);
              return `<div class="sv-row${v === best ? ' best' : ''}">${c.ok ? `<span class="badge nd-tag ok">match</span>` : `<span class="badge nd-tag">no</span>`}<code>${esc(v)}</code>${c.why === 'prerelease' ? `<span class="faint" style="font-size:12px">in range, but a prerelease of another version (tick "Include prereleases")</span>` : ''}${v === best ? '<span class="faint" style="font-size:12px">highest match</span>' : ''}</div>`;
            })
            .join('');
      }
      // operators
      const base = semver.parse(
        bi.value.trim() || (sets && semver.minVersion(range) ? semver.fmt(semver.minVersion(range)) : '1.2.3'),
        true,
      );
      if (!bi.value.trim() && base) bi.placeholder = semver.fmt(base);
      const ops = $('#sv-ops', el);
      if (!base) ops.innerHTML = '<div class="msg err">Not a version.</div>';
      else {
        const b = semver.fmt(base),
          M = base.major,
          m = base.minor;
        const rows = [
          [`^${b}`, 'npm install default'],
          [`~${b}`, 'patch updates'],
          [`${M}.${m}.x`, 'same as ~'],
          [`${M}.x`, 'same major'],
          [b, 'exact pin'],
          [`>=${b}`, 'no upper bound'],
          [`>=${b} <${M + 1}`, 'explicit'],
          [`*`, 'anything'],
        ];
        ops.innerHTML = `<table class="tbl"><tbody>${rows.map(([r, n]) => `<tr class="click" data-r="${esc(r)}"><td class="mono">${esc(r)}</td><td class="mono" style="font-size:12px">${esc(semver.normalize(r))}</td><td class="muted" style="font-size:12px">${esc(n)}</td></tr>`).join('')}</tbody></table>
          ${M === 0 ? `<div class="msg warn">For 0.x versions <code>^</code> is stricter: <code>^0.${m}.${base.patch}</code> only allows <code>0.${m}.x</code>${m === 0 ? `, and <code>^0.0.${base.patch}</code> allows only that exact patch` : ''}. npm treats every 0.x minor as breaking.</div>` : ''}`;
        $('#sv-bump', el).innerHTML = `<div class="kv" style="grid-template-columns:110px 1fr auto">${[
          'patch',
          'minor',
          'major',
          'prerelease',
          'prepatch',
          'preminor',
          'premajor',
        ]
          .map(k => {
            const v = semver.inc(base, k);
            return `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" title="Copy" aria-label="Copy">${icon('copy', 13)}</button>`;
          })
          .join(
            '',
          )}</div><div class="faint" style="font-size:12px;margin-top:8px">Same as <code>npm version &lt;type&gt;</code> from ${esc(b)}.</div>`;
      }
    }
    el.addEventListener('click', e => {
      const r = e.target.closest('[data-r]');
      if (r) {
        ri.value = r.dataset.r;
        render();
      }
    });
    ri.addEventListener('input', DevHub.debounce(render, 100));
    li.addEventListener('input', DevHub.debounce(render, 150));
    bi.addEventListener('input', DevHub.debounce(render, 150));
    $('#sv-pre', el).onchange = e => {
      pre = e.target.checked;
      store.set('semver-pre', pre);
      render();
    };
    $('#sv-sort', el).onclick = () => {
      const l = splitList(li.value);
      li.value = semver
        .sort(l.filter(v => semver.parse(v, true)))
        .concat(l.filter(v => !semver.parse(v, true)))
        .join('\n');
      render();
    };
    $('#sv-reset', el).onclick = () => {
      li.value = DEFAULT_LIST;
      render();
    };
    render();
    ri.focus();
    ri.select();
  },
  onArg(arg) {
    if (arg) {
      const ri = $('#sv-range');
      if (ri) {
        ri.value = arg;
        ri.dispatchEvent(new Event('input'));
      }
    }
  },
});
