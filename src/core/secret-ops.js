/* =============================================================================
   SECRET OPERATIONS: what tools can do with a saved secret without seeing it.
   Each operation takes the secret's value from the vault, does its work with
   Web Crypto, and returns only the result (a signature, a token, a code).

   toolSecretHost(spec) is the gate for custom tools: it only lets a tool touch
   secrets it declared in `permissions.secrets` and the user granted.
   ============================================================================= */
import { vault } from './vault.js';
import { trustStore } from './capabilities.js';
import { findDeclaredSecret } from './permissions.js';

const enc = new TextEncoder();
const subtle = () => {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('This browser does not offer Web Crypto here');
  return s;
};

const HMAC_ALGS = {
  'HMAC-SHA1': 'SHA-1',
  'HMAC-SHA256': 'SHA-256',
  'HMAC-SHA384': 'SHA-384',
  'HMAC-SHA512': 'SHA-512',
};
const JWT_ALGS = {
  HS256: { kind: 'hmac', hash: 'SHA-256' },
  HS384: { kind: 'hmac', hash: 'SHA-384' },
  HS512: { kind: 'hmac', hash: 'SHA-512' },
  RS256: { kind: 'rsa', hash: 'SHA-256' },
  RS384: { kind: 'rsa', hash: 'SHA-384' },
  RS512: { kind: 'rsa', hash: 'SHA-512' },
  ES256: { kind: 'ec', hash: 'SHA-256', curve: 'P-256' },
  ES384: { kind: 'ec', hash: 'SHA-384', curve: 'P-384' },
};

