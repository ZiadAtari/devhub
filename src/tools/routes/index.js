/* =============================================================================
   ROUTE MAPPER: paste Express, Fastify, Koa, Hono or NestJS router code and get
   a route table plus a ready curl command for each route. Static reading of
   the code (regular expressions), so dynamic routes may be missed.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { initSearchBox } from '../../lib/search-bar.js';
import '../../lib/findings.css';
import './routes.css';

const { $, esc, icon, store } = DevHub;
let last = '';
const METHODS = 'get|post|put|patch|delete|del|options|head|all|any';
const SAMPLE = `import express from 'express';
const app = express();
const users = express.Router();
const admin = express.Router();

users.get('/', listUsers);
users.get('/:id', auth, getUser);
users.post('/', auth, validate(userSchema), createUser);
users.patch('/:id', auth, updateUser);
users.delete('/:id', auth, requireRole('admin'), deleteUser);
users.route('/:id/avatar').get(getAvatar).put(upload.single('file'), putAvatar);

admin.get('/stats', adminStats);

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api/users', users);
app.use('/api/admin', requireRole('admin'), admin);

// Fastify style also works:
fastify.route({ method: ['GET', 'HEAD'], url: '/api/orders/:orderId', handler: getOrder });
fastify.post('/api/orders', { schema: orderSchema }, createOrder);`;

const lineAt = (src, i) => src.slice(0, i).split('\n').length;
// Read the argument list after "(" at index i: returns [args[], endIndex]. Handles nesting and strings.
// Opening brackets that never close, found once per paste in one pass. Without it every unclosed
// `x.use(` scanned to the end of the text, so 15k of them took seconds (quadratic).
let unclosed = null;
function findUnclosed(src) {
  const out = new Set(),
    stack = [];
  let q = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '\\') i++;
      else if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if ('([{'.includes(c)) stack.push(i);
    else if (')]}'.includes(c)) stack.pop();
  }
  stack.forEach(i => out.add(i));
  return out;
}
function readArgs(src, i) {
  if (unclosed && unclosed.has(i - 1)) return [[], src.length];
  const args = [];
  let depth = 0,
    cur = '',
    q = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) {
      cur += c;
      if (c === '\\') {
        cur += src[++i] || '';
        continue;
      }
      if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      q = c;
      cur += c;
      continue;
    }
    if ('([{'.includes(c)) {
      depth++;
      cur += c;
      continue;
    }
    if (')]}'.includes(c)) {
      if (depth === 0) {
        if (cur.trim()) args.push(cur.trim());
        return [args, i];
      }
      depth--;
      cur += c;
      continue;
    }
    if (c === ',' && depth === 0) {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  return [args, i];
}
const str = a => {
  const m = /^(['"`])(.*)\1$/s.exec(a || '');
  return m ? m[2] : null;
};
const handlerName = a => {
  if (!a) return '';
  if (/^(async\s+)?(\([^)]*\)|\w+)\s*=>|^(async\s+)?function\b/.test(a)) return '(inline)';
  const m = /^[\w$.]+/.exec(a);
  return m ? m[0] + (a.length > m[0].length ? '(…)' : '') : '(…)';
};
const joinPath = (a, b) => {
  const p =
    '/' +
    [a, b]
      .filter(x => x != null && x !== '')
      .map(x => x.replace(/^\/|\/$/g, ''))
      .filter(Boolean)
      .join('/');
  return p === '' ? '/' : p;
};

function parsePathArray(a0) {
  const out = [];
  for (let i = 0; i < a0.length; i++) {
    const c = a0[i];
    if (c === "'" || c === '"' || c === '`') {
      const start = i + 1;
      let j = start;
      while (j < a0.length && a0[j] !== c && a0[j] !== '\n') {
        j += a0[j] === '\\' && j + 1 < a0.length && a0[j + 1] !== '\n' ? 2 : 1;
      }
      if (j < a0.length && a0[j] === c) out.push({ p: a0.slice(start, j) });
      i = j;
    } else if (c === '/' && a0[i + 1] !== '/' && a0[i + 1] !== '*') {
      let j = i + 1;
      while (j < a0.length && a0[j] !== '/' && a0[j] !== '\n') {
        j += a0[j] === '\\' && j + 1 < a0.length && a0[j + 1] !== '\n' ? 2 : 1;
      }
      if (j > i + 1 && j < a0.length && a0[j] === '/') {
        let k = j + 1;
        while (k < a0.length && a0[k] >= 'a' && a0[k] <= 'z') k++;
        out.push({ re: a0.slice(i, k) });
        i = k - 1;
      } else {
        i = j;
      }
    }
  }
  return out;
}

// One pass over the code: blanks comments (keeping line numbers) and notes where string literals are,
// so routes that are commented out or only quoted in a string are not listed.
function scanCode(src) {
  const out = src.split(''),
    strings = [];
  let last = ''; // last code character, to tell a /regex/ from a division
  for (let i = 0; i < src.length; i++) {
    const c = src[i],
      after = src[i + 1];
    if (c === '/' && (after === '/' || after === '*')) {
      let end = after === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
      if (end < i + 2) end = src.length;
      for (let j = i; j < end; j++) if (out[j] !== '\n') out[j] = ' ';
      i = end - 1;
    } else if (c === '"' || c === "'" || c === '`' || (c === '/' && /^$|[(,=:[!&|?{};+*-]/.test(last))) {
      let j = i + 1,
        cls = false;
      for (; j < src.length; j++) {
        const d = src[j];
        if (d === '\\') j++;
        else if (d === '\n' && c !== '`') break;
        else if (c === '/' && d === '[') cls = true;
        else if (c === '/' && d === ']') cls = false;
        else if (d === c && !cls) break;
      }
      // a quote that never closes on its line is an apostrophe in other text, not a string
      if (src[j] === c) {
        strings.push([i, j]);
        i = j;
      }
      last = c === '/' ? ')' : c;
    } else if (!/\s/.test(c)) last = c;
  }
  const inString = at => {
    let lo = 0,
      hi = strings.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (at <= strings[mid][0]) hi = mid - 1;
      else if (at >= strings[mid][1]) lo = mid + 1;
      else return true;
    }
    return false;
  };
  return { code: out.join(''), inString };
}

export function extractRoutes(src) {
  const { code, inString } = scanCode(String(src));
  src = code;
  // every match below starts with a name or a decorator: skip those that sit inside a string
  const next = re => {
    let m;
    while ((m = re.exec(src)) && inString(m.index));
    return m;
  };
  unclosed = findUnclosed(src);
  const routes = [],
    mounts = Object.create(null),
    notes = [];
  let m;
  // mounts: app.use('/prefix', [mw,] router)   app.route('/prefix', sub) (Hono)   app.register(plugin, { prefix })
  const useRe = /\b([\w$]+)\.(use|route)\s*\(/g;
  while ((m = next(useRe))) {
    const [args] = readArgs(src, m.index + m[0].length),
      p = str(args[0]);
    if (p == null || args.length < 2) continue;
    const target = args[args.length - 1].replace(/^require\(['"](.+)['"]\)$/, '$1');
    if (/^[\w$]+$/.test(target)) mounts[target] = { prefix: p, parent: m[1] };
  }
  const regRe = /\b([\w$]+)\.register\s*\(\s*([\w$]+)\s*,\s*\{[^}]*prefix\s*:\s*(['"`])([^'"`]+)\3/g;
  while ((m = next(regRe))) {
    mounts[m[2]] = { prefix: m[4], parent: m[1], plugin: true };
    notes.push(
      `Fastify plugin \`${m[2]}\` is registered under ${m[4]}. Routes inside the plugin function are prefixed only if they are in this paste.`,
    );
  }
  const prefixOf = (obj, seen = new Set()) => {
    const mt = mounts[obj];
    if (!mt || seen.has(obj)) return '';
    seen.add(obj);
    return joinPath(prefixOf(mt.parent, seen), mt.prefix);
  };
  // Nest controllers: @Controller('users') … @Get(':id')
  const ctrls = [
    ...src.matchAll(/@Controller\s*\(\s*(?:(['"`])([^'"`]*)\1|\{[^}]*path\s*:\s*(['"`])([^'"`]*)\3[^}]*\})?\s*\)/g),
  ]
    .filter(x => !inString(x.index))
    .map(x => ({ at: x.index, path: x[2] ?? x[4] ?? '' }));
  const nestRe =
    /@(Get|Post|Put|Patch|Delete|Options|Head|All)\s*\(\s*(?:(['"`])([^'"`]*)\2)?\s*\)\s*(?:@[\w.]+\([^)]*\)\s*)*(?:public\s+|private\s+|async\s+)*([\w$]+)?/g;
  while ((m = next(nestRe))) {
    const c = ctrls.filter(x => x.at < m.index).pop();
    routes.push({
      method: m[1].toUpperCase(),
      path: joinPath(c ? c.path : '', m[3] || ''),
      handler: m[4] || '',
      mw: 0,
      line: lineAt(src, m.index),
      obj: 'nest',
    });
  }
  // obj.get('/path', mw…, handler)   router.get('name', '/path', …) (koa-router named routes)
  const re = new RegExp(`\\b([\\w$]+)\\s*\\.\\s*(${METHODS})\\s*\\(`, 'gi');
  // Variables created as a router/app in the paste (`const api = express.Router()`, `new Hono()`…) are routers whatever their name.
  const made = new Set(
    [
      ...src.matchAll(
        /\b(?:const|let|var)\s+([\w$]+)\s*(?::\s*[\w$.<>]+\s*)?=\s*(?:new\s+)?(?:require\([^)]*\)\s*\.\s*|[\w$]+\s*\.\s*)?(?:Router|Hono|express|fastify|Fastify|Koa|KoaRouter|Elysia|createRouter|Application)\s*\(/g,
      ),
    ].map(x => x[1]),
  );
  const skipped = new Set();
  while ((m = next(re))) {
    if (
      /^(map|headers|params|query|cookies|searchParams|cache|config|store|localStorage|sessionStorage|axios|http|https|fetch|request|got|ky|client|api|superagent|supertest|agent|redis|db|knex|prisma|res|req|response|ctx|this|object|Reflect|Map|_|lodash|cy|page)$/i.test(
        m[1],
      ) &&
      !mounts[m[1]] &&
      !made.has(m[1])
    ) {
      if (/^\s*(['"`])\//.test(src.slice(m.index + m[0].length, m.index + m[0].length + 12))) skipped.add(m[1]);
      continue;
    }
    const [args, end] = readArgs(src, m.index + m[0].length);
    let p = str(args[0]),
      rest = args.slice(1);
    if (p != null && !p.startsWith('/') && p !== '*' && str(args[1]) != null && str(args[1]).startsWith('/')) {
      p = str(args[1]);
      rest = args.slice(2);
    }
    if (p == null) {
      if (args.length && /^\w/.test(args[0])) continue;
    }
    if (p != null && !/^[/*]/.test(p) && !/^:/.test(p)) continue;
    const opts = rest.length > 1 && /^\{/.test(rest[0]) ? 1 : 0;
    const method = m[2].toLowerCase() === 'del' ? 'DELETE' : m[2].toUpperCase();
    // app.get(['/a', '/b'], h) is one route per path; app.get(/^\/files\/.*/, h) keeps the RegExp as its path
    const a0 = (args[0] || '').trim(),
      isRe = p == null && /^\/(?![/*]).*\/[a-z]*$/s.test(a0);
    const paths = p == null && /^\[/.test(a0) ? parsePathArray(a0) : isRe ? [{ re: a0 }] : [{ p: p || '' }];
    for (const x of paths)
      routes.push({
        method: method === 'ANY' ? 'ALL' : method,
        path: x.re
          ? (prefixOf(m[1]) && prefixOf(m[1]) !== '/' ? prefixOf(m[1]) + ' + ' : '') + x.re
          : joinPath(prefixOf(m[1]), x.p),
        handler: handlerName(rest[rest.length - 1]),
        mw: Math.max(0, rest.length - 1 - opts),
        line: lineAt(src, m.index),
        obj: m[1],
      });
    re.lastIndex = Math.max(re.lastIndex, end);
  }
  if (skipped.size) {
    const o = [...skipped];
    notes.push(
      `Calls like ${o.map(x => `${x}.get('/…')`).join(', ')} were skipped: ${o.length > 1 ? 'those names are' : 'that name is'} usually an HTTP client, not a router. Include the line that creates it (const ${o[0]} = express.Router()) or mounts it (app.use('/x', ${o[0]})) to list its routes.`,
    );
  }
  // obj.route('/x').get(…).post(…)   (Express)
  const chainRe = /\b([\w$]+)\.route\s*\(\s*(['"`])([^'"`]+)\2\s*\)/gi;
  const chainMethodRe = /\s*\.\s*(get|post|put|patch|delete|options|head|all)\s*\(/iy;
  while ((m = next(chainRe))) {
    let pos = m.index + m[0].length;
    while (pos < src.length) {
      chainMethodRe.lastIndex = pos;
      const cm = chainMethodRe.exec(src);
      if (!cm) break;
      const [args, end] = readArgs(src, chainMethodRe.lastIndex);
      if (end >= src.length) break;
      routes.push({
        method: cm[1].toUpperCase(),
        path: joinPath(prefixOf(m[1]), m[3]),
        handler: handlerName(args[args.length - 1]),
        mw: Math.max(0, args.length - 1),
        line: lineAt(src, m.index),
        obj: m[1],
      });
      pos = end + 1;
    }
    chainRe.lastIndex = Math.max(chainRe.lastIndex, pos);
  }
  // fastify.route({ method, url, handler })
  const frRe = /\.route\s*\(\s*\{/g;
  while ((m = frRe.exec(src))) {
    const [args] = readArgs(src, m.index + m[0].length - 1),
      body = args[0] || '';
    const url = /\b(?:url|path)\s*:\s*(['"`])([^'"`]+)\1/.exec(body);
    if (!url) continue;
    const mm = /\bmethod\s*:\s*(\[[^\]]*\]|(['"`])\w+\2)/.exec(body),
      hd = /\bhandler\s*:\s*([\w$.]+)/.exec(body);
    const obj = (/([\w$]+)\s*\.route\s*\($/.exec(src.slice(0, m.index + 7)) || [])[1];
    (mm ? [...mm[1].matchAll(/['"`](\w+)['"`]/g)].map(x => x[1].toUpperCase()) : ['GET']).forEach(meth =>
      routes.push({
        method: meth,
        path: joinPath(prefixOf(obj), url[2]),
        handler: hd ? hd[1] : '(inline)',
        mw: /preHandler|onRequest/.test(body) ? 1 : 0,
        line: lineAt(src, m.index),
        obj,
      }),
    );
  }
  const MO = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ALL'];
  routes.sort((a, b) => a.path.localeCompare(b.path) || MO.indexOf(a.method) - MO.indexOf(b.method));
  const seen = new Set(),
    dup = [];
  routes.forEach(r => {
    const k = r.method + ' ' + r.path.replace(/:[\w]+/g, ':p');
    if (seen.has(k)) dup.push(r);
    seen.add(k);
  });
  return { routes, dup, notes };
}

const EXAMPLE = {
  id: '1',
  userId: '1',
  orderId: '1001',
  slug: 'hello-world',
  name: 'test',
  email: 'user@example.com',
  uuid: '00000000-0000-0000-0000-000000000000',
};
function fillPath(p) {
  return p
    .replace(/:(\w+)(\([^)]*\))?\??/g, (x, n) => EXAMPLE[n] || (/id$/i.test(n) ? '1' : `{${n}}`))
    .replace(/\{(\w+)\}/g, (x, n) => EXAMPLE[n] || x)
    .replace(/\/\*$|\/\*\//, '/anything/');
}
// POSIX shell single-quoting: each ' inside becomes '\'' so a path or base URL can't end the quote and run commands.
const sq = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
export function curlFor(r, base, json) {
  const url = base.replace(/\/$/, '') + fillPath(r.path),
    m = r.method === 'ALL' ? 'GET' : r.method;
  const parts = ['curl'];
  if (m !== 'GET') parts.push(m === 'HEAD' ? '-I' : `-X ${/^[A-Z]+$/.test(m) ? m : sq(m)}`);
  parts.push(sq(url));
  if (json && /POST|PUT|PATCH/.test(m)) parts.push(`-H 'Content-Type: application/json'`, `-d '{}'`);
  return parts.join(' ');
}

DevHub.register({
  id: 'routes',
  order: 85,
  name: 'Route mapper',
  group: 'Node.js',
  icon: 'route',
  kit: 'node',
  desc: 'Express, Fastify, Koa, Hono and NestJS routes as a table, with curl for each',
  keywords: 'express fastify koa hono nestjs router routes endpoints api table curl map list',
  detect: {
    priority: 21,
    test({ raw, one }) {
      if (
        (!one &&
          /\b[\w$]+\s*\.\s*(get|post|put|patch|delete|all|route)\s*\(\s*(['"`])[/*][^'"`\n]*\2\s*[,)]/.test(raw) &&
          /\b(express|Router|fastify|koa|hono|app|router|server)\b/i.test(raw)) ||
        (/@(Get|Post|Put|Patch|Delete)\s*\(/.test(raw) && /@Controller\s*\(/.test(raw))
      ) {
        return { what: 'router code', label: 'Map these routes' };
      }
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    let base = store.get('routes-base', 'http://localhost:3000'),
      q = '';
    el.innerHTML = `<div class="nd-wrap nd">
      <div class="nd-left">
        <div class="field-row"><label>Router code</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="rt-open">${icon('upload', 13)} Open…</button><button class="btn sm ghost" id="rt-sample">Example</button><button class="btn sm ghost" id="rt-clear">Clear</button></div></div>
        <textarea class="input mono" id="rt-in" spellcheck="false" placeholder="Paste app.js, a router file, or several files one after another…"></textarea>
      </div><div id="rt-out"></div></div>`;
    const inp = $('#rt-in', el),
      out = $('#rt-out', el);
    function render() {
      last = inp.value;
      if (!inp.value.trim()) {
        out.innerHTML = `<div class="nd-empty">${icon('route', 28)}<div><b>Paste router code.</b><br><span>Express, Fastify, Koa, Hono and NestJS. Mounted routers (<code>app.use('/api', router)</code>) get their prefix.</span></div></div>`;
        return;
      }
      const { routes, dup, notes } = extractRoutes(inp.value);
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const shown = routes.filter(r =>
        words.every(w => (r.method + ' ' + r.path + ' ' + r.handler).toLowerCase().includes(w)),
      );
      out.innerHTML = `<div class="panel"><div class="row" style="margin-bottom:12px"><div class="dh-search" style="--search-w:160px;--search-w-open:260px">${icon('search', 14)}<input class="input sm" id="rt-q" placeholder="Filter routes…" value="${esc(q)}"></div><label class="faint" style="font-size:12.5px">Base URL</label><input class="input sm mono" id="rt-base" style="width:220px" value="${esc(base)}"><div class="spacer"></div><span class="chip">${routes.length} route${routes.length === 1 ? '' : 's'}</span>${dup.length ? `<span class="chip warn" title="${esc(dup.map(d => d.method + ' ' + d.path).join('\n'))}">${dup.length} defined twice</span>` : ''}<button class="btn sm" id="rt-md">${icon('copy', 13)} Copy as Markdown</button><button class="btn sm" id="rt-all">${icon('copy', 13)} Copy all curl</button></div>
        ${
          routes.length
            ? `<table class="tbl rt-tbl"><thead><tr><th>Method</th><th>Path</th><th>Handler</th><th>curl</th><th></th></tr></thead><tbody>${shown
                .map(r => {
                  const i = routes.indexOf(r),
                    c = curlFor(r, base, true);
                  return `<tr${dup.includes(r) ? ' class="rt-dup"' : ''}><td><span class="badge rt-m rt-${r.method.toLowerCase()}">${r.method}</span></td><td class="mono">${pathHtml(r.path)}</td><td class="mono" style="font-size:12px">${esc(r.handler)}${r.mw ? ` <span class="badge nd-tag" title="middleware before the handler">+${r.mw}</span>` : ''}<div class="faint" style="font-size:11px">line ${r.line}</div></td><td class="mono rt-curl">${esc(c)}</td><td style="white-space:nowrap"><button class="btn sm ghost icon" data-copy-text="${esc(c)}" title="Copy curl" aria-label="Copy curl">${icon('copy', 13)}</button><button class="btn sm ghost icon" data-curl="${i}" title="Open in HTTP request builder" aria-label="Open in HTTP request builder">${icon('send', 13)}</button></td></tr>`;
                })
                .join('')}</tbody></table>`
            : `<div class="msg warn">No routes found. Looking for calls like <code>app.get('/path', …)</code>, <code>router.post(…)</code>, <code>fastify.route({ url, method })</code> or Nest <code>@Get()</code>.</div>`
        }
        ${notes.map(n => `<div class="faint" style="font-size:12.5px;margin-top:8px">${esc(n)}</div>`).join('')}</div>`;
      const qi = $('#rt-q', out);
      initSearchBox(qi);
      qi.oninput = () => {
        q = qi.value;
        const pos = qi.selectionStart;
        render();
        const n = $('#rt-q', out);
        n.focus();
        n.setSelectionRange(pos, pos);
      };
      $('#rt-base', out).onchange = e => {
        base = e.target.value.trim() || 'http://localhost:3000';
        store.set('routes-base', base);
        render();
      };
      $('#rt-all', out).onclick = () =>
        DevHub.copy(
          shown.map(r => `# ${r.method} ${r.path}\n${curlFor(r, base, true)}`).join('\n\n'),
          'curl commands copied',
        );
      $('#rt-md', out).onclick = () =>
        DevHub.copy(
          `| Method | Path | Handler |\n| --- | --- | --- |\n${shown.map(r => `| ${r.method} | \`${r.path}\` | ${r.handler} |`).join('\n')}`,
          'Route table copied',
        );
      out
        .querySelectorAll('[data-curl]')
        .forEach(b => (b.onclick = () => DevHub.send('curl', curlFor(routes[+b.dataset.curl], base, true))));
    }
    const pathHtml = p => esc(p).replace(/(:\w+\??|\{\w+\}|\*)/g, '<span class="rt-p">$1</span>');
    inp.addEventListener('input', DevHub.debounce(render, 200));
    $('#rt-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.js,.ts,.mjs,.cjs');
      if (f) {
        inp.value = f.text;
        render();
      }
    };
    $('#rt-sample', el).onclick = () => {
      inp.value = SAMPLE;
      render();
    };
    $('#rt-clear', el).onclick = () => {
      inp.value = '';
      render();
      inp.focus();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
