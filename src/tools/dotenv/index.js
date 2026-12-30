/* =============================================================================
   .ENV TOOLS: validate a .env file, diff it against .env.example (missing and
   extra keys), and make a masked copy that is safe to paste in a ticket or chat.
   Values never leave the page and are not saved.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { summary, renderFindings } from '../../lib/findings.js';

const { $, esc, icon, store } = DevHub;
// Not persisted on purpose: .env files hold secrets. Kept only while DevHub is open.
let lastEnv = '',
  lastEx = '';

const SAMPLE_ENV = `# API
PORT=3000
NODE_ENV = development
DATABASE_URL=postgres://app:example-password@localhost:5432/app
REDIS_URL=redis://localhost:6379
JWT_SECRET=replace-me-with-a-long-random-string
STRIPE_KEY=sk_test_REPLACE_ME
GREETING=Hello world # shown on the home page
APP_URL=http://localhost:\${PORT}
CALLBACK_URL=\${PUBLIC_HOST}/auth/callback
PORT=3001
LOG_LEVEL=
`;
const SAMPLE_EX = `PORT=3000
NODE_ENV=development
DATABASE_URL=
REDIS_URL=
JWT_SECRET=
SENTRY_DSN=
APP_URL=http://localhost:3000
`;

/** dotenv-compatible parser that keeps line numbers and notes oddities. */
export function parseEnv(text) {
  const lines = String(text).replace(/^﻿/, '').split('\n'),
    out = [],
    issues = [];
  if (/\r\n/.test(text))
    issues.push({
      sev: 'info',
      title: 'Windows line endings (CRLF)',
      detail: 'dotenv handles them, but a shell `source .env` or Docker may keep a trailing `\\r` in every value.',
    });
  if (/^﻿/.test(text))
    issues.push({
      sev: 'warn',
      title: 'File starts with a byte-order mark',
      detail:
        'The first key gets an invisible character in front of it and will not be found. Save as UTF-8 without BOM.',
    });
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].replace(/\r$/, ''),
      n = i + 1;
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const m = /^(\s*)(export\s+)?([^=\s]*)(\s*)=(\s*)(.*)$/.exec(raw);
    if (!m) {
      issues.push({
        sev: 'err',
        title: `Line ${n} has no \`=\``,
        detail: `\`${raw.trim().slice(0, 60)}\` is ignored by dotenv.`,
        where: 'line ' + n,
      });
      continue;
    }
    const [, , exp, key, sp1, sp2] = m;
    let rest = m[6],
      value,
      quote = '';
    if (/^["'`]/.test(rest)) {
      quote = rest[0];
      let body = rest.slice(1),
        end = closeAt(body, quote),
        j = i;
      // dotenv lets any quoted value run over several lines, as long as the quote closes
      const closesLater = end < 0 && lines.slice(i + 1).some(l => closeAt(l, quote) >= 0);
      if (end < 0 && (quote === '"' || closesLater)) {
        const parts = [body];
        while (++j < lines.length) {
          const l = lines[j].replace(/\r$/, '');
          const e = closeAt(l, quote);
          if (e >= 0) {
            parts.push(l.slice(0, e));
            rest = l.slice(e + 1);
            break;
          }
          parts.push(l);
        }
        if (j >= lines.length) {
          issues.push({
            sev: 'err',
            title: `Line ${n}: the \`"\` is never closed`,
            detail: 'Everything to the end of the file becomes part of this value.',
            where: key,
          });
          value = parts.join('\n');
        } else {
          value = parts.join('\n');
          i = j;
        }
      } else if (end < 0) {
        issues.push({
          sev: 'err',
          title: `Line ${n}: unclosed ${quote} quote`,
          detail: 'dotenv then reads the value literally, quote included.',
          where: key,
        });
        value = rest;
        quote = '';
      } else {
        value = body.slice(0, end);
        rest = body.slice(end + 1);
      }
      if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
      if (quote && rest && /\S/.test(rest) && !/^\s*#/.test(rest))
        issues.push({
          sev: 'warn',
          title: `\`${key}\`: text after the closing quote is dropped`,
          detail: `\`${rest.trim().slice(0, 40)}\``,
          where: key,
        });
    } else {
      const c = rest.indexOf('#'); // dotenv ends an unquoted value at the first #, space before it or not
      value = (c >= 0 ? rest.slice(0, c) : rest).trim();
      if (c > 0 && /\S/.test(rest[c - 1]))
        issues.push({
          sev: 'warn',
          title: `\`${key}\`: the value is cut off at \`#\``,
          detail: `An unquoted \`#\` starts a comment, so dotenv drops it and everything after it (${rest.trim().length - value.length} characters). Quote the value if the # is part of it.`,
          where: key,
        });
      else if (c >= 0)
        issues.push({
          sev: 'info',
          title: `\`${key}\`: the \` #…\` part is a comment`,
          detail: `The value is \`${value}\`. Quote the value if the # is meant to be part of it.`,
          where: key,
        });
      if (/\s/.test(value))
        issues.push({
          sev: 'info',
          title: `\`${key}\` has spaces but no quotes`,
          detail:
            'dotenv is fine with it, but `source .env` in a shell and `docker run --env-file` read it differently. Wrap it in quotes.',
          where: key,
        });
      if (/\s+$/.test(m[6]) && c < 0)
        issues.push({
          sev: 'info',
          title: `\`${key}\` has trailing spaces`,
          detail: 'dotenv trims them; other loaders (Docker, systemd) keep them.',
          where: key,
        });
    }
    if (!key) {
      issues.push({ sev: 'err', title: `Line ${n} has no key before \`=\``, where: 'line ' + n });
      continue;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key))
      issues.push({
        sev: 'err',
        title: `\`${key}\` is not a valid variable name`,
        detail: 'Use letters, digits and `_`, not starting with a digit. Shells and most platforms reject other names.',
        where: key,
      });
    else if (/[.-]/.test(key))
      issues.push({
        sev: 'warn',
        title: `\`${key}\` contains \`.\` or \`-\``,
        detail: 'dotenv accepts it, but shells, Docker and many hosts do not. Use `_`.',
        where: key,
      });
    else if (/[a-z]/.test(key) && key !== key.toUpperCase())
      issues.push({
        sev: 'info',
        title: `\`${key}\` is not upper case`,
        detail:
          'Environment variables are case-sensitive on Linux and macOS but not on Windows, so `Port` and `PORT` collide there.',
        where: key,
      });
    if (sp1 || sp2)
      issues.push({
        sev: 'info',
        title: `\`${key}\` has spaces around \`=\``,
        detail:
          'dotenv trims them; `source .env` in bash fails and Docker `--env-file` keeps them as part of the name or value.',
        where: key,
      });
    out.push({ key, value, quote, line: n, endLine: i + 1, exported: !!exp });
  }
  // duplicates
  const seen = Object.create(null); // no prototype, so keys like `constructor` aren't already "set"
  for (const e of out) {
    if (seen[e.key])
      issues.push({
        sev: 'warn',
        title: `\`${e.key}\` is set twice (lines ${seen[e.key].line} and ${e.line})`,
        detail: `The later value (\`${short(e.value)}\`) wins and \`${short(seen[e.key].value)}\` is ignored. Delete one so nobody edits the wrong line.`,
        where: e.key,
      });
    else seen[e.key] = e;
  }
  // ${VAR} references
  for (const e of out) {
    if (e.quote === "'") continue;
    for (const [, ref] of e.value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-[^}]*)?\}/g)) {
      if (!seen[ref])
        issues.push({
          sev: 'warn',
          title: `\`${e.key}\` uses \`\${${ref}}\`, which is not defined here`,
          detail:
            'With dotenv-expand it becomes an empty string unless the variable comes from the real environment. Plain dotenv does not expand variables at all.',
          where: e.key,
        });
    }
  }
  for (const e of out)
    if (e.value === '' && !e.quote)
      issues.push({
        sev: 'info',
        title: `\`${e.key}\` is empty`,
        detail:
          'It is set to an empty string, which is not the same as unset: `process.env.X ?? "default"` will not use the default.',
        where: e.key,
      });
  return {
    entries: out,
    map: Object.assign(Object.create(null), Object.fromEntries(out.map(e => [e.key, e]))),
    issues,
  };
}
// First quote not preceded by a backslash: dotenv honours \" inside quotes (and keeps the backslash).
function closeAt(s, q) {
  for (let k = s.indexOf(q); k >= 0; k = s.indexOf(q, k + 1)) if (s[k - 1] !== '\\') return k;
  return -1;
}
const short = v => (v.length > 24 ? v.slice(0, 22) + '…' : v);

