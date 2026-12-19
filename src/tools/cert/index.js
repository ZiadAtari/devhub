/* =============================================================================
   CERTIFICATE DECODER: paste PEM certificates (one or a whole chain). Shows
   subject, issuer, validity and days left, SANs, key type and size, usages,
   fingerprints, and whether the chain is in the right order. Parsed locally.
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon, toHex, b64ToBytes } = DevHub;
let last = '';

const OID = {
  '2.5.4.3': 'CN',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.5': 'serialNumber',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.10045.2.1': 'EC',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '1.2.840.113549.1.1.5': 'SHA1 with RSA',
  '1.2.840.113549.1.1.11': 'SHA256 with RSA',
  '1.2.840.113549.1.1.12': 'SHA384 with RSA',
  '1.2.840.113549.1.1.13': 'SHA512 with RSA',
  '1.2.840.113549.1.1.10': 'RSA-PSS',
  '1.2.840.113549.1.1.4': 'MD5 with RSA',
  '1.2.840.10045.4.1': 'ECDSA with SHA1',
  '1.2.840.10040.4.3': 'DSA with SHA1',
  '2.16.840.1.101.3.4.3.2': 'DSA with SHA256',
  '1.2.840.10045.4.3.2': 'ECDSA with SHA256',
  '1.2.840.10045.4.3.3': 'ECDSA with SHA384',
  '1.2.840.10045.4.3.4': 'ECDSA with SHA512',
  '1.2.840.10045.3.1.7': 'P-256',
  '1.3.132.0.34': 'P-384',
  '1.3.132.0.35': 'P-521',
  '2.5.29.17': 'subjectAltName',
  '2.5.29.19': 'basicConstraints',
  '2.5.29.15': 'keyUsage',
  '2.5.29.37': 'extKeyUsage',
  '2.5.29.14': 'subjectKeyIdentifier',
  '2.5.29.35': 'authorityKeyIdentifier',
  '2.5.29.31': 'cRLDistributionPoints',
  '1.3.6.1.5.5.7.1.1': 'authorityInfoAccess',
  '2.5.29.32': 'certificatePolicies',
  '1.3.6.1.4.1.11129.2.4.2': 'SCT list',
  '1.3.6.1.5.5.7.3.1': 'TLS server',
  '1.3.6.1.5.5.7.3.2': 'TLS client',
  '1.3.6.1.5.5.7.3.3': 'Code signing',
  '1.3.6.1.5.5.7.3.4': 'Email',
  '1.3.6.1.5.5.7.3.8': 'Time stamping',
  '1.3.6.1.5.5.7.3.9': 'OCSP signing',
  '1.3.6.1.5.5.7.48.1': 'OCSP',
  '1.3.6.1.5.5.7.48.2': 'CA issuers',
};
// Minimal DER reader
function read(b, p = 0) {
  const tag = b[p];
  let len = b[p + 1],
    off = p + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[off + i];
    off += n;
  }
  return { tag, start: p, off, len, end: off + len, cons: !!(tag & 0x20) };
}
function kids(b, n) {
  const out = [];
  let p = n.off;
  while (p < n.end) {
    const c = read(b, p);
    out.push(c);
    p = c.end;
  }
  return out;
}
const bytes = (b, n) => b.subarray(n.off, n.end);
function oid(b, n) {
  const d = bytes(b, n),
    out = [Math.floor(d[0] / 40), d[0] % 40];
  let v = 0;
  for (let i = 1; i < d.length; i++) {
    v = v * 128 + (d[i] & 0x7f);
    if (!(d[i] & 0x80)) {
      out.push(v);
      v = 0;
    }
  }
  return out.join('.');
}
const str = (b, n) =>
  n.tag === 0x1e
    ? String.fromCharCode(
        ...Array.from({ length: n.len / 2 }, (_, i) => (b[n.off + 2 * i] << 8) | b[n.off + 2 * i + 1]),
      )
    : new TextDecoder().decode(bytes(b, n));
function time(b, n) {
  const s = str(b, n);
  const m =
    n.tag === 0x17
      ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/.exec(s)
      : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/.exec(s);
  if (!m) return null;
  let y = +m[1];
  if (n.tag === 0x17) y += y < 50 ? 2000 : 1900;
  return Date.UTC(y, +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}
function name(b, n) {
  return kids(b, n).flatMap(set =>
    kids(b, set).map((seq, j) => {
      const atv = kids(b, seq);
      return [OID[oid(b, atv[0])] || oid(b, atv[0]), str(b, atv[1]), j > 0];
    }),
  );
}
function parseCert(der) {
  const b = der,
    cert = read(b),
    [tbs, sigAlg] = kids(b, cert),
    t = kids(b, tbs);
  let i = 0;
  let version = 1;
  if (t[0].tag === 0xa0) {
    version = bytes(b, kids(b, t[0])[0])[0] + 1;
    i++;
  }
  const serial = toHex(bytes(b, t[i++])).replace(/^00(?=[89a-f])/, '');
  i++; // signature alg inside tbs
  const issuer = name(b, t[i++]);
  const [nb, na] = kids(b, t[i++]).map(x => time(b, x));
  const subject = name(b, t[i++]);
  const spki = t[i++],
    [alg, keyBits] = kids(b, spki),
    algK = kids(b, alg),
    keyAlg = OID[oid(b, algK[0])] || oid(b, algK[0]);
  let keyInfo = keyAlg;
  if (keyAlg === 'RSA') {
    const kb = b.subarray(keyBits.off + 1, keyBits.end);
    const seq = read(kb);
    const mod = kids(kb, seq)[0];
    let m = bytes(kb, mod);
    if (m[0] === 0) m = m.subarray(1);
    keyInfo = `RSA ${m.length * 8} bit`;
  } else if (keyAlg === 'EC' && algK[1]) keyInfo = `EC ${OID[oid(b, algK[1])] || oid(b, algK[1])}`;
  const ext = {};
  for (; i < t.length; i++)
    if (t[i].tag === 0xa3) {
      kids(b, kids(b, t[i])[0]).forEach(e => {
        const ek = kids(b, e),
          id = oid(b, ek[0]),
          crit = ek.length === 3 && b[ek[1].off] === 0xff,
          val = ek[ek.length - 1],
          inner = read(b, val.off);
        const nm = OID[id] || id;
        try {
          if (nm === 'subjectAltName')
            ext.san = kids(b, inner).map(g =>
              (g.tag & 0x1f) === 2
                ? 'DNS:' + str(b, g)
                : (g.tag & 0x1f) === 7
                  ? 'IP:' +
                    (g.len === 4
                      ? Array.from(bytes(b, g)).join('.')
                      : toHex(bytes(b, g)).replace(/(....)(?!$)/g, '$1:'))
                  : (g.tag & 0x1f) === 1
                    ? 'email:' + str(b, g)
                    : (g.tag & 0x1f) === 6
                      ? 'URI:' + str(b, g)
                      : 'other',
            );
          else if (nm === 'basicConstraints') {
            const k = kids(b, inner);
            ext.ca = k.length && k[0].tag === 1 && b[k[0].off] === 0xff;
            const pl = k.find(x => x.tag === 2);
            if (pl) ext.pathLen = b[pl.off];
          } else if (nm === 'keyUsage') {
            const d = bytes(b, inner),
              bits = (d[1] << 8) | (d[2] || 0);
            ext.ku = [
              'Digital signature',
              'Non-repudiation',
              'Key encipherment',
              'Data encipherment',
              'Key agreement',
              'Cert signing',
              'CRL signing',
              'Encipher only',
              'Decipher only',
            ].filter((_, j) => bits & (0x8000 >> j));
          } else if (nm === 'extKeyUsage') ext.eku = kids(b, inner).map(x => OID[oid(b, x)] || oid(b, x));
          else if (nm === 'authorityInfoAccess')
            ext.aia = kids(b, inner).map(ad => {
              const k = kids(b, ad);
              return (OID[oid(b, k[0])] || 'AIA') + ': ' + str(b, k[1]);
            });
          else if (nm === 'subjectKeyIdentifier') ext.ski = toHex(bytes(b, inner)).replace(/(..)(?!$)/g, '$1:');
          else if (nm === 'authorityKeyIdentifier') {
            const k = kids(b, inner).find(x => (x.tag & 0x1f) === 0);
            if (k) ext.aki = toHex(bytes(b, k)).replace(/(..)(?!$)/g, '$1:');
          }
        } catch (e) {}
        (ext.list = ext.list || []).push(nm + (crit ? ' (critical)' : ''));
      });
    }
  return {
    version,
    serial,
    issuer,
    subject,
    nb,
    na,
    keyInfo,
    sigAlg: OID[oid(b, kids(b, sigAlg)[0])] || oid(b, kids(b, sigAlg)[0]),
    ext,
  };
}
const ago = ms => {
  const d = Math.floor(ms / 864e5);
  return d < 1 ? 'today' : d === 1 ? '1 day ago' : d + ' days ago';
};
const dn = n => n.map(([k, v, plus], i) => (i ? (plus ? ' + ' : ', ') : '') + `${k}=${v}`).join('');
const cn = n => (n.find(x => x[0] === 'CN') || n.find(x => x[0] === 'O') || ['', '(no CN)'])[1];

DevHub.register({
  id: 'cert',
  order: 53,
  name: 'Certificate decoder',
  group: 'Web & network',
  icon: 'lock',
  kit: 'web',
  desc: 'Decode PEM certificates and chains: expiry, SANs, issuer, key, fingerprints',
  keywords: 'certificate x509 pem ssl tls cert decode chain expiry expired san subject issuer fingerprint openssl crt',
  detect: {
    priority: 10,
    test: ({ raw }) =>
      /-----BEGIN (CERTIFICATE|X509 CRL|CERTIFICATE REQUEST|NEW CERTIFICATE REQUEST|PUBLIC KEY|RSA PUBLIC KEY)-----/.test(
        raw,
      ) && { what: 'a PEM certificate', label: 'Decode this certificate' },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    el.innerHTML = `<div class="split" style="grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)"><div><div class="field-row"><label>PEM certificate(s)</label><button class="btn sm ghost" id="ce-open">${icon('upload', 13)} Open .pem / .crt</button></div>
        <textarea class="input mono" id="ce-in" spellcheck="false" style="min-height:calc(100vh - 220px);font-size:11.5px" placeholder="-----BEGIN CERTIFICATE-----\nMIID…\n-----END CERTIFICATE-----\n\nPaste a whole chain to check its order. Get one with:\nopenssl s_client -connect host:443 -showcerts </dev/null"></textarea></div><div id="ce-out"></div></div>`;
    const inp = $('#ce-in', el),
      out = $('#ce-out', el);
    async function run() {
      last = inp.value;
      const blocks = [
        ...inp.value.matchAll(
          /-----BEGIN (?:TRUSTED )?CERTIFICATE-----([\s\S]*?)-----END (?:TRUSTED )?CERTIFICATE-----/g,
        ),
      ].map(m => m[1]);
      if (!blocks.length && /^[A-Za-z0-9+/=\s]{100,}$/.test(inp.value.trim())) blocks.push(inp.value);
      if (!blocks.length) {
        out.innerHTML = inp.value.trim()
          ? `<div class="msg err">No "-----BEGIN CERTIFICATE-----" block found.${/PRIVATE KEY/.test(inp.value) ? " That is a private key: don't paste it anywhere you don't have to." : ''}</div>`
          : '<div class="faint">Paste a certificate to decode it. Nothing leaves this page.</div>';
        return;
      }
      const certs = [];
      for (const bl of blocks) {
        try {
          const der = b64ToBytes(bl.replace(/\s/g, ''));
          const c = parseCert(der);
          c.sha256 = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', der)))
            .toUpperCase()
            .replace(/(..)(?!$)/g, '$1:');
          c.sha1 = toHex(new Uint8Array(await crypto.subtle.digest('SHA-1', der)))
            .toUpperCase()
            .replace(/(..)(?!$)/g, '$1:');
          certs.push(c);
        } catch (e) {
          certs.push({ err: 'Could not parse this certificate: ' + e.message });
        }
      }
      const now = Date.now();
      let chainMsg = '';
      if (certs.length > 1 && certs.every(c => !c.err)) {
        const bad = certs
          .slice(0, -1)
          .map((c, i) => (dn(c.issuer) === dn(certs[i + 1].subject) ? null : i))
          .filter(x => x != null);
        chainMsg = bad.length
          ? `<div class="msg warn">Chain order: certificate ${bad[0] + 1}'s issuer (${esc(cn(certs[bad[0]].issuer))}) is not certificate ${bad[0] + 2}. Servers should send leaf first, then each issuer in order.</div>`
          : `<div class="msg ok">${icon('check', 13)} Chain is in order: each certificate is issued by the next.</div>`;
      }
      out.innerHTML =
        chainMsg +
        certs
          .map((c, i) => {
            if (c.err) return `<div class="msg err">${esc(c.err)}</div>`;
            const days = Math.floor((c.na - now) / 864e5),
              expired = now > c.na,
              early = now < c.nb,
              self = dn(c.subject) === dn(c.issuer);
            const role = c.ext.ca ? (self ? 'Root CA' : 'Intermediate CA') : 'Leaf';
            return `<div class="panel"><div class="panel-head"><span class="chip">${certs.length > 1 ? i + 1 + ' · ' : ''}${role}</span><h3 style="word-break:break-all">${esc(cn(c.subject))}</h3><div class="spacer"></div>${expired ? `<span class="chip err">Expired ${ago(now - c.na)}</span>` : early ? '<span class="chip warn">Not valid yet</span>' : days < 30 ? `<span class="chip warn">Expires in ${days} days</span>` : `<span class="chip ok">Valid · ${days} days left</span>`}</div>
          <div class="kv" style="grid-template-columns:130px 1fr auto">
            ${[
              ['Subject', dn(c.subject)],
              ['Issuer', dn(c.issuer) + (self ? ' (self-signed)' : '')],
              ['Valid from', new Date(c.nb).toUTCString()],
              ['Valid to', new Date(c.na).toUTCString()],
              ['Key', c.keyInfo],
              ['Signature', c.sigAlg],
              ['Serial', c.serial.toUpperCase()],
              ['SHA-256', c.sha256],
              ['SHA-1', c.sha1],
            ]
              .map(
                ([k, v]) =>
                  `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" aria-label="Copy value">${icon('copy', 13)}</button>`,
              )
              .join('')}
            ${c.ext.san ? `<div class="k">SANs (${c.ext.san.length})</div><div class="v"><div class="row" style="gap:4px">${c.ext.san.map(s => `<span class="chip mono">${esc(s)}</span>`).join('')}</div></div><span></span>` : ''}
            ${c.ext.ku ? `<div class="k">Key usage</div><div class="v" style="font-family:var(--sans)">${esc(c.ext.ku.join(', '))}</div><span></span>` : ''}
            ${c.ext.eku ? `<div class="k">Ext. key usage</div><div class="v" style="font-family:var(--sans)">${esc(c.ext.eku.join(', '))}</div><span></span>` : ''}
            ${c.ext.ca != null ? `<div class="k">CA</div><div class="v">${c.ext.ca ? 'yes' + (c.ext.pathLen != null ? ', path length ' + c.ext.pathLen : '') : 'no'}</div><span></span>` : ''}
            ${c.ext.aia ? `<div class="k">Issuer info</div><div class="v" style="font-size:12px">${c.ext.aia.map(esc).join('<br>')}</div><span></span>` : ''}
          </div>
          ${/SHA1|MD5/.test(c.sigAlg) && !self ? '<div class="msg warn">Signed with a weak hash (SHA-1/MD5). Modern clients reject it.</div>' : ''}${/RSA (512|768|1024) bit/.test(c.keyInfo) ? '<div class="msg warn">RSA key shorter than 2048 bits.</div>' : ''}${role === 'Leaf' && !c.ext.san ? '<div class="msg warn">No subjectAltName: browsers ignore the CN and will reject this for HTTPS.</div>' : ''}</div>`;
          })
          .join('');
    }
    inp.oninput = DevHub.debounce(run, 150);
    $('#ce-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.pem,.crt,.cer,.cert,.txt');
      if (f) {
        inp.value = f.text;
        run();
      }
    };
    inp.value = last;
    run();
    inp.focus();
  },
});
