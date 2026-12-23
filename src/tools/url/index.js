/* =============================================================================
   URL: break a URL into parts, edit its query parameters in a table, and see
   decoded values (including nested URLs and Base64/JWT-looking parameters).
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon } = DevHub;
// decodeURIComponent throws on a malformed escape such as `100%`; show it as written instead.
const dec = s => {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
};
let last =
  'https://user@api.example.com:8443/v2/orders/123/items?status=open&sort=-created&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback%3Fx%3D1&utm_source=newsletter#section-2';
// Parse what people paste: a full URL, or a bare host ("example.com/x", "localhost:3000/api").
// "localhost:3000" would otherwise parse as scheme "localhost:"; text with spaces is not a URL.
function parseURL(s) {
  const hostPort = /^[\w.-]+:\d+([/?#]|$)/.test(s);
  if (!hostPort) {
    try {
      return new URL(s);
    } catch (e) {
      /* no scheme: try as a host below */
    }
  }
  if (/\s/.test(s)) throw new Error('Not a valid URL');
  return new URL((hostPort && !/^[^/?#]*:443([/?#]|$)/.test(s) ? 'http://' : 'https://') + s);
}
// Remove some parameters from a query string, keeping every other one exactly as written.
const dropParams = (search, drop) => {
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter(p => p && !drop(dec(p.split('=')[0].replace(/\+/g, ' '))));
  return kept.length ? '?' + kept.join('&') : '';
};
const TRACKING =
  /^(utm_\w+|gclid|fbclid|msclkid|mc_eid|mc_cid|_hsenc|_hsmi|igshid|ref_src|yclid|dclid|twclid|li_fat_id|wbraid|gbraid)$/i;

DevHub.register({
  id: 'url',
  order: 51,
  name: 'URL inspector',
  group: 'Web & network',
  icon: 'link',
  kit: 'web',
  desc: 'Split a URL into parts, edit query parameters, decode nested values',
  keywords: 'url uri parse query string parameters params decode encode host path port hash fragment utm tracking',
  detect: {
    priority: 44,
    test: ({ raw, one }) =>
      one && /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(raw) && { what: 'a URL', label: 'Break down this URL' },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input.trim();
    el.innerHTML = `<div class="narrow" style="max-width:1000px"><div class="panel"><div class="field-row"><label>URL</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="ur-clean" title="Remove utm_*, gclid, fbclid and similar">Strip tracking</button><button class="btn sm" data-copy="#ur-in">${icon('copy', 13)} Copy</button></div></div>
        <textarea class="input mono" id="ur-in" rows="3" style="width:100%" spellcheck="false"></textarea><div id="ur-err"></div></div>
      <div id="ur-out"></div></div>`;
    const inp = $('#ur-in', el),
      out = $('#ur-out', el);
    function render() {
      last = inp.value.trim();
      $('#ur-err', el).innerHTML = '';
      if (!last) {
        out.innerHTML = '';
        return;
      }
      let u;
      try {
        u = parseURL(last);
      } catch (e) {
        $('#ur-err', el).innerHTML = '<div class="msg err">Not a valid URL</div>';
        out.innerHTML = '';
        return;
      }
      const partsOf = () =>
        [
          ['Protocol', u.protocol.replace(':', '')],
          ['Username', dec(u.username)],
          ['Password', u.password ? '••••••' : ''],
          ['Host', u.hostname],
          [
            'Port',
            u.port || (u.protocol === 'https:' ? '443 (default)' : u.protocol === 'http:' ? '80 (default)' : ''),
          ],
          ['Origin', u.origin],
          ['Path', dec(u.pathname)],
          ['Fragment', dec(u.hash.slice(1))],
        ].filter(p => p[1]);
      const partsHTML = () =>
        partsOf()
          .map(
            ([k, v]) =>
              `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" aria-label="Copy value">${icon('copy', 13)}</button>`,
          )
          .join('');
      const jsonHTML = () => DevHub.hlJSON(Object.fromEntries([...u.searchParams]));
      const segs = u.pathname.split('/').filter(Boolean).map(dec);
      const params = [...u.searchParams];
      const note = v =>
        /^https?:\/\//.test(v)
          ? 'nested URL'
          : /^eyJ[\w-]+\.eyJ/.test(v)
            ? 'JWT'
            : /^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(v) && v.length % 4 !== 1 && /[A-Z]/.test(v) && /[a-z]/.test(v)
              ? 'maybe Base64'
              : /^\d{10}(\d{3})?$/.test(v)
                ? 'timestamp?'
                : '';
      const noteHTML = (k, v) => {
        const n = note(v),
          tracking = TRACKING.test(k);
        if (!n && !tracking) return '';
        const to = n === 'nested URL' ? 'url' : n === 'JWT' ? 'jwt' : n === 'timestamp?' ? 'time' : 'encode';
        return `<div class="row" style="gap:6px;margin-top:4px">${tracking ? '<span class="chip">tracking</span>' : ''}${n ? `<span class="chip link" data-send="${to}" data-val="${esc(v)}">${n} ${icon('arrow', 12)}</span>` : ''}</div>`;
      };
      out.innerHTML = `<div class="panel"><div class="kv" id="ur-parts" style="grid-template-columns:110px 1fr auto">${partsHTML()}</div>
          ${segs.length ? `<div class="lbl" style="margin-top:14px">Path segments</div><div class="row" style="gap:6px">${segs.map((s, i) => `<span class="chip mono" style="height:auto;white-space:normal;word-break:break-all"><span class="faint">${i}</span> ${esc(s)}</span>`).join('')}</div>` : ''}
          ${u.protocol === 'http:' && !/^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname) ? '<div class="msg warn">Plain http: data is sent unencrypted.</div>' : ''}${u.password ? '<div class="msg warn">This URL contains a password. Don\'t paste it into chats or tickets.</div>' : ''}</div>
        <div class="panel"><div class="panel-head"><h3>Query parameters</h3><span class="faint" style="font-size:12.5px">${params.length}</span><div class="spacer"></div><button class="btn sm ghost" id="ur-add">${icon('plus', 13)} Add</button></div>
          ${params.length ? `<table class="tbl"><tr><th style="width:28%">Key</th><th>Value (decoded)</th><th></th></tr>${params.map(([k, v], i) => `<tr${TRACKING.test(k) ? ' style="opacity:.6"' : ''}><td><input class="input sm mono" data-k="${i}" value="${esc(k)}"></td><td><input class="input sm mono" data-v="${i}" value="${esc(v)}"><div data-n="${i}">${noteHTML(k, v)}</div></td><td style="width:36px"><button class="btn sm ghost icon" data-x="${i}" title="Remove" aria-label="Remove">${icon('x', 13)}</button></td></tr>`).join('')}</table>` : '<span class="faint" style="font-size:13px">None.</span>'}
          ${params.length ? `<div class="lbl" style="margin-top:14px">As JSON</div><pre class="code-out" id="ur-json" style="min-height:0">${jsonHTML()}</pre>` : ''}</div>`;
      const set = fn => {
        fn(u.searchParams);
        inp.value = u.toString();
        render();
      };
      // An edit updates the URL and the summaries but keeps the table: a rebuild would remove the field you
      // click next, and what you type there would be lost.
      out.querySelectorAll('[data-k],[data-v]').forEach(
        input =>
          (input.onchange = () => {
            const ps = [...u.searchParams];
            const idx = +(input.dataset.k ?? input.dataset.v);
            ps[idx][input.dataset.k != null ? 0 : 1] = input.value;
            u.search = new URLSearchParams(ps).toString();
            inp.value = u.toString();
            last = inp.value;
            $('#ur-parts', out).innerHTML = partsHTML();
            $('#ur-json', out).innerHTML = jsonHTML();
            $(`[data-n="${idx}"]`, out).innerHTML = noteHTML(...ps[idx]);
          }),
      );
      out.querySelectorAll('[data-x]').forEach(
        b =>
          (b.onclick = () =>
            set(sp => {
              const ps = [...sp];
              ps.splice(+b.dataset.x, 1);
              [...sp.keys()].forEach(k => sp.delete(k));
              ps.forEach(([k, v]) => sp.append(k, v));
            })),
      );
      out.onclick = e => {
        const chip = e.target.closest('[data-send]');
        if (chip) DevHub.send(chip.dataset.send, chip.dataset.val);
      };
      const add = $('#ur-add', out);
      if (add) add.onclick = () => set(sp => sp.append('key', 'value'));
      $('#ur-clean', el).onclick = () => {
        u.search = dropParams(u.search, k => TRACKING.test(k));
        inp.value = u.toString();
        render();
      };
    }
    inp.oninput = DevHub.debounce(render, 120);
    inp.onkeydown = e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      render();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
