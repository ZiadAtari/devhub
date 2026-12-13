/* =============================================================================
   CAPABILITIES & TRUST STORE: shared capability inspection and digest-pinned
   consent review for Style Packs and Custom Tools (never synced or exported).
   ============================================================================= */
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { modal } from './ui.js';
import { store } from './storage.js';
import { sha256Hex } from './tool-schema.js';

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

export function inspectToolCapabilities(tool) {
  if (!tool || typeof tool === 'string') {
    const id = typeof tool === 'string' ? tool : '';
    return { kind: 'tool', id, name: id, capabilities: [], elevated: [], digest: '' };
  }
  const caps = [];
  let digest = '';
  if (tool.mode === 'script') {
    const code = String(tool.code || '');
    digest = sha256Hex(code);
    caps.push(
      capEntry(
        'script',
        'Sandboxed Script Worker',
        'elevated',
        'Executes inside an isolated blob: Worker with no DOM, storage, or network access',
        code,
      ),
    );
    caps.push(capEntry('theme-read', 'Theme Snapshot', 'standard', 'Receives active theme colours & fonts'));
    if (/\bkeep\b/.test(code)) {
      caps.push(
        capEntry('kept-storage', 'Kept Output Storage', 'standard', 'Persists canvas output in scoped IndexedDB'),
      );
    }
  }
  return {
    kind: 'tool',
    id: tool.id || 'tool',
    name: tool.name || tool.id || 'Custom Tool',
    capabilities: caps,
    elevated: caps.filter(c => c.level === 'elevated'),
    digest,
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

  grant(kind, item) {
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
    const rec = {
      kind,
      id: manifest.id,
      digest: manifest.digest || '*',
      capabilities: manifest.elevated.map(c => c.id),
      grantedAt: Date.now(),
    };
    map[trustKey(kind, manifest.id)] = rec;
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

  clear() {
    writeTrustMap({});
  },
};

export function renderCapabilityBadgesHtml(manifest) {
  if (!manifest?.capabilities?.length) return '';
  return `<div class="row" style="gap:6px;flex-wrap:wrap;margin:0 0 10px">${manifest.capabilities
    .map(
      c =>
        `<span class="chip ${c.level === 'elevated' ? 'warn' : ''}" title="${esc(c.detail || c.label)}">${esc(
          c.level === 'elevated' ? 'Elevated' : 'Standard',
        )}: ${esc(c.label)}</span>`,
    )
    .join('')}</div>`;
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
      <button class="btn ghost sm icon" data-close>${icon('x')}</button>
    </div>
    <p class="muted" style="margin:0 0 10px">Inspect what this ${esc(kindLabel.toLowerCase())} requests before trusting its elevated capabilities.</p>
    ${renderCapabilityBadgesHtml(manifest)}
    ${elevated
      .filter(c => c.preview)
      .map(
        c =>
          `<div class="muted" style="font-size:12px;margin:0 0 4px">${esc(c.detail || c.label)}</div><pre class="code" style="max-height:180px;margin-bottom:12px">${esc(c.preview)}</pre>`,
      )
      .join('')}
    <div class="dlg-actions">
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
