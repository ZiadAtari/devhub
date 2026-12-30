/* =============================================================================
   SQL: format and minify queries, upper-case keywords, and lint for the classic
   mistakes (UPDATE without WHERE, = NULL, NOT IN with NULLs, unbalanced quotes…).
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { replaceText } from '../../lib/textarea.js';

const { $, esc, icon, store } = DevHub;
let last = '';

const KW = new Set(
  (
    'select from where and or not in is null like ilike between exists as on join inner left right full outer cross natural using group by order having limit offset fetch first next rows only union all intersect except distinct ' +
    'insert into values update set delete returning with recursive case when then else end asc desc nulls create table index view alter add drop column primary key foreign references unique default check constraint if ' +
    'truncate merge matched over partition window lateral true false any some cast coalesce count sum avg min max top begin commit rollback transaction grant revoke to cascade replace temporary temp materialized conflict do nothing'
  ).split(' '),
);
const MAJOR = [
  'WITH',
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'UNION',
  'UNION ALL',
  'INTERSECT',
  'EXCEPT',
  'INSERT INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE FROM',
  'RETURNING',
  'ON CONFLICT',
  'WINDOW',
  'MERGE INTO',
  'USING',
  'WHEN MATCHED',
  'WHEN NOT MATCHED',
];
const JOINS = /^((NATURAL |CROSS |INNER |LEFT |RIGHT |FULL )?(OUTER )?JOIN|LEFT JOIN|RIGHT JOIN)$/;

function tokenize(s) {
  // Strings accept '' and MySQL-style \' escapes; $$…$$ bodies are kept as one token. Multi-char operators
  // (Postgres JSON/array/regex ops, MySQL <=>) are single tokens so they are never split by a space.
  const t = [],
    re =
      /(--[^\n]*|\/\*[\s\S]*?\*\/)|((?:(?<![\p{L}\p{N}_$])(?:[NEXB]|U&))?'(?:[^'\\]|\\[\s\S]|'')*'?|"(?:[^"]|"")*"?|`[^`]*`?|\[[^\]]*\]?|\$\$[\s\S]*?(?:\$\$|$))|(0x[\da-f]+|0b[01]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?![\p{L}_$]))|([\p{L}\p{N}_][\p{L}\p{M}\p{N}_$]*|\$\d+|@@[\p{L}_][\p{L}\p{N}_.]*|[:@][\p{L}\p{N}_]+|\?(?![|&])\w*)|(<=>|<@|@>|@@|@\?|#>>|#>|#-|->>|->|!~\*|!~|~\*|!<|!>|\?\||\?&|<<|>>|:=|<=|>=|<>|!=|::|\|\||&&|[(),;.*=<>+\-/%])|(\s+)|(.)/giu;
  let m;
  while ((m = re.exec(s))) {
    if (m[6]) continue;
    t.push(
      m[1]
        ? { k: 'com', v: m[1] }
        : m[2]
          ? { k: 'str', v: m[2] }
          : m[3]
            ? { k: 'num', v: m[3] }
            : m[4]
              ? { k: KW.has(m[4].toLowerCase()) ? 'kw' : 'id', v: m[4] }
              : { k: 'op', v: m[5] || m[7] },
    );
  }
  // merge multi-word keywords
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const w = n => (t[i + n] && t[i + n].k === 'kw' ? t[i + n].v.toUpperCase() : '');
    const a = w(0);
    const two = a + ' ' + w(1),
      three = two + ' ' + w(2);
    if (
      t[i].k === 'kw' &&
      ['WHEN NOT MATCHED', 'LEFT OUTER JOIN', 'RIGHT OUTER JOIN', 'FULL OUTER JOIN'].includes(three)
    ) {
      out.push({ k: 'kw', v: three, multi: [t[i].v, t[i + 1].v, t[i + 2].v] });
      i += 2;
      continue;
    }
    if (
      t[i].k === 'kw' &&
      [
        'GROUP BY',
        'ORDER BY',
        'UNION ALL',
        'INSERT INTO',
        'DELETE FROM',
        'LEFT JOIN',
        'RIGHT JOIN',
        'INNER JOIN',
        'FULL JOIN',
        'CROSS JOIN',
        'NATURAL JOIN',
        'ON CONFLICT',
        'WHEN MATCHED',
        'MERGE INTO',
        'PARTITION BY',
        'IS NOT',
        'NOT IN',
        'NOT EXISTS',
        'NOT LIKE',
      ].includes(two)
    ) {
      out.push({ k: 'kw', v: two, multi: [t[i].v, t[i + 1].v] });
      i++;
      continue;
    }
    out.push(t[i]);
  }
  return out;
}
function format(sql, o) {
  const toks = tokenize(sql),
    IND = o.indent;
  let out = '',
    depth = 0,
    line = '';
  const stack = []; // for parens: 'sub' (subquery, indented) or 'inline'
  let clause = '',
    caseDepth = 0;
  const kw = t => (o.upper ? t.v.toUpperCase() : o.lower ? t.v.toLowerCase() : t.multi ? t.multi.join(' ') : t.v);
  const nl = (extra = 0) => {
    out += line.replace(/\s+$/, '') + '\n';
    line = IND.repeat(Math.max(0, depth + extra));
  };
  const sp = () => {
    if (line && !/[\s(.]$/.test(line) && !/^\s*$/.test(line)) line += ' ';
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i],
      V = t.v.toUpperCase(),
      prev = toks[i - 1],
      next = toks[i + 1];
    if (t.k === 'com') {
      sp();
      line += t.v;
      if (t.v.startsWith('--')) nl(clause ? 1 : 0);
      continue;
    }
    if (t.k === 'kw' && (MAJOR.includes(V) || JOINS.test(V)) && !(V === 'SET' && clause === 'ON CONFLICT')) {
      if (line.trim()) nl();
      line = IND.repeat(depth) + kw(t);
      clause = V;
      if (['SELECT', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'SET', 'VALUES', 'RETURNING'].includes(V)) {
        if (next && next.k === 'kw' && next.v.toUpperCase() === 'DISTINCT') {
          line += ' ' + kw(next);
          i++;
        }
        nl(1);
      }
      continue;
    }
    if (t.k === 'kw' && V === 'ON' && /JOIN/.test(clause)) {
      nl(1);
      line += kw(t);
      continue;
    }
    if (
      t.k === 'kw' &&
      (V === 'AND' || V === 'OR') &&
      caseDepth === 0 &&
      !(prev && prev.k === 'kw' && prev.v.toUpperCase() === 'BETWEEN') &&
      !(toks.slice(Math.max(0, i - 4), i).some(x => x.v.toUpperCase() === 'BETWEEN') && V === 'AND') &&
      stack.every(s => s === 'sub')
    ) {
      nl(1);
      line += kw(t) + ' ';
      continue;
    }
    if (t.k === 'kw' && V === 'CASE') {
      sp();
      line += kw(t);
      caseDepth++;
      depth++;
      continue;
    }
    if (t.k === 'kw' && (V === 'WHEN' || V === 'ELSE') && caseDepth) {
      nl(1);
      line += kw(t);
      continue;
    }
    if (t.k === 'kw' && V === 'END' && caseDepth) {
      caseDepth--;
      depth--;
      nl(1);
      line += kw(t);
      continue;
    }
    if (t.v === '(') {
      const isSub = next && next.k === 'kw' && ['SELECT', 'WITH'].includes(next.v.toUpperCase());
      if (
        prev &&
        (prev.k === 'id' ||
          (prev.k === 'kw' &&
            ![
              'IN',
              'NOT IN',
              'EXISTS',
              'NOT EXISTS',
              'AS',
              'FROM',
              'JOIN',
              'ON',
              'AND',
              'OR',
              'VALUES',
              'WHERE',
            ].includes(prev.v.toUpperCase())))
      ) {
        /* function call */
      } else sp();
      line += '(';
      stack.push(isSub ? 'sub' : 'inline');
      if (isSub) {
        depth += 2;
        nl();
      }
      continue;
    }
    if (t.v === ')') {
      const k = stack.pop();
      if (k === 'sub') {
        depth -= 2;
        nl(1);
        line = line.replace(/\s+$/, '');
        line = IND.repeat(depth + 1) + ')';
        clause = '';
        continue;
      }
      line = line.replace(/\s+$/, '') + ')';
      continue;
    }
    if (t.v === ',') {
      line = line.replace(/\s+$/, '') + ',';
      if (
        stack[stack.length - 1] !== 'inline' &&
        ['SELECT', 'GROUP BY', 'ORDER BY', 'SET', 'RETURNING', 'VALUES', 'WITH'].includes(clause)
      )
        nl(clause === 'WITH' ? 0 : 1);
      else line += ' ';
      continue;
    }
    if (t.v === ';') {
      line = line.replace(/\s+$/, '') + ';';
      nl();
      out += '\n';
      line = '';
      depth = 0;
      clause = '';
      continue;
    }
    if (t.v === '.' || t.v === '::') {
      line = line.replace(/\s+$/, '') + t.v;
      continue;
    }
    if (prev && (prev.v === '.' || prev.v === '::')) {
      line += t.k === 'kw' ? kw(t) : t.v;
      continue;
    }
    sp();
    line += t.k === 'kw' ? kw(t) : t.v;
  }
  out += line;
  return (
    out
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+/, '')
      .trim() + '\n'
  );
}
function minify(sql) {
  return tokenize(sql)
    .filter(t => t.k !== 'com')
    .map(t => (t.multi ? t.multi.join(' ') : t.v))
    .reduce(
      (s, v) =>
        s +
        (v === '::' || /::$/.test(s)
          ? ''
          : s && /[\w'"`\]]$/.test(s) && /^[\w'"`[$:@?]/.test(v)
            ? ' '
            : /^[(),.;]$/.test(v) || /[(.]$/.test(s)
              ? ''
              : s
                ? ' '
                : '') +
        v,
      '',
    );
}
function lint(sql) {
  // Strings and comments are removed in one pass, so '--' inside a string is not a comment (and vice versa).
  const w = [],
    up = sql.replace(/('(?:[^'\\]|\\[\s\S]|'')*')|--[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => (s ? "''" : ' '));
  const U = up.toUpperCase();
  if (/'/.test(up.replace(/''/g, '')))
    w.push([
      'err',
      "Unbalanced single quote: a string is not closed. (Inside a string, escape a quote by doubling it: ''.)",
    ]);
  const o = (up.match(/\(/g) || []).length,
    c = (up.match(/\)/g) || []).length;
  if (o !== c) w.push(['err', `Unbalanced parentheses: ${o} "(" vs ${c} ")".`]);
  U.split(';').forEach(st => {
    if (/^\s*UPDATE\b/.test(st) && !/\bWHERE\b/.test(st))
      w.push(['err', 'UPDATE without WHERE changes every row in the table.']);
    if (/^\s*DELETE\b/.test(st) && !/\bWHERE\b/.test(st))
      w.push(['err', 'DELETE without WHERE removes every row. (TRUNCATE is clearer if that is intended.)']);
  });
  // "SET col = NULL" is an assignment, and MySQL's a <=> NULL is null-safe: neither is a comparison bug.
  const cmp = U.split(';')
    .map(st => st.replace(/\bSET\b[\s\S]*?(?=\bWHERE\b|\bFROM\b|\bRETURNING\b|$)/g, ' '))
    .join(';')
    .replace(/<=>/g, ' ');
  if (/(?:[=<>]|!=)\s*NULL\b/.test(cmp)) w.push(['err', '"= NULL" is never true. Use IS NULL / IS NOT NULL.']);
  if (/\bNOT\s+IN\s*\(\s*SELECT/.test(U))
    w.push(['warn', 'NOT IN (SELECT …) returns no rows if the subquery yields any NULL. NOT EXISTS is safer.']);
  if (/SELECT\s+(DISTINCT\s+)?\*/.test(U))
    w.push([
      'info',
      'SELECT * fetches every column: slower, and breaks when columns change. List the columns you need.',
    ]);
  if (/LIKE\s+'%/.test(U)) w.push(['info', "LIKE '%…' with a leading wildcard can't use a normal index."]);
  if (/\bFROM\s+\w+(\s+\w+)?\s*,\s*\w+/.test(U) && !/\bWHERE\b/.test(U))
    w.push(['warn', 'Comma-separated tables without a WHERE clause: that is a cross join (every row × every row).']);
  if (/\bORDER\s+BY\s+\d/.test(U))
    w.push(['info', 'ORDER BY a column number is fragile when the select list changes.']);
  if (/\bWHERE\b[^;]*\b(LOWER|UPPER|DATE|YEAR|CAST|TRIM)\s*\(\s*\w+(\.\w+)?\s*\)\s*=/.test(U))
    w.push([
      'info',
      'A function on a column in WHERE usually prevents index use (unless you have an expression index).',
    ]);
  if (/\bUNION\b(?!\s+ALL)/.test(U))
    w.push(['info', 'UNION removes duplicates (a sort). Use UNION ALL if duplicates are impossible or fine.']);
  if (/\bLIMIT\b/.test(U) && !/\bORDER\s+BY\b/.test(U))
    w.push(['info', 'LIMIT without ORDER BY returns an arbitrary set of rows.']);
  if (/'\s*\+\s*\w+\s*\+\s*'|\$\{|"\s*\+\s*\w+\s*\+\s*"/.test(sql))
    w.push(['err', 'Looks like a query built by string concatenation: use parameters to avoid SQL injection.']);
  return w;
}
function tables(sql) {
  const set = new Set(),
    re = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+((?:[\w$"`[\]]+\.)?[\w$"`[\]]+)/gi;
  let m;
  const clean = sql
    .replace(/'(?:[^'\\]|\\[\s\S]|'')*'/g, "''")
    .replace(/\b(EXTRACT|SUBSTRING|TRIM|POSITION|OVERLAY)\s*\([^()]*\)/gi, '$1()'); // their FROM is not a table
  while ((m = re.exec(clean))) if (!/^(select|lateral|unnest)$/i.test(m[1])) set.add(m[1]);
  return [...set];
}
function highlight(s) {
  return tokenize(s).length
    ? s.replace(
        /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^'\\]|\\[\s\S]|'')*')|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]+)\b|([^'\-/\w]+|.)/g,
        (m, com, str, num, word, rest) =>
          com
            ? `<span class="k-com">${esc(com)}</span>`
            : str
              ? `<span class="k-str">${esc(str)}</span>`
              : num
                ? `<span class="k-num">${num}</span>`
                : word
                  ? KW.has(word.toLowerCase()) || ['BY', 'JOIN', 'OUTER'].includes(word.toUpperCase())
                    ? `<span class="k-kw">${word}</span>`
                    : esc(word)
                  : esc(rest),
      )
    : '';
}

DevHub.register({
  id: 'sql',
  order: 33,
  name: 'SQL',
  group: 'Transform',
  icon: 'db',
  kit: 'transform',
  desc: 'Format, minify and lint SQL queries',
  keywords: 'sql format beautify pretty minify query lint postgres mysql oracle sql server tsql',
  detect: {
    priority: 34,
    test: ({ raw }) =>
      /^\s*(SELECT\b[\s\S]*\bFROM\b|SELECT\s+([\d'*@(]|\w+\s*\()|INSERT\s+INTO\b|UPDATE\s+[\w."`\[\]]+\s+SET\b|DELETE\s+FROM\b|WITH\s+(RECURSIVE\s+)?\w+(\s*\([^)]*\))?\s+AS\s*\(|CREATE\s+(TABLE|INDEX|VIEW|OR\s+REPLACE|UNIQUE\s+INDEX)\b|ALTER\s+TABLE\b|MERGE\s+INTO\b)/i.test(
        raw,
      ) && { what: 'SQL', label: 'Format this SQL' },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    const o = Object.assign({ case: 'upper', ind: 2 }, store.get('sql-opts', {}));
    el.innerHTML = `<div class="toolbar"><button class="btn primary" data-a="format">Format</button><button class="btn" data-a="minify">Minify</button>
        <div class="seg" id="sq-case"><button data-v="upper">UPPER</button><button data-v="lower">lower</button><button data-v="keep">Keep case</button></div>
        <div class="seg" id="sq-ind"><button data-v="2">2</button><button data-v="4">4</button><button data-v="tab">Tab</button></div>
        <div class="spacer"></div><button class="btn" data-copy="#sq-in">${icon('copy', 14)} Copy</button><button class="btn ghost" data-a="clear">Clear</button></div>
      <div class="split" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)"><div><textarea class="input mono" id="sq-in" spellcheck="false" style="min-height:calc(100vh - 220px)" placeholder="Paste a query. Ctrl+Enter formats it."></textarea></div>
        <div><div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>Checks</h3></div><div id="sq-lint"></div></div>
          <div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>Tables used</h3></div><div id="sq-tables" class="row" style="gap:6px"></div></div>
          <div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>Preview</h3></div><pre class="code-out" id="sq-hl" style="max-height:340px"></pre></div></div></div>`;
    const inp = $('#sq-in', el);
    const ind = () => (o.ind === 'tab' ? '\t' : ' '.repeat(+o.ind));
    function side() {
      last = inp.value;
      [...$('#sq-case', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === o.case));
      [...$('#sq-ind', el).children].forEach(b => b.classList.toggle('on', b.dataset.v == o.ind));
      store.set('sql-opts', o);
      const s = inp.value;
      const w = s.trim() ? lint(s) : [];
      $('#sq-lint', el).innerHTML = !s.trim()
        ? '<span class="faint">Paste a query.</span>'
        : w.length
          ? w
              .map(
                ([k, m]) =>
                  `<div class="msg ${k === 'info' ? '' : k}" style="margin-top:6px;${k === 'info' ? 'background:var(--panel2)' : ''}">${esc(m)}</div>`,
              )
              .join('')
          : `<div class="msg ok" style="margin-top:0">${icon('check', 13)} No problems spotted.</div>`;
      const tb = s.trim() ? tables(s) : [];
      $('#sq-tables', el).innerHTML = tb.length
        ? tb.map(t => `<span class="chip mono">${esc(t)}</span>`).join('')
        : '<span class="faint">—</span>';
      $('#sq-hl', el).innerHTML = highlight(s);
    }
    function act(a) {
      if (a === 'clear') {
        replaceText(inp, '');
        side();
        inp.focus();
        return;
      }
      if (!inp.value.trim()) return;
      replaceText(
        inp,
        a === 'minify'
          ? minify(inp.value)
          : format(inp.value, { indent: ind(), upper: o.case === 'upper', lower: o.case === 'lower' }),
      );
      side();
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (b) act(b.dataset.a);
    });
    $('#sq-case', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        o.case = b.dataset.v;
        act('format');
      }
    };
    $('#sq-ind', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        o.ind = b.dataset.v === 'tab' ? 'tab' : +b.dataset.v;
        act('format');
      }
    };
    inp.addEventListener('input', DevHub.debounce(side, 150));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        act('format');
      }
    });
    inp.addEventListener('paste', () => setTimeout(() => act('format'), 0));
    inp.value = last;
    if (ctx.input != null) act('format');
    else side();
    inp.focus();
  },
});
export { format as formatSQL, lint as lintSQL };
