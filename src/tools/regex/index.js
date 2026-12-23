/* =============================================================================
   REGEX TESTER: live matches and groups, replace preview, a plain-English
   explanation of the pattern, a library of common patterns, and code to copy.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { createSandbox } from '../../core/sandbox.js';
import './regex.css';

const { $, esc, icon, store } = DevHub;
let mem = null;
/** A /pattern/flags literal. An unescaped slash inside means it is a path, not a pattern. */
const SLASHED = /^\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\n])+)\/([dgimsuvy]*)$/;

const LIB = [
  ['Email (practical)', '[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+', 'gi'],
  ['URL', 'https?:\\/\\/[^\\s/$.?#][^\\s]*', 'gi'],
  ['IPv4 address', '\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b', 'g'],
  ['UUID', '\\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b', 'gi'],
  [
    'ISO 8601 date-time',
    '\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?)?',
    'g',
  ],
  ['Semantic version', '\\bv?(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-([\\w.-]+))?(?:\\+([\\w.-]+))?\\b', 'g'],
  ['Hex colour', '#(?:[0-9a-fA-F]{3,4}){1,2}\\b', 'g'],
  ['JWT', 'eyJ[\\w-]+\\.eyJ[\\w-]+\\.[\\w-]*', 'g'],
  ['Phone (E.164)', '\\+[1-9]\\d{6,14}', 'g'],
  ['Slug', '^[a-z0-9]+(?:-[a-z0-9]+)*$', 'gm'],
  ['Strong password (8+, upper, lower, digit, symbol)', '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{8,}$', 'gm'],
  ['Log level + message', '^(?<time>\\S+\\s\\S+)\\s+(?<level>INFO|WARN|ERROR|DEBUG)\\s+(?<msg>.*)$', 'gm'],
  ['Key=value pairs', '(?<key>\\w+)=(?<value>"[^"]*"|\\S+)', 'g'],
  ['Duplicate words', '\\b(\\w+)\\s+\\1\\b', 'gi'],
  ['Trailing whitespace', '[ \\t]+$', 'gm'],
  ['Blank lines', '^\\s*$\\n', 'gm'],
  ['HTML tag', '<\\/?([a-zA-Z][\\w-]*)\\b[^>]*>', 'g'],
  ['Quoted string', '"(?:[^"\\\\]|\\\\.)*"', 'g'],
  ['Number (int/float/exp)', '-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?', 'g'],
  ['File path + line (stack frames)', '(?<file>[\\w./\\\\-]+\\.\\w+):(?<line>\\d+)(?::(?<col>\\d+))?', 'g'],
];
const SAMPLE = `2026-12-05 10:14:22 INFO  Server listening on http://localhost:3000
2026-12-05 10:14:25 WARN  Slow query (812 ms) user=alice@example.com id=7f3c2a10-4b1d-4e8a-9c2f-1a2b3c4d5e6f
2026-12-05 10:14:31 ERROR Request failed status=502 path="/api/orders" ip=10.0.3.17 version=v2.4.1`;

