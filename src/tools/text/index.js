/* =============================================================================
   TEXT TOOLS: one box, many one-click transforms. Case conversion, line
   sorting/dedupe, lists to SQL IN / JSON arrays, escaping for every context.
   Every action can be undone.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { replaceText } from '../../lib/textarea.js';
import './text.css';

const { $, esc, icon } = DevHub;
let last = '';

// Unicode-aware: Cyrillic, Greek, CJK and accented words are words too.
const words = s =>
  s
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
// Upper-case the first code point (not the first UTF-16 unit) and lower-case the rest.
const cap = w => {
  const c = String.fromCodePoint(w.codePointAt(0));
  return c.toUpperCase() + w.slice(c.length).toLowerCase();
};
// Plain decimal numbers that read back the same (so 007, 1.50, +1 stay text).
const canonNum = x => /^-?(0|[1-9]\d*)(\.\d*[1-9])?$/.test(x);
const graphemes = s =>
  typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(g => g.segment)
    : Array.from(s);
const perLine = f => s =>
  s
    .split('\n')
    .map(l => (l.trim() ? f(l) : l))
    .join('\n');
const lines = s => s.replace(/\r\n?/g, '\n').split('\n');
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const listItems = s =>
  lines(s)
    .map(l => l.trim())
    .filter(Boolean);

const GROUPS = [
  [
    'Case',
    [
      [
        'camelCase',
        perLine(l =>
          words(l)
            .map((w, i) => (i ? cap(w) : w.toLowerCase()))
            .join(''),
        ),
      ],
      ['PascalCase', perLine(l => words(l).map(cap).join(''))],
      [
        'snake_case',
        perLine(l =>
          words(l)
            .map(w => w.toLowerCase())
            .join('_'),
        ),
      ],
      [
        'kebab-case',
        perLine(l =>
          words(l)
            .map(w => w.toLowerCase())
            .join('-'),
        ),
      ],
      [
        'CONSTANT_CASE',
        perLine(l =>
          words(l)
            .map(w => w.toUpperCase())
            .join('_'),
        ),
      ],
      [
        'dot.case',
        perLine(l =>
          words(l)
            .map(w => w.toLowerCase())
            .join('.'),
        ),
      ],
      ['Title Case', s => s.replace(/[\p{L}\p{N}_]\S*/gu, cap)],
      [
        'Sentence case',
        s => s.toLowerCase().replace(/(^\s*[\p{L}\p{N}]|[.!?]\s+[\p{L}\p{N}])/gu, c => c.toUpperCase()),
      ],
      ['lower', s => s.toLowerCase()],
      ['UPPER', s => s.toUpperCase()],
      [
        'slug',
        perLine(l =>
          l
            .normalize('NFKD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, ''),
        ),
      ],
    ],
  ],
  [
    'Lines',
    [
      ['Sort A→Z', s => lines(s).sort(natural.compare).join('\n')],
      ['Sort Z→A', s => lines(s).sort(natural.compare).reverse().join('\n')],
      [
        'Sort by length',
        s =>
          lines(s)
            .sort((a, b) => a.length - b.length)
            .join('\n'),
      ],
      ['Unique', s => [...new Set(lines(s))].join('\n')],
      [
        'Only duplicates',
        s => {
          const c = new Map();
          lines(s).forEach(l => c.set(l, (c.get(l) || 0) + 1));
          return [...c]
            .filter(([, n]) => n > 1)
            .map(([k, n]) => `${n}× ${k}`)
            .join('\n');
        },
      ],
      [
        'Count occurrences',
        s => {
          const c = new Map();
          lines(s)
            .filter(l => l.trim())
            .forEach(l => c.set(l, (c.get(l) || 0) + 1));
          return [...c]
            .sort((a, b) => b[1] - a[1])
            .map(([k, n]) => `${String(n).padStart(5)}  ${k}`)
            .join('\n');
        },
      ],
      ['Reverse', s => lines(s).reverse().join('\n')],
      [
        'Shuffle',
        s => {
          const a = lines(s);
          for (let i = a.length - 1; i > 0; i--) {
            const j = DevHub.randInt(i + 1);
            [a[i], a[j]] = [a[j], a[i]];
          }
          return a.join('\n');
        },
      ],
      [
        'Remove blank',
        s =>
          lines(s)
            .filter(l => l.trim())
            .join('\n'),
      ],
      [
        'Trim',
        s =>
          lines(s)
            .map(l => l.trim())
            .join('\n'),
      ],
      [
        'Number lines',
        s => {
          const a = lines(s),
            w = String(a.length).length;
          return a.map((l, i) => `${String(i + 1).padStart(w)}  ${l}`).join('\n');
        },
      ],
      ['Join with ", "', s => listItems(s).join(', ')],
      [
        'Split on commas',
        s =>
          s
            .split(/\s*[,;]\s*/)
            .filter(Boolean)
            .join('\n'),
      ],
    ],
  ],
  [
    'Lists',
    [
      [
        "SQL IN ('a','b')",
        s =>
          '(' +
          listItems(s)
            .map(x => (canonNum(x) ? x : "'" + x.replace(/'/g, "''") + "'"))
            .join(', ') +
          ')',
      ],
      [
        'JSON array',
        s =>
          JSON.stringify(
            listItems(s).map(x => (canonNum(x) && String(+x) === x ? +x : x)),
            null,
            2,
          ),
      ],
      [
        'JSON array → lines',
        s => {
          const v = JSON.parse(s);
          if (!Array.isArray(v)) throw new Error('Not a JSON array');
          return v.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n');
        },
      ],
      [
        'Quote each',
        s =>
          listItems(s)
            .map(x => JSON.stringify(x))
            .join(',\n'),
      ],
      [
        'Markdown bullets',
        s =>
          listItems(s)
            .map(x => '- ' + x)
            .join('\n'),
      ],
      [
        'Markdown checklist',
        s =>
          listItems(s)
            .map(x => '- [ ] ' + x)
            .join('\n'),
      ],
      [
        'Columns → TSV',
        s =>
          lines(s)
            .map(l =>
              l
                .trim()
                .split(/\s{2,}|\t/)
                .join('\t'),
            )
            .join('\n'),
      ],
    ],
  ],
  [
    'Escape',
    [
      ['JSON string', s => JSON.stringify(s)],
      // Accepts a quoted JSON string, or just its body (say \"hi\"\n): bare quotes and raw control characters are escaped, existing escapes kept.
      [
        'Unescape JSON',
        s => {
          const v = JSON.parse(
            /^\s*".*"\s*$/s.test(s)
              ? s
              : '"' +
                  s.replace(/\\[\s\S]|"|[\u0000-\u001f]/g, m =>
                    m.length === 2 ? m : m === '"' ? '\\"' : '\\u' + m.charCodeAt(0).toString(16).padStart(4, '0'),
                  ) +
                  '"',
          );
          return typeof v === 'string' ? v : JSON.stringify(v);
        },
      ],
      ['JS template `…`', s => '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`'],
      ['Regex literal', s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')],
      ['Shell (single quotes)', s => "'" + s.replace(/'/g, "'\\''") + "'"],
      ['PowerShell', s => "'" + s.replace(/'/g, "''") + "'"],
      ['SQL string', s => "'" + s.replace(/'/g, "''") + "'"],
      ['C# verbatim @""', s => '@"' + s.replace(/"/g, '""') + '"'],
      ['XML / HTML', s => esc(s)],
      [
        'Strip HTML tags',
        s => {
          const d = new DOMParser().parseFromString(s, 'text/html');
          return d.body.textContent || '';
        },
      ],
      ['Remove accents', s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '')],
      [
        'ROT13',
        s =>
          s.replace(/[a-z]/gi, c =>
            String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26),
          ),
      ],
      ['Reverse text', s => graphemes(s).reverse().join('')],
    ],
  ],
];

DevHub.register({
  id: 'text',
  order: 35,
  name: 'Text tools',
  group: 'Transform',
  icon: 'text',
  kit: 'transform',
  desc: 'Change case, sort and dedupe lines, make SQL IN lists, escape for any language',
  keywords:
    'case camel snake kebab pascal title upper lower sort lines unique dedupe duplicates reverse shuffle trim join split escape unescape slug sql in list rot13 count words',
  detect: {
    priority: 62,
    test: ({ one, hasMatch }) => !one && !hasMatch() && { what: 'some text', label: 'Sort, dedupe, change case…' },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    const undo = [];
    el.innerHTML = `<div class="split" style="grid-template-columns:minmax(0,1.3fr) minmax(300px,1fr)">
      <div><div class="field-row"><label>Text</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="tx-undo" disabled>Undo</button><button class="btn sm" data-copy="#tx-in">${icon('copy', 13)} Copy</button></div></div>
        <textarea class="input mono" id="tx-in" spellcheck="false" style="min-height:calc(100vh - 220px)" placeholder="Paste text or a list, then pick an action. Actions apply to the selection if there is one."></textarea>
        <div class="statusbar faint" id="tx-st"></div></div>
      <div>${GROUPS.map(([g, acts], gi) => `<div class="panel" style="padding:12px 14px"><div class="lbl">${g}</div><div class="tx-acts">${acts.map(([n], ai) => `<button class="btn sm" data-a="${gi}:${ai}">${esc(n)}</button>`).join('')}</div></div>`).join('')}<div id="tx-err"></div></div></div>`;
    const inp = $('#tx-in', el);
    const stat = () => {
      last = inp.value;
      const s = inp.value;
      $('#tx-st', el).textContent = [
        [Array.from(s).length, 'char'],
        [(s.match(/\S+/g) || []).length, 'word'],
        [s ? lines(s).length : 0, 'line'],
        [s ? new Set(lines(s)).size : 0, 'unique line'],
      ]
        .map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`)
        .join(' · ');
      // after you type, the button would throw your typing away, so it turns off (Ctrl+Z still works)
      if (undo.length && undo[undo.length - 1].after !== s) undo.length = 0;
      $('#tx-undo', el).disabled = !undo.length;
    };
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const [gi, ai] = b.dataset.a.split(':').map(Number),
        fn = GROUPS[gi][1][ai][1];
      const a = inp.selectionStart,
        z = inp.selectionEnd,
        sel = z > a;
      $('#tx-err', el).innerHTML = '';
      try {
        const src = sel ? inp.value.slice(a, z) : inp.value,
          res = fn(src);
        const before = inp.value,
          after = (sel ? before.slice(0, a) + res + before.slice(z) : res).replace(/\r\n?/g, '\n');
        if (after !== before) undo.push({ before, after });
        replaceText(inp, after);
        if (sel) inp.setSelectionRange(a, a + res.length);
        stat();
      } catch (err) {
        $('#tx-err', el).innerHTML = `<div class="msg err">${esc(err.message)}</div>`;
      }
    });
    $('#tx-undo', el).onclick = () => {
      if (undo.length) {
        replaceText(inp, undo.pop().before);
        stat();
      }
    };
    inp.oninput = stat;
    inp.value = last;
    stat();
    inp.focus();
  },
});
