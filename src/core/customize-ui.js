/* Unified, extensible Settings hub. */
import Hub from './hub.js';
import { $, esc, todayStr, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile, confirmDialog } from './ui.js';
import { themes } from './themes.js';
import { validatePack } from './theme-schema.js';
import { compileColor, isColorExpr } from './pack-v3.js';
import { appearance, homeLayout, ACCENT_SWATCHES } from './appearance.js';
import { openStyleStudio } from './style-studio.js';
import { setSafeStyleMode } from './pack-engine.js';
import { connection } from './connection.js';
import { statusHTML, exportBackup, importBackup, lastBackup } from './storage-ui.js';
import { dataFile } from './storage.js';
import { VERSION, REPO_URL } from './version.js';
import { getHomeModules } from './home.js';

const PRESETS_KEY = 'custom-presets';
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
    helpOpen: false,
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
    m.box.innerHTML = `<div class="settings-shell"><aside class="settings-rail"><div class="settings-brand"><b>Customize DevHub</b></div><nav class="settings-nav" id="cu-tabs">${secs.map(s => `<button type="button" data-tab="${esc(s.id)}" class="${tab === s.id ? 'on' : ''}">${icon(s.icon || 'sliders', 15)}<span>${esc(s.label)}</span></button>`).join('')}</nav></aside><div class="settings-main"><div class="settings-head"><h2>${esc(cur ? cur.label : 'Settings')}</h2><div class="spacer"></div><button class="btn ghost sm icon" data-close title="Close">${icon('x')}</button></div><div class="settings-body" id="cu-body"></div></div></div>`;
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
  const hexOf = v => (/^#[0-9a-fA-F]{6}$/.test(String(v || '').trim()) ? v.trim() : '#ff6b35');
  const darkThemes = list.filter(t => t.builtin && t.colorScheme === 'dark');
  const lightThemes = list.filter(t => t.builtin && t.colorScheme === 'light');
  const customThemes = list.filter(t => !t.builtin);
  const renderThemeCard = t => {
    const on = pref === t.id || (pref === 'system' && activeId === t.id);
    const tag =
      pair.dark?.id === t.id && pair.light?.id === t.id
        ? '<span class="cust-pair-tag">Dual</span>'
        : pair.dark?.id === t.id
          ? '<span class="cust-pair-tag">Dark</span>'
          : pair.light?.id === t.id
            ? '<span class="cust-pair-tag">Light</span>'
            : '';
    const tk = t.tokens || t.schemes?.dark?.tokens || t.schemes?.light?.tokens || {};
    // v3 token values can be palette expressions ({teal}, mix(...)); resolve them for the swatch.
    const pal = { ...(t.palette || {}), ...(t.schemes?.[t.colorScheme === 'light' ? 'light' : 'dark']?.palette || {}) };
    const tv = (v, fb) => (v ? (isColorExpr(v) ? compileColor(v, pal) || fb : v) : fb);
    const rail = tv(tk['--rail-bg'] || tk['--bg2'], '#1b1d21');
    const bg = tv(tk['--bg'], '#131518');
    const panel = tv(tk['--panel'], '#1a1d22');
    const acc = tv(tk['--accent'], '#ff6b35');
    const isDual = Boolean(t.schemes?.dark && t.schemes?.light);
    const altBg = isDual ? tv(t.schemes.light?.tokens?.['--bg'], '#f2f0ea') : '';
    const ENCLOSURE_LABELS = {
      beveled: 'Beveled',
      wireframe: 'Wireframe',
      'hard-offset': 'Editorial',
      frosted: 'Frosted',
      'inset-tray': 'Modules',
    };
    const traitLbl = t.materials?.enclosure
      ? ENCLOSURE_LABELS[t.materials.enclosure] || t.materials.enclosure
      : t.appearance?.skin
        ? appearance.listSkins().find(s => s.id === t.appearance.skin)?.name || t.appearance.skin
        : '';
    const subMeta = `${isDual ? 'light + dark' : t.colorScheme}${traitLbl ? ` · ${traitLbl}` : ''}${t.builtin ? '' : ' · custom'}`;
    return `<div class="cust-theme${on ? ' on' : ''}" data-theme-pick="${esc(t.id)}"><div class="cust-preview${isDual ? ' cust-preview-dual' : ''}" style="--pr-rail:${esc(rail)};--pr-bg:${esc(bg)};--pr-panel:${esc(panel)};--pr-acc:${esc(acc)}${altBg ? `;--pr-alt-bg:${esc(altBg)}` : ''}"><span class="cust-preview-rail"></span><span class="cust-preview-main"><i class="cust-preview-bar"></i><i class="cust-preview-panel"></i></span></div><div class="cust-theme-meta"><b>${esc(t.name)}</b><span>${esc(subMeta)}</span></div><div class="cust-th-acts">${tag}<button class="btn ghost sm icon cust-th-act" data-theme-remix="${esc(t.id)}" title="Remix in Style Studio">${icon('sliders', 12)}</button><button class="btn ghost sm icon danger cust-th-del" data-theme-del="${esc(t.id)}" title="${themes.deleteBlockedReason(t.id) ? 'Can&#39;t delete: DevHub needs at least one dark and one light theme' : 'Delete pack'}">${icon('trash', 13)}</button></div></div>`;
  };
  const renderGroup = (lbl, items) =>
    items.length
      ? `<div class="cust-th-group"><div class="cust-th-group-lbl">${lbl} (${items.length})</div><div class="cust-themes">${items.map(renderThemeCard).join('')}</div></div>`
      : '';

  const hasPackSurf = appearance.hasPackSurface();
  const activeSurf = appearance.activeSurface();

  body.innerHTML = `<section class="settings-sec"><div class="settings-sec-head"><h3>Theme Packs</h3><div class="row" style="gap:6px"><button type="button" class="btn sm primary" id="cu-open-studio">${icon('palette', 13)} Open Style Studio</button><button class="btn sm${pref === 'system' ? ' primary' : ''}" id="cu-sys">${icon('sliders', 13)} ${esc(pref === 'system' ? `Following system (${resolved.name})` : 'Follow system')}</button></div></div><div class="cust-pair"><span class="faint" style="font-size:12px;font-weight:600">Toggle pair</span><label class="cust-pair-pick">${icon('moon', 13)} Dark ${selHtml('cu-pair-dark', 'dark', pair.dark)}</label><label class="cust-pair-pick">${icon('sun', 13)} Light ${selHtml('cu-pair-light', 'light', pair.light)}</label></div>${renderGroup('Dark', darkThemes)}${renderGroup('Light', lightThemes)}${renderGroup('Custom', customThemes)}</section><section class="settings-sec"><div class="settings-sec-head"><h3>Workspace Look</h3><button type="button" class="btn ghost sm" id="cu-app-reset">${icon('rotate-ccw', 13)} Reset</button></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Layout</span><div class="seg">${appearance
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
  )}<div class="app-opt-row"><span class="app-opt-lbl">Accent</span><div class="accent-swatches">${ACCENT_SWATCHES.map(sw => `<button type="button" class="accent-sw${(app.accent || '') === sw.hex ? ' on' : ''}${sw.hex ? '' : ' is-def'}" data-accent-pick="${esc(sw.hex)}" title="${esc(sw.label)}"${sw.hex ? ` style="--sw:${esc(sw.hex)}"` : ''}></button>`).join('')}</div></div></div></section><section class="settings-sec"><button type="button" class="btn ghost sm cust-finetune-btn" id="cu-tok-toggle" aria-expanded="${st.tokOpen}">${icon('palette', 13)} ${st.tokOpen ? 'Hide custom pack studio' : 'Custom pack studio'}</button>${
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
  }</section><div class="settings-foot"><button class="btn sm" id="cu-th-imp">${icon('upload', 13)} Import pack…</button><button class="btn sm" id="cu-th-exp">${icon('download', 13)} Export pack</button></div>`;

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
      openStyleStudio('craft');
      return;
    }
    const remix = t.closest('[data-theme-remix]');
    if (remix) {
      appearance.clearDraft(true);
      const p = themes.apply(remix.dataset.themeRemix, true);
      appearance.applyPackDefaults(p);
      m.close();
      openStyleStudio('craft');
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
      appearance.clearDraft(true);
      themes.apply('system', true);
      return rerender();
    }
    const del = t.closest('[data-theme-del]');
    if (del) {
      appearance.confirmDeletePack(del.dataset.themeDel, { onDone: () => rerender() });
      return;
    }
    const card = t.closest('[data-theme-pick]');
    if (card) {
      appearance.clearDraft(true);
      const p = themes.apply(card.dataset.themePick, true);
      appearance.applyPackDefaults(p);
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
    if (t.closest('#cu-app-reset')) {
      appearance.reset(true);
      toast('Style reset');
      return rerender();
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
          appearance.clearDraft(true);
          appearance.applyPackDefaults(th);
          if (th.workspace) {
            if (th.workspace.shell || th.workspace.sidebar) {
              appearance.set(
                {
                  ...(th.workspace.shell ? { shell: th.workspace.shell } : {}),
                  ...(th.workspace.sidebar ? { sidebar: th.workspace.sidebar } : {}),
                },
                true,
              );
            }
            if (th.workspace.homeSlots) {
              for (const [sid, cfg] of Object.entries(th.workspace.homeSlots)) {
                if (cfg.span) homeLayout.setSpan(sid, cfg.span);
                if (typeof cfg.hidden === 'boolean') homeLayout.setHidden(sid, cfg.hidden);
              }
            }
          }
          const warnings = th.warnings || [];
          toast(
            warnings.length
              ? `Imported ${th.name} with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
              : 'Imported & applied ' + th.name,
          );
          rerender();
          if (warnings.length) showImportWarnings(th.name, warnings);
        };

        if (res.pack.customCss) {
          const confirmDlg = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Review custom CSS in pack' });
          confirmDlg.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Review Custom CSS in "${esc(res.pack.name)}"</b><div class="spacer"></div><button class="btn ghost sm icon" data-close>${icon('x')}</button></div><p class="muted" style="margin:0 0 10px">This pack includes scoped CSS rules. Review them before enabling, or import the pack's colors and materials without custom CSS.</p><pre class="code" style="max-height:180px;margin-bottom:12px">${esc(res.pack.customCss)}</pre><div class="dlg-actions"><button class="btn sm primary" id="imp-strip">Import without custom CSS</button><button class="btn sm" id="imp-trust">Trust &amp; enable custom CSS</button></div></div>`;
          $('#imp-strip', confirmDlg.box).onclick = () => {
            confirmDlg.close();
            applyImported({ stripCustomCss: true });
          };
          $('#imp-trust', confirmDlg.box).onclick = () => {
            confirmDlg.close();
            applyImported({ trustCustomCss: true });
          };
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
  dlg.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>${esc(name)}: ${warnings.length} warning${warnings.length === 1 ? '' : 's'}</b><div class="spacer"></div><button class="btn ghost sm icon" data-close>${icon('x')}</button></div><p class="muted" style="margin:0 0 10px">The pack was imported. These entries were skipped or adjusted:</p><ul class="imp-warn-list">${warnings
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

  body.innerHTML = `<div class="cust-tools-top"><input class="input sm" id="cu-tl-q" placeholder="Filter tools…" value="${esc(st.toolFilter)}">${hasBuilder ? `<button type="button" class="btn sm" id="cu-tool-imp">${icon('upload', 13)} Import tool…</button><button type="button" class="btn sm primary" id="cu-tool-new">${icon('plus', 13)} New tool</button>` : ''}</div><div class="cust-tools-presets"><span class="cust-presets-lbl">View preset</span><select class="input sm" id="cu-preset-sel">${!matched || curSelId === '__custom__' ? `<option value="__custom__"${curSelId === '__custom__' ? ' selected' : ''}>Custom (${visibleIds.length})</option>` : ''}<optgroup label="Built-in">${bPresets.map(opt).join('')}</optgroup>${cPresets.length ? `<optgroup label="Saved">${cPresets.map(opt).join('')}</optgroup>` : ''}</select><button class="btn sm" id="cu-preset-apply" ${curSelId === '__custom__' ? 'disabled' : ''}>Apply</button><button class="btn sm" id="cu-preset-save">${icon('plus', 13)} Save</button>${curSelObj && !curSelObj.builtin ? `<button class="btn sm ghost danger icon" id="cu-preset-del" title="Delete">${icon('trash', 13)}</button>` : ''}<button class="btn ghost sm icon" id="cu-help-toggle" aria-expanded="${st.helpOpen}" title="Info">${icon('info', 14)}</button></div>${st.helpOpen ? `<div class="panel cust-help"><div><b>View presets</b> toggle sidebar visibility (hidden tools stay in <span class="kbd">Ctrl+K</span>).${hasBuilder ? ' Use <b>New tool</b> to build zero-CLI tools stored with your data.' : ''}</div><div class="row" style="margin-top:6px;gap:6px"><code class="mono cust-cmd">npm run devhub -- build --config devhub.config.json</code><button class="btn ghost sm" id="cu-copy-cmd">${icon('copy', 12)}</button></div></div>` : ''}${st.savingPreset ? `<div class="row" style="margin-bottom:8px;gap:6px"><input class="input sm" id="cu-preset-name" style="flex:1;min-width:160px" placeholder="Preset name…"><button class="btn sm primary" id="cu-preset-save-ok">Save</button><button class="btn sm ghost" id="cu-preset-save-cancel">Cancel</button></div>` : ''}${
    kitsOrder.length > 1
      ? `<div class="cust-kits"><button class="cust-kit${st.kitFilter === '' ? ' on' : ''}" data-kit-filter="">All</button>${kitsOrder
          .map(k => {
            const inK = tools.filter(t => t.kit === k);
            return `<button class="cust-kit${st.kitFilter === k ? ' on' : ''}" data-kit-filter="${esc(k)}">${esc(k)} <span>${inK.filter(t => !Hub.isHidden(t.id)).length}/${inK.length}</span></button>`;
          })
          .join('')}</div>`
      : ''
  }<div class="cust-bulk"><label class="check"><input type="checkbox" id="cu-sel-all" ${allFSel ? 'checked' : ''} ${filtered.length ? '' : 'disabled'}> <span>All (${filtered.length})</span></label><div class="spacer"></div><button class="btn sm" id="cu-sel-show" ${selCount ? '' : 'disabled'}>${icon('eye', 13)} Show${selCount ? ` (${selCount})` : ''}</button><button class="btn sm" id="cu-sel-hide" ${selCount ? '' : 'disabled'}>${icon('eye-off', 13)} Hide${selCount ? ` (${selCount})` : ''}</button><button class="btn sm danger" id="cu-sel-del" ${selCount ? '' : 'disabled'}>${icon('trash', 13)} Delete${selCount ? ` (${selCount})` : ''}</button>${selCount ? '<button class="btn ghost sm" id="cu-sel-clr">Clear</button>' : ''}</div><div class="cust-tool-list">${
    filtered
      .map(t => {
        const hidden = Hub.isHidden(t.id),
          pinned = pins.includes(t.id),
          checked = st.selectedTools.has(t.id);
        return `<div class="cust-tool${hidden ? ' off' : ''}${checked ? ' sel' : ''}" data-tl-row="${esc(t.id)}"><input type="checkbox" class="cust-tl-chk" data-tl-sel="${esc(t.id)}" ${checked ? 'checked' : ''}><div class="cust-tool-ic">${icon(t.icon, 14)}</div><div class="cust-tool-info"><b>${esc(t.name)}</b><span>${esc(t.group || '')}</span>${t.custom ? '<span class="cust-pair-tag">Custom</span>' : ''}</div>${t.custom && hasBuilder ? `<button type="button" class="btn ghost sm icon" data-tl-edit="${esc(t.id)}" title="Edit custom tool">${icon('sliders', 13)}</button>` : ''}${hasBuilder ? `<button type="button" class="btn ghost sm icon" data-tl-exp="${esc(t.id)}" title="Export tool JSON (import it to add the tool back after deleting)">${icon('download', 13)}</button>` : ''}<button class="btn ghost sm icon${pinned ? ' on' : ''}" data-tl-pin="${esc(t.id)}" title="${pinned ? 'Unpin' : 'Pin'}">${icon(pinned ? 'star-fill' : 'star', 13)}</button><button class="btn sm${hidden ? '' : ' primary'}" data-tl-vis="${esc(t.id)}">${icon(hidden ? 'eye-off' : 'eye', 13)} ${hidden ? 'Hidden' : 'Shown'}</button><button type="button" class="btn ghost sm icon danger" data-tl-del="${esc(t.id)}" title="Delete tool">${icon('trash', 13)}</button></div>`;
      })
      .join('') || '<div class="muted" style="padding:14px;text-align:center">No tools match.</div>'
  }</div><div class="settings-foot"><button class="btn sm" id="cu-pf-exp">${icon('download', 13)} Export profile</button><button class="btn sm" id="cu-pf-imp">${icon('upload', 13)} Import…</button><button class="btn sm" id="cu-cfg-exp">${icon('code', 13)} Build config</button><div class="spacer"></div><span class="chip ok">${visibleIds.length} / ${tools.length}</span></div>`;

  const pSel = $('#cu-preset-sel', body);
  if (pSel) pSel.value = curSelId;
  const selAll = $('#cu-sel-all', body);
  if (selAll) selAll.indeterminate = fSelCount > 0 && !allFSel;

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
    // Delete tools for good after a confirmation. To get one back, import its tool JSON.
    const confirmDeleteTools = ids => {
      const entries = ids.map(id => Hub.byId[id]).filter(x => x && x.id !== 'home' && (x.builtin || x.custom));
      if (!entries.length) return;
      const one = entries.length === 1;
      const what = one ? entries[0].name || entries[0].id : `${entries.length} tools`;
      confirmDialog({
        title: `Delete ${what}?`,
        message: `${one ? 'This tool' : 'These tools'} will be removed from DevHub for good. To use ${one ? 'it' : 'them'} again later, import the tool JSON (use the download button next to a tool to save one first).`,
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
    const delTool = t.closest('[data-tl-del]');
    if (delTool) return confirmDeleteTools([delTool.dataset.tlDel]);
    if (t.closest('#cu-help-toggle')) {
      st.helpOpen = !st.helpOpen;
      return rerender();
    }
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
    if (row && !t.closest('button,input,a,label')) {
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
        )}</select><button type="button" class="btn ghost sm icon" data-hm-mv="-1" data-hm-id="${esc(mod.id)}" ${idx === 0 ? 'disabled' : ''}>${icon('chevron-up', 14)}</button><button type="button" class="btn ghost sm icon" data-hm-mv="1" data-hm-id="${esc(mod.id)}" ${idx === mods.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 14)}</button><button type="button" class="btn sm${hidden ? '' : ' primary'}" data-hm-vis="${esc(mod.id)}">${hidden ? 'Hidden' : 'Shown'}</button></div>`;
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
      homeLayout.reset();
      toast('Home layout reset');
      rerender();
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
  body.innerHTML = `<div class="cust-net-card${isOff ? '' : ' online'}"><div class="cust-net-ic">${icon(isOff ? 'shield' : buildMode === 'allowlist' ? 'wifi' : 'cloud', 17)}</div><div class="cust-net-meta"><b>${!canToggle ? 'Locked offline' : isOff ? 'Offline mode' : 'Online mode'}</b><div class="muted">${!canToggle ? 'Network access disabled.' : isOff ? 'Outbound requests blocked.' : 'Cloud sync allowed.'}</div></div><div class="row" style="gap:8px;flex:none">${!isOff && activeAdapter?.kind === 'remote' && activeAdapter.status() === 'connected' ? `<button class="btn sm" id="cu-sync-now">${icon('refresh', 13)} Sync</button>` : ''}${canToggle ? `<button type="button" role="switch" aria-checked="${!isOff}" class="cust-switch${!isOff ? ' on' : ''}" id="cu-net-toggle"><span class="cust-switch-track"><span class="cust-switch-thumb"></span></span><span>${isOff ? 'Offline' : 'Online'}</span></button>` : '<span class="chip">Locked</span>'}</div></div><section class="settings-sec"><div class="settings-sec-head"><h3>Where your data lives</h3>${statusHTML(false)}</div><div class="panel" style="padding:12px 14px;margin-bottom:0"><div class="row" style="gap:8px;flex-wrap:wrap">${f.supported ? (f.status === 'none' ? `<button class="btn sm" data-storage="link">${icon('link', 13)} Create file…</button><button class="btn sm" data-storage="open">${icon('file', 13)} Open file…</button>` : `<button class="btn sm" data-storage="open">${icon('file', 13)} Switch…</button><button class="btn sm ghost" data-storage="unlink">Unlink</button>`) : '<span class="muted" style="font-size:12.5px">Direct file link needs Chrome or Edge.</span>'}<div class="spacer"></div><button class="btn sm" id="cu-bk-exp">${icon('download', 13)} Export backup</button><button class="btn sm" id="cu-bk-imp">${icon('upload', 13)} Import…</button></div><div class="faint" style="font-size:12px;margin-top:8px">${lb ? 'Last backup ' + esc(relTime(lb)) : 'No backup yet'}</div></div></section>${remotePrimary.length ? `<section class="settings-sec"><div class="settings-sec-head"><h3>Cloud Sync</h3></div>${remotePrimary.map(renderCard).join('')}</section>` : ''}<button type="button" class="btn ghost sm cust-adv-btn" id="cu-adv-toggle" aria-expanded="${st.advancedSyncOpen}">${icon('sliders', 13)} <span>${st.advancedSyncOpen ? 'Hide' : 'Show'} advanced</span></button>${st.advancedSyncOpen ? `<div class="cust-adv-body">${advAdapters.map(renderCard).join('')}<div class="panel cust-tech"><div class="kv" style="grid-template-columns:120px 1fr;gap:6px 12px"><div class="k">Network guard</div><div class="v">${connection.isNetworkGuarded() ? 'Active' : 'Off'}</div><div class="k">Build policy</div><div class="v">${esc(buildMode)}</div>${buildMode === 'allowlist' ? `<div class="k">Allowed hosts</div><div class="v">${esc(hosts.join(', ') || 'none')}</div>` : ''}</div></div></div>` : ''}<div class="settings-about"><span>v${esc(VERSION)} · ${esc(Hub.build?.preset || 'dev')} · ${Hub.tools.length - 1} tools</span>${REPO_URL ? `<a href="${esc(REPO_URL)}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>` : ''}</div>`;

  body.onclick = e => {
    const t = e.target;
    if (t.closest('#cu-net-toggle')) {
      connection.toggleOffline(true);
      return rerender();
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
      const a = connection.getAdapter(use.dataset.adUse);
      if (a?.kind === 'remote' && connection.isOffline() && connection.canToggleOnline())
        connection.setOffline(false, false);
      connection.setActiveAdapter(use.dataset.adUse);
      toast('Active sync: ' + (a?.name || use.dataset.adUse));
      return rerender();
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
      kw: 'theme nord catppuccin solarized high contrast dark light density surface braun retro crt swiss',
      run: () => openCustomizeDialog('themes'),
    },
    {
      section: 'Actions',
      label: 'Open Style Studio',
      icon: 'sparkles',
      kw: 'style studio theme pack builder colors materials textures fonts custom css',
      run: () => openStyleStudio('craft'),
    },
    {
      section: 'Actions',
      label: 'Extract style pack from image…',
      icon: 'palette',
      kw: 'photo image palette extractor theme pack',
      run: () => openStyleStudio('packs'),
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
            run: () => connection.toggleOffline(true),
          },
        ]
      : []),
  ]);
}
