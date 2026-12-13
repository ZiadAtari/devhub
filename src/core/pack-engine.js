/* =============================================================================
   PACK ENGINE: Style Pack facade, IndexedDB asset/font stores, and Safe Mode.
   Compilation & lowering live in `design-model.js`; DOM painting lives in `painter.js`.
   ============================================================================= */
import { store, idb } from './storage.js';
import { buildDesignPackCss } from './pack-v3.js';
import {
  DEFAULT_MATERIALS,
  DEFAULT_TYPOGRAPHY,
  DEFAULT_CHROME,
  DEFAULT_DYNAMIC,
  SKIN_MATERIAL_PRESETS,
  resolvePackChain,
  mergeComponents,
  packForScheme,
  extractPackMaterials,
  lowerZones,
  lowerPackToDesign,
} from './design-model.js';
import { buildFontCss, rescopeRootSelectors, buildScopedCustomCss, paintDesign } from './painter.js';
import { inspectPackCapabilities, trustStore } from './capabilities.js';

export {
  DEFAULT_MATERIALS,
  DEFAULT_TYPOGRAPHY,
  DEFAULT_CHROME,
  DEFAULT_DYNAMIC,
  SKIN_MATERIAL_PRESETS,
  resolvePackChain,
  mergeComponents,
  packForScheme,
  extractPackMaterials,
  buildFontCss,
  rescopeRootSelectors,
  buildScopedCustomCss,
};

const SAFE_KEY = 'safe-style-mode';

export function isSafeStyleMode() {
  try {
    if (typeof location !== 'undefined' && /[?&]safe-style=1(?:&|$)/.test(location.search || '')) return true;
  } catch (e) {}
  return Boolean(store.get(SAFE_KEY, false));
}

export function setSafeStyleMode(on) {
  store.set(SAFE_KEY, Boolean(on));
}

export function isCustomCssConsented(packOrId) {
  if (!packOrId) return false;
  if (typeof packOrId === 'object' && !inspectPackCapabilities(packOrId).digest) return false;
  return trustStore.isTrusted('pack', packOrId);
}

export function setCustomCssConsent(packOrId, allow) {
  if (!packOrId) return;
  const id = typeof packOrId === 'object' ? packOrId.id : packOrId;
  if (allow) trustStore.grant('pack', packOrId);
  else trustStore.revoke('pack', id);
}

/* ---- Pure-CSS Texture Builder (also used directly by standalone unit tests) ---- */

export function buildTextureCss(textures = []) {
  return buildDesignPackCss({ zones: lowerZones(textures) });
}

/* ---- Compilation & DOM Painting ---- */

export function compilePack(pack, wantScheme = 'dark', opts = {}) {
  return lowerPackToDesign(pack, wantScheme, opts);
}

export function paintCompiled(compiled, opts = {}) {
  const safeMode = opts.safeMode !== undefined ? opts.safeMode : isSafeStyleMode();
  return paintDesign(compiled, { ...opts, safeMode });
}

/* ---- IndexedDB Font & Image Asset Stores ---- */

export async function savePackFonts(packId, fonts = []) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    if (!fonts || !fonts.length) await idb.delScoped('pack', `${packId}/fonts`, 'pack-fonts:' + packId);
    else await idb.setScoped('pack', `${packId}/fonts`, fonts);
  } catch (e) {}
}

export async function loadPackFonts(packId) {
  if (!packId || typeof indexedDB === 'undefined') return [];
  try {
    const res = await idb.getScoped('pack', `${packId}/fonts`, 'pack-fonts:' + packId);
    return Array.isArray(res) ? res : [];
  } catch (e) {
    return [];
  }
}

export async function deletePackFonts(packId) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    await idb.delScoped('pack', `${packId}/fonts`, 'pack-fonts:' + packId);
  } catch (e) {}
}

export async function savePackAssets(packId, assets = {}) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    if (!assets || !Object.keys(assets).length)
      await idb.delScoped('pack', `${packId}/assets`, 'pack-assets:' + packId);
    else await idb.setScoped('pack', `${packId}/assets`, assets);
  } catch (e) {}
}

export async function loadPackAssets(packId) {
  if (!packId || typeof indexedDB === 'undefined') return {};
  try {
    const res = await idb.getScoped('pack', `${packId}/assets`, 'pack-assets:' + packId);
    return res && typeof res === 'object' && !Array.isArray(res) ? res : {};
  } catch (e) {
    return {};
  }
}

export async function deletePackAssets(packId) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    await idb.delScoped('pack', `${packId}/assets`, 'pack-assets:' + packId);
  } catch (e) {}
}
