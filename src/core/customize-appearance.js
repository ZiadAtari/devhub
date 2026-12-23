/* Customize > Appearance section renderer. */
import Hub from './hub.js';
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile, confirmDialog } from './ui.js';
import { themes } from './themes.js';
import { validatePack } from './theme-schema.js';
import { contrastRatio } from './color-engine.js';
import { HEX6_RE } from './lib/guards.js';
import { renderPackCard } from './pack-picker.js';
import { appearance, ACCENT_SWATCHES } from './appearance.js';
import { inspectPackCapabilities, openCapabilityReview } from './capabilities.js';
import { graphicsMode, setGraphicsMode } from './graphics.js';

// Below 2:1 even large text is very hard to make out.
function unreadable() {
  const s = themes.snapshot();
  const c = s.theme || s;
  return contrastRatio(c.text, c.bg) < 2;
}

export function renderAppearanceSection(body, { rerender, getState, modal: m }) {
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
  const tf = st.themeFilter || 'all';
  const showDark = tf === 'all' || tf === 'dark';
  const showLight = tf === 'all' || tf === 'light';

  body.innerHTML = `<section class="settings-sec"><div class="settings-sec-head"><h3>Theme Packs</h3><div class="row" style="gap:6px"><div class="seg" role="group" aria-label="Filter themes by scheme">${[
    ['all', 'All'],
    ['dark', 'Dark'],
    ['light', 'Light'],
  ]
    .map(
      ([v, lbl]) =>
        `<button type="button" data-theme-filter="${v}" class="${tf === v ? 'on' : ''}" aria-pressed="${tf === v}">${lbl}</button>`,
    )
    .join(
      '',
    )}</div>${canStudio ? `<button type="button" class="btn sm primary" id="cu-open-studio">${icon('palette', 13)} Open Style Studio</button>` : ''}<button class="btn sm${pref === 'system' ? ' primary' : ''}" id="cu-sys">${icon('sliders', 13)} ${esc(pref === 'system' ? `Following system (${resolved.name})` : 'Follow system')}</button></div></div><div class="cust-pair"><span class="faint" style="font-size:12px;font-weight:600">Toggle pair</span><label class="cust-pair-pick">${icon('moon', 13)} Dark ${selHtml('cu-pair-dark', 'dark', pair.dark)}</label><label class="cust-pair-pick">${icon('sun', 13)} Light ${selHtml('cu-pair-light', 'light', pair.light)}</label></div>${
    removedThemes.length
      ? `<div class="cust-restore-bar" id="cu-th-restore-bar"><span class="muted">${removedThemes.length} built-in theme${removedThemes.length === 1 ? '' : 's'} deleted</span><button type="button" class="btn sm" id="cu-th-restore-all" data-theme-restore-all>Restore built-ins</button></div>`
      : ''
  }${showDark ? renderGroup('Dark', darkThemes) : ''}${showLight ? renderGroup('Light', lightThemes) : ''}${renderGroup('Custom', customThemes)}</section><section class="settings-sec"><div class="settings-sec-head"><h3>Workspace Look</h3><button type="button" class="btn ghost sm" id="cu-app-reset">${icon('rotate-ccw', 13)} Reset</button></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Layout</span><div class="seg">${appearance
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
    const tFilter = t.closest('[data-theme-filter]');
    if (tFilter) {
      st.themeFilter = tFilter.dataset.themeFilter || 'all';
      return rerender();
    }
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
          const before = appearance.snapshot();
          const restoreChoice = themes.rememberChoice();
          const th = themes.importTheme(f.text, true, importOpts);
          appearance.selectPack(th.id, { applyWorkspace: true });
          if (unreadable()) {
            restoreChoice();
            appearance.restore(before);
            rerender();
            confirmDialog({
              title: 'This theme is hard to read',
              message: `${th.name} was imported, but its text has almost the same colour as its background. Apply it anyway?`,
              confirmLabel: 'Apply anyway',
              onConfirm: () => {
                appearance.selectPack(th.id, { applyWorkspace: true });
                rerender();
              },
            });
            return;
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
