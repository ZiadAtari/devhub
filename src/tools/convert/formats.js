/* Parsers and serialisers for the Convert tool. Each parse() returns plain JS data,
   each write() turns data into text. Errors carry .line/.col where we can tell. */
import yaml from 'js-yaml';

/* ---------- helpers ---------- */
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
export function flatten(v, pre = '', out = {}, sep = '.') {
  if (isObj(v) && Object.keys(v).length) Object.entries(v).forEach(([k, x]) => flatten(x, pre ? pre + sep + k : k, out, sep));
  else if (Array.isArray(v) && v.length && v.some(x => x && typeof x === 'object')) v.forEach((x, i) => flatten(x, pre ? pre + sep + i : String(i), out, sep));
  else out[pre || 'value'] = Array.isArray(v) ? v.join(';') : v;
  return out;
}
const rows = d => Array.isArray(d) ? d.map(r => isObj(r) ? flatten(r) : { value: r }) : isObj(d) ? (Object.values(d).every(isObj) ? Object.entries(d).map(([k, r]) => ({ key: k, ...flatten(r) })) : [flatten(d)]) : [{ value: d }];
const columns = rs => { const c = []; rs.forEach(r => Object.keys(r).forEach(k => { if (!c.includes(k)) c.push(k); })); return c; };
const infer = s => s === '' ? '' : /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(s) && s.length < 16 ? +s : s === 'true' ? true : s === 'false' ? false : s === 'null' ? null : s;

/* ---------- CSV ---------- */
export function parseCSV(text, delim, typed = true) {
  if (!delim) { const first = text.split('\n')[0]; delim = [',', ';', '\t', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]; }
  const out = []; let row = [], f = '', q = false, i = 0, line = 1;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else { if (c === '\n') line++; f += c; } continue; }
    if (c === '"' && f === '') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; line++; }
    else f += c;
  }
  if (q) throw Object.assign(new Error('Unclosed quote in CSV'), { line });
  if (f !== '' || row.length) { row.push(f); out.push(row); }
  const data = out.filter(r => r.length > 1 || r[0] !== '');
  if (!data.length) return [];
  const head = data[0].map((h, i) => h.trim() || 'col' + (i + 1));
  return data.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, typed ? infer(r[i] ?? '') : (r[i] ?? '')])));
}
export function writeCSV(d, delim = ',') {
  const rs = rows(d), cols = columns(rs);
  const cell = v => { v = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(v) || v.includes(delim) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.map(cell).join(delim), ...rs.map(r => cols.map(c => cell(r[c])).join(delim))].join('\n');
}