// ---- encodings ----
const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
function toBase64(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
const toBase64Url = buf => toBase64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = text => toBase64Url(enc.encode(text));

function encodeOut(buf, encoding = 'hex') {
  if (encoding === 'base64') return toBase64(buf);
  if (encoding === 'base64url') return toBase64Url(buf);
  return toHex(buf);
}

/** RFC 4648 base32 (the usual 2FA seed format). Spaces, dashes and padding are ignored. */
export function base32Decode(text) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(text || '')
    .toUpperCase()
    .replace(/[\s=-]/g, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) throw new Error('This 2FA seed is not valid base32');
  const out = [];
  let bits = 0;
  let acc = 0;
  for (const ch of clean) {
    acc = (acc << 5) | alpha.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

/** A TOTP setup: a bare base32 seed or an otpauth://totp/... URI. */
export function parseTotpSecret(value) {
  const v = String(value || '').trim();
  if (/^otpauth:\/\//i.test(v)) {
    let u;
    try {
      u = new URL(v);
    } catch (e) {
      throw new Error('This otpauth:// link is not valid');
    }
    if (u.hostname.toLowerCase() !== 'totp') throw new Error('Only time-based (totp) codes are supported');
    const q = u.searchParams;
    const alg = String(q.get('algorithm') || 'SHA1').toUpperCase();
    return {
      key: base32Decode(q.get('secret') || ''),
      digits: Math.min(10, Math.max(6, parseInt(q.get('digits') || '6', 10) || 6)),
      period: Math.min(300, Math.max(10, parseInt(q.get('period') || '30', 10) || 30)),
      hash: alg === 'SHA256' ? 'SHA-256' : alg === 'SHA512' ? 'SHA-512' : 'SHA-1',
      issuer: q.get('issuer') || decodeURIComponent(u.pathname.replace(/^\//, '').split(':')[0] || ''),
    };
  }
  return { key: base32Decode(v), digits: 6, period: 30, hash: 'SHA-1', issuer: '' };
}

/** RFC 6238 time-based one-time password. */
export async function totpFromValue(value, { now = Date.now() } = {}) {
  const t = parseTotpSecret(value);
  const counter = Math.floor(now / 1000 / t.period);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await subtle().importKey('raw', t.key, { name: 'HMAC', hash: t.hash }, false, ['sign']);
  const mac = new Uint8Array(await subtle().sign('HMAC', key, msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin =
    ((mac[off] & 0x7f) << 24) | ((mac[off + 1] & 0xff) << 16) | ((mac[off + 2] & 0xff) << 8) | (mac[off + 3] & 0xff);
  const code = String(bin % 10 ** t.digits).padStart(t.digits, '0');
  const remaining = t.period - (Math.floor(now / 1000) % t.period);
  return { code, remaining, period: t.period, digits: t.digits, issuer: t.issuer };
}

export async function hmacFromValue(value, { alg = 'HMAC-SHA256', data = '', encoding = 'hex' } = {}) {
  const hash = HMAC_ALGS[String(alg).toUpperCase()];
  if (!hash) throw new Error(`Unsupported algorithm "${alg}" (use ${Object.keys(HMAC_ALGS).join(', ')})`);
  const key = await subtle().importKey('raw', enc.encode(String(value)), { name: 'HMAC', hash }, false, ['sign']);
  return encodeOut(await subtle().sign('HMAC', key, enc.encode(String(data))), encoding);
}

function pemToDer(pem) {
  const body = String(pem)
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '');
  if (/-----BEGIN (RSA|EC) PRIVATE KEY-----/.test(pem)) {
    throw new Error('Convert the key to PKCS#8 first (openssl pkcs8 -topk8 -nocrypt)');
  }
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function signJwtFromValue(value, { alg = 'HS256', header = {}, payload = {} } = {}) {
  const spec = JWT_ALGS[String(alg).toUpperCase()];
  if (!spec) throw new Error(`Unsupported JWT algorithm "${alg}" (use ${Object.keys(JWT_ALGS).join(', ')})`);
  const name = String(alg).toUpperCase();
  const head = b64urlText(JSON.stringify({ ...header, alg: name, typ: header.typ || 'JWT' }));
  const body = b64urlText(JSON.stringify(payload));
  const input = enc.encode(`${head}.${body}`);
  let sig;
  if (spec.kind === 'hmac') {
    const key = await subtle().importKey('raw', enc.encode(String(value)), { name: 'HMAC', hash: spec.hash }, false, [
      'sign',
    ]);
    sig = await subtle().sign('HMAC', key, input);
  } else if (spec.kind === 'rsa') {
    const key = await subtle().importKey(
      'pkcs8',
      pemToDer(value),
      { name: 'RSASSA-PKCS1-v1_5', hash: spec.hash },
      false,
      ['sign'],
    );
    sig = await subtle().sign('RSASSA-PKCS1-v1_5', key, input);
  } else {
    const key = await subtle().importKey('pkcs8', pemToDer(value), { name: 'ECDSA', namedCurve: spec.curve }, false, [
      'sign',
    ]);
    sig = await subtle().sign({ name: 'ECDSA', hash: spec.hash }, key, input);
  }
  return `${head}.${body}.${toBase64Url(sig)}`;
}

const KIND_FOR = { totp: ['totp'], sign: ['signing-key', 'api-key', 'header', 'bearer'], jwt: ['signing-key'] };

function checkKind(meta, op) {
  if (!KIND_FOR[op].includes(meta.kind)) {
    throw new Error(
      `"${meta.label}" is a ${meta.kind} secret and can't be used for ${op === 'totp' ? '2FA codes' : 'signing'}`,
    );
  }
}

/** Operations by secret name, for DevHub's own tools (Hash & HMAC, JWT) and for the gate below. */
export const secretOps = {
  async list() {
    return vault.list();
  },
  async has(id) {
    return vault.has(id);
  },
  async totp(id, opts) {
    const meta = await vault.get(id);
    if (!meta) throw new Error(`No saved secret named "${id}"`);
    checkKind(meta, 'totp');
    return totpFromValue(await vault.reveal(id), opts);
  },
  async sign(id, opts) {
    const meta = await vault.get(id);
    if (!meta) throw new Error(`No saved secret named "${id}"`);
    checkKind(meta, 'sign');
    return hmacFromValue(await vault.reveal(id), opts);
  },
  async signJwt(id, opts) {
    const meta = await vault.get(id);
    if (!meta) throw new Error(`No saved secret named "${id}"`);
    checkKind(meta, 'jwt');
    return signJwtFromValue(await vault.reveal(id), opts);
  },
};

/** What the Secrets page fills in for a declaration: a family ("totp-*") becomes a name prefix. */
export const setupPrefill = decl =>
  decl.id.endsWith('*')
    ? { id: '', idPrefix: decl.id.slice(0, -1), label: '', kind: decl.kind, hosts: decl.hosts || [] }
    : { id: decl.id, label: decl.label, kind: decl.kind, hosts: decl.hosts || [] };

/** Thrown when a tool asks for a secret it may use but nobody has saved yet; the UI offers "Set up". */
export class MissingSecretError extends Error {
  constructor(decl) {
    super(`Save a secret for "${decl.label}" in Customize > Secrets to use this tool`);
    this.name = 'MissingSecretError';
    this.secret = setupPrefill(decl);
  }
}

/**
 * The secrets gate for one custom tool. Every call checks that the tool declared a matching secret,
 * that the user granted it, and that the saved secret is the declared kind. Returns { call(method, args) }.
 */
export function toolSecretHost(spec, { openSetup } = {}) {
  const perms = spec?.permissions || null;
  const toolId = spec?.id;
  const allowed = async (id, op) => {
    const name = String(id || '').trim();
    const decl = findDeclaredSecret(perms, name);
    if (!decl) throw new Error(`${spec?.name || 'This tool'} did not ask for a secret named "${name}"`);
    if (!trustStore.isSecretGranted(toolId, decl.id)) {
      throw new Error(
        `${spec?.name || 'This tool'} is not allowed to use "${decl.label}". Check Customize > Permissions.`,
      );
    }
    const meta = await vault.get(name);
    if (!meta) {
      if (op === 'has') return null;
      throw new MissingSecretError(decl);
    }
    if (meta.kind !== decl.kind) throw new Error(`"${meta.label}" is not a ${decl.kind} secret`);
    return meta;
  };
  const visible = async () => {
    const all = await vault.list();
    return all.filter(m => {
      const decl = findDeclaredSecret(perms, m.id);
      return decl && decl.kind === m.kind && trustStore.isSecretGranted(toolId, decl.id);
    });
  };
  const methods = {
    'secrets.has': async id => Boolean(await allowed(id, 'has')),
    'secrets.list': async () => (await visible()).map(m => ({ id: m.id, label: m.label, kind: m.kind })),
    'secrets.totp': async (id, opts) => {
      await allowed(id, 'totp');
      return secretOps.totp(id, opts);
    },
    'secrets.sign': async (opts = {}) => {
      await allowed(opts.id, 'sign');
      return secretOps.sign(opts.id, opts);
    },
    'secrets.signJwt': async (opts = {}) => {
      await allowed(opts.id, 'jwt');
      return secretOps.signJwt(opts.id, opts);
    },
    // Opens Customize > Secrets with a new secret of this declaration filled in. Pass a declared name or family.
    'secrets.setup': async id => {
      const want = String(id || '').trim();
      const decl = (perms?.secrets || []).find(s => s.id === want) || findDeclaredSecret(perms, want);
      if (!decl) throw new Error(`${spec?.name || 'This tool'} did not ask for a secret named "${want}"`);
      if (!trustStore.isSecretGranted(toolId, decl.id)) {
        throw new Error(`${spec?.name || 'This tool'} is not allowed to use "${decl.label}"`);
      }
      openSetup?.(setupPrefill(decl));
      return true;
    },
  };
  return {
    async call(method, args = []) {
      const fn = methods[method];
      if (!fn) throw new Error(`Unknown DevHub call "${method}"`);
      return fn(...(Array.isArray(args) ? args : []));
    },
  };
}
