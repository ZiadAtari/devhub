/* =============================================================================
   HTTP REQUEST BUILDER: paste a curl command (e.g. "Copy as cURL" from the
   browser's Network tab) or fill in a request, and get the same call as fetch,
   axios, Python, Go, C#, Java, PowerShell, HTTPie or curl for bash/cmd/PowerShell.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { keepFields } from '../../lib/keep.js';
import { parseLossless, stringifyLossless, inexactNumbers } from '../json/lossless.js';
import './curl.css';
// Lets the tool declare "any saved secret, sent only where that secret allows" for {{secret:name}} in requests.
import '../../core/permission-secrets.js';
import { confirmDialog } from '../../core/ui.js';
import { readEnvs, writeEnvs, activeVars, expandRequest, toBrokerRequest, renderResponse } from './send.js';

const { $, $$, esc, icon, store, bytesToB64, utf8enc } = DevHub;
let req = null;

function shellSplit(s) {
  s = s
    .replace(/\\\r?\n/g, ' ')
    .replace(/\^\r?\n/g, ' ')
    .replace(/`\r?\n/g, ' ');
  const out = [];
  let cur = '',
    q = null,
    has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") {
      if (c === "'") q = null;
      else cur += c;
      continue;
    }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === '\\' && /["\\$`]/.test(s[i + 1])) cur += s[++i];
      else cur += c;
      continue;
    }
    if (c === '$' && s[i + 1] === "'") {
      // $'…' ANSI-C quoting (Chrome "Copy as cURL (bash)")
      i += 2;
      let bytes = [];
      const flush = () => {
        if (bytes.length) cur += new TextDecoder().decode(new Uint8Array(bytes));
        bytes = [];
      };
      while (i < s.length && s[i] !== "'") {
        if (s[i] !== '\\') {
          flush();
          cur += s[i++];
          continue;
        }
        const rest = s.slice(i + 1, i + 11);
        let m;
        if ((m = /^x([0-9a-fA-F]{1,2})/.exec(rest))) bytes.push(parseInt(m[1], 16));
        else if ((m = /^[0-7]{1,3}/.exec(rest))) bytes.push(parseInt(m[0], 8) & 255);
        else {
          flush();
          if ((m = /^(?:u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8}))/.exec(rest)))
            cur += String.fromCodePoint(Math.min(parseInt(m[1] || m[2], 16), 0x10ffff));
          else {
            m = [rest[0] || ''];
            cur +=
              { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b', E: '\x1b' }[m[0]] ?? m[0];
          }
        }
        i += 1 + m[0].length;
      }
      flush();
      has = true;
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      has = true;
      continue;
    }
    if (c === '^' && /["^&|<>]/.test(s[i + 1] || '')) {
      cur += s[++i];
      continue;
    } // cmd escapes
    if (c === '\\' && s[i + 1]) {
      cur += s[++i];
      continue;
    }
    if (/\s/.test(c)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
      continue;
    }
    cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}
// Windows cmd.exe (Chrome "Copy as cURL (cmd)"): cmd strips ^ escapes first, then the program splits its
// command line with the MSVCRT rules: " toggles quoting, \" is a literal quote, other backslashes are literal.
function cmdSplit(s) {
  let t = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '^') {
      t += s[i];
      continue;
    }
    const nl = /^\r?\n/.exec(s.slice(i + 1, i + 3));
    if (!nl) {
      t += s[++i] ?? '';
      continue;
    }
    i += nl[0].length; // ^ + newline continues the line and escapes the next character ("^\n\n" is a literal newline)
    const nl2 = /^\r?\n/.exec(s.slice(i + 1, i + 3));
    if (nl2) {
      t += '\n';
      i += nl2[0].length;
    } else t += ' ';
  }
  const out = [];
  let cur = '',
    q = false,
    has = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\\') {
      let n = 0;
      while (t[i] === '\\') {
        n++;
        i++;
      }
      if (t[i] === '"') {
        cur += '\\'.repeat(n >> 1);
        if (n & 1) cur += '"';
        else {
          q = !q;
          has = true;
        }
      } else {
        cur += '\\'.repeat(n);
        i--;
      }
      continue;
    }
    if (c === '"') {
      q = !q;
      has = true;
      continue;
    }
    if (!q && /\s/.test(c)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
      continue;
    }
    cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}
const SHORT_WITH_VALUE = 'HdXubAeFomwxTcrDEKUYyzCPQt'; // short curl options that take a value
export function parseCurl(cmd) {
  const a = /\^"|\^\r?\n/.test(cmd) ? cmdSplit(cmd.trim()) : shellSplit(cmd.trim());
  if (!a.length || !/^curl(\.exe)?$/i.test(a[0])) throw new Error('Expected a command starting with "curl"');
  const r = {
    method: '',
    url: '',
    headers: [],
    body: '',
    bodyFile: '',
    form: [],
    auth: '',
    insecure: false,
    follow: false,
  };
  const data = [],
    extraUrls = [];
  let get = false,
    upload = '',
    json = false;
  for (let i = 1; i < a.length; i++) {
    if (/^-[^-]./.test(a[i])) {
      // split -sSL into -s -S -L; a value-taking option takes the rest (-XPOST, -d@f)
      const s = a[i],
        parts = [];
      for (let j = 1; j < s.length; j++) {
        parts.push('-' + s[j]);
        if (SHORT_WITH_VALUE.includes(s[j])) {
          if (j + 1 < s.length) parts.push(s.slice(j + 1));
          break;
        }
      }
      a.splice(i, 1, ...parts);
    }
    let x = a[i],
      v = () => {
        if (i + 1 >= a.length) throw new Error(`${x} needs a value after it`);
        return a[++i];
      };
    const eq = /^(--[\w-]+)=(.*)$/.exec(x);
    if (eq) {
      x = eq[1];
      const val = eq[2];
      v = () => val;
    }
    if (x === '-X' || x === '--request') r.method = v().toUpperCase();
    else if (/^-X./.test(x)) r.method = x.slice(2).toUpperCase();
    else if (x === '-H' || x === '--header') {
      const h = v(),
        k = h.indexOf(':');
      // "Name: value" sends a header, "Name;" sends it empty, and "Name:" removes one curl would add
      if (k > 0) {
        const val = h.slice(k + 1).trim();
        if (val) r.headers.push([h.slice(0, k).trim(), val]);
      } else if (/^[^\s:;]+;\s*$/.test(h)) r.headers.push([h.trim().slice(0, -1), '']);
    } else if (['-d', '--data', '--data-binary', '--data-ascii'].includes(x)) {
      const d = v();
      data.push(d[0] === '@' ? { file: d.slice(1) === '-' ? '/dev/stdin' : d.slice(1) } : d);
    } // @file: body is read from the file
    else if (x === '--data-raw') data.push(v());
    else if (x === '--data-urlencode') {
      const d = v(),
        k = d.indexOf('=');
      // "=content" encodes the content and leaves the = out
      data.push((k > 0 ? d.slice(0, k + 1) : '') + encodeURIComponent(d.slice(k + 1)));
    } else if (x === '--json') {
      const d = v();
      json = true;
      data.push(d[0] === '@' ? { file: d.slice(1) === '-' ? '/dev/stdin' : d.slice(1) } : d);
      if (!r.headers.some(h => /^content-type$/i.test(h[0]))) r.headers.push(['Content-Type', 'application/json']);
      if (!r.headers.some(h => /^accept$/i.test(h[0]))) r.headers.push(['Accept', 'application/json']);
    } else if (x === '-F' || x === '--form' || x === '--form-string') {
      const f = v(),
        k = f.indexOf('=');
      r.form.push([f.slice(0, k), f.slice(k + 1), ...(x === '--form-string' ? [true] : [])]); // true: "@" is just text
    } else if (x === '-u' || x === '--user') r.auth = v();
    else if (x === '-b' || x === '--cookie') {
      const c = v();
      if (c.includes('=')) r.headers.push(['Cookie', c]); // without "=" it names a cookie file
    } else if (x === '-T' || x === '--upload-file') upload = v();
    else if (x === '-A' || x === '--user-agent') r.headers.push(['User-Agent', v()]);
    else if (x === '-e' || x === '--referer') r.headers.push(['Referer', v()]);
    else if (x === '-k' || x === '--insecure') r.insecure = true;
    else if (x === '-L' || x === '--location') r.follow = true;
    else if (x === '-G' || x === '--get') get = true;
    else if (x === '-I' || x === '--head') r.method = 'HEAD';
    else if (x === '--url') r.url = v();
    else if (
      [
        '-o',
        '--output',
        '-m',
        '--max-time',
        '--connect-timeout',
        '-w',
        '--write-out',
        '--retry',
        '-x',
        '--proxy',
        '--cacert',
        '--cert',
        '--key',
        '-c',
        '--cookie-jar',
        '-r',
        '--range',
        '-D',
        '--dump-header',
        '--max-redirs',
        '--retry-delay',
        '--retry-max-time',
        '--resolve',
        '--connect-to',
        '-E',
        '--cert-type',
        '--key-type',
        '--capath',
        '--ciphers',
        '--interface',
        '--limit-rate',
        '-y',
        '--speed-time',
        '-Y',
        '--speed-limit',
        '-z',
        '--time-cond',
        '-U',
        '--proxy-user',
        '--noproxy',
        '--proxy-header',
        '-K',
        '--config',
        '-C',
        '--continue-at',
        '--trace',
        '--trace-ascii',
        '--stderr',
        '--unix-socket',
        '--local-port',
        '--dns-servers',
        '--keepalive-time',
        '--expect100-timeout',
        '-P',
        '--ftp-port',
        '-Q',
        '--quote',
        '-t',
        '--telnet-option',
        '--aws-sigv4',
        '--variable',
        '--oauth2-bearer',
        '--proxy-cacert',
        '--proxy-cert',
        '--proxy-key',
        '--proxy-capath',
        '--pinnedpubkey',
        '--crlfile',
        '--max-filesize',
        '--happy-eyeballs-timeout-ms',
        '--hostpubmd5',
        '--hostpubsha256',
        '--pass',
        '--engine',
        '--sasl-authzid',
        '--login-options',
        '--mail-from',
        '--mail-rcpt',
        '--mail-auth',
        '--doh-url',
        '--tls-max',
        '--tlsuser',
        '--tlspassword',
        '--proto',
        '--proto-redir',
        '--proto-default',
        '--preproxy',
        '--socks4',
        '--socks4a',
        '--socks5',
        '--socks5-hostname',
        '--output-dir',
        '--parallel-max',
        '--create-file-mode',
        '--etag-save',
        '--etag-compare',
        '--url-query',
        '--rate',
        '--ip-tos',
        '--proxy-service-name',
        '--service-name',
        '--delegation',
        '--ftp-account',
        '--ftp-alternative-to-user',
        '--ftp-method',
        '--ftp-ssl-ccc-mode',
        '--krb',
        '--netrc-file',
        '--trace-config',
        '--abstract-unix-socket',
        '--curves',
        '--tls13-ciphers',
        '--ech',
      ].includes(x)
    )
      v();
    else if (/^-/.test(x)) {
      /* flags without values: -s -v --compressed -i … */
    } else if (!r.url) r.url = x;
    else extraUrls.push(x);
  }
  if (extraUrls.length) r.extraUrls = extraUrls;
  if (data.length === 1 && data[0].file != null && !get) r.bodyFile = data[0].file;
  else if (data.length) {
    const d = data.map(x => (x.file != null ? `<contents of ${x.file}>` : x)).join('&');
    if (get) r.url += (r.url.includes('?') ? '&' : '?') + d;
    else r.body = d;
  }
  // Repeated headers become one, because most of the target languages keep only the last of a name.
  const merged = new Map();
  for (const [k, v] of r.headers) {
    const key = k.toLowerCase(),
      had = merged.get(key);
    if (had) had[1] = [had[1], v].filter(Boolean).join(key === 'cookie' ? '; ' : ', ');
    else merged.set(key, [k, v]);
  }
  r.headers = [...merged.values()];
  // -d sends a form content type unless a header says otherwise; other libraries need to be told
  if (data.length && !get && !json && !merged.has('content-type'))
    r.headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
  if (upload) {
    r.bodyFile = upload === '-' || upload === '.' ? '/dev/stdin' : upload;
    if (!r.method) r.method = 'PUT';
  }
  if (!r.method) r.method = r.body || r.bodyFile || r.form.length ? 'POST' : 'GET';
  if (r.url && !/^[a-z]+:\/\//i.test(r.url)) r.url = 'http://' + r.url;
  return r;
}
const hasH = (r, n) => r.headers.find(h => h[0].toLowerCase() === n.toLowerCase());
const isJSON = r => {
  const ct = hasH(r, 'content-type');
  if (ct && /json/i.test(ct[1])) return true;
  if (!ct && r.body) {
    try {
      JSON.parse(r.body);
      return true;
    } catch (e) {}
  }
  return false;
};
// A body with numbers JavaScript can't hold exactly is passed through as text, so code never rounds an ID.
const jsonBody = r => {
  try {
    return inexactNumbers(r.body).length ? null : JSON.parse(r.body);
  } catch (e) {
    return null;
  }
};
const pyRepr = v =>
  v === null
    ? 'None'
    : v === true
      ? 'True'
      : v === false
        ? 'False'
        : Array.isArray(v)
          ? '[' + v.map(pyRepr).join(', ') + ']'
          : typeof v === 'object'
            ? '{' +
              Object.entries(v)
                .map(([k, x]) => JSON.stringify(k) + ': ' + pyRepr(x))
                .join(', ') +
              '}'
            : JSON.stringify(v);