/* ---- masking ---- */
const SECRET_KEY =
  /(SECRET|TOKEN|PASS|PWD|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY|_KEY$|^KEY$|AUTH|COOKIE|SESSION|SALT|SIGNING|DSN|HOOK|(^|_)PIN($|_))/i;
// scheme://user:password@host. The password may hold spaces or another @, so it runs to the last @.
const URL_PASSWORD = /^([a-z][\w+.-]*:\/\/[^:/@\s]*:)(.+)(@[^@\s]*)$/i;
const QUERY_SECRET = /([?&](?:access_token|api_?key|key|token|secret|password|sig|signature)=)[^&#\s]+/gi;
const HOOK_URL = /^https:\/\/(hooks\.slack\.com\/services|discord(app)?\.com\/api\/webhooks)\//i;
function entropy(s) {
  const f = {};
  for (const c of s) f[c] = (f[c] || 0) + 1;
  return Object.values(f).reduce((a, n) => a - (n / s.length) * Math.log2(n / s.length), 0);
}
export function isSecret(key, value) {
  if (!value) return false;
  if (SECRET_KEY.test(key)) return true;
  if (URL_PASSWORD.test(value) || HOOK_URL.test(value) || value.search(QUERY_SECRET) >= 0) return true;
  if (/-----BEGIN [A-Z0-9 ]*(PRIVATE KEY|CERTIFICATE)-----/.test(value)) return true;
  if (/^(sk|pk|rk)_(live|test)_|^gh[pousr]_|^xox[abp]-|^AKIA[0-9A-Z]{16}$|^AIza|^eyJ[\w-]+\.eyJ/.test(value))
    return true;
  return (
    value.length >= 20 && !/\s|\$\{/.test(value) && entropy(value) > 3.6 && !/^[a-z][\w+.-]*:\/\/[^@\s]*$/i.test(value)
  );
}
function maskValue(v, mode) {
  const url = URL_PASSWORD.exec(v);
  if (url) return url[1] + '****' + url[3].replace(QUERY_SECRET, '$1****');
  if (v.search(QUERY_SECRET) >= 0 && !HOOK_URL.test(v)) return v.replace(QUERY_SECRET, '$1****');
  if (mode === 'keep') return v.length <= 8 ? '****' : v.slice(0, 3) + '…' + v.slice(-2) + ` (${v.length} chars)`;
  if (mode === 'length') return '*'.repeat(Math.min(v.length, 40));
  return '****';
}
// A line dotenv does not read as `KEY=value` can still hold a secret: a commented-out setting, a `KEY: value`
// line, or the later lines of a key pasted without quotes.
const OTHER_SETTING = /^(\s*(?:#+\s*)?(?:export\s+)?)([A-Za-z_][\w.-]*)(\s*[=:]\s*)(.+)$/;
export function masked(text, parsed, mode, all) {
  const byLine = new Map(parsed.entries.map(e => [e.line, e])),
    lines = String(text).split('\n'),
    out = [];
  for (let i = 0; i < lines.length; i++) {
    const e = byLine.get(i + 1),
      line = lines[i].replace(/\r$/, '');
    if (e) {
      // A multi-line value (a PEM key, say) is masked as a whole and its continuation lines are dropped.
      if (!all && !isSecret(e.key, e.value)) {
        for (let k = i; k < Math.max(e.endLine, i + 1); k++) out.push(lines[k]);
        i = Math.max(e.endLine, i + 1) - 1;
        continue;
      }
      if (e.endLine > e.line) i = e.endLine - 1;
      const q = e.quote || '',
        v = e.value.includes('\n') ? '****' : maskValue(e.value, mode);
      out.push(`${e.exported ? 'export ' : ''}${e.key}=${q}${v}${q}`);
      continue;
    }
    const m = OTHER_SETTING.exec(line);
    if (!line.trim()) out.push(line);
    else if (m) out.push(all || isSecret(m[2], m[4].trim()) ? m[1] + m[2] + m[3] + '****' : line);
    else if (/^\s*#/.test(line)) out.push(/:\/\/\S*:\S*@|[A-Za-z0-9+/_-]{24,}/.test(line) ? '# ****' : line);
    else out.push('****');
  }
  return out.join('\n');
}
export function exampleOf(text) {
  const parsed = parseEnv(text),
    byLine = new Map(parsed.entries.map(e => [e.line, e])),
    lines = String(text).split('\n'),
    out = [];
  for (let i = 0; i < lines.length; i++) {
    const e = byLine.get(i + 1),
      line = lines[i].replace(/\r$/, '');
    if (e) {
      out.push(`${e.exported ? 'export ' : ''}${e.key}=`);
      if (e.endLine > e.line) i = e.endLine - 1;
      continue;
    }
    const m = OTHER_SETTING.exec(line);
    if (m) out.push(m[1] + m[2] + '=');
    else if (!line.trim() || (/^\s*#/.test(line) && !/:\/\/\S*:\S*@|[A-Za-z0-9+/_-]{24,}/.test(line))) out.push(line);
    // anything else is left out: it may be the rest of an unquoted key
  }
  return out.join('\n');
}

DevHub.register({
  id: 'dotenv',
  order: 83,
  name: '.env tools',
  group: 'Node.js',
  icon: 'lock',
  kit: 'node',
  desc: 'Validate .env, diff it against .env.example, and mask secrets for sharing',
  keywords: 'dotenv env .env environment variables example diff missing keys mask redact secrets validate',
  detect: {
    priority: 32,
    test: ({ one, lines }) =>
      !one &&
      lines.filter(l => /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.test(l) || /^\s*(#|$)/.test(l)).length ===
        lines.length && { what: 'a .env file', label: 'Check this .env file' },
  },
  render(el, ctx) {
    if (ctx.input != null) lastEnv = ctx.input;
    let tab = store.get('env-tab', 'check'),
      mode = store.get('env-mask', 'stars'),
      all = false;
    el.innerHTML = `<div class="nd-wrap nd">
      <div class="nd-left two">
        <div class="field-row"><label>.env</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="ev-open">${icon('upload', 13)} Open…</button><button class="btn sm ghost" id="ev-sample">Example</button><button class="btn sm ghost" id="ev-clear">Clear</button></div></div>
        <textarea class="input mono" id="ev-in" spellcheck="false" placeholder="KEY=value"></textarea>
        <div class="field-row" style="margin-top:6px"><label>.env.example <span class="faint" style="font-weight:400">(optional, to compare)</span></label><button class="btn sm ghost" id="ev-open2">${icon('upload', 13)} Open…</button></div>
        <textarea class="input mono" id="ev-ex" spellcheck="false" placeholder="The keys your app expects"></textarea>
        <div class="faint" style="font-size:12px;display:flex;gap:6px;align-items:center">${icon('shield', 12)} Nothing here is saved or sent anywhere.</div>
      </div>
      <div><div class="seg" id="ev-tabs" style="margin-bottom:12px"><button data-v="check">Check</button><button data-v="diff">Compare with example</button><button data-v="mask">Mask for sharing</button></div><div id="ev-out"></div></div></div>`;
    const inp = $('#ev-in', el),
      ex = $('#ev-ex', el),
      out = $('#ev-out', el);
    function render() {
      lastEnv = inp.value;
      lastEx = ex.value;
      [...$('#ev-tabs', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === tab));
      if (!inp.value.trim()) {
        out.innerHTML = `<div class="nd-empty">${icon('lock', 28)}<div><b>Paste a .env file.</b><br><span>Add your .env.example below it to find missing keys.</span></div></div>`;
        return;
      }
      const p = parseEnv(inp.value);
      if (tab === 'check') {
        out.innerHTML = `<div class="panel"><div class="nd-sum"><span class="chip">${p.entries.length} variables</span><span class="chip">${p.entries.filter(e => isSecret(e.key, e.value)).length} look secret</span><div class="spacer"></div>${summary(p.issues)}</div>${renderFindings(p.issues, { empty: 'This .env file parses cleanly' })}</div>
          <div class="panel"><div class="panel-head"><h3>Parsed values</h3><span class="faint" style="font-size:12px">as dotenv reads them</span></div><div class="nd-scroll"><table class="tbl"><tbody>${p.entries.map(e => `<tr><td class="mono">${esc(e.key)}</td><td class="mono" style="font-size:12.5px">${isSecret(e.key, e.value) ? `<span class="faint">${esc(maskValue(e.value, 'keep'))}</span> <span class="badge nd-tag warn">secret</span>` : e.value === '' ? '<span class="faint">(empty)</span>' : esc(e.value)}</td></tr>`).join('')}</tbody></table></div></div>`;
      } else if (tab === 'diff') {
        if (!ex.value.trim()) {
          out.innerHTML = `<div class="panel"><div class="muted">Paste your <code>.env.example</code> (or the .env from another environment) in the lower box to compare.</div><div class="row" style="margin-top:10px"><button class="btn sm" id="ev-mkex">${icon('copy', 13)} Copy a .env.example made from this .env</button></div></div>`;
          $('#ev-mkex', out).onclick = () => DevHub.copy(exampleOf(inp.value), '.env.example copied (values removed)');
          return;
        }
        const q = parseEnv(ex.value),
          keys = [...new Set([...q.entries.map(e => e.key), ...p.entries.map(e => e.key)])];
        const rows = keys.map(k => {
          const a = p.map[k],
            b = q.map[k];
          return { k, a, b, st: !a ? 'missing' : !b ? 'extra' : a.value === '' && b.value !== '' ? 'empty' : 'ok' };
        });
        const n = s => rows.filter(r => r.st === s).length;
        out.innerHTML = `<div class="panel"><div class="nd-sum">${n('missing') ? `<span class="chip err">${n('missing')} missing</span>` : '<span class="chip ok">nothing missing</span>'}${n('extra') ? `<span class="chip warn">${n('extra')} not in example</span>` : ''}${n('empty') ? `<span class="chip">${n('empty')} empty</span>` : ''}<span class="chip">${n('ok')} present</span></div>
          <table class="tbl"><thead><tr><th>Key</th><th>Status</th><th>.env</th><th>example</th></tr></thead><tbody>${rows
            .sort(
              (x, y) =>
                ['missing', 'empty', 'extra', 'ok'].indexOf(x.st) - ['missing', 'empty', 'extra', 'ok'].indexOf(y.st),
            )
            .map(
              r =>
                `<tr><td class="mono">${esc(r.k)}</td><td>${{ missing: '<span class="badge nd-tag err">missing</span>', extra: '<span class="badge nd-tag warn">extra</span>', empty: '<span class="badge nd-tag">empty</span>', ok: '<span class="badge nd-tag ok">ok</span>' }[r.st]}</td><td class="mono" style="font-size:12px">${r.a ? (isSecret(r.k, r.a.value) ? '<span class="faint">••••</span>' : esc(short(r.a.value))) : ''}</td><td class="mono faint" style="font-size:12px">${r.b ? esc(short(r.b.value)) : ''}</td></tr>`,
            )
            .join('')}</tbody></table>
          ${n('missing') ? `<div class="row" style="margin-top:12px"><button class="btn sm" id="ev-addmiss">${icon('copy', 13)} Copy the missing lines</button></div>` : ''}</div>`;
        const b = $('#ev-addmiss', out);
        if (b)
          b.onclick = () =>
            DevHub.copy(
              rows
                .filter(r => r.st === 'missing')
                .map(r => `${r.k}=${r.b.value}`)
                .join('\n'),
              'Missing keys copied',
            );
      } else {
        const txt = masked(inp.value, p, mode, all),
          cnt = p.entries.filter(e => all || isSecret(e.key, e.value)).length;
        out.innerHTML = `<div class="panel"><div class="row" style="margin-bottom:12px"><div class="seg" id="ev-mode">${[
          ['stars', '****'],
          ['keep', 'Keep ends'],
          ['length', 'Keep length'],
        ]
          .map(([k, n]) => `<button data-v="${k}" class="${k === mode ? 'on' : ''}">${n}</button>`)
          .join(
            '',
          )}</div><label class="check"><input type="checkbox" id="ev-all" ${all ? 'checked' : ''}> Mask every value</label><div class="spacer"></div><span class="chip">${cnt} masked</span><button class="btn sm primary" data-copy="#ev-masked">${icon('copy', 13)} Copy</button></div>
          <pre class="code" id="ev-masked" style="white-space:pre-wrap;word-break:break-all">${esc(txt)}</pre><div class="faint" style="font-size:12px;margin-top:8px">Keys that look like secrets (names with SECRET, TOKEN, KEY, PASSWORD…, URLs with a password, known token formats and long random strings) are masked. Check the result before sharing.</div></div>`;
        $('#ev-mode', out).onclick = e => {
          const b = e.target.closest('button');
          if (b) {
            mode = b.dataset.v;
            store.set('env-mask', mode);
            render();
          }
        };
        $('#ev-all', out).onchange = e => {
          all = e.target.checked;
          render();
        };
      }
    }
    $('#ev-tabs', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        tab = b.dataset.v;
        store.set('env-tab', tab);
        render();
      }
    };
    inp.addEventListener('input', DevHub.debounce(render, 150));
    ex.addEventListener('input', DevHub.debounce(render, 150));
    $('#ev-open', el).onclick = async () => {
      const f = await DevHub.pickFile();
      if (f) {
        inp.value = f.text;
        render();
      }
    };
    $('#ev-open2', el).onclick = async () => {
      const f = await DevHub.pickFile();
      if (f) {
        ex.value = f.text;
        render();
      }
    };
    $('#ev-sample', el).onclick = () => {
      inp.value = SAMPLE_ENV;
      ex.value = SAMPLE_EX;
      render();
    };
    $('#ev-clear', el).onclick = () => {
      inp.value = '';
      ex.value = '';
      render();
      inp.focus();
    };
    inp.value = lastEnv;
    ex.value = lastEx;
    render();
    inp.focus();
  },
});
