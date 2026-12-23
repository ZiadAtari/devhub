/* =============================================================================
   ERROR LENS: paste a stack trace or error message. It works out the language,
   the exception and its root cause, splits your frames from library frames,
   spots recursion, and explains known errors with things to check.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './errors.css';
import { KB } from './kb.js';

const { $, esc, icon, store } = DevHub;
let last = '';

// Library / runtime frames: dimmed so your own code stands out.
const LIB =
  /node_modules|[\\/]site-packages[\\/]|[\\/]dist-packages[\\/]|[\\/]lib[\\/]python\d|<frozen |^node:|\(node:|internal[\\/]|<anonymous>|webpack[\\/]bootstrap|^(java|javax|jdk|sun|com\.sun|kotlin|kotlinx|scala|org\.springframework|org\.hibernate|org\.apache|io\.netty|reactor|com\.fasterxml|org\.junit|net\.bytebuddy)\.|^(System|Microsoft)\.|[\\/]go[\\/]src[\\/]|^runtime\.|[\\/]\.cargo[\\/]|^(std|core|alloc|tokio)::|[\\/]gems[\\/]|[\\/]vendor[\\/]|[\\/]rustc[\\/]|chrome-extension:|^\s*$/;

function parseFrames(text) {
  const L = text.split(/\r?\n/),
    frames = [];
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    let m;
    // .NET: at Ns.Type.Method(args) in C:\path\file.cs:line 42
    if (
      (m = /^\s*at (.+?)(?: in (.+?):line (\d+))?\s*$/.exec(l)) &&
      /[.(]/.test(m[1]) &&
      !/:\d+:\d+\)?$/.test(l) &&
      !/\(.+\.(java|kt|scala):\d+\)|\(Native Method\)|\(Unknown Source\)/.test(l) &&
      /\)\s*$|in .+:line/.test(l)
    ) {
      frames.push({ fn: m[1], file: m[2] || '', line: m[3] || '', raw: l, i });
      continue;
    }
    // Java/Kotlin: at pkg.Class.method(File.java:123)
    if ((m = /^\s*at ([\w$.<>/]+)\(([^)]*?)(?::(\d+))?\)\s*$/.exec(l)) && !/:\d+:\d+/.test(l)) {
      frames.push({ fn: m[1], file: m[2], line: m[3] || '', raw: l, i });
      continue;
    }
    // JS (V8): at fn (file:line:col)  |  at file:line:col  |  at async fn (…)
    if ((m = /^\s*at (?:(?:async )?(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(l))) {
      frames.push({ fn: m[1] || '(anonymous)', file: m[2], line: m[3], col: m[4], raw: l, i });
      continue;
    }
    // JS (Firefox/Safari): fn@file:line:col
    if ((m = /^\s*([^@\s]*)@(.+?):(\d+):(\d+)\s*$/.exec(l))) {
      frames.push({ fn: m[1] || '(anonymous)', file: m[2], line: m[3], col: m[4], raw: l, i });
      continue;
    }
    // Python: File "x", line N, in fn  (next line is the source)
    if ((m = /^\s*File "(.+?)", line (\d+)(?:, in (.+))?/.exec(l))) {
      const code = L[i + 1] && !/^\s*File "/.test(L[i + 1]) && /^\s{2,}/.test(L[i + 1]) ? L[i + 1].trim() : '';
      frames.push({ fn: m[3] || '', file: m[1], line: m[2], code, raw: l, i });
      continue;
    }
    // Go: pkg.fn(...)\n\t/path/file.go:12 +0x1d
    if ((m = /^\t(.+\.go):(\d+)/.exec(l)) && i > 0) {
      frames.push({
        fn: L[i - 1].trim().replace(/\(0x[^)]*\)$|\(\.\.\.\)$/, '()'),
        file: m[1],
        line: m[2],
        raw: L[i - 1] + '\n' + l,
        i,
      });
      continue;
    }
    // Rust: "  12: crate::fn" then "at ./src/main.rs:10:5"
    if ((m = /^\s+at (.+\.rs):(\d+):(\d+)/.exec(l)) && i > 0) {
      frames.push({ fn: L[i - 1].replace(/^\s*\d+:\s*/, ''), file: m[1], line: m[2], col: m[3], raw: l, i });
      continue;
    }
    // Ruby: path.rb:12:in `method'
    if ((m = /^\s*(?:from )?(.+?\.rb):(\d+):in [`'](.+)'/.exec(l))) {
      frames.push({ fn: m[3], file: m[1], line: m[2], raw: l, i });
      continue;
    }
    // PHP: #0 /path/file.php(12): fn()
    if ((m = /^#\d+ (.+?)\((\d+)\): (.+)$/.exec(l))) {
      frames.push({ fn: m[3], file: m[1], line: m[2], raw: l, i });
      continue;
    }
  }
  return frames;
}

function detectLang(t, frames) {
  if (/Traceback \(most recent call last\)|File ".+", line \d+/.test(t)) return 'Python';
  if (/^goroutine \d+|\.go:\d+/m.test(t)) return 'Go';
  if (/\.rs:\d+|panicked at/.test(t)) return 'Rust';
  if (/\.rb:\d+:in /.test(t)) return 'Ruby';
  if (/\.php[(:]\d+|PHP (Fatal|Warning)/.test(t)) return 'PHP';
  if (
    /\.(java|kt|scala):\d+\)|Exception in thread|^Caused by: |^\s+at [\w$.]+\((Native Method|Unknown Source)/m.test(t)
  )
    return /\.kt:\d+/.test(t) ? 'Kotlin / JVM' : 'Java / JVM';
  if (/ in .+:line \d+|^System\.\w+Exception|---> System\./m.test(t)) return '.NET';
  if (/\.(m?[jt]sx?|vue|svelte|cjs):\d+:\d+|node:internal|at (async )?\w/.test(t))
    return /node:|node_modules|process\./.test(t) ? 'JavaScript (Node)' : 'JavaScript';
  return frames.length ? 'Unknown' : '';
}

// Exception headline(s): type + message, and the chain ("Caused by", inner exceptions, Python's "During handling…").
function exceptions(t, lang) {
  const L = t.split(/\r?\n/),
    out = [];
  const push = (type, msg, raw) => {
    if (type && !out.some(o => o.type === type && o.msg === msg)) out.push({ type, msg: (msg || '').trim(), raw });
  };
  for (const l of L) {
    let m;
    if (
      (m =
        /^(?:Exception in thread ".*?" |Caused by: |Uncaught |Unhandled exception\. |\s*---> |Error: )?((?:[\w$]+\.)*[\w$]*(?:Error|Exception|Throwable|Fault|Panic|Warning|Rejection|Interrupt|Exit))(?::\s?(.*)|\s*$)/.exec(
          l,
        )) &&
      !/^\s+at /.test(l)
    )
      push(m[1], m[2], l);
    else if ((m = /^panic: (.*)/.exec(l))) push('panic', m[1], l);
    else if ((m = /^thread '.*' panicked at (.*)/.exec(l))) push('panic', m[1], l);
    else if ((m = /^(?:PHP )?(Fatal error|Parse error|Warning|Notice): (.*)/.exec(l))) push(m[1], m[2], l);
    else if ((m = /^(?:\w+\.)*([A-Z]\w*Error|[A-Z]\w*Exception): (.*)/.exec(l.trim()))) push(m[1], m[2], l);
  }
  if (!out.length) {
    const first = L.find(l => l.trim());
    if (first && !/^\s+at /.test(first)) push('Error', first.trim(), first);
  }
  // Python prints the root error last; JVM puts the root cause last as "Caused by". Root = last in both.
  return out;
}

function analyse(t) {
  const frames = parseFrames(t);
  const lang = detectLang(t, frames);
  const ex = exceptions(t, lang);
  frames.forEach(f => {
    f.lib = LIB.test(f.file) || LIB.test(f.fn);
  });
  // Python lists the innermost frame last; everything else lists it first. Normalise: innermost first.
  const ordered = lang === 'Python' ? frames.slice().reverse() : frames;
  // JVM/.NET chains: the root cause's own frames come after the last "Caused by" / inner exception marker.
  const L = t.split(/\r?\n/);
  let causeAt = -1;
  L.forEach((l, i) => {
    if (/^Caused by: |^\s*---> /.test(l)) causeAt = i;
  });
  const firstApp =
    (causeAt >= 0 && ordered.find(f => !f.lib && f.file && f.i > causeAt)) || ordered.find(f => !f.lib && f.file);
  // recursion: the same frame many times
  const counts = {};
  frames.forEach(f => {
    const k = f.fn + '|' + f.file + '|' + f.line;
    counts[k] = (counts[k] || 0) + 1;
  });
  const rep = Object.entries(counts)
    .filter(([, n]) => n >= 4)
    .sort((a, b) => b[1] - a[1]);
  const kb = KB.filter(k => k.re.test(t)).slice(0, 4);
  // things worth pulling out of the message
  const facts = [];
  const add = (k, v, tool) => {
    if (v && !facts.some(f => f.v === v)) facts.push({ k, v, tool });
  };
  (t.match(/https?:\/\/[^\s'")<>]+/g) || []).slice(0, 3).forEach(u => add('URL', u, 'url'));
  (t.match(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g) || []).slice(0, 3).forEach(u => add('Address', u));
  (t.match(/\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)?:(\d{2,5})\b/g) || [])
    .filter(x => /^(localhost|127|0\.0|::1)/.test(x))
    .slice(0, 2)
    .forEach(u => add('Port', u));
  (t.match(/\bE[A-Z]{3,}[A-Z0-9_]*\b/g) || [])
    .filter(c => !/^(ERROR|EXCEPTION|EOF|ENTER|EMPTY|EXIT|EVENT|ELSE|END|ENV|EXEC|EXPECT)$/.test(c))
    .slice(0, 3)
    .forEach(c => add('Error code', c, 'codes'));
  (t.match(/\b(?:status(?: code)?|HTTP\/\d(?:\.\d)?|code)[\s:=]+([1-5]\d\d)\b/gi) || [])
    .slice(0, 2)
    .forEach(c => add('HTTP status', c.match(/[1-5]\d\d$/)[0], 'codes'));
  (t.match(/\bexit(?:ed)?(?: with)?(?: code| status)?[\s:]+(\d{1,3})\b/gi) || [])
    .slice(0, 2)
    .forEach(c => add('Exit code', c.match(/\d+$/)[0], 'codes'));
  (t.match(/SQLSTATE\[?\s*([0-9A-Z]{5})|ORA-\d{5}/g) || [])
    .slice(0, 2)
    .forEach(c => add('DB code', c.replace(/SQLSTATE\[?\s*/, ''), 'codes'));
  return { frames, ordered, lang, ex, firstApp, rep, kb, facts };
}

const SAMPLE = `TypeError: Cannot read properties of undefined (reading 'map')
    at UserList (webpack-internal:///./src/components/UserList.jsx:14:23)
    at renderWithHooks (/app/node_modules/react-dom/cjs/react-dom.development.js:14985:18)
    at mountIndeterminateComponent (/app/node_modules/react-dom/cjs/react-dom.development.js:17811:13)
    at beginWork (/app/node_modules/react-dom/cjs/react-dom.development.js:19049:16)
    at loadUsers (/app/src/api/users.js:31:10)`;

function looksLikeStack(s, lines) {
  return (
    /^\s+at .+(\(.+:\d+(:\d+)?\)|:\d+:\d+)\s*$/m.test(s) ||
    /Traceback \(most recent call last\)/.test(s) ||
    /^\s*File ".+", line \d+/m.test(s) ||
    /^\s+at [\w$.<>]+\(([\w$]+\.(java|kt|scala)|Native Method|Unknown Source)/m.test(s) ||
    /Exception in thread "/.test(s) ||
    /^Caused by: /m.test(s) ||
    /^goroutine \d+ \[/m.test(s) ||
    /^panic: /m.test(s) ||
    /^\s+at .+ in .+:line \d+/m.test(s) ||
    /^\s*\d+: .+\n\s+at .+\.rs:\d+/m.test(s) ||
    /thread '.+' panicked at/.test(s) ||
    /^\s*from .+\.rb:\d+:in /m.test(s) ||
    /\.rb:\d+:in `/.test(s) ||
    /PHP (Fatal|Warning|Notice|Parse) error/.test(s) ||
    /^#\d+ .+\.php\(\d+\)/m.test(s) ||
    (/^(Uncaught )?(\w+Error|\w+Exception)(: | \[)/m.test(s) && lines.length > 1)
  );
}

DevHub.register({
  id: 'errors',
  order: 20,
  name: 'Error lens',
  group: 'Debug',
  icon: 'bug',
  kit: 'debug',
  desc: 'Paste a stack trace or error: root cause, your frames, and what to check',
  keywords: 'stack trace exception error traceback debug crash analyze explain panic stacktrace',
  detect: [
    {
      id: 'errors-stack',
      priority: 10,
      test: ({ raw, lines }) => looksLikeStack(raw, lines) && { what: 'a stack trace', label: 'Analyze this error' },
    },
    {
      id: 'errors-node',
      priority: 22,
      test: ({ raw }) =>
        !/^(UND_)?ERR_[A-Z_]+$/.test(raw) &&
        /\bERR_[A-Z][A-Z_]{3,}\b|\bnpm (ERR!|error) |FATAL ERROR: (Reached heap limit|Ineffective mark-compacts)|MaxListenersExceededWarning|\[DEP0\d{3}\]|\bUND_ERR_[A-Z_]+/.test(
          raw,
        ) && { what: 'a Node.js error', label: 'Explain this error' },
    },
  ],
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    let hideLib = store.get('err-hide-lib', true);
    el.innerHTML = `<div class="err-wrap">
      <div class="err-left">
        <div class="field-row"><label>Error, stack trace or console output</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="er-sample">Example</button><button class="btn sm ghost" id="er-clear">Clear</button></div></div>
        <textarea class="input mono" id="er-in" spellcheck="false" placeholder="Paste a stack trace, an exception, a failed build/CI log, or just the error message…"></textarea>
        <div class="faint" style="font-size:12px;margin-top:8px">Understands JavaScript/TypeScript, Node, Python, Java/Kotlin, .NET, Go, Rust, Ruby and PHP traces, plus ${KB.length} common errors from databases, HTTP, Docker, Kubernetes, git, npm and TLS.</div>
      </div>
      <div class="err-right" id="er-out"></div></div>`;
    const inp = $('#er-in', el),
      out = $('#er-out', el);
    function render() {
      last = inp.value;
      const t = inp.value.replace(/\t/g, '    ').trim();
      if (!t) {
        out.innerHTML = `<div class="err-empty">${icon('bug', 28)}<div><b>Paste an error to start.</b><br><span class="muted">Tip: you can paste anywhere in DevHub (outside a text box). It recognises stack traces and sends them here.</span></div></div>`;
        return;
      }
      const a = analyse(inp.value);
      const root = a.ex[a.lang === 'Python' || /Java|Kotlin|NET/.test(a.lang) ? a.ex.length - 1 : 0] || a.ex[0];
      const shown = hideLib ? a.ordered.filter(f => !f.lib) : a.ordered;
      const libCount = a.ordered.filter(f => f.lib).length;
      let h = `<div class="panel err-head">
        <div class="row" style="gap:8px;margin-bottom:8px">${a.lang ? `<span class="chip">${esc(a.lang)}</span>` : ''}<span class="chip">${a.frames.length} frame${a.frames.length === 1 ? '' : 's'}</span>${libCount ? `<span class="chip">${a.frames.length - libCount} yours · ${libCount} library</span>` : ''}${a.ex.length > 1 ? `<span class="chip warn">${a.ex.length} chained exceptions</span>` : ''}</div>
        ${root ? `<div class="err-type">${esc(root.type)}</div><div class="err-msg">${esc(root.msg || '(no message)')}</div>` : ''}
        ${a.ex.length > 1 ? `<div class="err-chain">${a.ex.map((e, i) => `<div class="${e === root ? 'root' : ''}"><span class="faint">${i === 0 ? 'thrown' : 'caused by'}</span> <b>${esc(e.type)}</b> ${esc(e.msg.slice(0, 160))}${e === root ? ' <span class="chip ok" style="height:20px">root cause</span>' : ''}</div>`).join('')}</div>` : ''}
        ${a.firstApp ? `<div class="err-start">${icon('arrow', 14)} <span>Start here:</span> <code>${esc(shortPath(a.firstApp.file))}${a.firstApp.line ? ':' + a.firstApp.line : ''}${a.firstApp.col ? ':' + a.firstApp.col : ''}</code>${a.firstApp.fn ? ` <span class="muted">in ${esc(a.firstApp.fn)}</span>` : ''}<button class="btn sm ghost icon" data-copy-text="${esc(a.firstApp.file + (a.firstApp.line ? ':' + a.firstApp.line : ''))}" title="Copy path" aria-label="Copy path">${icon('copy', 13)}</button></div>` : ''}
        ${a.rep.length ? `<div class="msg warn">${icon('repeat', 14)} <b>Recursion:</b> <code>${esc(a.rep[0][0].split('|')[0] || a.rep[0][0].split('|')[1])}</code> appears ${a.rep[0][1]} times. Look for a missing stop condition.</div>` : ''}
        ${a.facts.length ? `<div class="err-facts">${a.facts.map(f => `<span class="chip${f.tool ? ' link' : ''}" ${f.tool ? `role="button" tabindex="0" data-send="${f.tool}" data-v="${esc(f.v)}" title="Open in ${esc(DevHub.byId[f.tool] ? DevHub.byId[f.tool].name : '')}"` : ''}>${esc(f.k)}: <b class="mono">${esc(f.v)}</b></span>`).join('')}</div>` : ''}
      </div>`;
      if (a.kb.length)
        h += a.kb
          .map(
            (k, i) =>
              `<div class="panel err-kb${i ? ' sub' : ''}"><div class="panel-head">${icon(i ? 'info' : 'zap', 16)}<h3>${esc(k.title)}</h3>${i ? '<span class="chip" style="height:20px">also matches</span>' : ''}</div><p>${esc(k.why)}</p><div class="lbl">Check</div><ul>${k.fix.map(f => `<li>${md(f)}</li>`).join('')}</ul></div>`,
          )
          .join('');
      else
        h += `<div class="panel err-kb sub"><div class="panel-head">${icon('info', 16)}<h3>No known pattern matched</h3></div><p class="muted">Read the root cause line, then open the "Start here" frame. Searching the exact error type plus the library name usually finds it. Generic message? Add logging just before the top app frame.</p></div>`;
      if (a.frames.length)
        h += `<div class="panel"><div class="panel-head"><h3>Stack, innermost first</h3><div class="spacer"></div>${libCount ? `<label class="check" style="font-size:13px"><input type="checkbox" id="er-hide" ${hideLib ? 'checked' : ''}> Hide ${libCount} library frame${libCount === 1 ? '' : 's'}</label>` : ''}<button class="btn sm" id="er-copy-clean" title="Exception plus your own frames only, good for a ticket or chat">${icon('copy', 13)} Copy clean trace</button></div>
        <div class="err-frames">${shown.map(f => `<div class="err-frame${f.lib ? ' lib' : ''}${f === a.firstApp ? ' first' : ''}"><span class="fn">${esc(f.fn || '(module)')}</span><span class="loc" title="${esc(f.file)}">${esc(shortPath(f.file))}${f.line ? `<b>:${esc(f.line)}</b>` : ''}${f.col ? ':' + esc(f.col) : ''}</span>${f.code ? `<code class="src">${esc(f.code)}</code>` : ''}</div>`).join('') || '<div class="muted" style="padding:8px">All frames are library frames.</div>'}</div></div>`;
      out.innerHTML = h;
      const hide = $('#er-hide', out);
      if (hide)
        hide.onchange = () => {
          hideLib = hide.checked;
          store.set('err-hide-lib', hideLib);
          render();
        };
      const cc = $('#er-copy-clean', out);
      if (cc)
        cc.onclick = () =>
          DevHub.copy(
            [
              ...a.ex.map((e, i) => (i ? 'Caused by: ' : '') + e.type + (e.msg ? ': ' + e.msg : '')),
              ...a.ordered
                .filter(f => !f.lib)
                .map(
                  f =>
                    `    at ${f.fn ? f.fn + ' ' : ''}(${f.file}${f.line ? ':' + f.line : ''}${f.col ? ':' + f.col : ''})`,
                ),
            ].join('\n'),
            'Clean trace copied',
          );
    }
    out.addEventListener('click', e => {
      const s = e.target.closest('[data-send]');
      if (s) DevHub.send(s.dataset.send, s.dataset.v);
    });
    out.addEventListener('keydown', e => {
      const s = e.target.closest('[data-send]');
      if (s && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        s.click();
      }
    });
    inp.addEventListener('input', DevHub.debounce(render, 120));
    $('#er-sample', el).onclick = () => {
      inp.value = SAMPLE;
      render();
    };
    $('#er-clear', el).onclick = () => {
      inp.value = '';
      render();
      inp.focus();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
function shortPath(p) {
  p = String(p || '')
    .replace(/^webpack-internal:\/\/\/|^file:\/\/\/?|^webpack:\/\/\/?/, '')
    .replace(/\?[^:]*$/, '');
  const parts = p.split(/[\\/]/);
  return parts.length > 4 ? '…/' + parts.slice(-3).join('/') : p;
}
// `code` spans in KB text
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
export { analyse, parseFrames };
