/* =============================================================================
   JWT: decode, verify (HS/RS/PS/ES), create HS tokens
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { keepFields } from '../../lib/keep.js';
import { savedKeyField } from '../../core/secret-picker.js';
import { parseLossless, stringifyLossless } from '../json/lossless.js';
import './jwt.css';

const { $, esc, icon, utf8enc, bytesToB64, b64ToBytes, b64url, bytesToText, hlJSON, relTime } = DevHub;
// No prototype, so an alg like "constructor" or "toString" is not taken for a supported algorithm.
const HS = Object.assign(Object.create(null), { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' });
const ASYM = Object.assign(Object.create(null), {
  RS256: [{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, { name: 'RSASSA-PKCS1-v1_5' }],
  RS384: [{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' }, { name: 'RSASSA-PKCS1-v1_5' }],
  RS512: [{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' }, { name: 'RSASSA-PKCS1-v1_5' }],
  PS256: [
    { name: 'RSA-PSS', hash: 'SHA-256' },
    { name: 'RSA-PSS', saltLength: 32 },
  ],
  PS384: [
    { name: 'RSA-PSS', hash: 'SHA-384' },
    { name: 'RSA-PSS', saltLength: 48 },
  ],
  PS512: [
    { name: 'RSA-PSS', hash: 'SHA-512' },
    { name: 'RSA-PSS', saltLength: 64 },
  ],
  ES256: [
    { name: 'ECDSA', namedCurve: 'P-256' },
    { name: 'ECDSA', hash: 'SHA-256' },
  ],
  ES384: [
    { name: 'ECDSA', namedCurve: 'P-384' },
    { name: 'ECDSA', hash: 'SHA-384' },
  ],
  ES512: [
    { name: 'ECDSA', namedCurve: 'P-521' },
    { name: 'ECDSA', hash: 'SHA-512' },
  ],
});
const TIME_CLAIMS = { exp: 'Expires', iat: 'Issued at', nbf: 'Not before', auth_time: 'Authenticated' };
// JSON.parse rounds integers above 2^53, so claims are shown and signed from the text as written.
const exact = (text, indent) => stringifyLossless(parseLossless(text), indent);
const encPart = json => b64url(bytesToB64(utf8enc.encode(exact(json, 0))));
// set a top-level number claim without touching how the others are written
function withClaim(text, key, value) {
  const tree = parseLossless(text);
  if (tree.t !== 'o') throw new Error('Payload is not a JSON object');
  const node = { t: 'v', raw: String(value) },
    at = tree.e.findIndex(e => e[1] === key);
  if (at >= 0) tree.e[at] = [tree.e[at][0], key, node];
  else tree.e.push([JSON.stringify(key), key, node]);
  return stringifyLossless(tree, 2);
}
// The token's issuer as an https origin + path, for key discovery ('' when it isn't one).
const issuerUrl = p => {
  const iss = p && typeof p.iss === 'string' ? p.iss.trim() : '';
  try {
    const u = new URL(iss);
    return u.protocol === 'https:' ? u.href.replace(/\/+$/, '') : '';
  } catch (e) {
    return '';
  }
};
const secretBytes = (s, isB64) => (isB64 ? b64ToBytes(s.trim()) : utf8enc.encode(s));
async function hmac(hash, key, data) {
  if (!key.length) throw new Error('Enter a secret');
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
// WebCrypto only says "DataError" for a key it cannot read.
const badKey = () => {
  throw new Error('That key could not be read. Check that it is complete and matches the algorithm in the header.');
};

async function importPub(text, alg, kid) {
  const [imp] = ASYM[alg];
  text = text.trim();
  if (text.startsWith('{')) {
    let jwk = JSON.parse(text);
    if (Array.isArray(jwk.keys))
      jwk = jwk.keys.find(k => kid && k.kid === kid) || jwk.keys.find(k => !k.alg || k.alg === alg) || jwk.keys[0];
    if (!jwk) throw new Error('No key found in JWKS');
    jwk = Object.assign({}, jwk);
    delete jwk.key_ops;
    delete jwk.use;
    delete jwk.alg;
    return crypto.subtle.importKey('jwk', jwk, imp, false, ['verify']).catch(badKey);
  }
  if (/BEGIN RSA PUBLIC KEY/.test(text))
    throw new Error(
      'PKCS#1 "RSA PUBLIC KEY" is not supported. Convert it first: openssl rsa -RSAPublicKey_in -in key.pem -pubout',
    );
  if (/BEGIN CERTIFICATE/.test(text))
    throw new Error('That is a certificate. Extract the public key: openssl x509 -pubkey -noout -in cert.pem');
  if (/PRIVATE KEY/.test(text)) throw new Error('That is a PRIVATE key. Paste the public key only.');
  return crypto.subtle
    .importKey('spki', b64ToBytes(text.replace(/-----[^-]+-----/g, '')), imp, false, ['verify'])
    .catch(badKey);
}

DevHub.register({
  id: 'jwt',
  order: 40,
  name: 'JWT',
  group: 'Inspect',
  icon: 'badge',
  kit: 'inspect',
  // Only used by "Fetch keys from issuer": each issuer host is approved by the user on first use.
  permissions: { network: { userHosts: true } },
  desc: 'Decode, verify and create JSON Web Tokens',
  keywords: 'jwt token bearer jws oauth claims decode verify sign',
  detect: {
    priority: 10,
    test: ({ raw }) =>
      /^(Bearer\s+)?eyJ[\w-]*\.eyJ[\w-]*\.[\w-]*$/.test(raw) && { what: 'a JWT', label: 'Decode this token' },
  },
  render(el, ctx) {
    el.innerHTML = `<div style="max-width:1100px">
      <div class="panel"><div class="panel-head"><h3>Token</h3><div class="spacer"></div><span id="jw-status"></span></div>
        <textarea class="input mono" id="jw-in" rows="4" style="width:100%" aria-label="Encoded JWT" placeholder="Paste a JWT (with or without “Bearer ”)" spellcheck="false"></textarea>
        <div id="jw-err"></div>
        <div class="jwt-raw" id="jw-raw" style="margin-top:10px"></div></div>
      <div id="jw-parts" hidden>
        <div class="grid2">
          <div class="panel"><div class="panel-head"><h3>Header</h3><div class="spacer"></div><button type="button" class="btn sm ghost" data-copy="#jw-h" aria-label="Copy JWT header" title="Copy JWT header">${icon('copy', 14)}</button></div><pre class="code" id="jw-h"></pre></div>
          <div class="panel"><div class="panel-head"><h3>Payload</h3><div class="spacer"></div><button type="button" class="btn sm ghost" data-copy="#jw-p" aria-label="Copy JWT payload" title="Copy JWT payload">${icon('copy', 14)}</button></div><pre class="code" id="jw-p"></pre></div>
        </div>
        <div class="grid2">
          <div class="panel"><div class="panel-head"><h3>Claims</h3></div><table class="claims" id="jw-claims"></table></div>
          <div class="panel"><div class="panel-head"><h3>Verify signature</h3><div class="spacer"></div><span class="chip mono" id="jw-alg"></span></div>
            <div id="jw-vbox"></div><div id="jw-vres"></div></div>
        </div>
      </div>
      <details class="panel" id="jw-create"><summary style="cursor:pointer;font-weight:650">Create a test token (HS256 / HS384 / HS512)</summary>
        <div class="grid2" style="margin-top:14px">
          <div><label class="lbl" for="jc-h">Header</label><textarea class="input mono" id="jc-h" rows="4" style="width:100%" spellcheck="false">{\n  "alg": "HS256",\n  "typ": "JWT"\n}</textarea></div>
          <div><label class="lbl" for="jc-p">Payload</label><textarea class="input mono" id="jc-p" rows="8" style="width:100%" spellcheck="false"></textarea>
            <div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-exp="3600">exp +1h</button><button type="button" class="btn sm" data-exp="86400">exp +1d</button><button type="button" class="btn sm" data-exp="-60">expired</button><button type="button" class="btn sm" id="jc-iat">iat = now</button></div></div>
        </div>
        <div class="row sec-key-row" style="margin-top:12px"><input class="input mono" id="jc-s" placeholder="Secret" aria-label="Signing secret" spellcheck="false"><label class="check"><input type="checkbox" id="jc-b64"> Secret is Base64</label><button type="button" class="btn primary" id="jc-go">Sign</button></div>
        <div id="jc-err"></div>
        <div class="out-row" style="margin-top:12px"><div class="out" id="jc-out"></div><button type="button" class="btn icon" data-copy="#jc-out" title="Copy" aria-label="Copy signed token">${icon('copy')}</button><button type="button" class="btn" id="jc-use">Decode it</button></div>
      </details></div>`;
    const inp = $('#jw-in', el);
    let cur = null;
    let verifyKey = null;
    function decode() {
      $('#jw-err', el).innerHTML = '';
      $('#jw-raw', el).innerHTML = '';
      $('#jw-status', el).innerHTML = '';
      $('#jw-vres', el).innerHTML = '';
      $('#jw-claims', el).innerHTML = '';
      $('#jw-alg', el).textContent = '';
      $('#jw-vbox', el).innerHTML = ''; // nothing of the previous token may survive
      const raw = inp.value
        .trim()
        .replace(/^bearer\s+/i, '')
        .replace(/\s/g, '');
      if (!raw) {
        $('#jw-parts', el).hidden = true;
        cur = null;
        return;
      }
      const parts = raw.split('.');
      try {
        if (parts.length === 5)
          throw new Error(
            'This looks like an encrypted JWE (5 parts). Only signed JWTs can be decoded without the key.',
          );
        if (parts.length !== 3) throw new Error(`A JWT has 3 dot-separated parts; this has ${parts.length}.`);
        const header = JSON.parse(bytesToText(b64ToBytes(parts[0])));
        if (!header || typeof header !== 'object' || Array.isArray(header))
          throw new Error('Header is not a JSON object.');
        let payload;
        const pt = bytesToText(b64ToBytes(parts[1]));
        let shown = pt;
        try {
          payload = JSON.parse(pt);
          shown = exact(pt, 2);
        } catch (e) {
          payload = pt;
        }
        cur = { parts, header, payload, shown };
      } catch (e) {
        $('#jw-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        $('#jw-parts', el).hidden = true;
        cur = null;
        return;
      }
      $('#jw-raw', el).innerHTML =
        `<span class="jwt-h">${esc(parts[0])}</span>.<span class="jwt-p">${esc(parts[1])}</span>.<span class="jwt-s">${esc(parts[2])}</span>`;
      $('#jw-h', el).innerHTML = hlJSON(cur.header);
      $('#jw-p', el).innerHTML = typeof cur.payload === 'string' ? esc(cur.payload) : hlJSON(cur.shown);
      $('#jw-parts', el).hidden = false;
      // claims
      const p = typeof cur.payload === 'object' && cur.payload ? cur.payload : {};
      const now = Date.now() / 1000;
      let rows = '';
      // A Date only reaches ±8.64e15 ms, so "never expires" sentinels like 9999999999999 are not valid dates.
      const okTime = v => typeof v === 'number' && !isNaN(new Date(v * 1000));
      Object.keys(TIME_CLAIMS).forEach(k => {
        if (typeof p[k] !== 'number') return;
        rows += okTime(p[k])
          ? `<tr><td>${k}</td><td>${TIME_CLAIMS[k]}: <b>${esc(new Date(p[k] * 1000).toLocaleString())}</b><br><span class="muted">${esc(relTime(p[k] * 1000))} · ${esc(new Date(p[k] * 1000).toISOString())}</span></td></tr>`
          : `<tr><td>${k}</td><td>${TIME_CLAIMS[k]}: <b>invalid date</b><br><span class="muted">${esc(String(p[k]))} is out of the range of dates (seconds since 1970)</span></td></tr>`;
      });
      ['iss', 'sub', 'aud', 'azp', 'scope', 'jti'].forEach(k => {
        if (p[k] != null)
          rows += `<tr><td>${k}</td><td class="mono" style="word-break:break-all">${esc(Array.isArray(p[k]) ? p[k].join(', ') : String(p[k]))}</td></tr>`;
      });
      $('#jw-claims', el).innerHTML = rows || `<tr><td colspan="2" class="muted">No registered claims</td></tr>`;
      let status;
      if (typeof p.exp === 'number' && !okTime(p.exp))
        status = `<span class="chip warn">exp is not a valid date</span>`;
      else if (typeof p.exp === 'number')
        status =
          p.exp < now
            ? `<span class="chip err">Expired ${esc(relTime(p.exp * 1000))}</span>`
            : `<span class="chip ok">Valid · expires ${esc(relTime(p.exp * 1000))}</span>`;
      else status = `<span class="chip warn">No expiry</span>`;
      if (okTime(p.nbf) && p.nbf > now)
        status = `<span class="chip warn">Not valid yet (${esc(relTime(p.nbf * 1000))})</span>`;
      $('#jw-status', el).innerHTML = status;
      // verify box
      const alg = cur.header.alg || '?';
      $('#jw-alg', el).textContent = alg;
      if (HS[alg])
        $('#jw-vbox', el).innerHTML =
          `<div class="row sec-key-row"><input class="input mono" id="jv-s" placeholder="Shared secret" aria-label="Shared secret" spellcheck="false"><label class="check"><input type="checkbox" id="jv-b64"> Base64</label><button type="button" class="btn" id="jv-go">Verify</button></div>`;
      else if (ASYM[alg])
        $('#jw-vbox', el).innerHTML =
          `<textarea class="input mono" id="jv-k" rows="5" style="width:100%" aria-label="Public key PEM, JWK, or JWKS" placeholder="Public key: PEM (-----BEGIN PUBLIC KEY-----), JWK or JWKS JSON" spellcheck="false"></textarea><div class="row" style="margin-top:8px"><button type="button" class="btn" id="jv-go">Verify</button>${issuerUrl(cur.payload) && ctx.net?.available() ? `<button type="button" class="btn" id="jv-fetch" title="Download the issuer's public keys (JWKS)">${icon('download', 14)} Fetch keys from issuer</button>` : ''}${cur.header.kid ? `<span class="faint mono" style="font-size:11px">kid: ${esc(cur.header.kid)}</span>` : ''}</div>`;
      else
        $('#jw-vbox', el).innerHTML =
          `<div class="muted">${alg === 'none' ? 'Unsigned token (alg: none). There is nothing to verify.' : 'Verification is not supported for ' + esc(alg) + '.'}</div>`;
      verifyKey = $('#jv-s', el) ? savedKeyField($('#jv-s', el)) : null;
      const go = $('#jv-go', el);
      if (go) go.addEventListener('click', verify);
      $('#jv-fetch', el)?.addEventListener('click', fetchKeys);
    }
    // Finds the issuer's JWKS (OpenID discovery, then /.well-known/jwks.json) and verifies with it.
    async function fetchKeys() {
      const res = $('#jw-vres', el);
      const btn = $('#jv-fetch', el);
      const iss = issuerUrl(cur.payload);
      res.innerHTML = `<div class="muted">Fetching keys from ${esc(iss)}…</div>`;
      btn.disabled = true;
      try {
        let jwksUri = '';
        try {
          const d = await ctx.net.request({ url: iss + '/.well-known/openid-configuration', responseType: 'json' });
          if (d.ok && d.body && typeof d.body.jwks_uri === 'string') jwksUri = d.body.jwks_uri;
        } catch (e) {
          if (e.code === 'denied' || e.code === 'blocked') throw e;
        }
        const r = await ctx.net.request({ url: jwksUri || iss + '/.well-known/jwks.json', responseType: 'json' });
        if (!r.ok || !r.body || !Array.isArray(r.body.keys))
          throw new Error(`No key set found at ${r.url} (HTTP ${r.status})`);
        $('#jv-k', el).value = JSON.stringify(r.body, null, 2);
        await verify();
      } catch (e) {
        const canGoOnline =
          e.code === 'blocked' && DevHub.connection?.isOffline?.() && DevHub.connection?.canToggleOnline?.();
        const canAskAgain = e.code === 'denied' && DevHub.net?.clearDenied;
        let actionHtml = '';
        if (canGoOnline)
          actionHtml =
            ' <button type="button" class="btn sm" id="jw-go-online" style="margin-left:8px">Go Online &amp; retry</button>';
        else if (canAskAgain)
          actionHtml =
            ' <button type="button" class="btn sm" id="jw-ask-again" style="margin-left:8px">Ask again</button>';
        res.innerHTML = `<div class="msg err">${esc(e.message || String(e))}${actionHtml}</div>`;
        $('#jw-go-online', el)?.addEventListener('click', () => DevHub.confirmGoOnline?.(() => fetchKeys()));
        $('#jw-ask-again', el)?.addEventListener('click', () => {
          DevHub.net.clearDenied('jwt');
          fetchKeys();
        });
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    }
    async function verify() {
      const res = $('#jw-vres', el);
      res.innerHTML = '';
      try {
        if (!crypto.subtle) throw new Error('WebCrypto is unavailable in this browser context.');
        const alg = cur.header.alg,
          data = utf8enc.encode(cur.parts[0] + '.' + cur.parts[1]),
          sig = b64ToBytes(cur.parts[2]);
        let ok;
        if (HS[alg]) {
          const mac = await hmac(HS[alg], secretBytes(await verifyKey.value(), $('#jv-b64', el).checked), data);
          ok = b64url(bytesToB64(mac)) === b64url(bytesToB64(sig));
        } else {
          const txt = $('#jv-k', el).value;
          if (!txt.trim()) throw new Error('Paste a public key');
          const key = await importPub(txt, alg, cur.header.kid);
          ok = await crypto.subtle.verify(ASYM[alg][1], key, sig, data);
        }
        res.innerHTML = ok
          ? `<div class="msg ok">${icon('check', 14)} Signature verified</div>`
          : `<div class="msg err">Invalid signature: either this is the wrong key, or the token was changed after signing.</div>`;
      } catch (e) {
        res.innerHTML = `<div class="msg err">${esc(e.message || String(e))}</div>`;
      }
    }
    // create
    const signKey = savedKeyField($('#jc-s', el));
    const now = () => Math.floor(Date.now() / 1000);
    $('#jc-p', el).value = JSON.stringify(
      { sub: 'user-123', name: 'Test User', iat: now(), exp: now() + 3600 },
      null,
      2,
    );
    const setClaim = (key, value) => {
      try {
        JSON.parse($('#jc-p', el).value);
        $('#jc-p', el).value = withClaim($('#jc-p', el).value, key, value);
      } catch (e) {
        $('#jc-err', el).innerHTML = `<div class="msg err">Payload is not valid JSON</div>`;
      }
    };
    $('#jw-create', el).addEventListener('click', e => {
      const b = e.target.closest('[data-exp]');
      if (b) setClaim('exp', now() + +b.dataset.exp);
    });
    $('#jc-iat', el).addEventListener('click', () => setClaim('iat', now()));
    $('#jc-go', el).addEventListener('click', async () => {
      $('#jc-err', el).innerHTML = '';
      $('#jc-out', el).textContent = ''; // a failed Sign must not leave the previous token
      try {
        let h;
        try {
          h = JSON.parse($('#jc-h', el).value);
        } catch (e) {
          throw new Error('Header is not valid JSON');
        }
        try {
          JSON.parse($('#jc-p', el).value);
        } catch (e) {
          throw new Error('Payload is not valid JSON');
        }
        if (!HS[h.alg]) throw new Error('Only HS256, HS384 and HS512 can be signed here (set "alg" in the header).');
        const input = encPart($('#jc-h', el).value) + '.' + encPart($('#jc-p', el).value);
        const mac = await hmac(
          HS[h.alg],
          secretBytes(await signKey.value(), $('#jc-b64', el).checked),
          utf8enc.encode(input),
        );
        $('#jc-out', el).textContent = input + '.' + b64url(bytesToB64(mac));
      } catch (e) {
        $('#jc-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
    });
    $('#jc-use', el).addEventListener('click', () => {
      const t = $('#jc-out', el).textContent;
      if (!t) return;
      inp.value = t;
      decode();
      el.scrollTo ? el.scrollTo({ top: 0 }) : 0;
      $('#view').scrollTop = 0;
    });
    inp.addEventListener('input', decode);
    // secrets and keys are not kept
    const keep = keepFields(el, 'jwt', ['#jw-in', '#jc-h', '#jc-p']);
    if (ctx.input != null) inp.value = ctx.input.trim();
    if (inp.value) decode();
    // a result belongs to the key it was checked with
    $('#jw-parts', el).addEventListener('input', () => ($('#jw-vres', el).innerHTML = ''));
    $('#jw-parts', el).addEventListener('change', () => ($('#jw-vres', el).innerHTML = ''));
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.target.id === 'jv-s') $('#jv-go', el)?.click();
      else if (e.target.id === 'jc-s') $('#jc-go', el).click();
      else return;
      e.preventDefault();
    });
    inp.focus();
    return keep;
  },
});
