/* =============================================================================
   PACK PICKER: shared swatch resolution and pack card/chip markup for Customize
   and Style Studio.
   ============================================================================= */
import { esc } from './util.js';
import { icon } from './icons.js';
import { compileColor, isColorExpr } from './pack-v3.js';

const ENCLOSURE_LABELS = {
  beveled: 'Beveled',
  wireframe: 'Wireframe',
  'hard-offset': 'Editorial',
  frosted: 'Frosted',
  'inset-tray': 'Modules',
};

export function resolvePackSwatches(t) {
  const tk = t.tokens || t.schemes?.dark?.tokens || t.schemes?.light?.tokens || {};
  const pal = { ...(t.palette || {}), ...(t.schemes?.[t.colorScheme === 'light' ? 'light' : 'dark']?.palette || {}) };
  const tv = (v, fb) => (v ? (isColorExpr(v) ? compileColor(v, pal) || fb : v) : fb);
  const isDual = Boolean(t.schemes?.dark && t.schemes?.light);
  return {
    rail: tv(tk['--rail-bg'] || tk['--bg2'], '#1b1d21'),
    bg: tv(tk['--bg'], '#131518'),
    panel: tv(tk['--panel'], '#1a1d22'),
    accent: tv(tk['--accent'], '#ff6b35'),
    isDual,
    altBg: isDual ? tv(t.schemes.light?.tokens?.['--bg'], '#f2f0ea') : '',
  };
}

export function renderPackCard(t, opts = {}) {
  const {
    variant = 'card',
    on = false,
    tagHtml = '',
    showRemix = false,
    deleteBlockedReason = '',
    skinName = '',
  } = opts;

  if (variant === 'chip') {
    return `<span class="st-chip-grp${on ? ' on' : ''}"><button type="button" class="st-chip" data-st-pick-pack="${esc(t.id)}">${esc(t.name)}</button><button type="button" class="st-chip-del" data-st-del-pack="${esc(t.id)}" title="Delete ${esc(t.name)}" aria-label="Delete ${esc(t.name)}">${icon('trash', 11)}</button></span>`;
  }

  const sw = resolvePackSwatches(t);
  const traitLbl = t.materials?.enclosure
    ? ENCLOSURE_LABELS[t.materials.enclosure] || t.materials.enclosure
    : skinName || '';
  const subMeta = `${sw.isDual ? 'light + dark' : t.colorScheme}${traitLbl ? ` · ${traitLbl}` : ''}${t.builtin ? '' : ' · custom'}`;

  return `<div class="cust-theme${on ? ' on' : ''}"><button type="button" class="cust-theme-btn" data-theme-pick="${esc(t.id)}" aria-pressed="${on}"><span class="cust-preview${sw.isDual ? ' cust-preview-dual' : ''}" style="--pr-rail:${esc(sw.rail)};--pr-bg:${esc(sw.bg)};--pr-panel:${esc(sw.panel)};--pr-acc:${esc(sw.accent)}${sw.altBg ? `;--pr-alt-bg:${esc(sw.altBg)}` : ''}"><span class="cust-preview-rail"></span><span class="cust-preview-main"><i class="cust-preview-bar"></i><i class="cust-preview-panel"></i></span></span><span class="cust-theme-meta"><b>${esc(t.name)}</b><span>${esc(subMeta)}</span></span></button><div class="cust-th-acts">${tagHtml}<details class="cust-more"><summary class="btn ghost sm icon" title="More actions" aria-label="More actions for ${esc(t.name)}">${icon('more', 13)}</summary><div class="cust-more-pop">${showRemix ? `<button type="button" class="cust-more-item" data-theme-remix="${esc(t.id)}" aria-label="Remix ${esc(t.name)} in Style Studio">${icon('sliders', 13)}<span>Remix in Studio</span></button>` : ''}<button type="button" class="cust-more-item danger" data-theme-del="${esc(t.id)}" title="${deleteBlockedReason ? 'Can&#39;t delete: DevHub needs at least one dark and one light theme' : 'Delete pack'}" aria-label="Delete ${esc(t.name)}">${icon('trash', 13)}<span>Delete pack</span></button></div></details></div></div>`;
}
