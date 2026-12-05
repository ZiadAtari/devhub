/* =============================================================================
   HTTP REQUEST BUILDER: paste a curl command (e.g. "Copy as cURL" from the
   browser's Network tab) or fill in a request, and get the same call as fetch,
   axios, Python, Go, C#, Java, PowerShell, HTTPie or curl for bash/cmd/PowerShell.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './curl.css';

const { $, $$, esc, icon, store, bytesToB64, utf8enc } = DevHub;
let req = null;

function shellSplit(s) {
  s = s.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').replace(/`\r?\n/g, ' ');
  const out = []; let cur = '', q = null, has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') { if (c === '"') q = null; else if (c === '\\' && /["\\$`]/.test(s[i + 1])) cur += s[++i]; else cur += c; continue; }
    if (c === '$' && s[i + 1] === "'") { // $'…' ANSI-C quoting (Chrome "Copy as cURL (bash)")
      i += 2; while (i < s.length && s[i] !== "'") { if (s[i] === '\\') { const n = s[++i]; cur += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n === 'u' ? String.fromCharCode(parseInt(s.substr(i + 1, 4), 16)) + ((i += 4), '') : n; } else cur += s[i]; i++; }
      has = true; continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (c === '^' && /["^&|<>]/.test(s[i + 1] || '')) { cur += s[++i]; continue; } // cmd escapes
    if (c === '\\' && s[i + 1]) { cur += s[++i]; continue; }
    if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}
export function parseCurl(cmd) {
  const a = shellSplit(cmd.trim());
  if (!a.length || !/^curl(\.exe)?$/i.test(a[0])) throw new Error('Expected a command starting with "curl"');
  const r = { method: '', url: '', headers: [], body: '', form: [], auth: '', insecure: false, follow: false };
  const data = []; let get = false;
  for (let i = 1; i < a.length; i++) {
    let x = a[i], v = () => a[++i];
    const eq = /^(--[\w-]+)=(.*)$/.exec(x); if (eq) { x = eq[1]; const val = eq[2]; v = () => val; }
    if (x === '-X' || x === '--request') r.method = v().toUpperCase();
    else if (/^-X./.test(x)) r.method = x.slice(2).toUpperCase();
    else if (x === '-H' || x === '--header') { const h = v(), k = h.indexOf(':'); if (k > 0) r.headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]); }
    else if (['-d', '--data', '--data-raw', '--data-binary', '--data-ascii'].includes(x)) data.push(v());
    else if (x === '--data-urlencode') { const d = v(), k = d.indexOf('='); data.push(k >= 0 ? d.slice(0, k + 1) + encodeURIComponent(d.slice(k + 1)) : encodeURIComponent(d)); }
    else if (x === '--json') { data.push(v()); if (!r.headers.some(h => /^content-type$/i.test(h[0]))) r.headers.push(['Content-Type', 'application/json']); if (!r.headers.some(h => /^accept$/i.test(h[0]))) r.headers.push(['Accept', 'application/json']); }
    else if (x === '-F' || x === '--form' || x === '--form-string') { const f = v(), k = f.indexOf('='); r.form.push([f.slice(0, k), f.slice(k + 1)]); }
    else if (x === '-u' || x === '--user') r.auth = v();
    else if (x === '-b' || x === '--cookie') r.headers.push(['Cookie', v()]);
    else if (x === '-A' || x === '--user-agent') r.headers.push(['User-Agent', v()]);
    else if (x === '-e' || x === '--referer') r.headers.push(['Referer', v()]);
    else if (x === '-k' || x === '--insecure') r.insecure = true;
    else if (x === '-L' || x === '--location') r.follow = true;
    else if (x === '-G' || x === '--get') get = true;
    else if (x === '-I' || x === '--head') r.method = 'HEAD';
    else if (x === '--url') r.url = v();
    else if (['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '--retry', '-x', '--proxy', '--cacert', '--cert', '--key', '-T', '--upload-file', '-c', '--cookie-jar', '-r', '--range'].includes(x)) v();
    else if (/^-/.test(x)) { /* flags without values: -s -v --compressed -i … */ }
    else if (!r.url) r.url = x;
  }
  if (data.length) { if (get) r.url += (r.url.includes('?') ? '&' : '?') + data.join('&'); else r.body = data.join('&'); }
  if (!r.method) r.method = r.body || r.form.length ? 'POST' : 'GET';
  if (r.url && !/^[a-z]+:\/\//i.test(r.url)) r.url = 'http://' + r.url;
  return r;
}
const hasH = (r, n) => r.headers.find(h => h[0].toLowerCase() === n.toLowerCase());
const isJSON = r => { const ct = hasH(r, 'content-type'); if (ct && /json/i.test(ct[1])) return true; if (!ct && r.body) { try { JSON.parse(r.body); return true; } catch (e) {} } return false; };
const jsonBody = r => { try { return JSON.parse(r.body); } catch (e) { return null; } };
const pyRepr = v => v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : Array.isArray(v) ? '[' + v.map(pyRepr).join(', ') + ']' : typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + pyRepr(x)).join(', ') + '}' : JSON.stringify(v);
const allHeaders = r => { const h = r.headers.slice(); if (r.auth) h.push(['Authorization', 'Basic ' + bytesToB64(utf8enc.encode(r.auth))]); return h; };
const sq = s => "'" + s.replace(/'/g, "'\\''") + "'";
const ps = s => "'" + s.replace(/'/g, "''") + "'";
const cmdq = s => '"' + s.replace(/"/g, '\\"').replace(/%/g, '%%') + '"';

const GEN = {
  'curl-bash': { name: 'curl (bash)', gen: r => ['curl' + (r.method !== 'GET' && !(r.method === 'POST' && (r.body || r.form.length)) ? ' -X ' + r.method : '') + ' ' + sq(r.url), ...r.headers.map(([k, v]) => `-H ${sq(k + ': ' + v)}`), ...(r.auth ? [`-u ${sq(r.auth)}`] : []), ...(r.body ? [`--data-raw ${sq(r.body)}`] : []), ...r.form.map(([k, v]) => `-F ${sq(k + '=' + v)}`), ...(r.insecure ? ['-k'] : []), ...(r.follow ? ['-L'] : [])].join(' \\\n  ') },
  'curl-cmd': { name: 'curl (cmd)', gen: r => ['curl' + (r.method !== 'GET' ? ' -X ' + r.method : '') + ' ' + cmdq(r.url), ...r.headers.map(([k, v]) => `-H ${cmdq(k + ': ' + v)}`), ...(r.auth ? [`-u ${cmdq(r.auth)}`] : []), ...(r.body ? [`--data-raw ${cmdq(r.body)}`] : []), ...r.form.map(([k, v]) => `-F ${cmdq(k + '=' + v)}`), ...(r.insecure ? ['-k'] : [])].join(' ^\n  ') },
  'curl-ps': { name: 'curl.exe (PowerShell)', gen: r => ['curl.exe' + (r.method !== 'GET' ? ' -X ' + r.method : '') + ' ' + ps(r.url), ...r.headers.map(([k, v]) => `-H ${ps(k + ': ' + v)}`), ...(r.auth ? [`-u ${ps(r.auth)}`] : []), ...(r.body ? [`--data-raw ${ps(r.body.replace(/"/g, '\\"'))}`] : []), ...r.form.map(([k, v]) => `-F ${ps(k + '=' + v)}`), ...(r.insecure ? ['-k'] : [])].join(' `\n  ') },
  fetch: { name: 'fetch', gen: r => {
    const h = allHeaders(r), jb = isJSON(r) && jsonBody(r);
    const body = r.form.length ? 'form' : r.body ? (jb ? `JSON.stringify(${JSON.stringify(jb, null, 2).replace(/\n/g, '\n  ')})` : JSON.stringify(r.body)) : null;
    return (r.form.length ? `const form = new FormData();\n${r.form.map(([k, v]) => `form.append(${JSON.stringify(k)}, ${v.startsWith('@') ? `fileInput.files[0] /* ${v.slice(1)} */` : JSON.stringify(v)});`).join('\n')}\n\n` : '') +
      `const res = await fetch(${JSON.stringify(r.url)}, {\n  method: ${JSON.stringify(r.method)},${h.length ? `\n  headers: {\n${h.filter(([k]) => !(r.form.length && /^content-type$/i.test(k))).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n  },` : ''}${body ? `\n  body: ${body},` : ''}${r.follow ? '' : ''}\n});\nif (!res.ok) throw new Error(\`HTTP \${res.status}: \${await res.text()}\`);\nconst data = await res.${/json/i.test((hasH(r, 'accept') || [, ''])[1]) || isJSON(r) ? 'json' : 'text'}();`;
  } },
  axios: { name: 'axios', gen: r => { const h = allHeaders(r).filter(([k]) => !/^authorization$/i.test(k) || !r.auth), jb = isJSON(r) && jsonBody(r); return `const { data } = await axios({\n  method: ${JSON.stringify(r.method.toLowerCase())},\n  url: ${JSON.stringify(r.url)},${h.length ? `\n  headers: {\n${h.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n  },` : ''}${r.auth ? `\n  auth: { username: ${JSON.stringify(r.auth.split(':')[0])}, password: ${JSON.stringify(r.auth.split(':').slice(1).join(':'))} },` : ''}${r.body ? `\n  data: ${jb ? JSON.stringify(jb, null, 2).replace(/\n/g, '\n  ') : JSON.stringify(r.body)},` : ''}\n});`; } },
  python: { name: 'Python requests', gen: r => { const h = r.headers, jb = isJSON(r) && jsonBody(r); return `import requests\n\nresponse = requests.${['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(r.method) ? r.method.toLowerCase() + '(' : `request(${JSON.stringify(r.method)}, `}\n    ${JSON.stringify(r.url)},${h.filter(([k]) => !(jb && /^content-type$/i.test(k))).length ? `\n    headers={\n${h.filter(([k]) => !(jb && /^content-type$/i.test(k))).map(([k, v]) => `        ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n    },` : ''}${r.auth ? `\n    auth=(${JSON.stringify(r.auth.split(':')[0])}, ${JSON.stringify(r.auth.split(':').slice(1).join(':'))}),` : ''}${r.body ? (jb ? `\n    json=${pyRepr(jb)},` : `\n    data=${JSON.stringify(r.body)},`) : ''}${r.form.length ? `\n    files={${r.form.map(([k, v]) => `${JSON.stringify(k)}: ${v.startsWith('@') ? `open(${JSON.stringify(v.slice(1))}, "rb")` : `(None, ${JSON.stringify(v)})`}`).join(', ')}},` : ''}${r.insecure ? '\n    verify=False,' : ''}\n    timeout=30,\n)\nresponse.raise_for_status()\nprint(response.${isJSON(r) ? 'json()' : 'text'})`; } },
  go: { name: 'Go', gen: r => { const h = allHeaders(r); return `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"${r.body ? '\n\t"strings"' : ''}\n)\n\nfunc main() {\n\t${r.body ? `body := strings.NewReader(${'`' + r.body.replace(/`/g, '` + "`" + `') + '`'})\n\t` : ''}req, err := http.NewRequest(${JSON.stringify(r.method)}, ${JSON.stringify(r.url)}, ${r.body ? 'body' : 'nil'})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n${h.map(([k, v]) => `\treq.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}\n\n\tresp, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer resp.Body.Close()\n\tout, _ := io.ReadAll(resp.Body)\n\tfmt.Println(resp.Status, string(out))\n}`; } },
  csharp: { name: 'C# HttpClient', gen: r => { const h = allHeaders(r), ct = hasH(r, 'content-type'); return `using var client = new HttpClient();\nusing var request = new HttpRequestMessage(new HttpMethod(${JSON.stringify(r.method)}), ${JSON.stringify(r.url)});\n${h.filter(([k]) => !/^content-type$/i.test(k)).map(([k, v]) => `request.Headers.TryAddWithoutValidation(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n')}${r.body ? `\nrequest.Content = new StringContent(${'@"' + r.body.replace(/"/g, '""') + '"'}, Encoding.UTF8, ${JSON.stringify(ct ? ct[1].split(';')[0] : isJSON(r) ? 'application/json' : 'application/x-www-form-urlencoded')});` : ''}\n\nusing var response = await client.SendAsync(request);\nresponse.EnsureSuccessStatusCode();\nvar body = await response.Content.ReadAsStringAsync();`; } },
  java: { name: 'Java HttpClient', gen: r => { const h = allHeaders(r); return `HttpClient client = HttpClient.newHttpClient();\nHttpRequest request = HttpRequest.newBuilder()\n    .uri(URI.create(${JSON.stringify(r.url)}))\n${h.map(([k, v]) => `    .header(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}${h.length ? '\n' : ''}    .method(${JSON.stringify(r.method)}, ${r.body ? `HttpRequest.BodyPublishers.ofString(${JSON.stringify(r.body)})` : 'HttpRequest.BodyPublishers.noBody()'})\n    .build();\nHttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());\nSystem.out.println(response.statusCode() + " " + response.body());`; } },
  powershell: { name: 'PowerShell', gen: r => { const h = allHeaders(r).filter(([k]) => !/^(content-type|user-agent)$/i.test(k)), ct = hasH(r, 'content-type'), ua = hasH(r, 'user-agent'); return `${h.length ? `$headers = @{\n${h.map(([k, v]) => `    ${ps(k)} = ${ps(v)}`).join('\n')}\n}\n` : ''}${r.body ? `$body = @'\n${r.body}\n'@\n` : ''}$response = Invoke-RestMethod -Uri ${ps(r.url)} -Method ${r.method[0] + r.method.slice(1).toLowerCase()}${h.length ? ' -Headers $headers' : ''}${r.body ? ' -Body $body' : ''}${ct ? ' -ContentType ' + ps(ct[1]) : r.body && isJSON(r) ? " -ContentType 'application/json'" : ''}${ua ? ' -UserAgent ' + ps(ua[1]) : ''}${r.insecure ? ' -SkipCertificateCheck' : ''}\n$response | ConvertTo-Json -Depth 10`; } },
  httpie: { name: 'HTTPie', gen: r => { const jb = isJSON(r) && jsonBody(r); return `http ${r.method} ${sq(r.url)}${r.headers.map(([k, v]) => ` \\\n  ${sq(k + ':' + v)}`).join('')}${r.auth ? ` \\\n  -a ${sq(r.auth)}` : ''}${jb && typeof jb === 'object' && !Array.isArray(jb) ? Object.entries(jb).map(([k, v]) => ` \\\n  ${typeof v === 'string' ? sq(k + '=' + v) : sq(k + ':=' + JSON.stringify(v))}`).join('') : r.body ? ` \\\n  --raw ${sq(r.body)}` : ''}${r.insecure ? ' \\\n  --verify=no' : ''}`; } },
};

DevHub.register({
  id: 'curl', order: 50, name: 'HTTP request builder', group: 'Web & network', icon: 'send',
  desc: 'curl ⇄ fetch, axios, Python, Go, C#, Java, PowerShell and HTTPie',
  keywords: 'curl convert fetch axios python requests go http client csharp java powershell invoke-restmethod httpie request builder copy as curl headers postman',
  render(el, ctx) {
    let lang = store.get('curl-lang', 'fetch');
    req = req || { method: 'GET', url: 'https://api.example.com/v1/users?limit=10', headers: [['Accept', 'application/json'], ['Authorization', 'Bearer <token>']], body: '', form: [], auth: '', insecure: false, follow: false };
    el.innerHTML = `<div class="panel" style="padding:14px 16px"><div class="field-row"><label>Paste a curl command</label><span class="faint" style="font-size:12px">Browser DevTools → Network → right-click a request → Copy → Copy as cURL</span></div>
        <textarea class="input mono" id="cu-in" rows="3" style="width:100%" spellcheck="false" placeholder="curl 'https://…' -H 'Authorization: Bearer …' --data-raw '{…}'"></textarea><div id="cu-err"></div></div>
      <div class="split" style="grid-template-columns:minmax(0,1fr) minmax(0,1.15fr)">
        <div class="panel"><div class="panel-head"><h3>Request</h3></div>
          <div class="row" style="gap:8px;margin-bottom:12px"><select class="input" id="cu-m" style="width:110px">${['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(m => `<option>${m}</option>`).join('')}</select><input class="input mono" id="cu-url" style="flex:1" spellcheck="false"></div>
          <div id="cu-q"></div>
          <div class="field-row"><label>Headers</label><button class="btn sm ghost" id="cu-addh">${icon('plus', 13)} Add</button></div><div id="cu-h"></div>
          <div class="field-row" style="margin-top:12px"><label>Body</label><button class="btn sm ghost" id="cu-fmt">Format JSON</button></div><textarea class="input mono" id="cu-body" rows="6" style="width:100%" spellcheck="false" placeholder="Request body (JSON, form-encoded, text…)"></textarea>
          <div class="row" style="margin-top:10px;gap:16px;font-size:13px"><label class="check"><input type="checkbox" id="cu-k"> Skip TLS verification</label><label class="check"><input type="checkbox" id="cu-L"> Follow redirects</label><input class="input sm mono" id="cu-auth" placeholder="user:password (basic auth)" style="flex:1;min-width:160px"></div></div>
        <div class="panel"><div class="panel-head"><select class="input sm" id="cu-lang">${Object.entries(GEN).map(([k, g]) => `<option value="${k}">${g.name}</option>`).join('')}</select><div class="spacer"></div><button class="btn sm" data-copy="#cu-out">${icon('copy', 13)} Copy</button></div><pre class="code-out" id="cu-out" style="min-height:420px"></pre>
          <div class="faint" style="font-size:12px;margin-top:8px">DevHub never sends the request: it only writes the code. Run it from your terminal or app.</div></div></div>`;
    const R = () => req;
    function drawHeaders() {
      $('#cu-h', el).innerHTML = req.headers.map(([k, v], i) => `<div class="cu-hrow"><input class="input sm mono" data-hk="${i}" value="${esc(k)}" placeholder="Header"><input class="input sm mono" data-hv="${i}" value="${esc(v)}" placeholder="Value"><button class="btn sm ghost icon" data-hx="${i}" title="Remove">${icon('x', 13)}</button></div>`).join('') || '<div class="faint" style="font-size:13px">No headers.</div>';
    }
    function drawQuery() {
      let u; try { u = new URL(req.url); } catch (e) { $('#cu-q', el).innerHTML = req.url ? '<div class="msg warn" style="margin:0 0 10px">Not a full URL yet.</div>' : ''; return; }
      const ps = [...u.searchParams];
      $('#cu-q', el).innerHTML = ps.length ? `<div class="lbl">Query parameters</div><table class="tbl" style="margin-bottom:12px">${ps.map(([k, v]) => `<tr><td class="mono" style="width:35%">${esc(k)}</td><td class="mono">${esc(v)}</td></tr>`).join('')}</table>` : '';
    }
    function sync() {
      $('#cu-m', el).value = req.method; $('#cu-url', el).value = req.url; $('#cu-body', el).value = req.body; $('#cu-k', el).checked = req.insecure; $('#cu-L', el).checked = req.follow; $('#cu-auth', el).value = req.auth;
      drawHeaders(); out();
    }
    function out() {
      drawQuery();
      $('#cu-lang', el).value = lang;
      try { $('#cu-out', el).textContent = GEN[lang].gen(R()); } catch (e) { $('#cu-out', el).textContent = 'Could not generate: ' + e.message; }
    }
    $('#cu-in', el).oninput = DevHub.debounce(() => {
      const s = $('#cu-in', el).value.trim(); $('#cu-err', el).innerHTML = '';
      if (!s) return;
      try { req = parseCurl(s); sync(); } catch (e) { $('#cu-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
    }, 150);
    $('#cu-m', el).onchange = e => { req.method = e.target.value; out(); };
    $('#cu-url', el).oninput = e => { req.url = e.target.value.trim(); out(); };
    $('#cu-body', el).oninput = e => { req.body = e.target.value; out(); };
    $('#cu-auth', el).oninput = e => { req.auth = e.target.value; out(); };
    $('#cu-k', el).onchange = e => { req.insecure = e.target.checked; out(); };
    $('#cu-L', el).onchange = e => { req.follow = e.target.checked; out(); };
    $('#cu-lang', el).onchange = e => { lang = e.target.value; store.set('curl-lang', lang); out(); };
    $('#cu-addh', el).onclick = () => { req.headers.push(['', '']); drawHeaders(); const ins = $$('[data-hk]', el); ins[ins.length - 1].focus(); };
    $('#cu-fmt', el).onclick = () => { try { req.body = JSON.stringify(JSON.parse(req.body), null, 2); sync(); } catch (e) { DevHub.toast('Body is not valid JSON', 'error'); } };
    $('#cu-h', el).addEventListener('input', e => { const k = e.target.dataset.hk, v = e.target.dataset.hv; if (k != null) req.headers[+k][0] = e.target.value; if (v != null) req.headers[+v][1] = e.target.value; out(); });
    $('#cu-h', el).addEventListener('click', e => { const x = e.target.closest('[data-hx]'); if (x) { req.headers.splice(+x.dataset.hx, 1); drawHeaders(); out(); } });
    if (ctx.input != null) { $('#cu-in', el).value = ctx.input; $('#cu-in', el).oninput(); }
    sync();
    if (ctx.input != null) { try { req = parseCurl(ctx.input); sync(); } catch (e) { $('#cu-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`; } }
  }
});
