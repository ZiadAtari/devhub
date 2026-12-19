/* =============================================================================
   CAPABILITIES & TRUST STORE: shared capability inspection and digest-pinned
   consent review for Style Packs and Custom Tools (never synced or exported).
   ============================================================================= */
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { modal } from './ui.js';
import { store } from './storage.js';
import { sha256Hex } from './tool-schema.js';
import {
  canonicalPermissions,
  isOfflineOnly,
  matchesAnyHost,
  networkRequest,
  originOf,
  parseHostPattern,
  extraPermissions,
} from './permissions.js';

export const CAPABILITY_TRUST_KEY = 'capability-trust';

function capEntry(id, label, level, detail = '', preview = '') {
  return { id, label, level, ...(detail ? { detail } : {}), ...(preview ? { preview } : {}) };
}

export function collectPackCustomCss(pack) {
  if (!pack || typeof pack !== 'object') return '';
  const parts = [];
  if (typeof pack.customCss === 'string' && pack.customCss.trim()) parts.push(pack.customCss.trim());
  for (const sc of ['dark', 'light']) {
    const sCss = pack.schemes?.[sc]?.customCss;
    if (typeof sCss === 'string' && sCss.trim()) parts.push(sCss.trim());
  }
  return parts.join('\n');
}

export function inspectPackCapabilities(pack) {
  if (!pack || typeof pack === 'string') {
    const id = typeof pack === 'string' ? pack : '';
    return { kind: 'pack', id, name: id, capabilities: [], elevated: [], digest: '' };
  }
  const caps = [];
  if (Array.isArray(pack.fonts) && pack.fonts.length) {
    caps.push(capEntry('fonts', 'Embedded Fonts', 'standard', `${pack.fonts.length} WOFF2 face(s)`));
  }
  if (pack.assets && typeof pack.assets === 'object' && Object.keys(pack.assets).length) {
    caps.push(capEntry('assets', 'Embedded Assets', 'standard', `${Object.keys(pack.assets).length} data URI(s)`));
  }
  if (pack.effects && typeof pack.effects === 'object' && Object.keys(pack.effects).length) {
    caps.push(capEntry('effects', 'Visual Effects', 'standard', Object.keys(pack.effects).join(', ')));
  }
  if (pack.workspace && typeof pack.workspace === 'object') {
    caps.push(capEntry('workspace', 'Workspace Defaults', 'standard', 'Shell, sidebar, or Home slot layout'));
  }
  const css = collectPackCustomCss(pack);
  let digest = '';
  if (css) {
    digest = sha256Hex(css);
    caps.push(
      capEntry(
        'custom-css',
        'Scoped Custom CSS',
        'elevated',
        'Runs sanitized @scope stylesheet rules inside #app and overlays',
        css,
      ),
    );
  }
  return {
    kind: 'pack',
    id: pack.id || 'pack',
    name: pack.name || pack.id || 'Style Pack',
    capabilities: caps,
    elevated: caps.filter(c => c.level === 'elevated'),
    digest,
  };
}

// Script code plus, when the tool asks for hosts or secrets, its permissions: changing either asks again.
export function toolTrustDigest(tool) {
  if (!tool || tool.mode !== 'script') return '';
  const code = String(tool.code || '');
  const perms = canonicalPermissions(tool.permissions);
  return sha256Hex(perms ? `${code}\n/* devhub-permissions */\n${perms}` : code);
}