// Plain-English explanation of a JS regex, token by token.
function explain(src) {
  const out = [];
  let i = 0;
  const Q = q =>
    q === '*'
      ? 'zero or more'
      : q === '+'
        ? 'one or more'
        : q === '?'
          ? 'optional'
          : (m =>
              m
                ? m[2] === undefined
                  ? `exactly ${m[1]}`
                  : m[2] === ''
                    ? `${m[1]} or more`
                    : `${m[1]} to ${m[2]}`
                : q)(/^\{(\d+)(?:,(\d*))?\}$/.exec(q));
  const ESC = {
    d: 'a digit',
    D: 'a non-digit',
    w: 'a word character (letter, digit, _)',
    W: 'a non-word character',
    s: 'whitespace',
    S: 'non-whitespace',
    b: 'a word boundary',
    B: 'not a word boundary',
    n: 'newline',
    r: 'carriage return',
    t: 'tab',
    0: 'NUL',
  };
  while (i < src.length) {
    let tok = '',
      desc = '',
      c = src[i];
    if (c === '\\') {
      const n = src[i + 1];
      if (/[1-9]/.test(n)) {
        const m = /^\\(\d+)/.exec(src.slice(i));
        tok = m[0];
        desc = `the same text as group ${m[1]}`;
      } else if (n === 'k') {
        const m = /^\\k<(\w+)>/.exec(src.slice(i));
        tok = m ? m[0] : '\\k';
        desc = m ? `the same text as group "${m[1]}"` : 'named backreference';
      } else if (n === 'u' || n === 'x') {
        const m = /^\\(u\{[0-9a-f]+\}|u[0-9a-f]{4}|x[0-9a-f]{2})/i.exec(src.slice(i));
        tok = m ? m[0] : src.slice(i, i + 2);
        desc = 'the character ' + tok;
      } else if (n === 'p' || n === 'P') {
        const m = /^\\[pP]\{[^}]+\}/.exec(src.slice(i));
        tok = m ? m[0] : src.slice(i, i + 2);
        desc = (n === 'P' ? 'not ' : '') + 'a Unicode ' + tok.slice(3, -1) + ' character';
      } else {
        tok = src.slice(i, i + 2);
        desc = ESC[n] || `a literal "${n}"`;
      }
    } else if (c === '[') {
      let j = i + 1;
      if (src[j] === '^') j++;
      if (src[j] === ']') j++;
      while (j < src.length && src[j] !== ']') {
        if (src[j] === '\\') j++;
        j++;
      }
      tok = src.slice(i, j + 1);
      desc = (tok[1] === '^' ? 'any character except ' : 'one of ') + tok.slice(tok[1] === '^' ? 2 : 1, -1);
    } else if (c === '(') {
      const m = /^\((\?(:|=|!|<=|<!|<(\w+)>))?/.exec(src.slice(i));
      tok = m[0];
      desc = !m[1]
        ? 'start of a capturing group'
        : m[2] === ':'
          ? 'start of a non-capturing group'
          : m[2] === '='
            ? 'followed by (lookahead):'
            : m[2] === '!'
              ? 'NOT followed by:'
              : m[2] === '<='
                ? 'preceded by (lookbehind):'
                : m[2] === '<!'
                  ? 'NOT preceded by:'
                  : `start of group "${m[3]}"`;
    } else if (c === ')') {
      tok = ')';
      desc = 'end of group';
    } else if (c === '|') {
      tok = '|';
      desc = 'OR';
    } else if (c === '^') {
      tok = '^';
      desc = 'start of the line/string';
    } else if (c === '$') {
      tok = '$';
      desc = 'end of the line/string';
    } else if (c === '.') {
      tok = '.';
      desc = 'any character (except newline unless the s flag is on)';
    } else {
      const m = /^[^\\[\]().|^$*+?{}]+/.exec(src.slice(i));
      tok = m ? m[0] : c;
      desc = m ? `the text "${tok}"` : `"${c}"`;
    }
    i += tok.length || 1;
    const q = /^(\*|\+|\?|\{\d+(?:,\d*)?\})(\?|\+)?/.exec(src.slice(i));
    if (q) {
      i += q[0].length;
      desc += ` — ${Q(q[1])}${q[2] === '?' ? ' (as few as possible)' : ''}`;
      tok += q[0];
    }
    out.push([tok, desc]);
  }
  return out;
}
// A JavaScript replacement string ($& $1 $<name> $$) written the way another language reads it.
export function portRepl(lang, repl, groups) {
  const lit = {
    py: c => (c === '\\' ? '\\\\' : c),
    java: c => (c === '\\' || c === '$' ? '\\' + c : c),
    cs: c => (c === '$' ? '$$' : c),
    go: c => (c === '$' ? '$$' : c),
  }[lang];
  const ref = n =>
    lang === 'py' ? `\\g<${n}>` : lang === 'go' ? '${' + n + '}' : /^\d/.test(n) ? '$' + n : '${' + n + '}';
  let out = '';
  for (let i = 0; i < repl.length; i++) {
    const rest = repl.slice(i);
    let m;
    if (rest.startsWith('$$')) {
      out += lit('$');
      i++;
    } else if (rest.startsWith('$&')) {
      out += ref('0');
      i++;
    } else if ((m = /^\$<([A-Za-z_]\w*)>/.exec(rest))) {
      out += ref(m[1]);
      i += m[0].length - 1;
    } else if ((m = /^\$(\d\d?)/.exec(rest))) {
      // like JavaScript: $12 is group 1 then "2" when there is no group 12; a missing group stays as text
      let n = m[1];
      if (+n > groups || +n === 0) n = n.length === 2 && +n[0] >= 1 && +n[0] <= groups ? n[0] : '';
      if (n) {
        out += ref(String(+n));
        i += n.length;
      } else out += lit('$');
    } else out += lit(repl[i]);
  }
  return out;
}
function codeFor(lang, src, flags, repl) {
  const g = flags.includes('g');
  const pyFlags = [
    flags.includes('i') && 're.IGNORECASE',
    flags.includes('m') && 're.MULTILINE',
    flags.includes('s') && 're.DOTALL',
  ]
    .filter(Boolean)
    .join(' | ');
  const javaFlags = [
    flags.includes('i') && 'Pattern.CASE_INSENSITIVE',
    flags.includes('m') && 'Pattern.MULTILINE',
    flags.includes('s') && 'Pattern.DOTALL',
  ]
    .filter(Boolean)
    .join(' | ');
  const csFlags = [
    flags.includes('i') && 'RegexOptions.IgnoreCase',
    flags.includes('m') && 'RegexOptions.Multiline',
    flags.includes('s') && 'RegexOptions.Singleline',
  ]
    .filter(Boolean)
    .join(' | ');
  const jstr = s => JSON.stringify(s);
  const pySrc = src.replace(/\(\?<(\w+)>/g, '(?P<$1>');
  const pyStr = p =>
    /\\$/.test(p)
      ? jstr(p)
      : !p.includes('"')
        ? 'r"' + p + '"'
        : !p.includes("'")
          ? "r'" + p + "'"
          : !p.includes('"""') && !p.endsWith('"')
            ? 'r"""' + p + '"""'
            : jstr(p);
  if (lang === 'js')
    return `const re = /${src.replace(/\\[\s\S]|\//g, c => (c === '/' ? '\\/' : c))}/${flags};\n${g ? `for (const m of text.matchAll(re)) {\n  console.log(m[0], m.index, m.groups);\n}` : `const m = text.match(re);`}${repl != null ? `\nconst result = text.replace(re, ${jstr(repl)});` : ''}`;
  if (lang === 'py')
    return `import re\n\npattern = re.compile(${pyStr(pySrc)}${pyFlags ? ', ' + pyFlags : ''})\nfor m in pattern.finditer(text):\n    print(m.group(0), m.start(), m.groupdict())${repl != null ? `\nresult = pattern.sub(${jstr(portRepl('py', repl, groupNames(src).length))}, text)` : ''}`;
  if (lang === 'java')
    return `Pattern p = Pattern.compile(${jstr(src)}${javaFlags ? ', ' + javaFlags : ''});\nMatcher m = p.matcher(text);\nwhile (m.find()) {\n    System.out.println(m.group() + " at " + m.start());\n}${repl != null ? `\nString result = p.matcher(text).replaceAll(${jstr(portRepl('java', repl, groupNames(src).length))});` : ''}`;
  if (lang === 'cs')
    return `var re = new Regex(@"${src.replace(/"/g, '""')}"${csFlags ? ', ' + csFlags : ''});\nforeach (Match m in re.Matches(text))\n{\n    Console.WriteLine($"{m.Value} at {m.Index}");\n}${repl != null ? `\nvar result = re.Replace(text, ${jstr(portRepl('cs', repl, groupNames(src).length))});` : ''}`;
  if (lang === 'go')
    return `re := regexp.MustCompile(\`${(flags.match(/[ims]/g) || []).length ? '(?' + (flags.match(/[ims]/g) || []).join('') + ')' : ''}${src.replace(/\(\?<(\w+)>/g, '(?P<$1>')}\`)\nfor _, m := range re.FindAllStringSubmatchIndex(text, -1) {\n\tfmt.Println(text[m[0]:m[1]], m[0])\n}${repl != null ? `\nresult := re.ReplaceAllString(text, ${jstr(portRepl('go', repl, groupNames(src).length))})` : ''}\n// Note: Go's RE2 has no lookarounds or backreferences.`;
  return '';
}

// Matching runs in a Web Worker so a slow pattern can be stopped. A regex can't be interrupted on the
// main thread: a 400 ms check between matches never runs if a single exec() backtracks for minutes.
// Names of the capturing groups in order (null for unnamed ones), skipping escapes and character classes.
function groupNames(p) {
  const out = [];
  let cls = false;
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (cls) {
      if (c === ']') cls = false;
      continue;
    }
    if (c === '[') {
      cls = true;
      continue;
    }
    if (c !== '(') continue;
    if (p[i + 1] !== '?') {
      out.push(null);
      continue;
    }
    const n = /^\?<([A-Za-z_$][\w$]*)>/.exec(p.slice(i + 1));
    if (n) out.push(n[1]);
  }
  return out;
}
const RX_LIMIT = 1500;
const WORKER_SRC = `onmessage = e => {
  const { src, flags, text, repl } = e.data;
  try {
    const re = new RegExp(src, flags), g = new RegExp(src, flags.includes('g') ? flags : flags + 'g');
    const ms = []; let m, n = 0;
    while ((m = g.exec(text)) && n < 5000) {
      ms.push({ a: [...m], index: m.index, groups: m.groups ? { ...m.groups } : null }); n++;
      if (m[0] === '') g.lastIndex += (g.unicode || g.unicodeSets) && text.codePointAt(g.lastIndex) > 0xffff ? 2 : 1;
      if (!flags.includes('g')) break;
    }
    postMessage({ ms, out: repl == null ? null : text.replace(re, repl) });
  } catch (err) { postMessage({ error: err.message }); }
};`;
function matcher() {
  const box = createSandbox({ source: WORKER_SRC, timeoutMs: RX_LIMIT, reuseUrl: true });
  return {
    cancel: () => box.cancel(),
    dispose: () => box.dispose(),
    run(job, done) {
      box.run(job, {
        onMessage: done,
        onUnavailable: () => done(runInline(job)),
        onError: () => done(runInline(job)),
        onTimeout: () => done({ timeout: true }),
      });
    },
  };
}
// Fallback when workers are unavailable: the old in-page loop, with its time check between matches.
function runInline({ src, flags, text, repl }) {
  try {
    const re = new RegExp(src, flags),
      g = new RegExp(src, flags.includes('g') ? flags : flags + 'g');
    const ms = [];
    let m,
      n = 0;
    const t0 = performance.now();
    while ((m = g.exec(text)) && n < 5000) {
      ms.push({ a: [...m], index: m.index, groups: m.groups || null });
      n++;
      if (m[0] === '') g.lastIndex += (g.unicode || g.unicodeSets) && text.codePointAt(g.lastIndex) > 0xffff ? 2 : 1;
      if (!flags.includes('g')) break;
      if (performance.now() - t0 > 400) return { timeout: true };
    }
    return { ms, out: repl == null ? null : text.replace(re, repl) };
  } catch (err) {
    return { error: err.message };
  }
}