const allHeaders = r => {
  const h = r.headers.slice();
  if (r.auth) h.push(['Authorization', 'Basic ' + bytesToB64(utf8enc.encode(r.auth))]);
  return h;
};
const sq = s => "'" + s.replace(/'/g, "'\\''") + "'";
const headerArg = ([k, v]) => (v === '' && k ? k + ';' : k + ': ' + v);
// -F values: "@path" (plus optional ;type=…) sends a file, unless it came from --form-string
const formFile = ([, v, literal]) => (!literal && v.startsWith('@') ? v.slice(1).split(';')[0] : null);
const noCT = (r, h) => h.filter(([k]) => !(r.form.length && /^content-type$/i.test(k)));
const pyFiles = r => {
  const pairs = r.form.map(f => {
    const file = formFile(f);
    return [
      JSON.stringify(f[0]),
      file != null ? `open(${JSON.stringify(file)}, "rb")` : `(None, ${JSON.stringify(f[1])})`,
    ];
  });
  return new Set(r.form.map(f => f[0])).size === r.form.length
    ? `\n    files={${pairs.map(p => p.join(': ')).join(', ')}},`
    : `\n    files=[${pairs.map(p => `(${p.join(', ')})`).join(', ')}],`;
};
const goForm = r => {
  let n = 0;
  return `body := &bytes.Buffer{}\n\tform := multipart.NewWriter(body)\n${r.form
    .map(f => {
      const file = formFile(f);
      if (file == null) return `\tform.WriteField(${JSON.stringify(f[0])}, ${JSON.stringify(f[1])})\n`;
      n++;
      return `\tfile${n}, err := os.Open(${JSON.stringify(file)})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer file${n}.Close()\n\tpart${n}, err := form.CreateFormFile(${JSON.stringify(f[0])}, filepath.Base(${JSON.stringify(file)}))\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tio.Copy(part${n}, file${n})\n`;
    })
    .join('')}\tform.Close()\n\t`;
};
const csForm = r =>
  `\nvar form = new MultipartFormDataContent();\n${r.form
    .map(f => {
      const file = formFile(f);
      return file != null
        ? `form.Add(new ByteArrayContent(await File.ReadAllBytesAsync(${JSON.stringify(file)})), ${JSON.stringify(f[0])}, Path.GetFileName(${JSON.stringify(file)}));`
        : `form.Add(new StringContent(${JSON.stringify(f[1])}), ${JSON.stringify(f[0])});`;
    })
    .join('\n')}\nrequest.Content = form;`;
// java.net.http has no multipart builder, so the body is put together here
const javaForm = r => {
  const write = s => `parts.write((${s}).getBytes(StandardCharsets.UTF_8));\n`;
  return `String boundary = java.util.UUID.randomUUID().toString();\nvar parts = new ByteArrayOutputStream();\n${r.form
    .map(f => {
      const file = formFile(f),
        head = `"--" + boundary + "\\r\\nContent-Disposition: form-data; name=\\"" + ${JSON.stringify(f[0])} + "\\""`;
      return file == null
        ? write(`${head} + "\\r\\n\\r\\n" + ${JSON.stringify(f[1])} + "\\r\\n"`)
        : write(
            `${head} + "; filename=\\"" + Path.of(${JSON.stringify(file)}).getFileName() + "\\"\\r\\nContent-Type: application/octet-stream\\r\\n\\r\\n"`,
          ) + `parts.write(Files.readAllBytes(Path.of(${JSON.stringify(file)})));\n${write('"\\r\\n"')}`;
    })
    .join('')}${write('"--" + boundary + "--\\r\\n"')}`;
};
const psForm = r => {
  const fields = new Map();
  for (const f of r.form) {
    const file = formFile(f);
    fields.set(f[0], [...(fields.get(f[0]) || []), file != null ? `(Get-Item ${ps(file)})` : ps(f[1])]);
  }
  return `$form = @{\n${[...fields].map(([k, v]) => `    ${ps(k)} = ${v.length > 1 ? `@(${v.join(', ')})` : v[0]}`).join('\n')}\n}\n`;
};
const jsForm = r =>
  `const form = new FormData();\n${r.form
    .map(f => {
      const file = formFile(f);
      return `form.append(${JSON.stringify(f[0])}, ${file != null ? `fileInput.files[0] /* ${file} */` : JSON.stringify(f[1])});`;
    })
    .join('\n')}\n\n`;
const ps = s => "'" + s.replace(/'/g, "''") + "'";
const nodeRead = r => (r.bodyFile ? "import { readFile } from 'node:fs/promises';\n\n" : '');
// Windows cmd does not know \" and would treat & | < > after it as commands. So every quote and special character
// gets a ^, which cmd removes before curl reads the line (the same form as Chrome's "Copy as cURL (cmd)").
const cmdq = s =>
  ('"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"')
    .replace(/[()%!^"<>&|]/g, '^$&')
    .replace(/\r?\n/g, '^\n\n');

export const GEN = {
  'curl-bash': {
    name: 'curl (bash)',
    gen: r =>
      [
        'curl' +
          (r.method !== 'GET' && !(r.method === 'POST' && (r.body || r.bodyFile || r.form.length))
            ? ' -X ' + r.method
            : '') +
          ' ' +
          sq(r.url),
        ...r.headers.map(([k, v]) => `-H ${sq(headerArg([k, v]))}`),
        ...(r.auth ? [`-u ${sq(r.auth)}`] : []),
        ...(r.body ? [`--data-raw ${sq(r.body)}`] : r.bodyFile ? [`--data-binary ${sq('@' + r.bodyFile)}`] : []),
        ...r.form.map(([k, v]) => `-F ${sq(k + '=' + v)}`),
        ...(r.insecure ? ['-k'] : []),
        ...(r.follow ? ['-L'] : []),
      ].join(' \\\n  '),
  },
  'curl-cmd': {
    name: 'curl (cmd)',
    gen: r =>
      [
        'curl' + (r.method !== 'GET' ? ' -X ' + r.method : '') + ' ' + cmdq(r.url),
        ...r.headers.map(([k, v]) => `-H ${cmdq(headerArg([k, v]))}`),
        ...(r.auth ? [`-u ${cmdq(r.auth)}`] : []),
        ...(r.body ? [`--data-raw ${cmdq(r.body)}`] : r.bodyFile ? [`--data-binary ${cmdq('@' + r.bodyFile)}`] : []),
        ...r.form.map(([k, v]) => `-F ${cmdq(k + '=' + v)}`),
        ...(r.insecure ? ['-k'] : []),
        ...(r.follow ? ['-L'] : []),
      ].join(' ^\n  '),
  },
  'curl-ps': {
    name: 'curl.exe (PowerShell)',
    gen: r =>
      [
        'curl.exe' + (r.method !== 'GET' ? ' -X ' + r.method : '') + ' ' + ps(r.url),
        ...r.headers.map(([k, v]) => `-H ${ps(headerArg([k, v]))}`),
        ...(r.auth ? [`-u ${ps(r.auth)}`] : []),
        ...(r.body
          ? [`--data-raw ${ps(r.body.replace(/\\/g, '\\\\').replace(/"/g, '\\"'))}`]
          : r.bodyFile
            ? [`--data-binary ${ps('@' + r.bodyFile)}`]
            : []),
        ...r.form.map(([k, v]) => `-F ${ps(k + '=' + v)}`),
        ...(r.insecure ? ['-k'] : []),
        ...(r.follow ? ['-L'] : []),
      ].join(' `\n  '),
  },
  fetch: {
    name: 'fetch',
    gen: r => {
      const h = allHeaders(r),
        jb = isJSON(r) && jsonBody(r);
      const body = r.form.length
        ? 'form'
        : r.body
          ? jb
            ? `JSON.stringify(${JSON.stringify(jb, null, 2).replace(/\n/g, '\n  ')})`
            : JSON.stringify(r.body)
          : r.bodyFile
            ? `await readFile(${JSON.stringify(r.bodyFile)})`
            : null;
      return (
        nodeRead(r) +
        (r.form.length ? jsForm(r) : '') +
        `const res = await fetch(${JSON.stringify(r.url)}, {\n  method: ${JSON.stringify(r.method)},${
          h.length
            ? `\n  headers: {\n${h
                .filter(([k]) => !(r.form.length && /^content-type$/i.test(k)))
                .map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
                .join('\n')}\n  },`
            : ''
        }${body ? `\n  body: ${body},` : ''}${r.follow ? '' : ''}\n});\nif (!res.ok) throw new Error(\`HTTP \${res.status}: \${await res.text()}\`);\nconst data = await res.${/json/i.test((hasH(r, 'accept') || [, ''])[1]) || isJSON(r) ? 'json' : 'text'}();`
      );
    },
  },
  axios: {
    name: 'axios',
    gen: r => {
      const h = noCT(r, allHeaders(r)).filter(([k]) => !/^authorization$/i.test(k) || !r.auth),
        jb = isJSON(r) && jsonBody(r);
      return (
        nodeRead(r) +
        (r.form.length ? jsForm(r) : '') +
        `const { data } = await axios({\n  method: ${JSON.stringify(r.method.toLowerCase())},\n  url: ${JSON.stringify(r.url)},${h.length ? `\n  headers: {\n${h.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n  },` : ''}${r.auth ? `\n  auth: { username: ${JSON.stringify(r.auth.split(':')[0])}, password: ${JSON.stringify(r.auth.split(':').slice(1).join(':'))} },` : ''}${r.form.length ? '\n  data: form,' : r.body ? `\n  data: ${jb ? JSON.stringify(jb, null, 2).replace(/\n/g, '\n  ') : JSON.stringify(r.body)},` : r.bodyFile ? `\n  data: await readFile(${JSON.stringify(r.bodyFile)}),` : ''}\n});`
      );
    },
  },
  python: {
    name: 'Python requests',
    gen: r => {
      const h = r.headers,
        jb = isJSON(r) && jsonBody(r);
      return `import requests\n\nresponse = requests.${['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(r.method) ? r.method.toLowerCase() + '(' : `request(${JSON.stringify(r.method)}, `}\n    ${JSON.stringify(r.url)},${
        h.filter(([k]) => !(jb && /^content-type$/i.test(k))).length
          ? `\n    headers={\n${h
              .filter(([k]) => !(jb && /^content-type$/i.test(k)))
              .map(([k, v]) => `        ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
              .join('\n')}\n    },`
          : ''
      }${r.auth ? `\n    auth=(${JSON.stringify(r.auth.split(':')[0])}, ${JSON.stringify(r.auth.split(':').slice(1).join(':'))}),` : ''}${r.body ? (jb ? `\n    json=${pyRepr(jb)},` : `\n    data=${JSON.stringify(r.body)},`) : r.bodyFile ? `\n    data=open(${JSON.stringify(r.bodyFile)}, "rb"),` : ''}${r.form.length ? pyFiles(r) : ''}${r.insecure ? '\n    verify=False,' : ''}\n    timeout=30,\n)\nresponse.raise_for_status()\nprint(response.${isJSON(r) ? 'json()' : 'text'})`;
    },
  },
  go: {
    name: 'Go',
    gen: r => {
      const h = noCT(r, allHeaders(r)),
        files = r.form.some(f => formFile(f) != null);
      if (r.form.length) {
        const imports = ['bytes', 'fmt', 'io', 'mime/multipart', 'net/http', ...(files ? ['os', 'path/filepath'] : [])];
        return `package main\n\nimport (\n${imports.map(i => `\t"${i}"`).join('\n')}\n)\n\nfunc main() {\n\t${goForm(r)}req, err := http.NewRequest(${JSON.stringify(r.method)}, ${JSON.stringify(r.url)}, body)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n${h.map(([k, v]) => `\treq.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`).join('')}\treq.Header.Set("Content-Type", form.FormDataContentType())\n\n\tresp, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer resp.Body.Close()\n\tout, _ := io.ReadAll(resp.Body)\n\tfmt.Println(resp.Status, string(out))\n}`;
      }
      return `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"${r.body ? '\n\t"strings"' : r.bodyFile ? '\n\t"os"' : ''}\n)\n\nfunc main() {\n\t${r.body ? `body := strings.NewReader(${'`' + r.body.replace(/`/g, '` + "`" + `') + '`'})\n\t` : r.bodyFile ? `body, err := os.Open(${JSON.stringify(r.bodyFile)})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer body.Close()\n\t` : ''}req, err := http.NewRequest(${JSON.stringify(r.method)}, ${JSON.stringify(r.url)}, ${r.body || r.bodyFile ? 'body' : 'nil'})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n${h.map(([k, v]) => `\treq.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}\n\n\tresp, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer resp.Body.Close()\n\tout, _ := io.ReadAll(resp.Body)\n\tfmt.Println(resp.Status, string(out))\n}`;
    },
  },
  csharp: {
    name: 'C# HttpClient',
    gen: r => {
      const h = allHeaders(r),
        ct = hasH(r, 'content-type');
      return `using var client = new HttpClient();\nusing var request = new HttpRequestMessage(new HttpMethod(${JSON.stringify(r.method)}), ${JSON.stringify(r.url)});\n${h
        .filter(([k]) => !/^content-type$/i.test(k))
        .map(([k, v]) => `request.Headers.TryAddWithoutValidation(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
        .join(
          '\n',
        )}${r.form.length ? csForm(r) : r.body ? `\nrequest.Content = new StringContent(${'@"' + r.body.replace(/"/g, '""') + '"'}, Encoding.UTF8, ${JSON.stringify(ct ? ct[1].split(';')[0] : isJSON(r) ? 'application/json' : 'application/x-www-form-urlencoded')});` : r.bodyFile ? `\nrequest.Content = new ByteArrayContent(await File.ReadAllBytesAsync(${JSON.stringify(r.bodyFile)}));\nrequest.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(${JSON.stringify(ct ? ct[1] : 'application/x-www-form-urlencoded')});` : ''}\n\nusing var response = await client.SendAsync(request);\nresponse.EnsureSuccessStatusCode();\nvar body = await response.Content.ReadAsStringAsync();`;
    },
  },
  java: {
    name: 'Java HttpClient',
    gen: r => {
      const h = noCT(r, allHeaders(r));
      return `${r.form.length ? javaForm(r) + '\n' : ''}HttpClient client = HttpClient.newHttpClient();\nHttpRequest request = HttpRequest.newBuilder()\n    .uri(URI.create(${JSON.stringify(r.url)}))\n${h.map(([k, v]) => `    .header(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}${h.length ? '\n' : ''}${r.form.length ? '    .header("Content-Type", "multipart/form-data; boundary=" + boundary)\n' : ''}    .method(${JSON.stringify(r.method)}, ${r.form.length ? 'HttpRequest.BodyPublishers.ofByteArray(parts.toByteArray())' : r.body ? `HttpRequest.BodyPublishers.ofString(${JSON.stringify(r.body)})` : r.bodyFile ? `HttpRequest.BodyPublishers.ofFile(Path.of(${JSON.stringify(r.bodyFile)}))` : 'HttpRequest.BodyPublishers.noBody()'})\n    .build();\nHttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());\nSystem.out.println(response.statusCode() + " " + response.body());`;
    },
  },
  powershell: {
    name: 'PowerShell',
    gen: r => {
      const h = allHeaders(r).filter(([k]) => !/^(content-type|user-agent)$/i.test(k)),
        ct = hasH(r, 'content-type'),
        ua = hasH(r, 'user-agent');
      return `${h.length ? `$headers = @{\n${h.map(([k, v]) => `    ${ps(k)} = ${ps(v)}`).join('\n')}\n}\n` : ''}${r.form.length ? psForm(r) : ''}${r.body ? `$body = @'\n${r.body}\n'@\n` : ''}$response = Invoke-RestMethod -Uri ${ps(r.url)} -Method ${r.method[0] + r.method.slice(1).toLowerCase()}${h.length ? ' -Headers $headers' : ''}${r.form.length ? ' -Form $form' : r.body ? ' -Body $body' : r.bodyFile ? ' -InFile ' + ps(r.bodyFile) : ''}${ct && !r.form.length ? ' -ContentType ' + ps(ct[1]) : r.body && isJSON(r) ? " -ContentType 'application/json'" : ''}${ua ? ' -UserAgent ' + ps(ua[1]) : ''}${r.insecure ? ' -SkipCertificateCheck' : ''}\n$response | ConvertTo-Json -Depth 10`;
    },
  },
  httpie: {
    name: 'HTTPie',
    gen: r => {
      const jb = isJSON(r) && jsonBody(r);
      return `http ${r.form.length ? '--multipart ' : ''}${r.method} ${sq(r.url)}${noCT(r, r.headers)
        .map(([k, v]) => ` \\\n  ${sq(v === '' ? k + ';' : k + ':' + v)}`)
        .join('')}${r.auth ? ` \\\n  -a ${sq(r.auth)}` : ''}${
        r.form.length
          ? r.form.map(f => ` \\\n  ${sq(f[0] + (formFile(f) != null ? '@' + formFile(f) : '=' + f[1]))}`).join('')
          : jb && typeof jb === 'object' && !Array.isArray(jb)
            ? Object.entries(jb)
                .map(([k, v]) => ` \\\n  ${typeof v === 'string' ? sq(k + '=' + v) : sq(k + ':=' + JSON.stringify(v))}`)
                .join('')
            : r.body
              ? ` \\\n  --raw ${sq(r.body)}`
              : r.bodyFile
                ? ` \\\n  < ${sq(r.bodyFile)}`
                : ''
      }${r.insecure ? ' \\\n  --verify=no' : ''}`;
    },
  },
};

DevHub.register({
  id: 'curl',
  order: 50,
  name: 'HTTP request builder',
  group: 'Web & network',
  icon: 'send',
  kit: 'web',
  desc: 'Build, send and convert HTTP requests: curl ⇄ fetch, axios, Python, Go, C#, Java, PowerShell and HTTPie',
  // Send reaches the address you type (each new host is approved once) and may use any saved secret,
  // but only toward the hosts that secret is set to be sent to.
  permissions: {
    network: { userHosts: true },
    secrets: [{ id: '*', label: 'Saved secrets', hosts: 'saved' }],
  },
  keywords:
    'curl convert fetch axios python requests go http client csharp java powershell invoke-restmethod httpie request builder copy as curl headers postman send rest api environment variables',
  detect: {
    priority: 10,
    test: ({ raw }) => /^curl\s/i.test(raw) && { what: 'a curl command', label: 'Turn this curl into code' },
  },
  render(el, ctx) {
    let lang = store.get('curl-lang', 'fetch');
    const canSend = Boolean(ctx.net?.available?.());
    let envs = readEnvs();
    let sendCtrl = null;
    req = req || {
      method: 'GET',
      url: 'https://api.example.com/v1/users?limit=10',
      headers: [
        ['Accept', 'application/json'],
        ['Authorization', 'Bearer <token>'],
      ],
      body: '',
      bodyFile: '',
      form: [],
      auth: '',
      insecure: false,
      follow: false,
    };
    el.innerHTML = `<div class="panel" style="padding:14px 16px"><div class="field-row"><label>Paste a curl command</label><span class="faint" style="font-size:12px">Browser DevTools → Network → right-click a request → Copy → Copy as cURL</span></div>
        <textarea class="input mono" id="cu-in" rows="3" style="width:100%" spellcheck="false" placeholder="curl 'https://…' -H 'Authorization: Bearer …' --data-raw '{…}'"></textarea><div id="cu-err"></div></div>
      <div class="panel cu-env-bar"><div class="row cu-env-row"><label for="cu-env">Environment</label><select class="input sm" id="cu-env"></select><button type="button" class="btn sm ghost" id="cu-env-edit">${icon('sliders', 13)} Variables</button><span class="faint cu-env-hint">Use <span class="mono">{{name}}</span> in the URL, headers or body${canSend ? ', and <span class="mono">{{secret:name}}</span> for a saved secret' : ''}</span></div><div id="cu-env-box" hidden></div></div>
      <div class="split cu-split">
        <div class="panel"><div class="panel-head"><h3>Request</h3><div class="spacer"></div>${canSend ? `<button type="button" class="btn sm primary" id="cu-send" title="Send the request (Ctrl+Enter)">${icon('send', 13)} Send</button>` : ''}</div>
          <div class="row" style="gap:8px;margin-bottom:12px"><select class="input" id="cu-m" style="width:110px">${['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(m => `<option>${m}</option>`).join('')}</select><input class="input mono" id="cu-url" style="flex:1" spellcheck="false"></div>
          <div id="cu-vwarn"></div><div id="cu-q"></div>
          <div class="field-row"><label>Headers</label><button class="btn sm ghost" id="cu-addh">${icon('plus', 13)} Add</button></div><div id="cu-h"></div>
          <div class="field-row" style="margin-top:12px"><label>Body</label><button class="btn sm ghost" id="cu-fmt">Format JSON</button></div><textarea class="input mono" id="cu-body" rows="6" style="width:100%" spellcheck="false" placeholder="Request body (JSON, form-encoded, text…)"></textarea>
          <div class="row" style="margin-top:10px;gap:16px;font-size:13px"><label class="check"><input type="checkbox" id="cu-k"> Skip TLS verification</label><label class="check"><input type="checkbox" id="cu-L"> Follow redirects</label><input class="input sm mono" id="cu-auth" placeholder="user:password (basic auth)" style="flex:1;min-width:160px"></div></div>
        <div class="panel"><div class="panel-head"><select class="input sm" id="cu-lang">${Object.entries(GEN)
          .map(([k, g]) => `<option value="${k}">${g.name}</option>`)
          .join(
            '',
          )}</select><div class="spacer"></div><button class="btn sm" data-copy="#cu-out">${icon('copy', 13)} Copy</button></div><pre class="code-out" id="cu-out" style="min-height:420px"></pre>
          <div class="faint" style="font-size:12px;margin-top:8px">${canSend ? 'Send runs the request from DevHub (while Online). The code runs it from your terminal or app.' : 'DevHub never sends the request: it only writes the code. Run it from your terminal or app.'}</div></div></div>
      ${canSend ? '<div class="panel cu-res" id="cu-res" hidden><div class="panel-head"><h3>Response</h3></div><div id="cu-res-box"></div></div>' : ''}`;
    // The request with the active environment's {{variables}} filled in ({{secret:...}} stays as written).
    const R = () => expandRequest(req, activeVars(envs)).req;
    function drawHeaders() {
      $('#cu-h', el).innerHTML =
        req.headers
          .map(
            ([k, v], i) =>
              `<div class="cu-hrow"><input class="input sm mono" data-hk="${i}" value="${esc(k)}" placeholder="Header"><input class="input sm mono" data-hv="${i}" value="${esc(v)}" placeholder="Value"><button class="btn sm ghost icon" data-hx="${i}" title="Remove" aria-label="Remove">${icon('x', 13)}</button></div>`,
          )
          .join('') || '<div class="faint" style="font-size:13px">No headers.</div>';
    }
    function drawQuery() {
      let u;
      try {
        u = new URL(R().url);
      } catch (e) {
        $('#cu-q', el).innerHTML = req.url
          ? '<div class="msg warn" style="margin:0 0 10px">Not a full URL yet.</div>'
          : '';
        return;
      }
      const ps = [...u.searchParams];
      $('#cu-q', el).innerHTML = ps.length
        ? `<div class="lbl">Query parameters</div><table class="tbl" style="margin-bottom:12px">${ps.map(([k, v]) => `<tr><td class="mono" style="width:35%">${esc(k)}</td><td class="mono">${esc(v)}</td></tr>`).join('')}</table>`
        : '';
    }
    function sync() {
      $('#cu-m', el).value = req.method;
      $('#cu-url', el).value = req.url;
      $('#cu-body', el).value = req.body;
      $('#cu-body', el).placeholder = req.bodyFile
        ? `Body is read from the file ${req.bodyFile} (type here to replace it)`
        : 'Request body (JSON, form-encoded, text…)';
      $('#cu-k', el).checked = req.insecure;
      $('#cu-L', el).checked = req.follow;
      $('#cu-auth', el).value = req.auth;
      drawHeaders();
      out();
    }
    function out() {
      drawQuery();
      const { missing } = expandRequest(req, activeVars(envs));
      $('#cu-vwarn', el).innerHTML = missing.length
        ? `<div class="msg warn" style="margin:0 0 10px">Not set in ${envs.active ? 'this environment' : 'any environment (pick one above)'}: ${missing.map(n => `<span class="mono">{{${esc(n)}}}</span>`).join(', ')}</div>`
        : '';
      $('#cu-lang', el).value = lang;
      try {
        $('#cu-out', el).textContent = GEN[lang].gen(R());
      } catch (e) {
        $('#cu-out', el).textContent = 'Could not generate: ' + e.message;
      }
    }
    $('#cu-in', el).oninput = DevHub.debounce(() => {
      const s = $('#cu-in', el).value.trim();
      $('#cu-err', el).innerHTML = '';
      if (!s) return;
      try {
        req = parseCurl(s);
        sync();
        if (req.extraUrls)
          $('#cu-err', el).innerHTML =
            `<div class="msg warn">Only the first URL is used. Left out: <span class="mono">${esc(req.extraUrls.join(' '))}</span></div>`;
      } catch (e) {
        $('#cu-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
    }, 150);
    $('#cu-m', el).onchange = e => {
      req.method = e.target.value;
      out();
    };
    $('#cu-url', el).oninput = e => {
      req.url = e.target.value.trim();
      out();
    };
    $('#cu-body', el).oninput = e => {
      req.body = e.target.value;
      req.bodyFile = '';
      out();
    };
    $('#cu-auth', el).oninput = e => {
      req.auth = e.target.value;
      out();
    };
    $('#cu-k', el).onchange = e => {
      req.insecure = e.target.checked;
      out();
    };
    $('#cu-L', el).onchange = e => {
      req.follow = e.target.checked;
      out();
    };
    $('#cu-lang', el).onchange = e => {
      lang = e.target.value;
      store.set('curl-lang', lang);
      out();
    };
    $('#cu-addh', el).onclick = () => {
      req.headers.push(['', '']);
      drawHeaders();
      const ins = $$('[data-hk]', el);
      ins[ins.length - 1].focus();
    };
    $('#cu-fmt', el).onclick = () => {
      try {
        JSON.parse(req.body);
        req.body = stringifyLossless(parseLossless(req.body), 2);
        sync();
      } catch (e) {
        DevHub.toast('Body is not valid JSON', 'error');
      }
    };
    $('#cu-h', el).addEventListener('input', e => {
      const k = e.target.dataset.hk,
        v = e.target.dataset.hv;
      if (k != null) req.headers[+k][0] = e.target.value;
      if (v != null) req.headers[+v][1] = e.target.value;
      out();
    });
    $('#cu-h', el).addEventListener('click', e => {
      const x = e.target.closest('[data-hx]');
      if (x) {
        req.headers.splice(+x.dataset.hx, 1);
        drawHeaders();
        out();
      }
    });
    // ---- environments ----
    const envSel = $('#cu-env', el);
    const envBox = $('#cu-env-box', el);
    const saveEnvs = () => {
      writeEnvs(envs);
      drawEnvSelect();
      out();
    };
    function drawEnvSelect() {
      envSel.innerHTML =
        `<option value="">No environment</option>` +
        envs.list.map(e => `<option value="${esc(e.name)}">${esc(e.name)}</option>`).join('');
      envSel.value = envs.active;
    }
    function drawEnvBox() {
      const env = envs.list.find(e => e.name === envs.active);
      if (!env) {
        envBox.innerHTML = `<div class="row cu-env-tools"><span class="muted">An environment keeps values like a base URL or a user id in one place, so you can switch between dev and prod.</span><div class="spacer"></div><button type="button" class="btn sm" data-env="new">${icon('plus', 13)} New environment</button></div>`;
        return;
      }
      envBox.innerHTML = `<div class="row cu-env-tools"><label for="cu-env-name">Name</label><input class="input sm" id="cu-env-name" value="${esc(env.name)}" maxlength="40" spellcheck="false"><div class="spacer"></div><button type="button" class="btn sm ghost" data-env="new">${icon('plus', 13)} New environment</button><button type="button" class="btn sm ghost danger" data-env="delete">${icon('trash', 13)} Delete</button></div>
        <div class="cu-vars">${env.vars
          .map(
            ([k, v], i) =>
              `<div class="cu-hrow"><input class="input sm mono" data-vk="${i}" value="${esc(k)}" placeholder="name" aria-label="Variable name" spellcheck="false"><input class="input sm mono" data-vv="${i}" value="${esc(v)}" placeholder="value" aria-label="Value of ${esc(k)}" spellcheck="false"><button type="button" class="btn sm ghost icon" data-vx="${i}" title="Remove" aria-label="Remove ${esc(k)}">${icon('x', 13)}</button></div>`,
          )
          .join('')}</div>
        <div class="row cu-env-tools"><button type="button" class="btn sm ghost" data-env="add">${icon('plus', 13)} Add variable</button><span class="faint cu-env-note">Saved in this browser as plain text. Keep keys and tokens in Customize > Secrets and write <span class="mono">{{secret:name}}</span>.</span></div>`;
    }
    envSel.addEventListener('change', () => {
      envs.active = envSel.value;
      saveEnvs();
      if (!envBox.hidden) drawEnvBox();
    });
    $('#cu-env-edit', el).addEventListener('click', () => {
      envBox.hidden = !envBox.hidden;
      if (!envBox.hidden) drawEnvBox();
    });
    envBox.addEventListener('input', e => {
      const env = envs.list.find(x => x.name === envs.active);
      if (!env) return;
      const k = e.target.dataset.vk;
      const v = e.target.dataset.vv;
      if (k != null) env.vars[+k][0] = e.target.value;
      if (v != null) env.vars[+v][1] = e.target.value;
      writeEnvs(envs);
      out();
    });
    envBox.addEventListener('change', e => {
      if (e.target.id !== 'cu-env-name') return;
      const env = envs.list.find(x => x.name === envs.active);
      const name = e.target.value.trim().slice(0, 40);
      if (!env || name === env.name) return;
      if (!name || envs.list.some(x => x.name === name)) {
        DevHub.toast(name ? `There is already an environment called ${name}` : 'Give the environment a name', 'error');
        e.target.value = env.name;
        return;
      }
      env.name = name;
      envs.active = name;
      saveEnvs();
    });
    envBox.addEventListener('click', e => {
      const b = e.target.closest('[data-env],[data-vx]');
      if (!b) return;
      const env = envs.list.find(x => x.name === envs.active);
      if (b.dataset.vx != null && env) {
        env.vars.splice(+b.dataset.vx, 1);
        saveEnvs();
        drawEnvBox();
        return;
      }
      const act = b.dataset.env;
      if (act === 'add' && env) {
        env.vars.push(['', '']);
        drawEnvBox();
        const ins = $$('[data-vk]', envBox);
        ins[ins.length - 1].focus();
      } else if (act === 'new') {
        let n = envs.list.length + 1;
        while (envs.list.some(x => x.name === `env ${n}`)) n++;
        envs.list.push({ name: `env ${n}`, vars: [['baseUrl', '']] });
        envs.active = `env ${n}`;
        saveEnvs();
        drawEnvBox();
        $('#cu-env-name', envBox)?.select();
      } else if (act === 'delete' && env) {
        confirmDialog({
          title: `Delete the ${env.name} environment?`,
          message: `Its ${env.vars.length} variable${env.vars.length === 1 ? '' : 's'} will be removed. Saved secrets are not affected.`,
          confirmLabel: 'Delete',
          onConfirm: () => {
            envs.list = envs.list.filter(x => x !== env);
            envs.active = '';
            saveEnvs();
            drawEnvBox();
          },
        });
      }
    });
    drawEnvSelect();

    // ---- send ----
    async function sendNow() {
      const resPanel = $('#cu-res', el);
      const box = $('#cu-res-box', el);
      const btn = $('#cu-send', el);
      if (!resPanel) return;
      if (sendCtrl) sendCtrl.abort();
      const ctrl = (sendCtrl = new AbortController());
      resPanel.hidden = false;
      const { req: r, missing } = expandRequest(req, activeVars(envs));
      if (missing.length) {
        box.innerHTML = `<div class="msg err">Set ${missing.map(n => `{{${esc(n)}}}`).join(', ')} first, or pick another environment.</div>`;
        return;
      }
      box.innerHTML = `<div class="row" style="gap:8px"><span class="muted">Sending ${esc(r.method)} ${esc(r.url)}…</span><button type="button" class="btn sm" id="cu-res-cancel">Cancel</button></div>`;
      $('#cu-res-cancel', box).addEventListener('click', () => ctrl.abort());
      btn.disabled = true;
      try {
        const res = await ctx.net.request(toBrokerRequest(r), { signal: ctrl.signal });
        if (el.isConnected && sendCtrl === ctrl) renderResponse(box, res);
      } catch (e) {
        if (!el.isConnected || sendCtrl !== ctrl) return;
        const msg = ctrl.signal.aborted ? 'Cancelled.' : e.message || String(e);
        const cors =
          e.code === 'network' || /Failed to fetch|NetworkError|CORS/i.test(msg)
            ? '<div class="faint" style="margin-top:6px">Run the generated code from a terminal instead, or route this host through a relay in Customize > Network.</div>'
            : '';
        box.innerHTML = `<div class="msg err">${esc(msg)}</div>${cors}`;
      } finally {
        if (sendCtrl === ctrl) sendCtrl = null;
        if (btn.isConnected) btn.disabled = false;
      }
    }
    $('#cu-send', el)?.addEventListener('click', sendNow);
    el.addEventListener('keydown', e => {
      if (canSend && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        sendNow();
      }
    });

    const keep = keepFields(el, 'curl', ['#cu-in']);
    if (ctx.input != null) {
      $('#cu-in', el).value = ctx.input;
      $('#cu-in', el).oninput();
    }
    sync();
    if (ctx.input != null) {
      try {
        req = parseCurl(ctx.input);
        sync();
      } catch (e) {
        $('#cu-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
    }
    return () => {
      keep();
      sendCtrl?.abort();
    };
  },
});
