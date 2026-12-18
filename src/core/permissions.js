/* =============================================================================
   PERMISSIONS: what a tool may ask for beyond its own sandbox.
   Pure helpers (no DOM, no storage) shared by the tool schema, the capability
   review and the trust store. A tool declares:

     permissions: {
       network: 'never'                                  // offline-only, enforced
              | { hosts: [origin, ...], userHosts, stream },
       secrets: [{ id, label, kind, hosts: [origin, ...] }],
       schedule: { every: '5m' },                        // runs by itself (script tools)
     }

   Nothing here makes a request or reads a secret. Later layers (the secret
   vault and the network broker) check grants through these helpers.
   ============================================================================= */

export const MAX_PERMISSION_HOSTS = 20;
// Permission kinds that only some builds include: permission-secrets.js adds `secrets` (with the secret
// store) and schedule.js adds `schedule` (with runtime custom tools), so Minimal carries neither. Each is
//   { normalize(raw, { allowNetwork }) -> { value } | { error }, canonical?(value), capability(value) -> { label, detail } }
const extensions = new Map();
export const definePermission = (key, ext) => void extensions.set(key, ext);
/** The extra permissions a tool declares, as [key, value, extension] triples. */
export const extraPermissions = perms =>
  perms ? [...extensions].filter(([k, ext]) => perms[k] && !ext.core).map(([k, ext]) => [k, perms[k], ext]) : [];

// Secrets DevHub itself uses (sync credentials). Tools can never declare or reach them.
export const RESERVED_SECRET_PREFIX = 'devhub-';

// An origin: scheme, host (optionally a leading "*." wildcard) and port. No path, query or bare "*".
const ORIGIN_RE =
  /^(https?):\/\/(\*\.)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(?::(\d{1,5}))?$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Parses a host pattern into its parts, or returns null when it isn't an allowed origin.
 * Plain http is only for this machine, unless `anyHttp` is set (a build's own allowedHosts list,
 * which the build config already checked).
 */
export function parseHostPattern(raw, { anyHttp = false } = {}) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '');
  const m = ORIGIN_RE.exec(s);
  if (!m) return null;
  const [, scheme, wild, host, port] = m;
  if (port && (+port < 1 || +port > 65535)) return null;
  // Plain http only for this machine, matching the online CSP (http://localhost:* http://127.0.0.1:*).
  if (scheme === 'http' && !anyHttp && (wild || !LOCAL_HOSTS.has(host))) return null;
  // A wildcard needs at least a registrable-looking base ("*.example.com", not "*.com").
  if (wild && !host.includes('.')) return null;
  const defPort = scheme === 'https' ? '443' : '80';
  const normPort = port && port !== defPort ? port : '';
  return {
    scheme,
    wildcard: Boolean(wild),
    host,
    port: normPort,
    pattern: `${scheme}://${wild ? '*.' : ''}${host}${normPort ? ':' + normPort : ''}`,
  };
}