DevHub.register({
  id: 'regex',
  order: 24,
  name: 'Regex tester',
  group: 'Debug',
  icon: 'regex',
  kit: 'debug',
  desc: 'Live matches, groups, replace, plain-English explanation and code',
  keywords: 'regex regexp regular expression pattern match test replace groups capture',
  detect: {
    priority: 43,
    test: ({ raw, one }) =>
      one &&
      ((SLASHED.test(raw) && /[\\[\](){}*+?^$|]/.test(raw)) ||
        (/^\^.+\$$/.test(raw) && /\\[dwsb]|[[{(]/.test(raw))) && {
        what: 'a regular expression',
        label: 'Test this pattern',
      },
  },
  render(el, ctx) {
    mem =
      mem ||
      store.get('regex-last', {
        src: '(?<level>INFO|WARN|ERROR)\\s+(?<msg>.*)',
        flags: 'gm',
        text: SAMPLE,
        repl: '',
        useRepl: false,
      });
    if (ctx.input != null) {
      const s = ctx.input.trim();
      const m = !/\n/.test(s) && SLASHED.exec(s);
      // A pasted pattern goes in the pattern field; other text is what to test against.
      if (m) Object.assign(mem, { src: m[1], flags: m[2] });
      else if (!/\n/.test(s) && /^\^.+\$$/.test(s)) mem.src = s;
      else mem.text = ctx.input;
    }
    let lang = store.get('regex-lang', 'js');
    el.innerHTML = `<div class="panel" style="padding:14px 16px">
        <div class="rx-pat"><span class="rx-sl">/</span><input class="input mono" id="rx-src" spellcheck="false" placeholder="pattern"><span class="rx-sl">/</span>
          <div class="seg rx-flags" id="rx-flags">${['g', 'i', 'm', 's', 'u', 'y'].map(f => `<button data-f="${f}" title="${{ g: 'global: all matches', i: 'ignore case', m: 'multiline: ^ and $ match at line breaks', s: 'dotAll: . matches newlines', u: 'unicode', y: 'sticky' }[f]}">${f}</button>`).join('')}</div>
          <div class="menu-wrap"><button class="btn" id="rx-lib-b">${icon('book', 14)} Library</button><div class="menu" id="rx-lib" hidden style="max-height:60vh;overflow:auto;width:340px">${LIB.map((l, i) => `<button data-lib="${i}"><span>${esc(l[0])}</span></button>`).join('')}</div></div></div>
        <div id="rx-err"></div></div>
      <div class="split">
        <div><div class="field-row"><label>Test text</label><span class="faint" id="rx-count" style="font-size:12.5px"></span></div>
          <div class="rx-box"><div class="rx-hl mono" id="rx-hl" aria-hidden="true"></div><textarea class="input mono" id="rx-text" spellcheck="false"></textarea></div>
          <div class="field-row" style="margin-top:14px"><label class="check" style="text-transform:none;letter-spacing:0;font-size:13px;color:var(--text)"><input type="checkbox" id="rx-userepl"> Replace with</label></div>
          <input class="input mono" id="rx-repl" style="width:100%" placeholder="$1, $<name>, $& (whole match)" spellcheck="false">
          <div id="rx-replout"></div></div>
        <div><div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>Matches</h3></div><div id="rx-matches" class="rx-matches"></div></div>
          <div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>Explanation</h3></div><div id="rx-exp" class="rx-exp"></div></div>
          <div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:8px"><h3>Code</h3><div class="spacer"></div><div class="seg" id="rx-lang">${[
            ['js', 'JS'],
            ['py', 'Python'],
            ['java', 'Java'],
            ['cs', 'C#'],
            ['go', 'Go'],
          ]
            .map(([k, n]) => `<button data-v="${k}">${n}</button>`)
            .join(
              '',
            )}</div><button class="btn sm ghost icon" data-copy="#rx-code" title="Copy" aria-label="Copy">${icon('copy', 14)}</button></div><pre class="code-out" id="rx-code" style="min-height:0"></pre></div></div></div>`;
    const src = $('#rx-src', el),
      text = $('#rx-text', el),
      hl = $('#rx-hl', el),
      repl = $('#rx-repl', el),
      userepl = $('#rx-userepl', el);
    src.value = mem.src;
    text.value = mem.text;
    repl.value = mem.repl;
    userepl.checked = mem.useRepl;
    const runner = matcher();
    function run() {
      Object.assign(mem, { src: src.value, text: text.value, repl: repl.value, useRepl: userepl.checked });
      store.set('regex-last', {
        src: mem.src,
        flags: mem.flags,
        repl: mem.repl,
        useRepl: mem.useRepl,
        text: mem.text.length < 4000 ? mem.text : '',
      });
      [...$('#rx-flags', el).children].forEach(b => b.classList.toggle('on', mem.flags.includes(b.dataset.f)));
      [...$('#rx-lang', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === lang));
      $('#rx-err', el).innerHTML = '';
      repl.disabled = !userepl.checked;
      try {
        new RegExp(src.value, mem.flags);
      } catch (e) {
        runner.cancel();
        $('#rx-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        hl.innerHTML = esc(text.value) + '\n';
        $('#rx-matches', el).innerHTML = '';
        $('#rx-count', el).textContent = '';
        $('#rx-replout', el).innerHTML = '';
        return;
      }
      const warn = /\((?:[^()]*[+*])\)[+*]|\(\.\*\)\+|(\.\*){2,}/.test(src.value)
        ? `<div class="msg warn">${icon('alert', 13)} Nested quantifiers like <code>(a+)+</code> can backtrack catastrophically on long input (ReDoS).</div>`
        : '';
      $('#rx-err', el).innerHTML = warn;
      $('#rx-exp', el).innerHTML = src.value
        ? explain(src.value)
            .map(([t, d]) => `<div><code>${esc(t)}</code><span>${esc(d)}</span></div>`)
            .join('')
        : '';
      $('#rx-code', el).textContent = src.value
        ? codeFor(lang, src.value, mem.flags, userepl.checked ? repl.value : null)
        : '';
      const s = text.value,
        wantRepl = userepl.checked && !!src.value;
      if (!src.value) {
        runner.cancel();
        show(s, [], null, '');
        return;
      }
      // Matching runs in a worker with a time limit, so a catastrophic pattern can't freeze the tab
      // (and can't freeze it again on the next start, when the saved pattern is re-run).
      $('#rx-count', el).textContent = 'Matching…';
      runner.run({ src: src.value, flags: mem.flags, text: s, repl: wantRepl ? repl.value : null }, res => {
        if (res.timeout) {
          $('#rx-err', el).innerHTML =
            warn +
            `<div class="msg warn">${icon('alert', 13)} Stopped after ${RX_LIMIT / 1000} s: the pattern is too slow on this text, probably catastrophic backtracking. Matches are not shown.</div>`;
          show(s, [], null, 'timeout');
          return;
        }
        if (res.error) {
          $('#rx-err', el).innerHTML = `<div class="msg err">${esc(res.error)}</div>`;
          show(s, [], null, '');
          return;
        }
        show(
          s,
          res.ms.map(x => Object.assign(x.a, { index: x.index, groups: x.groups || undefined })),
          res.out,
          '',
        );
      });
    }
    function show(s, ms, out, state) {
      $('#rx-count', el).textContent =
        state === 'timeout'
          ? 'Timed out'
          : src.value
            ? `${ms.length}${ms.length >= 5000 ? '+' : ''} match${ms.length === 1 ? '' : 'es'}`
            : '';
      // highlight
      let h = '',
        at = 0;
      ms.forEach((m, i) => {
        h += esc(s.slice(at, m.index)) + `<mark class="m${i % 2}">${esc(m[0]) || '<i class="rx-empty"></i>'}</mark>`;
        at = m.index + m[0].length;
      });
      hl.innerHTML = h + esc(s.slice(at)) + '\n';
      // matches table
      const names = groupNames(src.value);
      $('#rx-matches', el).innerHTML = !src.value
        ? '<span class="faint">Type a pattern.</span>'
        : state === 'timeout'
          ? '<span class="muted">Timed out.</span>'
          : !ms.length
            ? '<span class="muted">No matches.</span>'
            : ms
                .slice(0, 200)
                .map(
                  (m, i) =>
                    `<div class="rx-m"><div><span class="faint">#${i + 1}</span> <code>${esc(m[0]) || '<i>empty</i>'}</code> <span class="faint">at ${m.index}</span></div>${
                      m.length > 1
                        ? `<div class="rx-groups">${m
                            .slice(1)
                            .map((g, j) => {
                              const name = names[j];
                              return `<span><b>${name ? esc(name) : j + 1}</b> ${g === undefined ? '<i class="faint">unmatched</i>' : `<code>${esc(g)}</code>`}</span>`;
                            })
                            .join('')}</div>`
                        : ''
                    }</div>`,
                )
                .join('') + (ms.length > 200 ? `<div class="faint">…and ${ms.length - 200} more</div>` : '');
      $('#rx-replout', el).innerHTML =
        out != null
          ? `<div class="lbl" style="margin-top:12px">Result</div><div class="out" id="rx-res" style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc(out)}</div><div class="row" style="margin-top:6px"><button class="btn sm" data-copy="#rx-res">${icon('copy', 13)} Copy result</button></div>`
          : '';
      sync();
    }
    // The highlight layer must lay text out exactly like the textarea, or wrapped lines drift apart.
    // Copy the textarea's real metrics instead of trusting the stylesheet (other rules such as
    // textarea.input can win the cascade), and keep its scrollbar width out of the wrap width.
    const COPY = [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'lineHeight',
      'letterSpacing',
      'tabSize',
      'paddingTop',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'borderRightWidth',
    ];
    const sync = () => {
      const cs = getComputedStyle(text);
      for (const k of COPY) hl.style[k] = cs[k];
      const bl = parseFloat(cs.borderLeftWidth) || 0,
        br = parseFloat(cs.borderRightWidth) || 0,
        bar = Math.max(0, text.offsetWidth - text.clientWidth - bl - br);
      hl.style.paddingRight = `${(parseFloat(cs.paddingRight) || 0) + bar}px`;
      hl.style.top = text.offsetTop + 'px';
      hl.style.left = text.offsetLeft + 'px';
      hl.style.width = text.offsetWidth + 'px';
      hl.style.height = text.offsetHeight + 'px';
      hl.scrollTop = text.scrollTop;
      hl.scrollLeft = text.scrollLeft;
    };
    text.addEventListener('scroll', sync);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (ro) ro.observe(text);
    $('#rx-flags', el).onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const f = b.dataset.f;
      mem.flags = mem.flags.includes(f) ? mem.flags.replace(f, '') : mem.flags + f;
      run();
    };
    $('#rx-lang', el).onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      lang = b.dataset.v;
      store.set('regex-lang', lang);
      run();
    };
    const lib = $('#rx-lib', el);
    $('#rx-lib-b', el).onclick = e => {
      e.stopPropagation();
      lib.hidden = !lib.hidden;
    };
    lib.onclick = e => {
      const b = e.target.closest('[data-lib]');
      if (!b) return;
      const l = LIB[+b.dataset.lib];
      src.value = l[1];
      mem.flags = l[2];
      lib.hidden = true;
      run();
    };
    const close = e => {
      if (!e.target.closest('.menu-wrap')) lib.hidden = true;
    };
    document.addEventListener('click', close);
    const deb = DevHub.debounce(run, 80);
    src.oninput = deb;
    text.oninput = deb;
    repl.oninput = deb;
    userepl.onchange = run;
    run();
    src.focus();
    return () => {
      document.removeEventListener('click', close);
      if (ro) ro.disconnect();
      runner.dispose();
    };
  },
});
