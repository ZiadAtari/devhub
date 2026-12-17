import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateTheme, validateAppearance } from '../../src/core/theme-schema.js';
import { THEMES } from '../../src/kits/catalog.js';
import { themes } from '../../src/core/themes.js';
import { store } from '../../src/core/storage.js';
import { appearance, homeLayout, DEFAULT_APPEARANCE, SKINS } from '../../src/core/appearance.js';
import { workbench } from '../../src/core/workbench.js';
import Hub from '../../src/core/hub.js';
import { initCustomizeUI, openCustomizeDialog } from '../../src/core/customize-ui.js';
import { openDataDialog } from '../../src/core/storage-ui.js';
import '../../src/core/home.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

describe('appearance engine, theme packs & unified settings', () => {
  beforeAll(() => {
    for (const id of ['dark', 'light', 'nord', 'braun-dark', 'braun-light', 'crt-phosphor', 'swiss-editorial']) {
      themes.register(loadThemeJson(id));
    }
    if (!Hub.has('json')) Hub.register({ id: 'json', name: 'JSON', group: 'Transform', icon: 'braces', render() {} });
    if (!Hub.has('regex')) Hub.register({ id: 'regex', name: 'Regex', group: 'Debug', icon: 'regex', render() {} });
    initCustomizeUI();
  });

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML =
      '<nav id="nav"></nav><button id="theme"></button><div id="view"></div><div id="toasts"></div>';
    document.documentElement.removeAttribute('style');
    themes.init('dark');
    appearance.reset(false);
    homeLayout.reset();
  });

  afterEach(() => {
    appearance.flushPending();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('validates Theme Pack appearance metadata and rejects invalid values', () => {
    expect(validateAppearance({ density: 'compact', surface: 'elevated', radius: 'soft', accent: '#4cc38a' }).ok).toBe(
      true,
    );
    expect(validateAppearance({ density: 'huge' }).ok).toBe(false);
    expect(validateAppearance({ accent: 'red; background:url(x)' }).ok).toBe(false);

    const validPack = validateTheme({
      schemaVersion: 1,
      id: 'studio-pack',
      name: 'Studio Pack',
      colorScheme: 'dark',
      tokens: { '--bg': '#101216', '--accent': '#7aa2ff' },
      appearance: { density: 'compact', surface: 'bordered', radius: 'sharp', fontScale: 'sm' },
    });
    expect(validPack.ok).toBe(true);
    expect(validPack.theme.appearance.density).toBe('compact');

    const badPack = validateTheme({
      schemaVersion: 1,
      id: 'bad-pack',
      name: 'Bad Pack',
      colorScheme: 'dark',
      tokens: { '--bg': '#101216' },
      appearance: { surface: 'glass;position:fixed' },
    });
    expect(badPack.ok).toBe(false);
  });

  it('persists appearance options, applies data-* attributes, and preserves accent across theme switches', () => {
    appearance.init();
    appearance.set({ density: 'compact', surface: 'elevated', radius: 'soft', fontScale: 'sm', accent: '#e6a64c' });

    const root = document.documentElement;
    const tok = k => themes.compiled()?.tokens?.[k] || '';
    const tokensCss = () => document.getElementById('dh-pack-tokens')?.textContent || '';
    expect(root.dataset.density).toBe('compact');
    expect(root.dataset.surface).toBe('elevated');
    expect(root.dataset.radius).toBe('soft');
    expect(root.dataset.fontScale).toBe('sm');
    expect(root.style.getPropertyValue('--accent')).toBe('');
    expect(tok('--accent')).toBe('#e6a64c');
    expect(tok('--on-accent')).toBe('#0b0e14');
    expect(tokensCss()).toContain('--accent:#e6a64c');

    // Switching themes keeps the user's accent override intact
    themes.apply('nord', true);
    expect(tok('--accent')).toBe('#e6a64c');

    // Clearing accent restores active theme accent
    appearance.set({ accent: '' }, true);
    expect(tok('--accent')).toBe('#88c0d0');

    // Style presets apply cleanly
    appearance.applyStylePreset('studio');
    expect(appearance.get().density).toBe('compact');
    expect(appearance.get().radius).toBe('sharp');

    // Sidebar toggle cycles expanded <-> collapsed
    expect(appearance.get().sidebar).toBe('expanded');
    appearance.toggleSidebar();
    expect(appearance.get().sidebar).toBe('collapsed');
    expect(root.dataset.sidebar).toBe('collapsed');
  });

  it('manages homeLayout order/visibility and round-trips profiles with backward compatibility', () => {
    homeLayout.setHidden('smart-input', true);
    expect(homeLayout.isHidden('smart-input')).toBe(true);
    const ordered = homeLayout.move('tools', -1, ['smart-input', 'tools']);
    expect(ordered.order[0]).toBe('tools');

    appearance.set({ density: 'spacious', accent: '#4cc38a' }, true);
    const exported = Hub.exportProfile();
    const parsed = JSON.parse(exported);
    expect(parsed.appearance.density).toBe('spacious');
    expect(parsed.homeLayout.hidden).toContain('smart-input');

    // Reset and import back
    appearance.reset(true);
    homeLayout.reset();
    Hub.importProfile(exported);
    expect(appearance.get().density).toBe('spacious');
    expect(appearance.get().accent).toBe('#4cc38a');
    expect(homeLayout.isHidden('smart-input')).toBe(true);

    // Older v1 profile without appearance/homeLayout still imports cleanly
    appearance.set(DEFAULT_APPEARANCE, true);
    expect(() =>
      Hub.importProfile(
        JSON.stringify({
          schemaVersion: 1,
          theme: 'nord',
          pins: ['json'],
          hiddenTools: ['regex'],
        }),
      ),
    ).not.toThrow();
    expect(themes.activeId()).toBe('nord');
    expect(Hub.isHidden('regex')).toBe(true);
  });

  it('renders unified Settings hub with all 4 sections and preserves smoke-test selectors', () => {
    const m = openCustomizeDialog('themes');
    expect(document.querySelector('.modal.cust-dlg')).toBeTruthy();
    expect(document.querySelector('#cu-sys').textContent.trim()).toBe('Follow system');

    // Switch theme via card
    document.querySelector('[data-theme-pick="nord"]').click();
    expect(document.documentElement.dataset.themeId).toBe('nord');

    // Switch to Tools tab
    document.querySelector('#cu-tabs [data-tab="tools"]').click();
    expect(document.querySelector('#cu-tl-q')).toBeTruthy();
    expect(document.querySelector('#cu-sel-all')).toBeTruthy();
    expect(document.querySelector('#cu-tl-all')).toBeNull();
    expect(document.querySelector('#cu-pf-exp')).toBeTruthy();
    expect(document.querySelector('#cu-adv-build #cu-cfg-exp')).toBeTruthy();
    const visBtn = document.querySelector('[data-tl-vis="regex"]');
    expect(visBtn.classList.contains('cust-vis')).toBe(true);
    expect(visBtn.classList.contains('primary')).toBe(false);
    visBtn.click();
    expect(Hub.isHidden('regex')).toBe(true);
    document.querySelector('#cu-sel-all').click();
    document.querySelector('#cu-sel-show').click();
    expect(Hub.isHidden('regex')).toBe(false);

    // Switch to Home & Layout tab
    document.querySelector('#cu-tabs [data-tab="layout"]').click();
    expect(document.querySelector('[data-sb-mode="collapsed"]')).toBeTruthy();
    expect(document.querySelector('[data-hm-vis="smart-input"]')).toBeTruthy();

    // openDataDialog routes to Data & Sync tab with .data-dlg and "Where your data lives"
    openDataDialog();
    const dlg = document.querySelector('.modal.data-dlg');
    expect(dlg).toBeTruthy();
    expect(dlg.textContent).toContain('Where your data lives');

    m.close();
  });

  it('supports adaptive skins, shell layouts, legacy migration, and live token pack studio', () => {
    appearance.init();
    appearance.setSkin('bento');
    appearance.setShell('sidebar');
    expect(document.documentElement.dataset.skin).toBe('bento');
    expect(document.documentElement.dataset.shell).toBe('sidebar');

    // cycleShell toggles between workbench and sidebar
    appearance.cycleShell();
    expect(document.documentElement.dataset.shell).toBe('workbench');
    appearance.cycleShell();
    expect(document.documentElement.dataset.shell).toBe('sidebar');

    // Legacy skin/shell values migrate cleanly
    appearance.set({ skin: 'terminal', shell: 'zen' }, true);
    expect(appearance.get().skin).toBe('minimal');
    expect(appearance.get().shell).toBe('workbench');
    appearance.set({ skin: 'braun' }, true);
    expect(appearance.get().skin).toBe('minimal');

    // Live token editing + Save as Pack
    appearance.setSkin('bento');
    expect(appearance.setLiveToken('--accent', '#2dd4bf')).toBe(true);
    expect(themes.compiled()?.tokens?.['--accent']).toBe('#2dd4bf');
    const saved = appearance.saveLivePack('Teal Bento');
    expect(saved.id).toBe('teal-bento');
    expect(saved.tokens['--accent']).toBe('#2dd4bf');
    expect(saved.appearance.skin).toBe('bento');
    expect(themes.activeId()).toBe('teal-bento');

    // Studio UI renders Shell & Skin controls
    const m = openCustomizeDialog('themes');
    expect(document.querySelector('[data-shell-pick="sidebar"]')).toBeTruthy();
    expect(document.querySelector('[data-skin-pick="glass"]')).toBeTruthy();
    document.querySelector('[data-skin-pick="glass"]').click();
    expect(document.documentElement.dataset.skin).toBe('glass');
    m.close();
  });

  it('manages workbench multi-tabs, split-pane mounting, and duplicate collision guard', () => {
    document.body.innerHTML =
      '<div id="tabbar"></div><div id="workbench"><section id="view"></section><div id="split-resizer" hidden></div><div id="split-pane" hidden><div class="split-head" id="split-head"></div><section id="view-split"></section></div></div>';

    workbench.openTab('json', Hub);
    workbench.openTab('regex', Hub);
    expect(workbench.tabs(Hub)).toEqual(['json', 'regex']);

    // Opening split with regex while primary is json
    expect(workbench.openSplit('regex', 'json', Hub)).toBe(true);
    expect(workbench.splitId(Hub)).toBe('regex');
    expect(document.querySelector('#workbench').classList.contains('is-split')).toBe(true);
    expect(document.querySelector('#split-pane').hidden).toBe(false);

    // Collision guard: switching primary to regex swaps json into split
    workbench.ensureNoCollision('regex', 'json', Hub);
    expect(workbench.splitId(Hub)).toBe('json');

    // Closing split cleans up
    workbench.closeSplit('regex', Hub);
    expect(workbench.splitId(Hub)).toBeNull();
    expect(document.querySelector('#workbench').classList.contains('is-split')).toBe(false);

    // Closing active tab selects neighbor or home
    expect(workbench.closeTab('regex', 'regex', Hub)).toBe('json');
    expect(workbench.closeTab('json', 'json', Hub)).toBe('home');

    // Close all button renders only when >= 2 tabs are open and supports restoreTabs
    workbench.openTab('json', Hub);
    workbench.renderTabBar('json', Hub);
    expect(document.querySelector('#wb-close-all')).toBeNull();

    workbench.openTab('regex', Hub);
    workbench.renderTabBar('regex', Hub);
    expect(document.querySelector('#wb-close-all')).toBeTruthy();

    const { closed } = workbench.closeAllTabs('regex', Hub);
    expect(closed).toEqual(['json', 'regex']);
    expect(workbench.tabs(Hub)).toEqual([]);
    workbench.renderTabBar('home', Hub);
    expect(document.querySelector('#wb-close-all')).toBeNull();

    expect(workbench.restoreTabs(closed, Hub)).toEqual(['json', 'regex']);
  });

  it('supports extensible skins/shells, slot span persistence, and architectural theme tokens', () => {
    appearance.registerSkin({ id: 'blueprint', name: 'Blueprint', desc: 'Grid lines' });
    appearance.registerShell({ id: 'focus', name: 'Focus', desc: 'Single pane' });
    expect(appearance.listSkins().some(s => s.id === 'blueprint')).toBe(true);
    expect(appearance.listShells().some(s => s.id === 'focus')).toBe(true);

    // Slot span persistence & profile round-trip
    homeLayout.setSpan('smart-input', 'half');
    expect(homeLayout.spanOf('smart-input')).toBe('half');
    expect(homeLayout.spanOf('tools', 'full')).toBe('full');
    const prof = Hub.exportProfile();
    homeLayout.reset();
    expect(homeLayout.spanOf('smart-input', 'full')).toBe('full');
    Hub.importProfile(prof);
    expect(homeLayout.spanOf('smart-input')).toBe('half');

    // Architectural tokens pass validateTheme and reject unsafe values
    const archOk = validateTheme({
      schemaVersion: 1,
      id: 'track-custom',
      name: 'Track Custom',
      colorScheme: 'light',
      tokens: { '--bg': '#f3f2ee', '--rail-bg': '#e7e5df', '--track-tick': '#b8b4a9', '--slot-bg': '#faf9f6' },
    });
    expect(archOk.ok).toBe(true);
    const archBad = validateTheme({
      schemaVersion: 1,
      id: 'track-bad',
      name: 'Track Bad',
      colorScheme: 'light',
      tokens: { '--rail-bg': 'red;position:fixed' },
    });
    expect(archBad.ok).toBe(false);
  });

  it('ships an equal 6 dark and 6 light built-in theme split in catalog and full preset', () => {
    const entries = Object.values(THEMES);
    const dark = entries.filter(t => t.colorScheme === 'dark');
    const light = entries.filter(t => t.colorScheme === 'light');
    expect(dark.length).toBe(6);
    expect(light.length).toBe(6);

    const fullPreset = JSON.parse(readFileSync(resolve(process.cwd(), 'presets/full.json'), 'utf8'));
    expect(fullPreset.themes.length).toBe(12);
    for (const id of fullPreset.themes) {
      const th = loadThemeJson(id);
      expect(validateTheme(th).ok).toBe(true);
    }
  });

  it('keeps Surface limited to 3 base modes and lets Pack/Surface override both standard and v2 packs', () => {
    appearance.init();
    expect(SKINS.map(s => s.id)).toEqual(['minimal', 'bento', 'glass']);

    const braunLight = loadThemeJson('braun-light');
    const braunDark = loadThemeJson('braun-dark');
    expect(validateTheme(braunLight).ok).toBe(true);
    expect(validateTheme(braunDark).ok).toBe(true);
    expect(braunLight.materials.enclosure).toBe('beveled');
    expect(braunDark.materials.enclosure).toBe('beveled');

    const m = openCustomizeDialog('themes');
    const lightCard = document.querySelector('[data-theme-pick="braun-light"]');
    expect(lightCard.textContent).toContain('Beveled');
    lightCard.click();

    const root = document.documentElement;
    expect(root.dataset.themeId).toBe('braun-light');
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.matEnclosure).toBe('beveled');
    expect(root.dataset.matControls).toBe('keycap');
    expect(appearance.activeSurface()).toBe('pack');
    expect(document.querySelector('[data-skin-pick="pack"]')?.classList.contains('on')).toBe(true);
    expect(document.querySelector('[data-skin-pick="braun"]')).toBeNull();
    expect(document.getElementById('dh-pack-v3')?.textContent).toContain('radial-gradient');

    // Overriding Surface on a v2 pack (Wild Braun Light -> Frosted / Modules / Track) immediately takes effect
    document.querySelector('[data-skin-pick="glass"]').click();
    expect(appearance.activeSurface()).toBe('glass');
    expect(root.dataset.matEnclosure).toBe('frosted');
    expect(root.dataset.matControls).toBe('flat');
    expect(document.getElementById('dh-pack-v3')?.textContent || '').not.toContain('radial-gradient');
    expect(document.querySelector('[data-skin-pick="glass"]')?.classList.contains('on')).toBe(true);
    expect(document.querySelector('[data-skin-pick="pack"]')?.classList.contains('on')).toBe(false);

    document.querySelector('[data-skin-pick="bento"]').click();
    expect(root.dataset.matEnclosure).toBe('inset-tray');
    document.querySelector('[data-skin-pick="minimal"]').click();
    expect(root.dataset.matEnclosure).toBe('hairline');

    // Clicking Pack restores Wild Braun's native declarative materials & textures
    document.querySelector('[data-skin-pick="pack"]').click();
    expect(appearance.activeSurface()).toBe('pack');
    expect(root.dataset.matEnclosure).toBe('beveled');
    expect(root.dataset.matControls).toBe('keycap');
    expect(document.getElementById('dh-pack-v3')?.textContent).toContain('radial-gradient');

    // Switching to Wild Braun Dark keeps Pack surface active
    document.querySelector('[data-theme-pick="braun-dark"]').click();
    expect(root.dataset.themeId).toBe('braun-dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.matEnclosure).toBe('beveled');

    // Leaving Wild Braun for a standard theme has no Pack button and respects base Surface
    document.querySelector('[data-theme-pick="dark"]').click();
    expect(root.dataset.themeId).toBe('dark');
    expect(document.querySelector('[data-skin-pick="pack"]')).toBeNull();

    // Manually choosing Frosted on a standard theme preserves skin when switching to another standard theme
    document.querySelector('[data-theme-pick="nord"]').click();
    document.querySelector('[data-skin-pick="glass"]').click();
    expect(root.dataset.skin).toBe('glass');
    expect(root.dataset.matEnclosure).toBe('frosted');
    document.querySelector('[data-theme-pick="dark"]').click();
    expect(root.dataset.themeId).toBe('dark');
    expect(root.dataset.skin).toBe('glass');
    expect(root.dataset.matEnclosure).toBe('frosted');

    // Export pack round-trips cleanly
    const exported = themes.exportPack('braun-light', { ...appearance.get(), radius: 'sharp' });
    const parsed = validateTheme(exported);
    expect(parsed.ok).toBe(true);
    expect(parsed.theme.id).toBe('braun-light');
    expect(parsed.theme.materials.enclosure).toBe('beveled');

    // Showcase v2 packs apply declarative material & texture traits cleanly and can be overridden too
    document.querySelector('[data-theme-pick="crt-phosphor"]').click();
    expect(root.dataset.themeId).toBe('crt-phosphor');
    expect(root.dataset.matEnclosure).toBe('wireframe');
    expect(root.dataset.matWells).toBe('terminal');
    expect(document.getElementById('dh-pack-v3')?.textContent).toContain('repeating-linear-gradient');

    document.querySelector('[data-skin-pick="glass"]').click();
    expect(root.dataset.matEnclosure).toBe('frosted');
    expect(document.getElementById('dh-pack-v3')?.textContent || '').not.toContain('repeating-linear-gradient');
    document.querySelector('[data-skin-pick="pack"]').click();
    expect(root.dataset.matEnclosure).toBe('wireframe');
    expect(document.getElementById('dh-pack-v3')?.textContent).toContain('repeating-linear-gradient');

    document.querySelector('[data-theme-pick="swiss-editorial"]').click();
    expect(root.dataset.themeId).toBe('swiss-editorial');
    expect(root.dataset.matEnclosure).toBe('hard-offset');
    expect(root.dataset.matBorders).toBe('bold');

    m.close();
  });

  it('omits hidden tools from the Home Smart Input placeholder', () => {
    if (!Hub.has('errors'))
      Hub.register({ id: 'errors', name: 'Error lens', group: 'Debug', icon: 'bug', render() {} });
    if (!Hub.has('jwt')) Hub.register({ id: 'jwt', name: 'JWT', group: 'Inspect', icon: 'key', render() {} });
    if (!Hub.has('curl')) Hub.register({ id: 'curl', name: 'curl', group: 'Web', icon: 'send', render() {} });
    if (!Hub.has('cron')) Hub.register({ id: 'cron', name: 'Cron', group: 'Reference', icon: 'clock', render() {} });
    if (!Hub.has('home')) {
      // home tool is already registered via import '../../src/core/home.js'
    }
    Hub.setManyHidden(['errors', 'jwt', 'curl', 'cron'], true);
    const host = document.getElementById('view');
    Hub.byId.home.render(host, {});
    const ph = host.querySelector('#hm-smart')?.getAttribute('placeholder') || '';
    expect(ph).not.toContain('stack trace');
    expect(ph).not.toContain('JWT');
    expect(ph).not.toContain('curl');
    expect(ph).not.toContain('cron');
    expect(ph).toContain('JSON');
    Hub.setManyHidden(['errors', 'jwt', 'curl', 'cron'], false);
  });

  it('coalesces live draft updates to one rAF paint and debounces localStorage writes by 300ms', () => {
    vi.useFakeTimers();
    const repaintSpy = vi.spyOn(themes, 'repaint');
    const setSpy = vi.spyOn(store, 'set');

    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;
    const rafQueue = [];
    globalThis.requestAnimationFrame = cb => {
      rafQueue.push(cb);
      return rafQueue.length;
    };
    globalThis.cancelAnimationFrame = () => {};
    try {
      appearance.updateDraft('materials', { depth: 0.2 }, { recordUndo: false, live: true });
      appearance.updateDraft('materials', { depth: 0.6 }, { recordUndo: false, live: true });
      appearance.updateDraft('materials', { depth: 0.85 }, { recordUndo: false, live: true });

      expect(repaintSpy).not.toHaveBeenCalled();
      expect(setSpy.mock.calls.filter(([k]) => k === 'style-draft')).toHaveLength(0);

      // One animation frame runs one coalesced paint
      while (rafQueue.length) rafQueue.shift()(16);
      expect(repaintSpy).toHaveBeenCalledTimes(1);
      expect(document.getElementById('dh-pack-tokens')?.textContent).toContain('--depth:0.85');
      expect(setSpy.mock.calls.filter(([k]) => k === 'style-draft')).toHaveLength(0);

      // 300ms quiet persists the draft once
      vi.advanceTimersByTime(300);
      expect(setSpy.mock.calls.filter(([k]) => k === 'style-draft')).toHaveLength(1);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
    }
  });

  it('performs only one initial paint when appearance.prepare() precedes themes.init()', () => {
    const repaintSpy = vi.spyOn(themes, 'repaint');
    const applySpy = vi.spyOn(themes, 'apply');
    appearance.prepare();
    themes.init('dark');
    appearance.init();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(repaintSpy).not.toHaveBeenCalled();
  });

  it('provides selectPack() with workspace application and passes pack objects directly in saveLivePack()', () => {
    appearance.init();
    const custom = {
      schemaVersion: 2,
      id: 'ws-pack',
      name: 'Workspace Pack',
      colorScheme: 'dark',
      schemes: { dark: { tokens: { '--bg': '#111318', '--accent': '#38bdf8' } } },
      appearance: { density: 'compact', skin: 'bento', shell: 'sidebar' },
      workspace: {
        shell: 'workbench',
        sidebar: 'collapsed',
        homeSlots: { 'smart-input': { hidden: true, span: 'wide' } },
      },
    };
    themes.importTheme(custom, false);
    appearance.setLiveToken('--accent', '#ff0000');

    const picked = appearance.selectPack('ws-pack', { applyWorkspace: true });
    expect(picked.id).toBe('ws-pack');
    expect(themes.activeId()).toBe('ws-pack');
    expect(appearance.get().density).toBe('compact');
    expect(appearance.get().shell).toBe('workbench');
    expect(appearance.get().sidebar).toBe('collapsed');
    expect(homeLayout.isHidden('smart-input')).toBe(true);
    expect(homeLayout.get().spans['smart-input']).toBe('wide');
    // Draft override was cleared on selectPack
    expect(themes.compiled()?.tokens?.['--accent']).toBe('#38bdf8');
    expect(document.getElementById('dh-pack-tokens')?.textContent).toContain('--accent:#38bdf8');

    const importSpy = vi.spyOn(themes, 'importTheme');
    const committed = appearance.commitDraft('Direct Object Pack');
    expect(committed.id).toBe('direct-object-pack');
    expect(importSpy).toHaveBeenCalledTimes(1);
    expect(typeof importSpy.mock.calls[0][0]).toBe('object');
    expect(importSpy.mock.calls[0][0].name).toBe('Direct Object Pack');
    themes.removeTheme('ws-pack');
    themes.removeTheme('direct-object-pack');
  });
});