/* ---------- XML ---------- */
export function parseXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.querySelector('parsererror');
  if (err) { const t = err.textContent; const m = /line (\d+).*?column (\d+)/i.exec(t) || /(\d+):(\d+)/.exec(t); throw Object.assign(new Error(t.replace(/\s+/g, ' ').replace(/^.*?error[^:]*:\s*/i, '').slice(0, 200)), m ? { line: +m[1], col: +m[2] } : {}); }
  const conv = n => {
    const o = {};
    for (const a of n.attributes || []) o['@' + a.name] = infer(a.value);
    const kids = [...n.childNodes];
    const text = kids.filter(k => k.nodeType === 3 || k.nodeType === 4).map(k => k.nodeValue).join('').trim();
    kids.filter(k => k.nodeType === 1).forEach(k => { const v = conv(k); if (k.nodeName in o) { if (!Array.isArray(o[k.nodeName])) o[k.nodeName] = [o[k.nodeName]]; o[k.nodeName].push(v); } else o[k.nodeName] = v; });
    if (!Object.keys(o).length) return infer(text);
    if (text) o['#text'] = infer(text);
    return o;
  };
  return { [doc.documentElement.nodeName]: conv(doc.documentElement) };
}
export function writeXML(d, indent = '  ') {
  const escX = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const name = k => /^[A-Za-z_][\w.-]*$/.test(k) ? k : '_' + String(k).replace(/[^\w.-]/g, '_');
  const node = (k, v, pad) => {
    if (Array.isArray(v)) return v.map(x => node(k, x, pad)).join('');
    if (isObj(v)) {
      const attrs = Object.entries(v).filter(([a]) => a[0] === '@').map(([a, x]) => ` ${name(a.slice(1))}="${escX(x)}"`).join('');
      const kids = Object.entries(v).filter(([a]) => a[0] !== '@' && a !== '#text');
      const txt = v['#text'] != null ? escX(v['#text']) : '';
      if (!kids.length) return `${pad}<${name(k)}${attrs}${txt ? `>${txt}</${name(k)}>` : '/>'}\n`;
      return `${pad}<${name(k)}${attrs}>${txt}\n${kids.map(([a, x]) => node(a, x, pad + indent)).join('')}${pad}</${name(k)}>\n`;
    }
    return `${pad}<${name(k)}>${v == null ? '' : escX(v)}</${name(k)}>\n`;
  };
  const keys = isObj(d) ? Object.keys(d) : [];
  const body = keys.length === 1 && !Array.isArray(d[keys[0]]) ? node(keys[0], d[keys[0]], '') : node('root', Array.isArray(d) ? { item: d } : d, '');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + body.trimEnd();
}
export function formatXML(text, indent = '  ') {
  parseXML(text); // validates and throws with a position
  const doc = new DOMParser().parseFromString(text, 'application/xml'), out = [];
  const decl = /^\s*<\?xml[^>]*\?>/.exec(text); if (decl) out.push(decl[0].trim());
  const escT = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const walk = (n, d) => {
    const pad = indent.repeat(d);
    if (n.nodeType === 8) return out.push(`${pad}<!--${n.nodeValue}-->`);
    if (n.nodeType === 4) return out.push(`${pad}<![CDATA[${n.nodeValue}]]>`);
    if (n.nodeType === 7) return out.push(`${pad}<?${n.target} ${n.data}?>`);
    if (n.nodeType === 3) { const t = n.nodeValue.trim(); if (t) out.push(pad + escT(t)); return; }
    if (n.nodeType !== 1) return;
    const attrs = [...n.attributes].map(a => ` ${a.name}="${escT(a.value).replace(/"/g, '&quot;')}"`).join('');
    const kids = [...n.childNodes].filter(k => !(k.nodeType === 3 && !k.nodeValue.trim()));
    if (!kids.length) return out.push(`${pad}<${n.nodeName}${attrs}/>`);
    if (kids.length === 1 && kids[0].nodeType === 3) return out.push(`${pad}<${n.nodeName}${attrs}>${escT(kids[0].nodeValue.trim())}</${n.nodeName}>`);
    out.push(`${pad}<${n.nodeName}${attrs}>`); kids.forEach(k => walk(k, d + 1)); out.push(`${pad}</${n.nodeName}>`);
  };
  [...doc.childNodes].forEach(n => walk(n, 0));
  return out.join('\n');
}

