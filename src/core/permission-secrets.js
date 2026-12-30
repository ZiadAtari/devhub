/* =============================================================================
   SECRET DECLARATIONS: checks `permissions.secrets` (see permissions.js).
   Registered as a permission extension, so builds without the secret store
   (Minimal) don't carry it. Loaded by the secret store, the network broker
   and the custom tools feature.
   ============================================================================= */
import { definePermission, validateHostList, RESERVED_SECRET_PREFIX } from './permissions.js';

export const SECRET_KINDS = ['api-key', 'bearer', 'basic', 'header', 'webhook-url', 'totp', 'signing-key', 'env'];
export const MAX_PERMISSION_SECRETS = 20;
// A secret name, or a prefix ending in "*" for a family of secrets ("totp-*" = any secret named totp-...).
// "*" alone (any saved secret) is only allowed with hosts: "saved".
const SECRET_ID_RE = /^[a-z][a-z0-9-]{0,39}\*?$/;
const coversReserved = id =>
  id.endsWith('*')
    ? RESERVED_SECRET_PREFIX.startsWith(id.slice(0, -1)) || id.startsWith(RESERVED_SECRET_PREFIX)
    : id.startsWith(RESERVED_SECRET_PREFIX);

definePermission('secrets', {
  // Part of the core permission model: canonicalPermissions and the review screen handle it themselves.
  core: true,
  normalize(list) {
    if (!Array.isArray(list)) return { error: 'permissions.secrets must be an array' };
    if (list.length > MAX_PERMISSION_SECRETS) {
      return { error: `permissions.secrets can list at most ${MAX_PERMISSION_SECRETS} secrets` };
    }
    const secrets = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s || typeof s !== 'object') return { error: `Secret ${i + 1} must be an object in permissions.secrets` };
      const id = String(s.id || '').trim();
      // hosts: "saved" lets each saved secret's own "Sent only to" list decide where it may go. With it, id "*"
      // stands for any saved secret (an HTTP client where the user picks the secret and the address).
      const saved = s.hosts === 'saved';
      if (!(saved && id === '*') && !SECRET_ID_RE.test(id)) {
        return {
          error: `Secret ${i + 1}: the name (id) must be 1-40 lowercase letters, digits or dashes starting with a letter (a trailing * names a family)`,
        };
      }
      // "*" never matches DevHub's own secrets (see secretPatternMatches).
      if (id !== '*' && coversReserved(id)) {
        return {
          error: `Secret ${i + 1}: names starting with "${RESERVED_SECRET_PREFIX}" are reserved for DevHub`,
        };
      }
      if (seen.has(id)) return { error: `permissions.secrets: "${id}" is listed twice` };
      seen.add(id);
      const kind = String(s.kind || 'api-key').trim();
      if (!SECRET_KINDS.includes(kind)) {
        return { error: `permissions.secrets "${id}": unknown kind "${kind}"` };
      }
      const hRes = saved ? { ok: true, hosts: [] } : validateHostList(s.hosts, `permissions.secrets "${id}".hosts`);
      if (!hRes.ok) return { error: hRes.error };
      secrets.push({
        id,
        label:
          String(s.label || id)
            .trim()
            .slice(0, 60) || id,
        kind,
        hosts: hRes.hosts,
        ...(saved ? { savedHosts: true } : {}),
      });
    }
    return { value: secrets.length ? secrets : undefined };
  },
});