export function inspectToolCapabilities(tool) {
  if (!tool || typeof tool === 'string') {
    const id = typeof tool === 'string' ? tool : '';
    return { kind: 'tool', id, name: id, capabilities: [], elevated: [], digest: '' };
  }
  const caps = [];
  let digest = '';
  const perms = tool.permissions || null;
  if (isOfflineOnly(perms)) {
    caps.push(
      capEntry(
        'offline-only',
        'Offline only',
        'standard',
        'Declares it never uses the network; DevHub blocks any request',
      ),
    );
  }
  if (tool.mode === 'script') {
    const code = String(tool.code || '');
    digest = toolTrustDigest(tool);
    caps.push(
      capEntry(
        'script',
        'Sandboxed Script Worker',
        'elevated',
        'Executes inside an isolated blob: Worker with no direct DOM, storage, or network access',
        code,
      ),
    );
    caps.push(capEntry('theme-read', 'Theme Snapshot', 'standard', 'Receives active theme colours & fonts'));
    if (/\bkeep\b/.test(code)) {
      caps.push(
        capEntry('kept-storage', 'Kept Output Storage', 'standard', 'Persists canvas output in scoped IndexedDB'),
      );
    }
    const net = networkRequest(perms);
    if (net) {
      const lines = [...net.hosts];
      if (net.userHosts) lines.push('(plus addresses you type in the tool, each approved on first use)');
      caps.push(
        capEntry(
          'network',
          'Network Access',
          'elevated',
          `Can send requests${net.stream ? ' and stream responses' : ''} to these hosts while DevHub is Online`,
          lines.join('\n'),
        ),
      );
    }
    if (perms?.secrets?.length) {
      caps.push(
        capEntry(
          'secrets',
          'Saved Secrets',
          'elevated',
          'Can use these saved secrets without seeing their values',
          perms.secrets
            .map(
              s =>
                `${s.label} (${s.kind})${s.hosts.length ? ', sent to ' + s.hosts.join(', ') : ', used offline only'}`,
            )
            .join('\n'),
        ),
      );
    }
    for (const [key, value, ext] of extraPermissions(perms)) {
      const c = ext.capability(value);
      caps.push(capEntry(key, c.label, 'elevated', c.detail));
    }
  }
  return {
    kind: 'tool',
    id: tool.id || 'tool',
    name: tool.name || tool.id || 'Custom Tool',
    capabilities: caps,
    elevated: caps.filter(c => c.level === 'elevated'),
    digest,
    ...(networkRequest(perms) ? { hosts: [...networkRequest(perms).hosts] } : {}),
    ...(perms?.secrets?.length ? { secrets: perms.secrets.map(s => s.id) } : {}),
    ...(tool.mode === 'script' && extraPermissions(perms).length
      ? { extras: extraPermissions(perms).map(([k]) => k) }
      : {}),
  };
}

export function inspectCapabilities(kind, item) {
  if (kind === 'pack') return inspectPackCapabilities(item);
  if (kind === 'tool') return inspectToolCapabilities(item);
  throw new Error(`Unknown capability target kind: ${kind}`);
}

function readTrustMap() {
  const m = store.get(CAPABILITY_TRUST_KEY, {});
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}

function writeTrustMap(map) {
  store.set(CAPABILITY_TRUST_KEY, map);
}

const trustKey = (kind, id) => `${kind}:${id}`;