/* ---------- .env and query strings ---------- */
export function parseEnv(text) {
  const o = {};
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim() || /^\s*#/.test(l)) return;
    const m = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(l);
    if (!m) throw Object.assign(new Error('Expected KEY=value'), { line: i + 1 });
    let v = m[2].trim();
    if (/^"/.test(v)) v = v.replace(/^"((?:[^"\\]|\\.)*)".*$/, '$1').replace(/\\n/g, '\n').replace(/\\"/g, '"');
    else if (/^'/.test(v)) v = v.replace(/^'([^']*)'.*$/, '$1');
    else v = v.replace(/\s+#.*$/, '');
    o[m[1]] = v;
  });
  return o;
}
export const writeEnv = d => Object.entries(flatten(isObj(d) ? d : { value: d }, '', {}, '_')).map(([k, v]) => { k = k.replace(/[^\w]/g, '_').toUpperCase(); v = v == null ? '' : String(v); return `${k}=${/[\s#"'$\\]/.test(v) || v === '' ? JSON.stringify(v) : v}`; }).join('\n');
export function parseQuery(text) {
  const s = text.trim().replace(/^[^?]*\?/, '').replace(/^\?/, '').split('#')[0], o = {};
  new URLSearchParams(s).forEach((v, k) => { if (k in o) o[k] = [].concat(o[k], v); else o[k] = v; });
  return o;
}
export const writeQuery = d => { const p = new URLSearchParams(); Object.entries(flatten(isObj(d) ? d : { value: d })).forEach(([k, v]) => p.append(k, v == null ? '' : v)); return p.toString(); };

/* ---------- relaxed JSON / JS object literal ---------- */
export function parseLoose(text) {
  // Tokenise and rebuild as strict JSON: comments, unquoted keys, single quotes, trailing commas, undefined, NaN.
  let out = '', i = 0;
  const s = text.trim().replace(/^(module\.exports\s*=|export\s+default|const\s+\w+\s*=|let\s+\w+\s*=|var\s+\w+\s*=)\s*/, '').replace(/;\s*$/, '');
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i + 2); if (i < 0) throw new Error('Unclosed comment'); i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, v = '';
      while (j < s.length && s[j] !== c) { if (s[j] === '\\') { v += s[j] + s[j + 1]; j += 2; } else { v += s[j]; j++; } }
      out += JSON.stringify(c === '"' ? JSON.parse('"' + v + '"') : v.replace(/\\(['`])/g, '$1').replace(/\\n/g, '\n').replace(/\\t/g, '\t')); i = j + 1; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[\w$]+/.exec(s.slice(i))[0]; i += m.length;
      const isKey = /^\s*:/.test(s.slice(i));
      out += isKey ? JSON.stringify(m) : m === 'undefined' || m === 'NaN' || m === 'Infinity' ? 'null' : m; continue;
    }
    if (c === ',') { const rest = s.slice(i + 1).replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, ''); if (/^[}\]]/.test(rest)) { i++; continue; } }
    if (c === '0' && /^0x[0-9a-f]+/i.test(s.slice(i))) { const m = /^0x[0-9a-f]+/i.exec(s.slice(i))[0]; out += parseInt(m, 16); i += m.length; continue; }
    if (c === '+' && /\d/.test(s[i + 1])) { i++; continue; }
    out += c; i++;
  }
  return JSON.parse(out);
}

/* ---------- tables ---------- */
export function writeMarkdown(d) {
  const rs = rows(d), cols = columns(rs);
  const cell = v => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const w = cols.map(c => Math.max(3, c.length, ...rs.map(r => cell(r[c]).length)));
  const line = cells => '| ' + cells.map((c, i) => c.padEnd(w[i])).join(' | ') + ' |';
  return [line(cols), '| ' + w.map(n => '-'.repeat(n)).join(' | ') + ' |', ...rs.map(r => line(cols.map(c => cell(r[c]))))].join('\n');
}
export function writeSQL(d, table = 'my_table') {
  const rs = rows(d), cols = columns(rs);
  const q = n => /^[a-z_][a-z0-9_]*$/.test(n) ? n : '"' + n.replace(/"/g, '""') + '"';
  const val = v => v == null || v === '' ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : "'" + String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/'/g, "''") + "'";
  return `INSERT INTO ${q(table)} (${cols.map(q).join(', ')}) VALUES\n` + rs.map(r => '  (' + cols.map(c => val(r[c])).join(', ') + ')').join(',\n') + ';';
}

export const FORMATS = {
  json: { name: 'JSON', parse: t => JSON.parse(t), write: (d, o) => JSON.stringify(d, null, o.indent) },
  yaml: { name: 'YAML', parse: t => yaml.load(t), write: (d, o) => yaml.dump(d, { indent: o.indent || 2, lineWidth: 120, noRefs: true }) },
  loose: { name: 'JS object / JSON5', parse: parseLoose, write: (d, o) => JSON.stringify(d, null, o.indent).replace(/"([A-Za-z_$][\w$]*)":/g, '$1:').replace(/"((?:[^"\\]|\\.)*)"/g, (m, s) => "'" + s.replace(/'/g, "\\'").replace(/\\"/g, '"') + "'") },
  csv: { name: 'CSV', parse: t => parseCSV(t), write: d => writeCSV(d, ',') },
  tsv: { name: 'TSV', parse: t => parseCSV(t, '\t'), write: d => writeCSV(d, '\t') },
  xml: { name: 'XML', parse: parseXML, write: (d, o) => writeXML(d, typeof o.indent === 'number' ? ' '.repeat(o.indent) : '\t') },
  env: { name: '.env', parse: parseEnv, write: writeEnv },
  query: { name: 'Query string', parse: parseQuery, write: writeQuery },
  md: { name: 'Markdown table', write: writeMarkdown },
  sql: { name: 'SQL INSERT', write: (d, o) => writeSQL(d, o.table) },
};
export function guess(t) {
  const s = t.trim();
  if (!s) return null;
  if (/^[\[{]/.test(s)) { try { JSON.parse(s); return 'json'; } catch (e) { return 'loose'; } }
  if (/^</.test(s)) return 'xml';
  if (/^(module\.exports|export default|const |let |var )/.test(s)) return 'loose';
  const L = s.split(/\r?\n/);
  if (L.every(l => !l.trim() || /^\s*#/.test(l) || /^\s*(export\s+)?[A-Za-z_][\w.-]*\s*=/.test(l))) return L.length === 1 && /&/.test(s) ? 'query' : 'env';
  if (/^\??[\w.%-]+=[^&\s]*(&[\w.%[\]-]+=[^&\s]*)+$/.test(s) || /^https?:\/\/\S+\?\S+$/.test(s)) return 'query';
  if (L.length > 1 && /\t/.test(L[0]) && L.slice(0, 5).every(l => l.split('\t').length === L[0].split('\t').length)) return 'tsv';
  if (L.length > 1 && /[,;]/.test(L[0]) && !/:\s/.test(L[0]) && L.slice(0, 5).every(l => l.split(/[,;]/).length === L[0].split(/[,;]/).length)) return 'csv';
  return 'yaml';
}