/** Normalises a URL or origin to "scheme://host[:port]" (default ports dropped), or '' when invalid. */
export function originOf(rawUrl) {
  try {
    const u = new URL(String(rawUrl ?? '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const scheme = u.protocol.slice(0, -1);
    const def = scheme === 'https' ? '443' : '80';
    const port = u.port && u.port !== def ? ':' + u.port : '';
    return `${scheme}://${u.hostname.toLowerCase()}${port}`;
  } catch (e) {
    return '';
  }
}

/**
 * True when a URL (or origin) falls under a host pattern. "*.example.com" matches subdomains, not
 * example.com, the same as a CSP source. Used for tool permissions, secrets, relays and the build's
 * allowedHosts (connection.js), so every network check reads a pattern the same way.
 */
export function hostMatches(pattern, rawUrl, opts) {
  const p = typeof pattern === 'string' ? parseHostPattern(pattern, opts) : pattern;
  if (!p) return false;
  const origin = originOf(rawUrl);
  if (!origin) return false;
  const o = parseHostPattern(origin, opts);
  if (!o || o.scheme !== p.scheme || o.port !== p.port) return false;
  if (!p.wildcard) return o.host === p.host;
  return o.host.endsWith('.' + p.host);
}

export const matchesAnyHost = (patterns, rawUrl) => (patterns || []).some(p => hostMatches(p, rawUrl));

export function validateHostList(raw, label) {
  if (raw == null) return { ok: true, hosts: [] };
  if (!Array.isArray(raw)) return { ok: false, error: `${label} must be an array of origins` };
  if (raw.length > MAX_PERMISSION_HOSTS) {
    return { ok: false, error: `${label} can list at most ${MAX_PERMISSION_HOSTS} hosts` };
  }
  const hosts = [];
  for (const h of raw) {
    const p = parseHostPattern(h);
    if (!p) {
      return {
        ok: false,
        error: `${label}: "${String(h).slice(0, 80)}" is not an allowed origin (use https://host, https://*.host, or http://localhost:port)`,
      };
    }
    if (!hosts.includes(p.pattern)) hosts.push(p.pattern);
  }
  return { ok: true, hosts };
}

/**
 * Validates a tool's `permissions` block. Returns { ok, permissions } where permissions is
 * null when the tool asks for nothing, or { ok:false, error }.
 * opts.allowNetwork: false refuses network hosts and secrets (tools that can't run code).
 */
export function normalizePermissions(raw, { allowNetwork = true } = {}) {
  if (raw == null) return { ok: true, permissions: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'permissions must be an object' };
  }
  const out = {};
  const net = raw.network;
  if (net === 'never') {
    out.network = 'never';
  } else if (net != null && net !== false) {
    if (typeof net !== 'object' || Array.isArray(net)) {
      return { ok: false, error: 'permissions.network must be "never" or an object with hosts' };
    }
    const hRes = validateHostList(net.hosts, 'permissions.network.hosts');
    if (!hRes.ok) return hRes;
    const userHosts = net.userHosts === true;
    if (!hRes.hosts.length && !userHosts) {
      return { ok: false, error: 'permissions.network needs at least one host, or userHosts: true' };
    }
    out.network = { hosts: hRes.hosts, userHosts, stream: net.stream === true };
  }

  for (const [key, ext] of extensions) {
    if (raw[key] == null || raw[key] === false) continue;
    const r = ext.normalize(raw[key], { allowNetwork });
    if (r.error) return { ok: false, error: r.error };
    if (r.value !== undefined) out[key] = r.value;
  }

  const sendsSecrets = (out.secrets || []).some(s => s.hosts.length);
  if (out.network === 'never' && sendsSecrets) {
    return { ok: false, error: 'An offline-only tool (network: "never") cannot send secrets to hosts' };
  }
  if (!allowNetwork && (typeof out.network === 'object' || sendsSecrets)) {
    return { ok: false, error: 'Only script tools can ask for network access or send secrets' };
  }
  // Every host a secret may be sent to must also be a host the tool asks to reach.
  if (typeof out.network === 'object') {
    for (const s of out.secrets || []) {
      for (const h of s.hosts) {
        if (!out.network.hosts.includes(h)) {
          return {
            ok: false,
            error: `permissions.secrets "${s.id}": host ${h} must also be listed in permissions.network.hosts`,
          };
        }
      }
    }
  } else if (sendsSecrets) {
    return { ok: false, error: 'Secrets bound to hosts need permissions.network with those hosts' };
  }

  return { ok: true, permissions: Object.keys(out).length ? out : null };
}

/** True when the tool promises never to use the network. */
export const isOfflineOnly = perms => perms?.network === 'never';

/** Network request details, or null when the tool asks for none. */
export const networkRequest = perms =>
  perms && typeof perms.network === 'object' && perms.network ? perms.network : null;

/** True when a tool's permissions need the user's consent (network hosts or secrets). */
export const needsConsent = perms =>
  Boolean(networkRequest(perms) || perms?.secrets?.length || extraPermissions(perms).length);

/**
 * Stable text form used in the trust digest, so adding a host or a secret asks again.
 * '' when the tool asks for nothing that needs consent (keeps existing script grants valid).
 */
export function canonicalPermissions(perms) {
  if (!needsConsent(perms)) return '';
  const net = networkRequest(perms);
  return JSON.stringify({
    network: net ? { hosts: [...net.hosts].sort(), userHosts: net.userHosts, stream: net.stream } : null,
    secrets: (perms.secrets || [])
      .map(s => ({ id: s.id, kind: s.kind, hosts: [...s.hosts].sort() }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    // Only present when asked for, so tools without them keep their existing digest.
    ...Object.fromEntries(extraPermissions(perms).map(([k, v, ext]) => [k, ext.canonical ? ext.canonical(v) : v])),
  });
}

/** True when a declared secret name (or "prefix*" family) covers a saved secret's name. */
export function secretPatternMatches(pattern, id) {
  const p = String(pattern || '');
  const s = String(id || '');
  if (!p || !s || s.startsWith(RESERVED_SECRET_PREFIX)) return false;
  return p.endsWith('*') ? s.startsWith(p.slice(0, -1)) && s.length > p.length - 1 : p === s;
}

/** The secret declaration in a tool's permissions that covers this saved secret name, or null. */
/** Where a declared secret may be sent, in words: "sent to https://api.example.com". */
export const secretUseNote = s =>
  s.savedHosts
    ? 'sent only where each secret allows'
    : s.hosts?.length
      ? 'sent to ' + s.hosts.join(', ')
      : 'used offline only';

export const findDeclaredSecret = (perms, id) =>
  (perms?.secrets || []).find(s => secretPatternMatches(s.id, id)) || null;