export const trustStore = {
  isTrusted(kind, item) {
    if (!item) return false;
    const map = readTrustMap();
    if (typeof item === 'string') {
      return Boolean(map[trustKey(kind, item)]);
    }
    const manifest = inspectCapabilities(kind, item);
    if (!manifest.elevated.length) return true;
    const rec = map[trustKey(kind, manifest.id)];
    if (!rec) return false;
    return rec.digest === '*' || rec.digest === manifest.digest;
  },

  // opts.hosts / opts.secrets: the subset the user approved (default: everything the item asks for).
  grant(kind, item, opts = {}) {
    if (!item) return null;
    const map = readTrustMap();
    if (typeof item === 'string') {
      const rec = { kind, id: item, digest: '*', capabilities: [], grantedAt: Date.now() };
      map[trustKey(kind, item)] = rec;
      writeTrustMap(map);
      return rec;
    }
    const manifest = inspectCapabilities(kind, item);
    if (!manifest.id) return null;
    const pick = (asked, chosen) => (Array.isArray(chosen) ? asked.filter(x => chosen.includes(x)) : [...asked]);
    const rec = {
      kind,
      id: manifest.id,
      digest: manifest.digest || '*',
      capabilities: manifest.elevated.map(c => c.id),
      grantedAt: Date.now(),
      ...(manifest.hosts ? { hosts: pick(manifest.hosts, opts.hosts) } : {}),
      ...(manifest.secrets ? { secrets: pick(manifest.secrets, opts.secrets) } : {}),
      // Extra permissions (a schedule...) are on unless the user unticked them: opts[key] === false.
      ...Object.fromEntries((manifest.extras || []).filter(k => opts[k] !== false).map(k => [k, true])),
    };
    map[trustKey(kind, manifest.id)] = rec;
    writeTrustMap(map);
    return rec;
  },

  /** Starts an empty network grant for a built-in tool; hosts are added as the user approves them. */
  grantBuiltin(toolId) {
    if (!toolId) return null;
    const map = readTrustMap();
    const rec = {
      kind: 'tool',
      id: toolId,
      builtin: true,
      digest: '*',
      capabilities: [],
      grantedAt: Date.now(),
      hosts: [],
    };
    map[trustKey('tool', toolId)] = rec;
    writeTrustMap(map);
    return rec;
  },

  revoke(kind, id) {
    if (!id) return false;
    const map = readTrustMap();
    const k = trustKey(kind, id);
    if (!Object.prototype.hasOwnProperty.call(map, k)) return false;
    delete map[k];
    writeTrustMap(map);
    return true;
  },

  list() {
    return Object.values(readTrustMap());
  },

  get(kind, id) {
    return readTrustMap()[trustKey(kind, id)] || null;
  },

  /** True when a trusted tool was granted the host this URL points at (declared or added by the user). */
  isHostGranted(toolId, url) {
    const rec = this.get('tool', toolId);
    if (!rec) return false;
    return matchesAnyHost([...(rec.hosts || []), ...(rec.userHosts || [])], url);
  },

  isSecretGranted(toolId, secretId) {
    const rec = this.get('tool', toolId);
    return Boolean(rec && (rec.secrets || []).includes(secretId));
  },

  /** Records an address the user approved for a tool that declares userHosts. */
  addUserHost(toolId, url) {
    const origin = originOf(url);
    const p = origin && parseHostPattern(origin);
    const map = readTrustMap();
    const rec = map[trustKey('tool', toolId)];
    if (!p || !rec) return false;
    const list = rec.userHosts || [];
    if (!list.includes(p.pattern)) rec.userHosts = [...list, p.pattern];
    writeTrustMap(map);
    return true;
  },

  /** Removes one host (declared or user-added) from a tool's grant, keeping the rest. */
  removeHost(toolId, pattern) {
    const map = readTrustMap();
    const rec = map[trustKey('tool', toolId)];
    if (!rec) return false;
    const before = (rec.hosts || []).length + (rec.userHosts || []).length;
    if (rec.hosts) rec.hosts = rec.hosts.filter(h => h !== pattern);
    if (rec.userHosts) rec.userHosts = rec.userHosts.filter(h => h !== pattern);
    const after = (rec.hosts || []).length + (rec.userHosts || []).length;
    if (after === before) return false;
    // Built-in tools have no declared script/secret/schedule grants, so drop empty ghost records.
    if (rec.builtin && after === 0 && !(rec.secrets || []).length) delete map[trustKey('tool', toolId)];
    writeTrustMap(map);
    return true;
  },

  /** True when a tool holds an extra permission (see definePermission), e.g. 'schedule'. */
  isGranted(toolId, key) {
    return this.get('tool', toolId)?.[key] === true;
  },

  /** Turns an extra permission of a trusted tool on or off, keeping its other grants. */
  setGrant(toolId, key, on) {
    const map = readTrustMap();
    const rec = map[trustKey('tool', toolId)];
    if (!rec || (rec[key] === true) === Boolean(on)) return false;
    if (on) rec[key] = true;
    else delete rec[key];
    writeTrustMap(map);
    return true;
  },

  removeSecret(toolId, secretId) {
    const map = readTrustMap();
    const rec = map[trustKey('tool', toolId)];
    if (!rec || !(rec.secrets || []).includes(secretId)) return false;
    rec.secrets = rec.secrets.filter(x => x !== secretId);
    writeTrustMap(map);
    return true;
  },

  clear() {
    writeTrustMap({});
  },
};

