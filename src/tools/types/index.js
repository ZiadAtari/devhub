/* =============================================================================
   JSON → TYPES: paste a JSON sample (an API response, a config) and get types
   for TypeScript, Zod, Go, Python, C#, Java, Rust, Kotlin or a JSON Schema.
   Arrays of objects are merged, so fields missing from some items become optional.
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon, store } = DevHub;
let last = '';

const ISO = /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function infer(v) {
  if (v === null) return { k: 'null' };
  if (Array.isArray(v)) return { k: 'arr', of: v.length ? v.map(infer).reduce(merge) : { k: 'any' } };
  if (typeof v === 'object') { const f = new Map(); Object.entries(v).forEach(([k, x]) => f.set(k, { t: infer(x), opt: false })); return { k: 'obj', f }; }
  if (typeof v === 'number') return { k: Number.isInteger(v) ? 'int' : 'float' };
  if (typeof v === 'boolean') return { k: 'bool' };
  return { k: 'str', fmt: ISO.test(v) ? 'date' : UUID.test(v) ? 'uuid' : null };
}
function merge(a, b) {
  if (!a) return b; if (!b) return a;
  if (a.k === 'any') return b; if (b.k === 'any') return a;
  if (a.k === 'null' && b.k === 'null') return a;
  if (a.k === 'null') return { ...b, nullable: true }; if (b.k === 'null') return { ...a, nullable: true };
  const nullable = a.nullable || b.nullable;
  if (a.k === b.k) {
    if (a.k === 'obj') { const f = new Map(); new Set([...a.f.keys(), ...b.f.keys()]).forEach(k => { const x = a.f.get(k), y = b.f.get(k); f.set(k, { t: merge(x && x.t, y && y.t), opt: !x || !y || x.opt || y.opt }); }); return { k: 'obj', f, nullable }; }
    if (a.k === 'arr') return { k: 'arr', of: merge(a.of, b.of), nullable };
    if (a.k === 'str') return { k: 'str', fmt: a.fmt === b.fmt ? a.fmt : null, nullable };
    return { ...a, nullable };
  }
  if ((a.k === 'int' && b.k === 'float') || (a.k === 'float' && b.k === 'int')) return { k: 'float', nullable };
  const types = [...(a.k === 'union' ? a.types : [a]), ...(b.k === 'union' ? b.types : [b])].filter((t, i, s) => s.findIndex(x => x.k === t.k) === i);
  return { k: 'union', types, nullable };
}
const pascal = s => (String(s).replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => c ? c.toUpperCase() : '').replace(/^./, c => c.toUpperCase()) || 'Field').replace(/^(\d)/, '_$1');
const camel = s => pascal(s).replace(/^./, c => c.toLowerCase());
const snake = s => String(s).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase().replace(/^(\d)/, '_$1');
const singular = s => /ies$/.test(s) ? s.slice(0, -3) + 'y' : /(ss|us)$/.test(s) ? s : /s$/.test(s) ? s.slice(0, -1) : s + 'Item';

// Walk the model and give every object type a name. Same shape → same name.
function collect(root, rootName) {
  const named = [], sigs = new Map();
  const sig = t => t.k === 'obj' ? '{' + [...t.f].map(([k, x]) => k + (x.opt ? '?' : '') + ':' + sig(x.t)).join(',') + '}' : t.k === 'arr' ? sig(t.of) + '[]' : t.k === 'union' ? t.types.map(sig).join('|') : t.k;
  const used = new Set();
  const walk = (t, name) => {
    if (t.k === 'arr') return walk(t.of, singular(name));
    if (t.k === 'union') return t.types.forEach(x => walk(x, name));
    if (t.k !== 'obj') return;
    const s = sig(t);
    if (sigs.has(s)) { t.name = sigs.get(s); return; }
    let n = pascal(name), i = 2; while (used.has(n)) n = pascal(name) + i++;
    used.add(n); sigs.set(s, n); t.name = n;
    [...t.f].forEach(([k, x]) => walk(x.t, k));
    named.push(t);
  };
  walk(root, rootName);
  return named; // children before parents
}
const LANGS = {
  ts: { name: 'TypeScript', gen(root, R, o) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? (x => /[|]/.test(x) ? `(${x})[]` : x + '[]')(ty({ ...t.of, nullable: false })) + '' : t.k === 'union' ? t.types.map(ty).join(' | ') : { str: 'string', int: 'number', float: 'number', bool: 'boolean', null: 'null', any: 'unknown' }[t.k]; return t.nullable ? b + ' | null' : b; };
    const key = k => /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
    return collect(root, R).map(t => `export ${o.alias ? `type ${t.name} = {` : `interface ${t.name} {`}\n${[...t.f].map(([k, x]) => `  ${o.ro ? 'readonly ' : ''}${key(k)}${x.opt ? '?' : ''}: ${ty(x.t)};${x.t.fmt ? ' // ' + (x.t.fmt === 'date' ? 'ISO date' : 'UUID') : ''}`).join('\n')}\n}${o.alias ? ';' : ''}`).join('\n\n') + (root.k !== 'obj' ? `\n\nexport type ${pascal(R)} = ${ty(root)};` : '');
  } },
  zod: { name: 'Zod', gen(root, R) {
    const ty = t => { let b = t.k === 'obj' ? camel(t.name) + 'Schema' : t.k === 'arr' ? `z.array(${ty({ ...t.of, nullable: false })})` : t.k === 'union' ? `z.union([${t.types.map(ty).join(', ')}])` : { str: t.fmt === 'date' ? 'z.string().datetime({ offset: true })' : t.fmt === 'uuid' ? 'z.string().uuid()' : 'z.string()', int: 'z.number().int()', float: 'z.number()', bool: 'z.boolean()', null: 'z.null()', any: 'z.unknown()' }[t.k]; return t.nullable ? b + '.nullable()' : b; };
    const key = k => /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
    const named = collect(root, R);
    return `import { z } from 'zod';\n\n` + named.map(t => `export const ${camel(t.name)}Schema = z.object({\n${[...t.f].map(([k, x]) => `  ${key(k)}: ${ty(x.t)}${x.opt ? '.optional()' : ''},`).join('\n')}\n});\nexport type ${t.name} = z.infer<typeof ${camel(t.name)}Schema>;`).join('\n\n') + (root.k !== 'obj' ? `\n\nexport const ${camel(R)}Schema = ${ty(root)};` : '');
  } },
  go: { name: 'Go', gen(root, R) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? '[]' + ty({ ...t.of, nullable: false }) : t.k === 'union' ? 'any' : { str: t.fmt === 'date' ? 'time.Time' : 'string', int: 'int64', float: 'float64', bool: 'bool', null: 'any', any: 'any' }[t.k]; return t.nullable && !/^(\[\]|any|map)/.test(b) ? '*' + b : b; };
    const body = collect(root, R).map(t => `type ${t.name} struct {\n${(rows => { const w = Math.max(...rows.map(r => r[0].length)), w2 = Math.max(...rows.map(r => r[1].length)); return rows.map(r => `\t${r[0].padEnd(w)} ${r[1].padEnd(w2)} ${r[2]}`).join('\n'); })([...t.f].map(([k, x]) => [pascal(k).replace(/Id$/, 'ID').replace(/Url$/, 'URL'), (x.opt && !/^(\*|\[\]|any)/.test(ty(x.t)) ? '*' : '') + ty(x.t), `\`json:"${k}${x.opt ? ',omitempty' : ''}"\``]))}\n}`).join('\n\n');
    return (/time\.Time/.test(body) ? 'import "time"\n\n' : '') + body;
  } },
  py: { name: 'Python', gen(root, R, o) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? `list[${ty({ ...t.of, nullable: false })}]` : t.k === 'union' ? t.types.map(ty).join(' | ') : { str: t.fmt === 'date' ? 'datetime' : t.fmt === 'uuid' ? 'UUID' : 'str', int: 'int', float: 'float', bool: 'bool', null: 'None', any: 'Any' }[t.k]; return t.nullable ? b + ' | None' : b; };
    const named = collect(root, R);
    const body = named.map(t => { const fs = [...t.f].sort((a, b) => a[1].opt - b[1].opt); return `${o.pyd ? `class ${t.name}(BaseModel):` : `@dataclass\nclass ${t.name}:`}\n${fs.map(([k, x]) => { const n = snake(k), alias = n !== k && o.pyd ? ` = Field(${x.opt ? 'None, ' : ''}alias="${k}")` : x.opt ? ' = None' : ''; return `    ${n}: ${ty(x.t)}${x.opt && !x.t.nullable ? ' | None' : ''}${alias}`; }).join('\n') || '    pass'}`; }).join('\n\n\n');
    const imp = [o.pyd ? 'from pydantic import BaseModel, Field' : 'from dataclasses import dataclass', /datetime/.test(body) && 'from datetime import datetime', /UUID/.test(body) && 'from uuid import UUID', /Any/.test(body) && 'from typing import Any'].filter(Boolean);
    return 'from __future__ import annotations\n' + imp.join('\n') + '\n\n\n' + body;
  } },
  cs: { name: 'C#', gen(root, R) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? `List<${ty({ ...t.of, nullable: false })}>` : t.k === 'union' ? 'object' : { str: t.fmt === 'date' ? 'DateTimeOffset' : t.fmt === 'uuid' ? 'Guid' : 'string', int: 'long', float: 'double', bool: 'bool', null: 'object', any: 'object' }[t.k]; return t.nullable ? b + '?' : b; };
    return 'using System.Text.Json.Serialization;\n\n' + collect(root, R).map(t => `public record ${t.name}\n{\n${[...t.f].map(([k, x]) => `    [JsonPropertyName("${k}")]\n    public ${ty(x.t)}${x.opt && !x.t.nullable ? '?' : ''} ${pascal(k)} { get; init; }${!x.opt && x.t.k === 'str' && !x.t.nullable && !x.t.fmt ? ' = "";' : ''}`).join('\n\n')}\n}`).join('\n\n');
  } },
  java: { name: 'Java', gen(root, R) {
    const ty = t => t.k === 'obj' ? t.name : t.k === 'arr' ? `List<${box(ty(t.of))}>` : t.k === 'union' ? 'Object' : { str: t.fmt === 'date' ? 'OffsetDateTime' : t.fmt === 'uuid' ? 'UUID' : 'String', int: t.nullable ? 'Long' : 'long', float: t.nullable ? 'Double' : 'double', bool: t.nullable ? 'Boolean' : 'boolean', null: 'Object', any: 'Object' }[t.k];
    const box = s => ({ long: 'Long', double: 'Double', boolean: 'Boolean' }[s] || s);
    return collect(root, R).map(t => `public record ${t.name}(\n${[...t.f].map(([k, x]) => `    ${camel(k) !== k ? `@JsonProperty("${k}") ` : ''}${x.opt ? box(ty(x.t)) : ty(x.t)} ${camel(k)}`).join(',\n')}\n) {}`).join('\n\n');
  } },
  kotlin: { name: 'Kotlin', gen(root, R) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? `List<${ty({ ...t.of, nullable: false })}>` : t.k === 'union' ? 'Any' : { str: 'String', int: 'Long', float: 'Double', bool: 'Boolean', null: 'Any', any: 'Any' }[t.k]; return t.nullable ? b + '?' : b; };
    return '@Serializable\n' + collect(root, R).map(t => `data class ${t.name}(\n${[...t.f].map(([k, x]) => `    ${camel(k) !== k ? `@SerialName("${k}") ` : ''}val ${camel(k)}: ${ty(x.t)}${x.opt && !x.t.nullable ? '? = null' : ''}`).join(',\n')}\n)`).join('\n\n@Serializable\n');
  } },
  rust: { name: 'Rust', gen(root, R) {
    const ty = t => { const b = t.k === 'obj' ? t.name : t.k === 'arr' ? `Vec<${ty({ ...t.of, nullable: false })}>` : t.k === 'union' ? 'serde_json::Value' : { str: 'String', int: 'i64', float: 'f64', bool: 'bool', null: 'serde_json::Value', any: 'serde_json::Value' }[t.k]; return t.nullable ? `Option<${b}>` : b; };
    return 'use serde::{Deserialize, Serialize};\n\n' + collect(root, R).map(t => `#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct ${t.name} {\n${[...t.f].map(([k, x]) => { const n = snake(k), tt = ty(x.t); return `${n !== k ? `    #[serde(rename = "${k}")]\n` : ''}${x.opt ? '    #[serde(skip_serializing_if = "Option::is_none")]\n' : ''}    pub ${/^(type|match|ref|self|struct|fn|mod|use|impl|enum|move|loop|where)$/.test(n) ? 'r#' + n : n}: ${x.opt && !/^Option/.test(tt) ? `Option<${tt}>` : tt},`; }).join('\n')}\n}`).join('\n\n');
  } },
  schema: { name: 'JSON Schema', gen(root, R) {
    const sch = t => { let s; if (t.k === 'obj') s = { type: 'object', properties: Object.fromEntries([...t.f].map(([k, x]) => [k, sch(x.t)])), required: [...t.f].filter(([, x]) => !x.opt).map(([k]) => k), additionalProperties: false }; else if (t.k === 'arr') s = { type: 'array', items: sch(t.of) }; else if (t.k === 'union') s = { anyOf: t.types.map(sch) }; else s = { str: { type: 'string', ...(t.fmt === 'date' ? { format: 'date-time' } : t.fmt === 'uuid' ? { format: 'uuid' } : {}) }, int: { type: 'integer' }, float: { type: 'number' }, bool: { type: 'boolean' }, null: { type: 'null' }, any: {} }[t.k]; if (t.nullable) s = s.type ? { ...s, type: [s.type, 'null'] } : { anyOf: [s, { type: 'null' }] }; if (s.required && !s.required.length) delete s.required; return s; };
    return JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: pascal(R), ...sch(root) }, null, 2);
  } },
};
function hlCode(s) {
  return esc(s).replace(/(&quot;.*?&quot;|"[^"\n]*"|`[^`\n]*`)|(\/\/[^\n]*|#\[[^\]]*\])|\b(export|interface|type|import|from|const|struct|class|public|record|data|val|pub|use|package|def|return|get|init|readonly)\b|\b(string|number|boolean|unknown|int64|float64|bool|str|int|float|long|double|String|Long|Double|Boolean|i64|f64|Vec|Option|List|list|any|null|None|z)\b/g,
    (m, s1, c, kw, ty) => s1 ? `<span class="k-str">${s1}</span>` : c ? `<span class="k-com">${c}</span>` : kw ? `<span class="k-kw">${kw}</span>` : `<span class="k-fn">${ty}</span>`);
}

DevHub.register({
  id: 'types', order: 34, name: 'JSON → types', group: 'Transform', icon: 'code',
  desc: 'TypeScript, Zod, Go, Python, C#, Java, Kotlin, Rust or JSON Schema from a JSON sample',
  keywords: 'json to typescript interface types zod go struct python dataclass pydantic csharp class java record kotlin rust serde json schema quicktype generate',
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    const o = Object.assign({ lang: 'ts', root: 'Root', alias: false, ro: false, pyd: false }, store.get('types-opts', {}));
    el.innerHTML = `<div class="split">
      <div><div class="field-row"><label>JSON sample</label><input class="input sm mono" id="ty-root" style="width:150px" title="Root type name" placeholder="Root type name"></div>
        <textarea class="input mono" id="ty-in" spellcheck="false" style="min-height:calc(100vh - 220px)" placeholder='Paste an API response, e.g. {"id": 1, "user": {"name": "Ann"}, "tags": ["a"]}'></textarea><div id="ty-err"></div></div>
      <div><div class="field-row"><div class="seg" id="ty-lang">${Object.entries(LANGS).map(([k, l]) => `<button data-v="${k}">${l.name}</button>`).join('')}</div><button class="btn sm" data-copy="#ty-out">${icon('copy', 13)} Copy</button></div>
        <div class="row" id="ty-opts" style="gap:14px;font-size:13px;margin:8px 0"></div>
        <pre class="code-out" id="ty-out" style="min-height:calc(100vh - 270px)"></pre></div></div>`;
    const inp = $('#ty-in', el), outEl = $('#ty-out', el);
    $('#ty-root', el).value = o.root;
    function run() {
      last = inp.value; o.root = $('#ty-root', el).value.trim() || 'Root'; store.set('types-opts', o);
      [...$('#ty-lang', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === o.lang));
      $('#ty-opts', el).innerHTML = o.lang === 'ts' ? `<label class="check"><input type="checkbox" data-o="alias" ${o.alias ? 'checked' : ''}> type instead of interface</label><label class="check"><input type="checkbox" data-o="ro" ${o.ro ? 'checked' : ''}> readonly</label>` : o.lang === 'py' ? `<label class="check"><input type="checkbox" data-o="pyd" ${o.pyd ? 'checked' : ''}> Pydantic model</label>` : '<span class="faint">Arrays are merged; fields missing from some items become optional.</span>';
      $('#ty-err', el).innerHTML = '';
      if (!inp.value.trim()) { outEl.textContent = ''; return; }
      let v; try { v = JSON.parse(inp.value); } catch (e) { $('#ty-err', el).innerHTML = `<div class="msg err">Not valid JSON: ${esc(e.message)}. Try Convert data for YAML or JS objects.</div>`; return; }
      outEl.innerHTML = hlCode(LANGS[o.lang].gen(infer(v), o.root, o));
    }
    $('#ty-lang', el).onclick = e => { const b = e.target.closest('button'); if (b) { o.lang = b.dataset.v; run(); } };
    $('#ty-opts', el).onchange = e => { const c = e.target.closest('[data-o]'); if (c) { o[c.dataset.o] = c.checked; run(); } };
    $('#ty-root', el).oninput = DevHub.debounce(run, 200);
    inp.oninput = DevHub.debounce(run, 150);
    inp.value = last || '{\n  "id": 42,\n  "email": "ann@example.com",\n  "createdAt": "2026-12-05T10:00:00Z",\n  "profile": { "displayName": "Ann", "avatarUrl": null },\n  "roles": ["admin", "dev"],\n  "orders": [\n    { "id": "a1", "total": 19.99, "paid": true },\n    { "id": "a2", "total": 5, "paid": false, "coupon": "XMAS" }\n  ]\n}';
    run(); inp.focus();
  }
});
