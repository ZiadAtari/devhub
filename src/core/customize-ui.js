/* Unified, extensible Settings hub. */
import Hub from './hub.js';
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast, modal } from './ui.js';
import { appearance, homeLayout } from './appearance.js';
import { setSafeStyleMode } from './pack-engine.js';
import { connection } from './connection.js';
import { renderAppearanceSection } from './customize-appearance.js';
import { renderToolsSection } from './customize-tools.js';
import { renderLayoutSection } from './customize-layout.js';
import { renderConnectionSection } from './customize-connection.js';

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

  function captureFocus(root) {
    const a = document.activeElement;
    if (!a || !root || !root.contains(a)) return null;
    if (a.id) return `#${CSS.escape(a.id)}`;
    // Toggles carry different data- attributes per section, so match on all of them.
    const data = [...a.attributes].filter(x => x.name.startsWith('data-'));
    const sel = (data.length ? data : [...a.attributes].filter(x => x.name === 'aria-label' || x.name === 'value'))
      .map(x => `[${x.name}="${CSS.escape(x.value)}"]`)
      .join('');
    return sel ? a.tagName.toLowerCase() + sel : null;
  }

  function mountShell() {
    m.box.innerHTML = `<div class="settings-shell"><aside class="settings-rail"><div class="settings-brand"><b>Customize DevHub</b></div><nav class="settings-nav" id="cu-tabs" aria-label="Customize sections"></nav></aside><div class="settings-main"><div class="settings-head"><h2 id="cu-head-title"></h2><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close Customize">${icon('x')}</button></div><div class="settings-body" id="cu-body"></div></div></div>`;
    $('#cu-tabs', m.box).onclick = e => {
      const b = e.target.closest('[data-tab]');
      if (b) {
        tab = b.dataset.tab;
        render();
      }
    };
  }
  mountShell();

  function render() {
    const secs = Hub.settingsSections;
    if (!secs.some(s => s.id === tab) && secs.length) tab = secs[0].id;
    const cur = secs.find(s => s.id === tab) || secs[0];
    const focusSel = captureFocus(m.box);
    const tabsEl = $('#cu-tabs', m.box);
    tabsEl.innerHTML = secs
      .map(
        s =>
          `<button type="button" data-tab="${esc(s.id)}" class="${tab === s.id ? 'on' : ''}"${tab === s.id ? ' aria-current="page"' : ''}>${icon(s.icon || 'sliders', 15)}<span>${esc(s.label)}</span></button>`,
      )
      .join('');
    $('#cu-head-title', m.box).textContent = cur ? cur.label : 'Settings';
    const bodyEl = $('#cu-body', m.box);
    bodyEl.innerHTML = '';
    if (cur) cur.render(bodyEl, ctx);
    if (focusSel) {
      const nextEl = m.box.querySelector(focusSel);
      if (nextEl && typeof nextEl.focus === 'function') nextEl.focus({ preventScroll: true });
    }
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