/** Adds a declared host or secret back to a tool's grant (tree-shaken from builds without Permissions UI). */
export function addToolGrantItem(toolId, key, val) {
  const map = readTrustMap();
  const rec = map[trustKey('tool', toolId)];
  if (!rec || !val || (rec[key] || []).includes(val)) return false;
  rec[key] = [...(rec[key] || []), val];
  writeTrustMap(map);
  return true;
}

export function renderCapabilityBadgesHtml(manifest) {
  if (!manifest?.capabilities?.length) return '';
  return `<div class="row" style="gap:6px;flex-wrap:wrap;margin:0 0 10px">${manifest.capabilities
    .map(c => {
      const prefix = c.level === 'elevated' ? 'Elevated' : 'Standard';
      const tip = c.detail || c.label;
      return `<span class="chip ${c.level === 'elevated' ? 'warn' : ''}" title="${esc(tip)}" aria-label="${esc(prefix)}: ${esc(c.label)} — ${esc(tip)}">${esc(prefix)}: ${esc(c.label)}</span>`;
    })
    .join(
      '',
    )}</div><ul class="cap-std-list faint" style="margin:0 0 10px;padding-left:18px;font-size:11px">${manifest.capabilities
    .filter(c => c.detail)
    .map(c => `<li><b>${esc(c.label)}:</b> ${esc(c.detail)}</li>`)
    .join('')}</ul>`;
}

export function openCapabilityReview(
  manifest,
  {
    onTrust,
    onSafeAlternative,
    safeLabel = 'Continue without elevated permissions',
    trustLabel = 'Trust & enable',
  } = {},
) {
  const kindLabel = manifest.kind === 'pack' ? 'Style Pack' : 'Custom Tool';
  const elevated = manifest.elevated || [];
  const dlg = modal({ cls: 'data-dlg dh-safe-overlay', label: `Review ${kindLabel} capabilities` });
  dlg.box.innerHTML = `<div class="dlg">
    <div class="dlg-head">
      <b>Review Capabilities in "${esc(manifest.name)}"</b>
      <div class="spacer"></div>
      <button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button>
    </div>
    <p class="muted" style="margin:0 0 10px">Inspect what this ${esc(kindLabel.toLowerCase())} requests before trusting its elevated capabilities.</p>
    ${renderCapabilityBadgesHtml(manifest)}
    ${elevated
      .filter(c => c.preview)
      .map(
        c =>
          `<div class="muted" style="font-size:11px;margin:0 0 4px">${esc(c.detail || c.label)}</div><pre class="code" style="max-height:180px;margin-bottom:12px">${esc(c.preview)}</pre>`,
      )
      .join('')}
    <div class="dlg-actions">
      <div class="spacer"></div>
      ${onSafeAlternative ? `<button class="btn sm primary" id="cap-safe">${esc(safeLabel)}</button>` : ''}
      <button class="btn sm ${onSafeAlternative ? '' : 'primary'}" id="cap-trust">${esc(trustLabel)}</button>
    </div>
  </div>`;
  const safeBtn = $('#cap-safe', dlg.box);
  if (safeBtn) {
    safeBtn.onclick = () => {
      dlg.close();
      onSafeAlternative?.();
    };
  }
  $('#cap-trust', dlg.box).onclick = () => {
    dlg.close();
    onTrust?.();
  };
  return dlg;
}
