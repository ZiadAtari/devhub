/* Unified, extensible Settings hub. */
import Hub from './hub.js';
import { $, esc, todayStr, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile, confirmDialog } from './ui.js';
import { themes } from './themes.js';
import { validatePack } from './theme-schema.js';
import { HEX6_RE } from './lib/guards.js';
import { renderPackCard } from './pack-picker.js';
import { appearance, homeLayout, ACCENT_SWATCHES } from './appearance.js';
import { setSafeStyleMode } from './pack-engine.js';
import { inspectPackCapabilities, openCapabilityReview } from './capabilities.js';
import { connection } from './connection.js';
import { statusHTML, exportBackup, importBackup, lastBackup } from './storage-ui.js';
import { dataFile } from './storage.js';
import { VERSION, REPO_URL } from './version.js';
import { getHomeModules } from './home.js';
import { graphicsMode, setGraphicsMode } from './graphics.js';

const PRESETS_KEY = 'custom-presets';
const KIT_LABELS = {
  work: 'Work',
  debug: 'Debug',
  transform: 'Transform',
  inspect: 'Inspect',
  web: 'Web & network',
  generate: 'Generate',
  reference: 'Reference',
  node: 'Node.js',
};
const VIEW_PRESETS = [
  ['full', 'Full (all compiled)', ts => ts.map(t => t.id)],
  [
    'minimal',
    'Minimal (essentials)',
    ts => ts.filter(t => ['json', 'encode', 'diff', 'regex', 'url', 'time'].includes(t.id)).map(t => t.id),
  ],
  [
    'web',
    'Web & API',
    ts =>
      ts
        .filter(
          t => ['debug', 'web', 'inspect'].includes(t.kit) || ['json', 'encode', 'convert', 'time'].includes(t.id),
        )
        .map(t => t.id),
  ],
  [
    'node',
    'Node & Backend',
    ts =>
      ts
        .filter(t => ['node', 'debug', 'inspect'].includes(t.kit) || ['json', 'encode', 'time'].includes(t.id))
        .map(t => t.id),
  ],
  [
    'work',
    'Work & Notes',
    ts => ts.filter(t => t.kit === 'work' || ['json', 'diff', 'time'].includes(t.id)).map(t => t.id),
  ],
].map(([id, name, resolve]) => ({ id, name, resolve }));

const readCustomPresets = () => {
  const arr = Hub.store.get(PRESETS_KEY, []);
  return Array.isArray(arr)
    ? arr
        .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tools))
        .map(p => ({ id: p.id, name: p.name, tools: p.tools.filter(id => typeof id === 'string') }))
    : [];
};
const writeCustomPresets = list => Hub.store.set(PRESETS_KEY, list);
const keyOfIds = ids => [...new Set(ids)].sort().join(',');

let activeDialog = null;

export function openCustomizeDialog(initialTab = 'themes') {
  if (activeDialog && $('.modal.cust-dlg')) {
    activeDialog.setTab(initialTab);
    return activeDialog.modal;
  }
  const m = modal({ cls: 'cust-dlg data-dlg settings-dlg', label: 'Customize DevHub' });
  let tab = initialTab;
  const st = {
    toolFilter: '',
    kitFilter: '',
    selectedTools: new Set(),
    selectedPreset: null,
    savingPreset: false,
    advBuildOpen: false,
    tokOpen: false,
    openAdapterCfg: null,
    advancedSyncOpen: false,
  };
  const ctx = {
    rerender: () => render(),
    setTab: next => {
      tab = next;
      render();
    },
    getState: () => st,
    setState: p => Object.assign(st, p),
    modal: m,
  };

  function render() {
    const secs = Hub.settingsSections;
    if (!secs.some(s => s.id === tab) && secs.length) tab = secs[0].id;
    const cur = secs.find(s => s.id === tab) || secs[0];
    m.box.innerHTML = `<div class="settings-shell"><aside class="settings-rail"><div class="settings-brand"><b>Customize DevHub</b></div><nav class="settings-nav" id="cu-tabs" aria-label="Customize sections">${secs.map(s => `<button type="button" data-tab="${esc(s.id)}" class="${tab === s.id ? 'on' : ''}">${icon(s.icon || 'sliders', 15)}<span>${esc(s.label)}</span></button>`).join('')}</nav></aside><div class="settings-main"><div class="settings-head"><h2>${esc(cur ? cur.label : 'Settings')}</h2><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close Customize">${icon('x')}</button></div><div class="settings-body" id="cu-body"></div></div></div>`;
    $('#cu-tabs', m.box).onclick = e => {
      const b = e.target.closest('[data-tab]');
      if (b) {
        tab = b.dataset.tab;
        render();
      }
    };
    if (cur) cur.render($('#cu-body', m.box), ctx);
  }

  render();
  m.box.addEventListener(
    'toggle',
    e => {
      const det = e.target;
      if (!det.classList?.contains('cust-more') || !det.open) return;
      m.box.querySelectorAll('details.cust-more[open]').forEach(other => {
        if (other !== det) other.open = false;
      });
      const sum = det.querySelector('summary');
      const pop = det.querySelector('.cust-more-pop');
      if (sum && pop) {
        const rect = sum.getBoundingClientRect();
        const pw = pop.offsetWidth || 152;
        const ph = pop.offsetHeight || 110;
        const left = Math.max(8, Math.min(window.innerWidth - pw - 8, rect.right - pw));
        const fitsBelow = rect.bottom + 4 + ph <= window.innerHeight - 8;
        const top = fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - ph - 4);
        pop.style.left = `${left}px`;
        pop.style.top = `${top}px`;
      }
    },
    true,
  );
  m.box.addEventListener(
    'scroll',
    e => {
      if (e.target.closest?.('.cust-more-pop')) return;
      m.box.querySelectorAll('details.cust-more[open]').forEach(d => {
        d.open = false;
      });
    },
    true,
  );
  m.box.addEventListener('click', e => {
    if (!e.target.closest('details.cust-more')) {
      m.box.querySelectorAll('details.cust-more[open]').forEach(d => {
        d.open = false;
      });
    }
  });
  const offConn = connection.onChange(() => tab === 'connection' && render());
  const offLayout = homeLayout.onChange(() => tab === 'layout' && render());
  const prevClose = m.close;
  m.close = () => {
    offConn();
    offLayout();
    activeDialog = null;
    prevClose();
    if (Hub.current() === 'home') Hub.reload();
  };
  activeDialog = { modal: m, setTab: ctx.setTab };
  return m;
}

function renderAppearanceSection(body, { rerender, getState, modal: m }) {
  const st = getState(),
    pref = themes.activePref(),
    activeId = themes.activeId(),
    resolved = themes.resolvedTheme(),
    pair = themes.pair(),
    list = themes.list(),
    app = appearance.get(),
    live = appearance.liveTokens(),
    curTokens = { ...((resolved && resolved.tokens) || {}), ...live };
  const supportsScheme = (t, scheme) =>
    t.schemes ? Boolean(t.schemes[scheme]) : t.colorScheme === scheme || t.colorScheme === 'dual';
  const selHtml = (id, scheme, cur) => {
    const items = list.filter(t => supportsScheme(t, scheme));
    return items.length
      ? `<select class="input sm" id="${id}">${items.map(t => `<option value="${esc(t.id)}"${cur?.id === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`
      : '<span class="muted">(none)</span>';
  };
  const seg = (lbl, k, opts) =>
    `<div class="app-opt-row"><span class="app-opt-lbl">${lbl}</span><div class="seg">${opts.map(([v, t]) => `<button type="button" data-app-set="${k}" data-app-val="${v}" class="${app[k] === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
  const tokFields = [
    ['--rail-bg', 'Rail'],
    ['--bg', 'Canvas'],
    ['--panel', 'Panel'],
    ['--text', 'Text'],
    ['--accent', 'Accent'],
  ];
  const hexOf = v => (HEX6_RE.test(String(v || '').trim()) ? v.trim() : '#ff6b35');
  const darkThemes = list.filter(t => t.builtin && t.colorScheme === 'dark');
  const lightThemes = list.filter(t => t.builtin && t.colorScheme === 'light');
  const customThemes = list.filter(t => !t.builtin);
  const canStudio = typeof Hub.openStyleStudio === 'function';
  const skinMap = new Map(appearance.listSkins().map(s => [s.id, s.name]));
  const renderThemeCard = t => {
    const on = pref === t.id || (pref === 'system' && activeId === t.id);
    const tagHtml =
      pair.dark?.id === t.id && pair.light?.id === t.id
        ? '<span class="cust-pair-tag">Dual</span>'
        : pair.dark?.id === t.id
          ? '<span class="cust-pair-tag">Dark</span>'
          : pair.light?.id === t.id
            ? '<span class="cust-pair-tag">Light</span>'
            : '';
    return renderPackCard(t, {
      on,
      tagHtml,
      showRemix: canStudio,
      deleteBlockedReason: themes.deleteBlockedReason(t.id),
      skinName: t.appearance?.skin ? skinMap.get(t.appearance.skin) || t.appearance.skin : '',
    });
  };
  const renderGroup = (lbl, items) =>
    items.length
      ? `<div class="cust-th-group"><div class="cust-th-group-lbl">${lbl} (${items.length})</div><div class="cust-themes">${items.map(renderThemeCard).join('')}</div></div>`
      : '';

  const hasPackSurf = appearance.hasPackSurface();
  const activeSurf = appearance.activeSurface();
  const removedThemes = themes.removedBuiltinIds();

  body.innerHTML = `<section class="settings-sec"><div class="settings-sec-head"><h3>Theme Packs</h3><div class="row" style="gap:6px">${canStudio ? `<button type="button" class="btn sm primary" id="cu-open-studio">${icon('palette', 13)} Open Style Studio</button>` : ''}<button class="btn sm${pref === 'system' ? ' primary' : ''}" id="cu-sys">${icon('sliders', 13)} ${esc(pref === 'system' ? `Following system (${resolved.name})` : 'Follow system')}</button></div></div><div class="cust-pair"><span class="faint" style="font-size:12px;font-weight:600">Toggle pair</span><label class="cust-pair-pick">${icon('moon', 13)} Dark ${selHtml('cu-pair-dark', 'dark', pair.dark)}</label><label class="cust-pair-pick">${icon('sun', 13)} Light ${selHtml('cu-pair-light', 'light', pair.light)}</label></div>${
    removedThemes.length
      ? `<div class="cust-restore-bar" id="cu-th-restore-bar"><span class="muted">${removedThemes.length} built-in theme${removedThemes.length === 1 ? '' : 's'} deleted</span><button type="button" class="btn sm" id="cu-th-restore-all" data-theme-restore-all>Restore built-ins</button></div>`
      : ''
  }${renderGroup('Dark', darkThemes)}${renderGroup('Light', lightThemes)}${renderGroup('Custom', customThemes)}</section><section class="settings-sec"><div class="settings-sec-head"><h3>Workspace Look</h3><button type="button" class="btn ghost sm" id="cu-app-reset">${icon('rotate-ccw', 13)} Reset</button></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Layout</span><div class="seg">${appearance
    .listShells()
    .map(
      s =>
        `<button type="button" data-shell-pick="${esc(s.id)}" class="${app.shell === s.id ? 'on' : ''}">${esc(s.name)}</button>`,
    )
    .join(
      '',
    )}</div></div><div class="app-opt-row"><span class="app-opt-lbl">Surface</span><div class="row" style="gap:6px"><div class="seg">${
    hasPackSurf
      ? `<button type="button" data-skin-pick="pack" class="${activeSurf === 'pack' ? 'on' : ''}">Pack</button>`
      : ''
  }${appearance
    .listSkins()
    .map(
      s =>
        `<button type="button" data-skin-pick="${esc(s.id)}" class="${activeSurf === s.id ? 'on' : ''}">${esc(s.name)}</button>`,
    )
    .join(
      '',
    )}</div>${activeSurf === 'custom' ? '<span class="cust-pair-tag" title="Customized in Style Studio">Custom</span>' : ''}</div></div>${seg(
    'Density',
    'density',
    [
      ['compact', 'Compact'],
      ['comfortable', 'Default'],
      ['spacious', 'Spacious'],
    ],
  )}<div class="app-opt-row"><span class="app-opt-lbl">Accent</span><div class="accent-swatches">${ACCENT_SWATCHES.map(sw => `<button type="button" class="accent-sw${(app.accent || '') === sw.hex ? ' on' : ''}${sw.hex ? '' : ' is-def'}" data-accent-pick="${esc(sw.hex)}" title="${esc(sw.label)}" aria-label="Accent color: ${esc(sw.label)}" aria-pressed="${(app.accent || '') === sw.hex}"${sw.hex ? ` style="--sw:${esc(sw.hex)}"` : ''}></button>`).join('')}</div></div></div></section><section class="settings-sec"><button type="button" class="btn ghost sm cust-finetune-btn" id="cu-tok-toggle" aria-expanded="${st.tokOpen}">${icon('palette', 13)} ${st.tokOpen ? 'Hide custom pack studio' : 'Custom pack studio'}</button>${
    st.tokOpen
      ? `<div class="panel tok-editor"><div class="app-opts" style="margin-bottom:10px">${seg('Corners', 'radius', [
          ['sharp', 'Sharp'],
          ['rounded', 'Rounded'],
          ['soft', 'Soft'],
        ])}${seg('Text size', 'fontScale', [
          ['sm', 'Small'],
          ['md', 'Default'],
          ['lg', 'Large'],
        ])}</div><div class="tok-grid">${tokFields.map(([k, lbl]) => `<label class="tok-row"><span>${lbl}</span><input type="color" class="tok-swatch" data-tok-edit="${k}" value="${esc(hexOf(curTokens[k]))}"><code class="mono">${esc(curTokens[k] || '')}</code></label>`).join('')}</div><div class="row" style="margin-top:10px;gap:6px"><input class="input sm" id="cu-pack-name" style="flex:1;min-width:140px" placeholder="New pack name…"><button type="button" class="btn sm primary" id="cu-pack-save">Save pack</button><button type="button" class="btn sm ghost" id="cu-tok-clear">Reset tokens</button></div></div>`
      : ''
  }</section><section class="settings-sec"><div class="settings-sec-head"><h3>Performance</h3></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Graphics</span><div class="seg">${[
    ['full', 'Full'],
    ['low', 'Low'],
  ]
    .map(
      ([v, t]) =>
        `<button type="button" data-graphics-set="${v}" class="${graphicsMode() === v ? 'on' : ''}" aria-pressed="${graphicsMode() === v}">${t}</button>`,
    )
    .join(
      '',
    )}</div></div><p class="faint" style="font-size:12px;margin:2px 0 0">Low turns off animations, transitions, blur, shadows on dialogs and Style Pack effects such as glow, grain and liquid glass, so DevHub stays smooth on slower computers. Colours, fonts and layout don't change. Saved for this browser.</p></div></section><div class="settings-foot"><button class="btn sm" id="cu-th-imp">${icon('upload', 13)} Import pack…</button><button class="btn sm" id="cu-th-exp">${icon('download', 13)} Export pack</button></div>`;

  body.oninput = e => {
    const inp = e.target.closest('[data-tok-edit]');
    if (!inp) return;
    appearance.setLiveToken(inp.dataset.tokEdit, inp.value);
    const code = inp.nextElementSibling;
    if (code) code.textContent = inp.value;
  };
  body.onclick = async e => {
    const t = e.target;
    if (t.closest('#cu-open-studio')) {
      m.close();
      Hub.openStyleStudio?.('craft');
      return;
    }
    const remix = t.closest('[data-theme-remix]');
    if (remix) {
      appearance.selectPack(remix.dataset.themeRemix);
      m.close();
      Hub.openStyleStudio?.('craft');
      return;
    }
    const sh = t.closest('[data-shell-pick]');
    if (sh) {
      appearance.setShell(sh.dataset.shellPick);
      return rerender();
    }
    const sk = t.closest('[data-skin-pick]');
    if (sk) {
      if (sk.dataset.skinPick === 'pack') appearance.usePackSurface();
      else appearance.setSkin(sk.dataset.skinPick);
      return rerender();
    }
    if (t.closest('#cu-sys')) {
      appearance.selectPack('system');
      return rerender();
    }
    if (t.closest('#cu-th-restore-all') || t.closest('[data-theme-restore-all]')) {
      themes.setRemovedBuiltins([]);
      toast('Built-in themes restored');
      return rerender();
    }
    const del = t.closest('[data-theme-del]');
    if (del) {
      appearance.confirmDeletePack(del.dataset.themeDel, { onDone: () => rerender() });
      return;
    }
    const card = t.closest('[data-theme-pick]');
    if (card) {
      appearance.selectPack(card.dataset.themePick);
      return rerender();
    }
    const ao = t.closest('[data-app-set]');
    if (ao) {
      appearance.set({ [ao.dataset.appSet]: ao.dataset.appVal }, true);
      return rerender();
    }
    const sw = t.closest('[data-accent-pick]');
    if (sw) {
      appearance.set({ accent: sw.dataset.accentPick }, true);
      return rerender();
    }
    const gfx = t.closest('[data-graphics-set]');
    if (gfx) {
      setGraphicsMode(gfx.dataset.graphicsSet);
      themes.repaint();
      toast(gfx.dataset.graphicsSet === 'low' ? 'Low graphics on' : 'Full graphics on');
      return rerender();
    }
    if (t.closest('#cu-app-reset')) {
      confirmDialog({
        title: 'Reset style to defaults?',
        message: 'Restore the active theme, accent, surface, density, and custom tokens to defaults.',
        confirmLabel: 'Reset style',
        onConfirm: () => {
          const prev = appearance.snapshot();
          appearance.reset(true);
          rerender();
          toast('Style reset', null, {
            action: {
              label: 'Undo',
              run: () => {
                appearance.restore(prev);
                rerender();
              },
            },
          });
        },
      });
      return;
    }
    if (t.closest('#cu-tok-toggle')) {
      st.tokOpen = !st.tokOpen;
      return rerender();
    }
    if (t.closest('#cu-tok-clear')) {
      appearance.clearLiveTokens();
      toast('Tokens reset');
      return rerender();
    }
    if (t.closest('#cu-pack-save')) {
      const nm = $('#cu-pack-name', body)?.value || '';
      try {
        const saved = appearance.saveLivePack(nm);
        st.tokOpen = false;
        toast('Saved pack: ' + saved.name);
        rerender();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (t.closest('#cu-th-exp')) {
      const id = themes.activeId();
      download(`devhub-pack-${id}.json`, themes.exportPack(id, { appearanceState: appearance.get(), paired: true }));
      return toast('Theme pack exported');
    }
    if (t.closest('#cu-th-imp')) {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        const res = validatePack(f.text, { lenient: true });
        if (!res.ok) throw new Error(res.error);
        const applyImported = importOpts => {
          const th = themes.importTheme(f.text, true, importOpts);
          appearance.selectPack(th.id, { applyWorkspace: true });
          const warnings = th.warnings || [];
          toast(
            warnings.length
              ? `Imported ${th.name} with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
              : 'Imported & applied ' + th.name,
          );
          rerender();
          if (warnings.length) showImportWarnings(th.name, warnings);
        };

        const packCaps = inspectPackCapabilities(res.pack);
        if (packCaps.elevated.length) {
          openCapabilityReview(packCaps, {
            safeLabel: 'Import without custom CSS',
            trustLabel: 'Trust & enable custom CSS',
            onSafeAlternative: () => applyImported({ stripCustomCss: true }),
            onTrust: () => applyImported({ trustCustomCss: true }),
          });
          return;
        }
        applyImported({});
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  };
  body.onchange = e => {
    const sel = e.target;
    if (sel.id !== 'cu-pair-dark' && sel.id !== 'cu-pair-light') return;
    const scheme = sel.id === 'cu-pair-dark' ? 'dark' : 'light';
    const p = themes.setPreferred(scheme, sel.value);
    if (!p) return;
    if (pref !== 'system' && themes.resolvedTheme().colorScheme === scheme) themes.apply(sel.value, true);
    else toast(`${scheme === 'dark' ? 'Dark' : 'Light'} toggle set to ${p.name}`);
    rerender();
  };
}

/** Lists what lenient import dropped or adjusted, so pack authors can fix their JSON. */
function showImportWarnings(name, warnings) {
  const dlg = modal({ cls: 'data-dlg', label: 'Pack import warnings' });
  dlg.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>${esc(name)}: ${warnings.length} warning${warnings.length === 1 ? '' : 's'}</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close warnings">${icon('x')}</button></div><p class="muted" style="margin:0 0 10px">The pack was imported. These entries were skipped or adjusted:</p><ul class="imp-warn-list">${warnings
    .slice(0, 60)
    .map(w => `<li>${esc(w)}</li>`)
    .join(
      '',
    )}${warnings.length > 60 ? `<li>…and ${warnings.length - 60} more</li>` : ''}</ul><div class="dlg-actions"><button class="btn sm primary" data-close>OK</button></div></div>`;
}

function renderToolsSection(body, { rerender, getState, modal: m }) {
  const st = getState();
  const build = Hub.build || {};
  const tools = Hub.tools.filter(t => t.id !== 'home');
  const toolIds = new Set(tools.map(t => t.id));
  for (const id of [...st.selectedTools]) if (!toolIds.has(id)) st.selectedTools.delete(id);

  const kitsOrder = [
    ...new Set([...(build.kits || []), ...tools.map(t => t.kit)].filter(k => k && tools.some(t => t.kit === k))),
  ];
  if (st.kitFilter && !kitsOrder.includes(st.kitFilter)) st.kitFilter = '';

  const visibleIds = tools.filter(t => !Hub.isHidden(t.id)).map(t => t.id);
  const curVisKey = keyOfIds(visibleIds);
  const pins = Hub.store.get('pins', []);

  const bPresets = VIEW_PRESETS.map(p => ({
    id: 'builtin:' + p.id,
    rawId: p.id,
    name: p.name,
    builtin: true,
    tools: p.resolve(tools),
  })).filter(p => p.tools.length);
  const cPresets = readCustomPresets().map(p => ({
    id: 'custom:' + p.id,
    rawId: p.id,
    name: p.name,
    builtin: false,
    tools: p.tools.filter(id => toolIds.has(id)),
  }));
  const allPresets = [...bPresets, ...cPresets];
  const matched = allPresets.find(p => keyOfIds(p.tools) === curVisKey) || null;
  if (st.selectedPreset && st.selectedPreset !== '__custom__' && !allPresets.some(p => p.id === st.selectedPreset))
    st.selectedPreset = null;
  const curSelId = st.selectedPreset || (matched ? matched.id : '__custom__');
  const curSelObj = allPresets.find(p => p.id === curSelId) || null;

  const q = st.toolFilter.trim().toLowerCase();
  const filtered = tools.filter(
    t =>
      (!st.kitFilter || t.kit === st.kitFilter) &&
      (!q || `${t.name} ${t.id} ${t.group || ''} ${t.kit || ''} ${t.desc || ''}`.toLowerCase().includes(q)),
  );
  const fSelCount = filtered.filter(t => st.selectedTools.has(t.id)).length;
  const allFSel = filtered.length > 0 && fSelCount === filtered.length;
  const selCount = st.selectedTools.size;
  const hasBuilder = Boolean(Hub.openToolBuilder && Hub.customTools);
  const opt = p =>
    `<option value="${esc(p.id)}"${curSelId === p.id ? ' selected' : ''}>${esc(p.name)} (${p.tools.length})${keyOfIds(p.tools) === curVisKey ? ' · active' : ''}</option>`;
  const kitLabel = k => KIT_LABELS[k] || tools.find(t => t.kit === k)?.group || k;
  const removedBuiltins = Hub.removedBuiltinTools();

  body.innerHTML = `<div class="cust-tools-top"><div class="input-ic cust-tl-search">${icon('search', 14)}<input class="input sm" id="cu-tl-q" placeholder="Filter tools…" aria-label="Filter tools" value="${esc(st.toolFilter)}"></div>${hasBuilder ? `<button type="button" class="btn sm ghost" id="cu-tool-imp" title="Add a single custom or exported tool (.json)">${icon('upload', 13)} Import tool</button><button type="button" class="btn sm primary" id="cu-tool-new">${icon('plus', 13)} New tool</button>` : ''}</div><div class="cust-tools-presets"><span class="cust-presets-lbl">Preset</span><select class="input sm" id="cu-preset-sel" aria-label="Tool visibility preset">${!matched || curSelId === '__custom__' ? `<option value="__custom__"${curSelId === '__custom__' ? ' selected' : ''}>Custom (${visibleIds.length})</option>` : ''}<optgroup label="Built-in">${bPresets.map(opt).join('')}</optgroup>${cPresets.length ? `<optgroup label="Saved">${cPresets.map(opt).join('')}</optgroup>` : ''}</select><button class="btn sm" id="cu-preset-apply" ${curSelId === '__custom__' ? 'disabled' : ''}>Apply</button><button class="btn sm" id="cu-preset-save">${icon('plus', 13)} Save</button>${curSelObj && !curSelObj.builtin ? `<button class="btn sm ghost danger icon" id="cu-preset-del" title="Delete preset" aria-label="Delete preset ${esc(curSelObj.name)}">${icon('trash', 13)}</button>` : ''}</div>${st.savingPreset ? `<div class="row" style="margin-bottom:8px;gap:6px"><input class="input sm" id="cu-preset-name" style="flex:1;min-width:160px" placeholder="Preset name…" aria-label="Preset name"><button class="btn sm primary" id="cu-preset-save-ok">Save</button><button class="btn sm ghost" id="cu-preset-save-cancel">Cancel</button></div>` : ''}${
    kitsOrder.length > 1
      ? `<div class="cust-kits"><button class="cust-kit${st.kitFilter === '' ? ' on' : ''}" data-kit-filter="">All</button>${kitsOrder
          .map(k => {
            const inK = tools.filter(t => t.kit === k);
            return `<button class="cust-kit${st.kitFilter === k ? ' on' : ''}" data-kit-filter="${esc(k)}">${esc(kitLabel(k))} <span>${inK.filter(t => !Hub.isHidden(t.id)).length}/${inK.length}</span></button>`;
          })
          .join('')}</div>`
      : ''
  }${
    removedBuiltins.length
      ? `<div class="cust-restore-bar" id="cu-tl-restore-bar"><span class="muted">${removedBuiltins.length} built-in tool${removedBuiltins.length === 1 ? '' : 's'} deleted</span><button type="button" class="btn sm" id="cu-tl-restore-all" data-tl-restore-all>Restore built-ins</button></div>`
      : ''
  }<div class="cust-bulk"><label class="check"><input type="checkbox" id="cu-sel-all" ${allFSel ? 'checked' : ''} ${filtered.length ? '' : 'disabled'}> <span>Select all (${filtered.length})</span></label><div class="spacer"></div>${
    selCount
      ? `<button class="btn sm" id="cu-sel-show">${icon('eye', 13)} Show (${selCount})</button><button class="btn sm" id="cu-sel-hide">${icon('eye-off', 13)} Hide (${selCount})</button><button class="btn sm danger" id="cu-sel-del">${icon('trash', 13)} Delete (${selCount})</button><button class="btn ghost sm" id="cu-sel-clr">Clear</button>`
      : `<span class="muted" id="cu-tl-count">${visibleIds.length} / ${tools.length} shown</span>`
  }</div><div class="cust-tool-list">${
    filtered
      .map(t => {
        const hidden = Hub.isHidden(t.id),
          pinned = pins.includes(t.id),
          checked = st.selectedTools.has(t.id);
        return `<div class="cust-tool${hidden ? ' off' : ''}${checked ? ' sel' : ''}" data-tl-row="${esc(t.id)}"><input type="checkbox" class="cust-tl-chk" data-tl-sel="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${checked ? 'checked' : ''}><div class="cust-tool-ic">${icon(t.icon, 14)}</div><div class="cust-tool-info"><b>${esc(t.name)}</b><span>${esc(t.group || '')}</span>${t.custom ? '<span class="cust-pair-tag">Custom</span>' : ''}</div><div class="cust-row-acts"><button type="button" class="btn ghost sm icon${pinned ? ' on' : ''}" data-tl-pin="${esc(t.id)}" title="${pinned ? 'Unpin' : 'Pin'}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${esc(t.name)}" aria-pressed="${pinned}">${icon(pinned ? 'star-fill' : 'star', 13)}</button><details class="cust-more"><summary class="btn ghost sm icon" title="More actions" aria-label="More actions for ${esc(t.name)}">${icon('more', 13)}</summary><div class="cust-more-pop">${t.custom && hasBuilder ? `<button type="button" class="cust-more-item" data-tl-edit="${esc(t.id)}" aria-label="Edit ${esc(t.name)}">${icon('sliders', 13)}<span>Edit tool</span></button>` : ''}${hasBuilder ? `<button type="button" class="cust-more-item" data-tl-exp="${esc(t.id)}" aria-label="Export ${esc(t.name)} JSON">${icon('download', 13)}<span>Export JSON</span></button>` : ''}<button type="button" class="cust-more-item danger" data-tl-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">${icon('trash', 13)}<span>Delete tool</span></button></div></details></div><button type="button" class="cust-vis${hidden ? '' : ' on'}" data-tl-vis="${esc(t.id)}" aria-pressed="${!hidden}"><span class="cust-vis-dot"></span>${hidden ? 'Hidden' : 'Shown'}</button></div>`;
      })
      .join('') || '<div class="muted" style="padding:14px;text-align:center">No tools match.</div>'
  }</div><div class="settings-foot"><button class="btn sm" id="cu-pf-exp" title="Save theme, pins, layout & visible tools to restore in another browser">${icon('download', 13)} Export setup</button><button class="btn sm" id="cu-pf-imp" title="Restore a saved DevHub setup profile (.json) in this browser">${icon('upload', 13)} Restore setup…</button><div class="spacer"></div><span class="faint" style="font-size:11.5px">Setup profile: theme, pins &amp; visible tools</span></div><details class="cust-adv-build" id="cu-adv-build"${st.advBuildOpen ? ' open' : ''}><summary>Advanced: Custom HTML build (CLI)</summary><div class="cust-adv-build-body"><p class="muted"><b>Export setup</b> transfers your preferences between browsers. <b>Build config</b> (<code>devhub.config.json</code>) is for compiling a smaller standalone <code>DevHub.html</code> from source with only your chosen tools.</p><div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" id="cu-cfg-exp">${icon('code', 13)} Download devhub.config.json</button><code class="mono cust-cmd">npm run devhub -- build --config devhub.config.json</code><button type="button" class="btn ghost sm icon" id="cu-copy-cmd" title="Copy command" aria-label="Copy build command">${icon('copy', 12)}</button></div></div></details>`;

  const pSel = $('#cu-preset-sel', body);
  if (pSel) pSel.value = curSelId;
  const selAll = $('#cu-sel-all', body);
  if (selAll) selAll.indeterminate = fSelCount > 0 && !allFSel;
  const advBuild = $('#cu-adv-build', body);
  if (advBuild)
    advBuild.addEventListener('toggle', () => {
      st.advBuildOpen = advBuild.open;
      if (advBuild.open) advBuild.scrollIntoView({ block: 'nearest' });
    });

  const commitPreset = () => {
    const nmIn = $('#cu-preset-name', body);
    const name = (nmIn?.value || '').trim();
    if (!name) {
      toast('Enter a preset name', 'error');
      return nmIn?.focus();
    }
    const list = readCustomPresets();
    const ex = list.find(p => p.name.toLowerCase() === name.toLowerCase());
    const id = ex
      ? ex.id
      : `${
          name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'p'
        }-${Date.now().toString(36)}`;
    writeCustomPresets([...list.filter(p => p.id !== id), { id, name, tools: visibleIds }]);
    st.savingPreset = false;
    st.selectedPreset = 'custom:' + id;
    toast(`Saved preset "${name}"`);
    rerender();
  };
  if (st.savingPreset) {
    $('#cu-preset-name', body).onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitPreset();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        st.savingPreset = false;
        rerender();
      }
    };
  }
  body.oninput = e => {
    if (e.target.id !== 'cu-tl-q') return;
    st.toolFilter = e.target.value;
    const pos = e.target.selectionStart;
    rerender();
    const next = $('#cu-tl-q', m.box);
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  };
  body.onchange = e => {
    const t = e.target;
    if (t.id === 'cu-preset-sel') {
      st.selectedPreset = t.value;
      return rerender();
    }
    if (t.id === 'cu-sel-all') {
      filtered.forEach(x => (allFSel ? st.selectedTools.delete(x.id) : st.selectedTools.add(x.id)));
      return rerender();
    }
    if (t.dataset.tlSel) {
      if (t.checked) st.selectedTools.add(t.dataset.tlSel);
      else st.selectedTools.delete(t.dataset.tlSel);
      rerender();
    }
  };
  body.onclick = async e => {
    const t = e.target;
    if (t.closest('#cu-tool-new') && Hub.openToolBuilder) {
      Hub.openToolBuilder(null, { onSaved: () => rerender() });
      return;
    }
    if (t.closest('#cu-tool-imp') && Hub.openToolImportFlow) {
      await Hub.openToolImportFlow({ onImported: () => rerender() });
      return;
    }
    const ed = t.closest('[data-tl-edit]');
    if (ed && Hub.openToolBuilder) {
      Hub.openToolBuilder(ed.dataset.tlEdit, { onSaved: () => rerender() });
      return;
    }
    const expTool = t.closest('[data-tl-exp]');
    if (expTool && Hub.customTools) {
      const id = expTool.dataset.tlExp;
      download(`devhub-tool-${id}.json`, Hub.customTools.exportTool(id));
      return toast('Tool exported');
    }
    // Delete tools for good after a confirmation. Built-in tools can be restored via "Restore built-ins".
    const confirmDeleteTools = ids => {
      const entries = ids.map(id => Hub.byId[id]).filter(x => x && x.id !== 'home' && (x.builtin || x.custom));
      if (!entries.length) return;
      const one = entries.length === 1;
      const hasBuiltin = entries.some(x => x.builtin);
      const hasCustom = entries.some(x => x.custom);
      const what = one ? entries[0].name || entries[0].id : `${entries.length} tools`;
      const hint =
        hasBuiltin && !hasCustom
          ? `You can bring ${one ? 'it' : 'them'} back anytime with "Restore built-ins" at the top of Customize → Tools.`
          : hasCustom && !hasBuiltin
            ? `To keep a copy first, use ⋯ → Export tool JSON before deleting.`
            : `Built-in tools can be brought back with "Restore built-ins"; for custom tools, use ⋯ → Export tool JSON first.`;
      confirmDialog({
        title: `Delete ${what}?`,
        message: `${one ? 'This tool' : 'These tools'} will be removed from DevHub. ${hint}`,
        confirmLabel: one ? 'Delete tool' : `Delete ${entries.length} tools`,
        onConfirm: () => {
          let total = 0;
          for (const x of entries) {
            const ok = x.custom ? Hub.customTools?.remove(x.id) : Hub.removeBuiltinTool(x.id);
            if (ok) {
              st.selectedTools.delete(x.id);
              total++;
            }
          }
          st.selectedPreset = null;
          if (total) toast(one ? `Deleted ${what}` : `Deleted ${total} tool${total === 1 ? '' : 's'}`);
          rerender();
        },
      });
    };
    if (t.closest('#cu-tl-restore-all') || t.closest('[data-tl-restore-all]')) {
      const rest = Hub.removedBuiltinTools();
      rest.forEach(x => Hub.readdBuiltinTool(x.id));
      Hub.syncBuiltinTools();
      toast(`Restored ${rest.length} built-in tool${rest.length === 1 ? '' : 's'}`);
      return rerender();
    }
    const delTool = t.closest('[data-tl-del]');
    if (delTool) return confirmDeleteTools([delTool.dataset.tlDel]);
    if (t.closest('#cu-copy-cmd')) return Hub.copy('npm run devhub -- build --config devhub.config.json');
    if (t.closest('#cu-preset-apply') && curSelObj) {
      Hub.setVisibleOnly(curSelObj.tools);
      st.selectedTools.clear();
      st.selectedPreset = null;
      toast(`Applied: ${curSelObj.name}`);
      return rerender();
    }
    if (t.closest('#cu-preset-save')) {
      st.savingPreset = !st.savingPreset;
      rerender();
      if (st.savingPreset) $('#cu-preset-name', m.box)?.focus();
      return;
    }
    if (t.closest('#cu-preset-del') && curSelObj && !curSelObj.builtin) {
      writeCustomPresets(readCustomPresets().filter(p => p.id !== curSelObj.rawId));
      st.selectedPreset = null;
      toast('Deleted ' + curSelObj.name);
      return rerender();
    }
    if (t.closest('#cu-preset-save-ok')) return commitPreset();
    if (t.closest('#cu-preset-save-cancel')) {
      st.savingPreset = false;
      return rerender();
    }
    const kit = t.closest('[data-kit-filter]');
    if (kit) {
      st.kitFilter = kit.dataset.kitFilter || '';
      return rerender();
    }
    if (t.closest('#cu-sel-del')) return confirmDeleteTools([...st.selectedTools]);
    if (t.closest('#cu-sel-show') || t.closest('#cu-sel-hide')) {
      const hide = !!t.closest('#cu-sel-hide'),
        ids = [...st.selectedTools];
      if (!ids.length) return;
      Hub.setManyHidden(ids, hide);
      st.selectedTools.clear();
      st.selectedPreset = null;
      toast(`${hide ? 'Hid' : 'Shown'} ${ids.length}`);
      return rerender();
    }
    if (t.closest('#cu-sel-clr')) {
      st.selectedTools.clear();
      return rerender();
    }
    const vis = t.closest('[data-tl-vis]');
    if (vis) {
      st.selectedPreset = null;
      Hub.setHidden(vis.dataset.tlVis, !Hub.isHidden(vis.dataset.tlVis));
      return rerender();
    }
    const pin = t.closest('[data-tl-pin]');
    if (pin) {
      Hub.togglePin(pin.dataset.tlPin);
      return rerender();
    }
    if (t.closest('#cu-pf-exp')) {
      download(`devhub-profile-${todayStr()}.json`, Hub.exportProfile());
      return toast('Profile exported');
    }
    if (t.closest('#cu-pf-imp')) {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        Hub.importProfile(f.text);
        st.selectedPreset = null;
        st.selectedTools.clear();
        toast('Profile imported');
        rerender();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (t.closest('#cu-cfg-exp')) {
      download('devhub.config.json', Hub.exportBuildConfig());
      return toast('Build config exported');
    }
    const row = t.closest('[data-tl-row]');
    if (row && !t.closest('button,input,a,label,details,summary')) {
      const id = row.dataset.tlRow;
      if (st.selectedTools.has(id)) st.selectedTools.delete(id);
      else st.selectedTools.add(id);
      rerender();
    }
  };
}

function renderLayoutSection(body, { rerender }) {
  const app = appearance.get(),
    mods = getHomeModules(),
    modIds = mods.map(m => m.id);
  body.innerHTML = `<section class="settings-sec"><div class="settings-sec-head"><h3>Sidebar</h3></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Width</span><div class="seg">${[
    ['expanded', 'Expanded'],
    ['compact', 'Compact'],
    ['collapsed', 'Icon rail'],
  ]
    .map(([v, t]) => `<button type="button" data-sb-mode="${v}" class="${app.sidebar === v ? 'on' : ''}">${t}</button>`)
    .join(
      '',
    )}</div></div><div class="app-opt-row"><span class="app-opt-lbl">Nav groups</span><div class="row" style="gap:6px"><button type="button" class="btn sm" id="cu-nav-exp">Expand all</button><button type="button" class="btn sm" id="cu-nav-col">Collapse all</button></div></div></div></section><section class="settings-sec"><div class="settings-sec-head"><h3>Home Slots</h3><button type="button" class="btn ghost sm" id="cu-hm-reset">${icon('rotate-ccw', 13)} Reset</button></div><div class="layout-mod-list">${mods
    .map((mod, idx) => {
      const hidden = homeLayout.isHidden(mod.id);
      const curSpan = homeLayout.spanOf(mod.id, 'auto');
      return `<div class="layout-mod-row${hidden ? ' off' : ''}"><div class="layout-mod-info"><b>${esc(mod.title)}</b>${mod.desc ? `<span>${esc(mod.desc)}</span>` : ''}</div><select class="input sm layout-mod-span" data-hm-span="${esc(mod.id)}" aria-label="${esc(mod.title)} width" title="Slot width">${[
        ['auto', 'Auto'],
        ['full', 'Full'],
        ['half', '1/2'],
        ['third', '1/3'],
      ]
        .map(([v, lbl]) => `<option value="${v}"${curSpan === v ? ' selected' : ''}>${lbl}</option>`)
        .join(
          '',
        )}</select><button type="button" class="btn ghost sm icon" data-hm-mv="-1" data-hm-id="${esc(mod.id)}" title="Move ${esc(mod.title)} up" aria-label="Move ${esc(mod.title)} up" ${idx === 0 ? 'disabled' : ''}>${icon('chevron-up', 14)}</button><button type="button" class="btn ghost sm icon" data-hm-mv="1" data-hm-id="${esc(mod.id)}" title="Move ${esc(mod.title)} down" aria-label="Move ${esc(mod.title)} down" ${idx === mods.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 14)}</button><button type="button" class="cust-vis${hidden ? '' : ' on'}" data-hm-vis="${esc(mod.id)}" aria-pressed="${!hidden}"><span class="cust-vis-dot"></span>${hidden ? 'Hidden' : 'Shown'}</button></div>`;
    })
    .join('')}</div></section>`;

  body.onchange = e => {
    const sp = e.target.closest('[data-hm-span]');
    if (sp) {
      homeLayout.setSpan(sp.dataset.hmSpan, sp.value);
      rerender();
    }
  };

  body.onclick = e => {
    const t = e.target;
    const sb = t.closest('[data-sb-mode]');
    if (sb) {
      appearance.set({ sidebar: sb.dataset.sbMode }, true);
      return rerender();
    }
    if (t.closest('#cu-nav-exp')) {
      Hub.store.set('nav-collapsed', []);
      Hub.refreshNav();
      return toast('All groups expanded');
    }
    if (t.closest('#cu-nav-col')) {
      Hub.store.set('nav-collapsed', [
        ...new Set(
          Hub.visibleTools()
            .map(x => x.group)
            .filter(Boolean),
        ),
      ]);
      Hub.refreshNav();
      return toast('All groups collapsed');
    }
    const mv = t.closest('[data-hm-mv]');
    if (mv) {
      homeLayout.move(mv.dataset.hmId, Number(mv.dataset.hmMv), modIds);
      return rerender();
    }
    const vis = t.closest('[data-hm-vis]');
    if (vis) {
      homeLayout.setHidden(vis.dataset.hmVis, !homeLayout.isHidden(vis.dataset.hmVis));
      return rerender();
    }
    if (t.closest('#cu-hm-reset')) {
      confirmDialog({
        title: 'Reset Home slots?',
        message: 'Restore the default Home slot order, visibility, and column spans.',
        confirmLabel: 'Reset layout',
        onConfirm: () => {
          const prev = homeLayout.get();
          homeLayout.reset();
          rerender();
          toast('Home layout reset', null, {
            action: {
              label: 'Undo',
              run: () => {
                homeLayout.set(prev);
                rerender();
              },
            },
          });
        },
      });
    }
  };
}

function renderConnectionSection(body, { rerender, getState }) {
  const st = getState();
  const isOff = connection.isOffline(),
    canToggle = connection.canToggleOnline(),
    buildMode = connection.buildMode(),
    hosts = connection.allowedHosts(),
    adapters = connection.listAdapters(),
    activeId = connection.activeAdapterId(),
    activeAdapter = connection.activeAdapter(),
    f = dataFile,
    lb = lastBackup();
  const renderCard = a => {
    const isAct = a.id === activeId,
      lbl = typeof a.statusLabel === 'function' ? a.statusLabel() : '',
      cfgLbl = st.openAdapterCfg === a.id ? 'Close' : a.status() === 'connected' ? 'Configure' : 'Set up';
    return `<div class="panel cust-adapter${isAct ? ' on' : ''}"><div class="row"><b>${esc(a.name)}</b>${isAct ? '<span class="chip ok">Active</span>' : ''}${lbl ? `<span class="faint" style="font-size:12px">${esc(lbl)}</span>` : ''}<div class="spacer"></div><button class="btn sm" data-ad-cfg="${esc(a.id)}">${cfgLbl}</button>${!isAct && a.status() === 'connected' ? `<button class="btn sm" data-ad-use="${esc(a.id)}">Use</button>` : ''}</div><div class="cust-ad-cfg" data-ad-host="${esc(a.id)}"></div></div>`;
  };
  const remotePrimary = adapters.filter(a => a.id === 'gist'),
    advAdapters = adapters.filter(a => a.id !== 'file' && a.id !== 'gist');
  body.innerHTML = `<div class="cust-net-card${isOff ? '' : ' online'}"><div class="cust-net-ic">${icon(isOff ? 'shield' : buildMode === 'allowlist' ? 'wifi' : 'cloud', 17)}</div><div class="cust-net-meta"><b>${!canToggle ? 'Locked offline' : isOff ? 'Offline mode' : 'Online mode'}</b><div class="muted">${!canToggle ? 'Network access disabled.' : isOff ? 'Outbound requests blocked.' : 'Cloud sync allowed.'}</div></div><div class="row" style="gap:8px;flex:none">${!isOff && activeAdapter?.kind === 'remote' && activeAdapter.status() === 'connected' ? `<button class="btn sm" id="cu-sync-now">${icon('refresh', 13)} Sync</button>` : ''}${canToggle ? `<button type="button" role="switch" aria-checked="${!isOff}" class="cust-switch${!isOff ? ' on' : ''}" id="cu-net-toggle"><span class="cust-switch-track"><span class="cust-switch-thumb"></span></span><span>${isOff ? 'Offline' : 'Online'}</span></button>` : '<span class="chip">Locked</span>'}</div></div><section class="settings-sec"><div class="settings-sec-head"><h3>Where your data lives</h3>${statusHTML(false)}</div><div class="panel" style="padding:12px 14px;margin-bottom:0"><div class="row" style="gap:8px;flex-wrap:wrap">${f.supported ? (f.status === 'none' ? `<button class="btn sm" data-storage="link">${icon('link', 13)} Create file…</button><button class="btn sm" data-storage="open">${icon('file', 13)} Open file…</button>` : `<button class="btn sm" data-storage="open">${icon('file', 13)} Switch…</button><button class="btn sm ghost" data-storage="unlink">Unlink</button>`) : '<span class="muted" style="font-size:12.5px">Direct file link needs Chrome or Edge.</span>'}<div class="spacer"></div><button class="btn sm" id="cu-bk-exp">${icon('download', 13)} Export backup</button><button class="btn sm" id="cu-bk-imp">${icon('upload', 13)} Import…</button></div><div class="faint" style="font-size:12px;margin-top:8px">Backup: tasks, notes, snippets &amp; packs · ${lb ? 'Last backup ' + esc(relTime(lb)) : 'No backup yet'}</div></div></section>${remotePrimary.length ? `<section class="settings-sec"><div class="settings-sec-head"><h3>Cloud Sync</h3></div>${remotePrimary.map(renderCard).join('')}</section>` : ''}<button type="button" class="btn ghost sm cust-adv-btn" id="cu-adv-toggle" aria-expanded="${st.advancedSyncOpen}">${icon('sliders', 13)} <span>${st.advancedSyncOpen ? 'Hide' : 'Show'} advanced</span></button>${st.advancedSyncOpen ? `<div class="cust-adv-body">${advAdapters.map(renderCard).join('')}<div class="panel cust-tech"><div class="kv" style="grid-template-columns:120px 1fr;gap:6px 12px"><div class="k">Network guard</div><div class="v">${connection.isNetworkGuarded() ? 'Active' : 'Off'}</div><div class="k">Build policy</div><div class="v">${esc(buildMode)}</div>${buildMode === 'allowlist' ? `<div class="k">Allowed hosts</div><div class="v">${esc(hosts.join(', ') || 'none')}</div>` : ''}</div></div></div>` : ''}<div class="settings-about"><span>v${esc(VERSION)} · ${esc(Hub.build?.preset || 'dev')} · ${Hub.tools.length - 1} tools</span>${REPO_URL ? `<a href="${esc(REPO_URL)}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>` : ''}</div>`;

  body.onclick = e => {
    const t = e.target;
    if (t.closest('#cu-net-toggle')) {
      Hub.toggleOnlineWithConfirm(() => rerender());
      return;
    }
    if (t.closest('#cu-adv-toggle')) {
      st.advancedSyncOpen = !st.advancedSyncOpen;
      return rerender();
    }
    if (t.closest('#cu-sync-now')) return connection.syncNow(true);
    if (t.closest('#cu-bk-exp')) return exportBackup();
    if (t.closest('#cu-bk-imp')) return importBackup();
    const use = t.closest('[data-ad-use]');
    if (use) {
      const id = use.dataset.adUse;
      const a = connection.getAdapter(id);
      const finishUse = () => {
        connection.setActiveAdapter(id);
        toast('Active sync: ' + (a?.name || id));
        rerender();
      };
      if (a?.kind === 'remote' && connection.isOffline() && connection.canToggleOnline()) {
        Hub.confirmGoOnline(finishUse, {
          title: 'Switch to Online mode?',
          message: `Activating ${a.name} requires Online mode so DevHub can sync with your configured endpoint. Sensitive tool inputs stay local and are never sent automatically.`,
          confirmLabel: 'Go Online & use',
          notify: false,
        });
        return;
      }
      return finishUse();
    }
    const cfg = t.closest('[data-ad-cfg]');
    if (cfg) {
      const id = cfg.dataset.adCfg;
      st.openAdapterCfg = st.openAdapterCfg === id ? null : id;
      if (st.openAdapterCfg && id !== 'file' && id !== 'gist') st.advancedSyncOpen = true;
      rerender();
    }
  };
  if (st.openAdapterCfg) {
    const a = connection.getAdapter(st.openAdapterCfg);
    const host = $(`[data-ad-host="${CSS.escape(st.openAdapterCfg)}"]`, body);
    a?.configure?.(host, {
      onDone: () => {
        st.openAdapterCfg = null;
        rerender();
      },
    });
  }
}

export function initCustomizeUI() {
  Hub.openCustomize = openCustomizeDialog;
  Hub.openSettings = openCustomizeDialog;
  Hub.registerSettingsSection({
    id: 'themes',
    label: 'Appearance',
    icon: 'palette',
    order: 10,
    render: renderAppearanceSection,
  });
  Hub.registerSettingsSection({ id: 'tools', label: 'Tools', icon: 'layers', order: 20, render: renderToolsSection });
  Hub.registerSettingsSection({
    id: 'layout',
    label: 'Workspace',
    icon: 'layout',
    order: 30,
    render: renderLayoutSection,
  });
  Hub.registerSettingsSection({
    id: 'connection',
    label: 'Data & Sync',
    icon: 'db',
    order: 40,
    render: renderConnectionSection,
  });
  $('#customize')?.addEventListener('click', () => openCustomizeDialog('themes'));
  Hub.paletteSources.push(() => [
    {
      section: 'Actions',
      label: 'Customize DevHub',
      icon: 'sliders',
      kw: 'theme kit tool hide customize config profile sync settings',
      run: () => openCustomizeDialog('themes'),
    },
    {
      section: 'Actions',
      label: 'Switch color theme or style',
      icon: 'palette',
      kw: 'theme nord catppuccin solarized high contrast dark light density surface braun retro crt swiss performance graphics low slow animation motion',
      run: () => openCustomizeDialog('themes'),
    },
    {
      section: 'Actions',
      label: 'Safe style reset',
      icon: 'shield',
      kw: 'safe mode reset custom css recovery style',
      run: () => {
        setSafeStyleMode(false);
        appearance.reset(true);
        toast('Styles reset to defaults');
      },
    },
    {
      section: 'Actions',
      label: 'Home & layout settings',
      icon: 'layout',
      kw: 'home widgets modules sidebar rail layout',
      run: () => openCustomizeDialog('layout'),
    },
    {
      section: 'Actions',
      label: 'Data & sync settings',
      icon: 'wifi',
      kw: 'connection sync gist webdav rest offline online backup storage',
      run: () => openCustomizeDialog('connection'),
    },
    ...(connection.canToggleOnline()
      ? [
          {
            section: 'Actions',
            label: connection.isOffline() ? 'Switch to Online mode' : 'Switch to Offline mode',
            icon: connection.isOffline() ? 'cloud' : 'shield',
            kw: 'offline online network privacy sync toggle',
            run: () => Hub.toggleOnlineWithConfirm(),
          },
        ]
      : []),
  ]);
}
