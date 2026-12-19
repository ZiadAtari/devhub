import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  auditPaletteContrast,
  contrastRatio,
  deriveTokensFromSeed,
  ensureContrast,
  extractSeedsFromRgbSamples,
  hexToOklch,
  oklchToHex,
} from '../../src/core/color-engine.js';
import { sanitizeCustomCss, validateFontEntry, validatePack } from '../../src/core/theme-schema.js';
import { compileMaterialsCss } from '../../src/core/material-presets.js';
import {
  buildFontCss,
  buildScopedCustomCss,
  buildTextureCss,
  compilePack,
  paintCompiled,
  rescopeRootSelectors,
  isCustomCssConsented,
  resolvePackChain,
  setCustomCssConsent,
  setSafeStyleMode,
} from '../../src/core/pack-engine.js';
import { themes } from '../../src/core/themes.js';
import { appearance } from '../../src/core/appearance.js';
import { closeStyleStudio, isStyleStudioOpen, openStyleStudio } from '../../src/core/style-studio.js';
import { initCustomizeUI, openCustomizeDialog } from '../../src/core/customize-ui.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

describe('Style Packs v2, OKLCH color engine & Live Style Studio', () => {
  beforeAll(() => {
    for (const id of [
      'dark',
      'light',
      'nord',
      'solarized-light',
      'braun-dark',
      'braun-light',
      'crt-phosphor',
      'swiss-editorial',
    ]) {
      themes.register(loadThemeJson(id));
    }
    initCustomizeUI();
  });

  beforeEach(() => {
    localStorage.clear();
    closeStyleStudio();
    setSafeStyleMode(false);
    document.body.innerHTML =
      '<div id="app"><aside id="sidebar"><div class="brand"><div class="logo">&lt;/&gt;</div></div></aside><nav id="nav"></nav><button id="theme"></button><div id="view"></div></div><div id="toasts"></div>';
    document.documentElement.removeAttribute('style');
    themes.init('dark');
    appearance.reset(false);
  });

  afterEach(() => {
    document.querySelectorAll('.modal-back,.modal').forEach(n => n.remove());
    closeStyleStudio();
    for (const t of themes.list()) {
      if (!t.builtin) themes.removeCustom(t.id);
    }
    themes.setRemovedBuiltins([]);
    localStorage.clear();
  });

  it('converts hex <-> OKLCH accurately and lifts contrast to WCAG AA', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);

    for (const hex of ['#c6370b', '#3ae68c', '#2b608c', '#e9e3d5']) {
      const ok = hexToOklch(hex);
      const back = oklchToHex(ok.L, ok.C, ok.H);
      expect(back).toBe(hex);
    }

    const lifted = ensureContrast('#777777', '#555555', 4.5);
    expect(contrastRatio(lifted, '#555555')).toBeGreaterThanOrEqual(4.5);

    const lightDerived = deriveTokensFromSeed(
      { canvas: '#ece6d8', rail: '#e2dcd0', panel: '#faf7f0', accent: '#1d7a46' },
      'light',
    );
    const auditLight = auditPaletteContrast(lightDerived);
    expect(auditLight.every(x => x.ok)).toBe(true);

    const darkDerived = deriveTokensFromSeed({ canvas: '#14171c', accent: '#ff7043' }, 'dark');
    const auditDark = auditPaletteContrast(darkDerived);
    expect(auditDark.every(x => x.ok)).toBe(true);

    const photo = extractSeedsFromRgbSamples([
      [230, 224, 210],
      [28, 27, 24],
      [204, 48, 22],
      [35, 95, 145],
    ]);
    expect(photo.light.canvas).toMatch(/^#[0-9a-f]{6}$/);
    expect(photo.dark.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(photo.swatches.length).toBeGreaterThanOrEqual(3);
  });

  it('validates Schema v2 packs, sanitizes custom CSS, and verifies WOFF2 font headers', () => {
    const cssRes = sanitizeCustomCss(
      `@import url("https://evil.com"); .panel { color: red; background: url(https://x); } <script>alert(1)</script>`,
    );
    expect(cssRes.ok).toBe(true);
    expect(cssRes.css).not.toContain('@import');
    expect(cssRes.css).not.toContain('url(');
    expect(cssRes.css).not.toContain('<script>');
    expect(cssRes.warnings.length).toBeGreaterThanOrEqual(3);

    const validWoff2 = 'data:font/woff2;base64,d09GMgABAAAAAA==';
    expect(validateFontEntry({ role: 'mono', family: 'Test Mono', dataUri: validWoff2 }).ok).toBe(true);
    expect(validateFontEntry({ role: 'mono', family: 'Bad', dataUri: 'data:font/woff2;base64,AAAA' }).ok).toBe(false);
    expect(validateFontEntry({ role: 'invalid', family: 'Test', dataUri: validWoff2 }).ok).toBe(false);

    const v2 = validatePack({
      schemaVersion: 2,
      id: 'dual-sample',
      name: 'Dual Sample',
      schemes: {
        light: { seed: { canvas: '#f4f1ea', accent: '#c44114' } },
        dark: { seed: { canvas: '#141517', accent: '#ff6b35' } },
      },
      materials: { enclosure: 'beveled', controls: 'keycap', depth: 2 },
      textures: [{ zone: 'rail-top', pattern: 'speaker-grille', pitch: 6, opacity: 0.9 }],
      typography: { labelStyle: 'mono-stencil', baseSize: 24 },
      chrome: { sidebarPosition: 'right', sidebarWidth: 999 },
    });
    expect(v2.ok).toBe(true);
    expect(v2.pack.colorScheme).toBe('dual');
    expect(v2.pack.materials.depth).toBe(1);
    expect(v2.pack.textures[0].opacity).toBe(0.45);
    expect(v2.pack.typography.baseSize).toBe(17);
    expect(v2.pack.chrome.sidebarWidth).toBe(320);

    expect(
      validatePack({
        schemaVersion: 2,
        id: 'bad-mat',
        name: 'Bad Mat',
        schemes: { dark: { seed: { canvas: '#111111', accent: '#ffffff' } } },
        materials: { enclosure: 'invalid-enclosure' },
      }).ok,
    ).toBe(false);
  });

  it('resolves pack inheritance with cycle protection, builds pure-CSS textures, and gates custom CSS', () => {
    const base = loadThemeJson('braun-light');
    const child = {
      schemaVersion: 2,
      id: 'braun-green',
      name: 'Braun Green',
      extends: 'braun-light',
      schemes: { light: { seed: { canvas: '#e9e3d5', accent: '#1d7a46' } } },
    };
    const lookup = id => (id === 'braun-light' ? base : id === 'braun-green' ? child : null);
    const resolved = resolvePackChain(child, lookup);
    expect(resolved.materials.enclosure).toBe('beveled');
    expect(resolved.textures[0].pattern).toBe('speaker-grille');

    // Self/mutual cycle terminates cleanly
    const cycA = { id: 'cyc-a', extends: 'cyc-b', materials: { enclosure: 'wireframe' } };
    const cycB = { id: 'cyc-b', extends: 'cyc-a', materials: { controls: 'outlined' } };
    const cycRes = resolvePackChain(cycA, id => (id === 'cyc-a' ? cycA : cycB));
    expect(cycRes.materials.enclosure).toBe('wireframe');
    expect(cycRes.materials.controls).toBe('outlined');

    const texCss = buildTextureCss([
      { zone: 'rail-top', pattern: 'speaker-grille', pitch: 6, opacity: 0.22, height: 12 },
      { zone: 'canvas', pattern: 'scanlines', pitch: 4, opacity: 0.08 },
    ]);
    expect(texCss).toContain('radial-gradient');
    expect(texCss).toContain('repeating-linear-gradient');
    expect(texCss).not.toContain('url(');

    // Custom CSS on imported pack is blocked until consented, and Safe Mode disables it
    const packJson = JSON.stringify({
      schemaVersion: 2,
      id: 'custom-css-pack',
      name: 'Custom CSS Pack',
      schemes: { dark: { seed: { canvas: '#121316', accent: '#60a5fa' } } },
      customCss: '.panel { letter-spacing: 0.02em; }',
    });
    themes.importTheme(packJson, true);
    expect(isCustomCssConsented('custom-css-pack')).toBe(false);
    expect(document.getElementById('dh-pack-custom-css')).toBeNull();

    setCustomCssConsent('custom-css-pack', true);
    themes.repaint();
    expect(document.getElementById('dh-pack-custom-css')?.textContent).toContain('@scope');

    setSafeStyleMode(true);
    themes.repaint();
    expect(document.getElementById('dh-pack-custom-css')).toBeNull();
  });

  it('supports dual-scheme Light/Dark toggle, layer mixins, and paired export round-trip', () => {
    const dualJson = JSON.stringify({
      schemaVersion: 2,
      id: 'dual-studio',
      name: 'Dual Studio',
      schemes: {
        dark: { seed: { canvas: '#131518', accent: '#ff6b35' } },
        light: { seed: { canvas: '#f2f0ea', accent: '#c84214' } },
      },
      materials: { enclosure: 'beveled', controls: 'keycap', iconButtons: 'circle' },
    });
    themes.importTheme(dualJson, true, { scheme: 'dark' });
    expect(themes.activeId()).toBe('dual-studio');
    expect(themes.activeScheme()).toBe('dark');
    expect(document.documentElement.dataset.matEnclosure).toBe('beveled');

    themes.toggleLightDark();
    expect(themes.activeId()).toBe('dual-studio');
    expect(themes.activeScheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.matControls).toBe('keycap');

    // Mix CRT Phosphor materials + Swiss Broadsheet typography onto current palette
    appearance.applyLayerMixin('materials', 'crt-phosphor');
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');
    appearance.applyLayerMixin('typography', 'swiss-editorial');
    expect(document.documentElement.dataset.typeBrand).toBe('uppercase');

    // Export paired Braun pack merges braun-light + braun-dark into one dual pack
    const pairedExport = themes.exportPack('braun-light', { paired: true });
    const parsed = validatePack(pairedExport);
    expect(parsed.ok).toBe(true);
    expect(parsed.pack.colorScheme).toBe('dual');
    expect(parsed.pack.schemes.light).toBeTruthy();
    expect(parsed.pack.schemes.dark).toBeTruthy();
  });

  it('drives live docked Style Studio with Undo/Redo, Before/After compare, and saving baked packs', () => {
    const drawer = openStyleStudio('craft');
    expect(isStyleStudioOpen()).toBe(true);
    expect(document.documentElement.dataset.studioOpen).toBe('true');

    // Click enclosure material chip "wireframe"
    drawer.querySelector('[data-st-mat="enclosure"][data-val="wireframe"]').click();
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');
    expect(appearance.canUndo()).toBe(true);

    // Before/After compare temporarily shows baseline
    drawer.querySelector('#st-compare').click();
    expect(appearance.isComparing()).toBe(true);
    expect(document.documentElement.dataset.matEnclosure).toBe('hairline');
    drawer.querySelector('#st-compare').click();
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');

    // Undo restores hairline, Redo brings wireframe back
    drawer.querySelector('#st-undo').click();
    expect(document.documentElement.dataset.matEnclosure).toBe('hairline');
    drawer.querySelector('#st-redo').click();
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');

    // Switch to Lab tab & save baked pack
    drawer.querySelector('[data-st-tab="lab"]').click();
    const nameIn = drawer.querySelector('#st-pack-name');
    nameIn.value = 'Wireframe Studio';
    drawer.querySelector('#st-save-pack').click();
    expect(themes.activeId()).toBe('wireframe-studio');
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');

    closeStyleStudio();
    expect(isStyleStudioOpen()).toBe(false);
    expect(document.documentElement.dataset.studioOpen).toBeUndefined();
  });

  it('materializes Surface override cleanly before granular Studio material tweaks and preserves Undo/Redo', () => {
    themes.apply('braun-light', true);
    expect(appearance.activeSurface()).toBe('pack');
    expect(document.documentElement.dataset.matEnclosure).toBe('beveled');

    appearance.setSkin('glass');
    expect(appearance.activeSurface()).toBe('glass');
    expect(document.documentElement.dataset.matEnclosure).toBe('frosted');

    appearance.updateDraft('materials', { borders: 'bold' });
    expect(appearance.activeSurface()).toBe('custom');
    expect(document.documentElement.dataset.matEnclosure).toBe('frosted');
    expect(document.documentElement.dataset.matBorders).toBe('bold');

    expect(appearance.undo()).toBe(true);
    expect(appearance.activeSurface()).toBe('glass');
    expect(document.documentElement.dataset.matEnclosure).toBe('frosted');

    expect(appearance.undo()).toBe(true);
    expect(appearance.activeSurface()).toBe('pack');
    expect(document.documentElement.dataset.matEnclosure).toBe('beveled');

    expect(appearance.redo()).toBe(true);
    expect(appearance.activeSurface()).toBe('glass');
    expect(document.documentElement.dataset.matEnclosure).toBe('frosted');
  });

  it('persists Layer Mixer selections across Style Studio re-renders/reopens and resets layers cleanly', () => {
    themes.apply('light', true);
    const drawer = openStyleStudio('packs');

    const palSel = drawer.querySelector('[data-st-mixin="palette"]');
    palSel.value = 'solarized-light';
    palSel.dispatchEvent(new Event('change', { bubbles: true }));

    const matSel = drawer.querySelector('[data-st-mixin="materials"]');
    matSel.value = 'crt-phosphor';
    matSel.dispatchEvent(new Event('change', { bubbles: true }));

    expect(appearance.getDraft().mixins.palette).toBe('solarized-light');
    expect(appearance.getDraft().mixins.materials).toBe('crt-phosphor');
    expect(document.getElementById('dh-pack-tokens')?.textContent).toContain('--bg:#f8f4e8');
    expect(document.documentElement.dataset.matEnclosure).toBe('wireframe');

    // Reopening Style Studio preserves selected dropdown values
    closeStyleStudio();
    const reopened = openStyleStudio('packs');
    expect(reopened.querySelector('[data-st-mixin="palette"]').value).toBe('solarized-light');
    expect(reopened.querySelector('[data-st-mixin="materials"]').value).toBe('crt-phosphor');

    // Switching palette to a seeded pack cleanly overrides earlier token palette
    const nextPal = reopened.querySelector('[data-st-mixin="palette"]');
    nextPal.value = 'braun-light';
    nextPal.dispatchEvent(new Event('change', { bubbles: true }));
    expect(appearance.getDraft().mixins.palette).toBe('braun-light');
    expect(document.getElementById('dh-pack-tokens')?.textContent).toContain('--bg:#e9e3d5');

    // Selecting Active pack ("") clears that layer cleanly
    const resetMat = reopened.querySelector('[data-st-mixin="materials"]');
    resetMat.value = '';
    resetMat.dispatchEvent(new Event('change', { bubbles: true }));
    expect(appearance.getDraft().mixins.materials).toBe('');
    expect(document.documentElement.dataset.matEnclosure).toBe('hairline');
    closeStyleStudio();
  });

  it('deletes custom and default packs for good after a confirmation, prunes Layer Mixer mixins, re-adds them from pack JSON, and keeps 1 dark + 1 light theme', () => {
    expect(themes.removeCustom('dark')).toBe(false);
    const lastConfirm = () => [...document.querySelectorAll('.dh-confirm')].pop();
    const confirmOk = () => lastConfirm().querySelector('[data-confirm-ok]').click();

    const customPack = JSON.stringify({
      schemaVersion: 2,
      id: 'deletable-pack',
      name: 'Deletable Pack',
      schemes: { dark: { seed: { canvas: '#14171c', accent: '#3ae68c' } } },
      materials: { enclosure: 'wireframe' },
    });
    themes.importTheme(customPack, true);
    expect(themes.get('deletable-pack')).toBeTruthy();

    // Reference custom pack in Layer Mixer, then delete via Style Studio (asks first, no Undo)
    themes.apply('dark', true);
    appearance.applyLayerMixin('palette', 'deletable-pack');
    expect(appearance.getDraft().mixins.palette).toBe('deletable-pack');

    const drawer = openStyleStudio('packs');
    expect(drawer.querySelector('[data-st-del-pack="dark"]')).not.toBeNull();
    drawer.querySelector('[data-st-del-pack="deletable-pack"]').click();
    expect(themes.get('deletable-pack')).toBeTruthy();
    lastConfirm().querySelector('[data-confirm-cancel]').click();
    expect(themes.get('deletable-pack')).toBeTruthy();
    drawer.querySelector('[data-st-del-pack="deletable-pack"]').click();
    confirmOk();
    expect(themes.get('deletable-pack')).toBeNull();
    expect(appearance.getDraft().mixins.palette).toBe('');
    expect(document.querySelector('#toasts .toast-btn')).toBeNull();

    // Re-importing the pack JSON brings it back
    themes.importTheme(customPack, false);
    expect(themes.get('deletable-pack')).toBeTruthy();

    // Header #st-del-pack deletes the active built-in pack; no restore UI is offered
    const nordJson = themes.exportPack('nord');
    themes.apply('nord', true);
    closeStyleStudio();
    const activeDrawer = openStyleStudio('packs');
    activeDrawer.querySelector('#st-del-pack').click();
    confirmOk();
    expect(themes.get('nord')).toBeNull();
    expect(themes.removedBuiltinIds()).toContain('nord');
    expect(activeDrawer.querySelector('#st-removed-toggle')).toBeNull();
    expect(activeDrawer.querySelector('[data-st-restore-pack]')).toBeNull();
    closeStyleStudio();

    // A deleted default pack comes back by importing its exported JSON
    themes.importTheme(nordJson, false);
    expect(themes.get('nord')?.builtin).toBe(true);
    expect(themes.removedBuiltinIds()).not.toContain('nord');
    // ...but a present built-in id stays reserved
    expect(() => themes.importTheme(nordJson, false)).toThrow(/reserved/);

    // Customize -> Appearance [data-theme-del] asks first; no Removed button or restore strip
    const appDlg = openCustomizeDialog('appearance');
    appDlg.box.querySelector('[data-theme-del="deletable-pack"]').click();
    confirmOk();
    expect(themes.get('deletable-pack')).toBeNull();

    // Delete built-in base pack used by custom child -> child still compiles via fallback archive
    themes.importTheme(
      JSON.stringify({
        schemaVersion: 2,
        id: 'braun-child',
        name: 'Braun Child',
        extends: 'braun-light',
        schemes: { light: { seed: { canvas: '#e9e3d5', accent: '#1d7a46' } } },
      }),
      true,
    );
    appDlg.box.querySelector('[data-theme-del="braun-light"]').click();
    confirmOk();
    expect(themes.get('braun-light')).toBeNull();
    expect(appearance.compiled().materials.enclosure).toBe('beveled');
    expect(appDlg.box.querySelector('#cu-th-restore-bar')).not.toBeNull();
    appDlg.box.querySelector('[data-theme-restore-all]').click();
    expect(themes.get('braun-light')).not.toBeNull();
    expect(appDlg.box.querySelector('#cu-th-restore-bar')).toBeNull();
    appDlg.box.querySelector('[data-theme-del="braun-light"]').click();
    confirmOk();
    expect(themes.get('braun-light')).toBeNull();
    appDlg.close();

    // Keeps at least one dark and one light theme
    themes.removeCustom('braun-child');
    for (const id of ['nord', 'braun-dark', 'crt-phosphor', 'solarized-light', 'swiss-editorial']) {
      expect(themes.removeTheme(id)).toBe(true);
    }
    expect(
      themes
        .list()
        .map(t => t.id)
        .sort(),
    ).toEqual(['dark', 'light']);
    expect(themes.deleteBlockedReason('dark')).toMatch(/last dark theme/);
    expect(themes.deleteBlockedReason('light')).toMatch(/last light theme/);
    expect(themes.removeTheme('dark')).toBe(false);
    expect(themes.removeTheme('light')).toBe(false);
    expect(appearance.deletePack('light')).toBe(false);

    // The UI explains why instead of offering Delete
    const blockDlg = openCustomizeDialog('appearance');
    blockDlg.box.querySelector('[data-theme-del="light"]').click();
    expect(lastConfirm().querySelector('[data-confirm-ok]')).toBeNull();
    expect(lastConfirm().textContent).toContain('at least one dark and one light theme');
    lastConfirm().querySelector('[data-confirm-cancel]').click();
    expect(themes.get('light')).toBeTruthy();
    blockDlg.close();

    // A second light pack makes the default light pack deletable again
    themes.importTheme(
      JSON.stringify({
        schemaVersion: 2,
        id: 'my-light',
        name: 'My Light',
        schemes: { light: { seed: { canvas: '#f4f1ea', accent: '#1d7a46' } } },
      }),
      false,
    );
    expect(themes.removeTheme('light')).toBe(true);
    expect(themes.deleteBlockedReason('my-light')).toMatch(/last light theme/);

    // A profile import can't strip every dark or light theme either
    themes.removeCustom('my-light');
    themes.setRemovedBuiltins([
      'dark',
      'light',
      'nord',
      'braun-dark',
      'braun-light',
      'crt-phosphor',
      'solarized-light',
      'swiss-editorial',
    ]);
    const ids = themes.list();
    expect(ids.some(t => t.colorScheme === 'dark' || t.schemes?.dark)).toBe(true);
    expect(ids.some(t => t.colorScheme === 'light' || t.schemes?.light)).toBe(true);
  });

  it('keeps one bundled font per role (sans, mono, display) with optional weight ranges', () => {
    const uri = 'data:font/woff2;base64,d09GMgABAAAAAA==';
    const r = validatePack({
      schemaVersion: 2,
      id: 'three-fonts',
      name: 'Three Fonts',
      colorScheme: 'dark',
      tokens: { '--bg': '#111111' },
      fonts: [
        { role: 'sans', family: 'UI One', dataUri: uri, weight: '900 100' },
        { role: 'mono', family: 'Code One', dataUri: uri, weight: 400, style: 'normal' },
        { role: 'display', family: 'Head One', dataUri: uri },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.pack.fonts.map(f => f.role)).toEqual(['sans', 'mono', 'display']);
    expect(r.pack.fonts[0].weight).toBe('100 900');
    const css = buildFontCss(r.pack.fonts);
    expect(Object.keys(css.familyByRole).sort()).toEqual(['display', 'mono', 'sans']);
    expect(css.css).toContain("font-family:'UI One';");
    expect(css.css).toContain('font-weight:100 900;');
    expect(validateFontEntry({ role: 'sans', family: 'X', dataUri: uri, weight: 'bold' }).ok).toBe(false);
    expect(validateFontEntry({ role: 'sans', family: 'X', dataUri: uri, style: 'oblique' }).ok).toBe(false);
  });

  it('rewrites :root/html/body-anchored pack CSS so it matches inside the @scope wrapper', () => {
    expect(rescopeRootSelectors(":root[data-theme='dark'] .hm-clock{color:red}")).toBe(
      ":root[data-theme='dark'] :scope .hm-clock{color:red}",
    );
    expect(rescopeRootSelectors(':root{--x:1px}')).toBe(':root :scope{--x:1px}');
    expect(rescopeRootSelectors('html.a .b, .c, body .d{x:y}')).toBe('html.a :scope .b, .c, body :scope .d{x:y}');
    expect(rescopeRootSelectors(':root :scope .x{a:b}')).toBe(':root :scope .x{a:b}');
    expect(rescopeRootSelectors('@media (max-width: 900px){:root .x{a:b}}')).toBe(
      '@media (max-width: 900px){:root :scope .x{a:b}}',
    );
    expect(rescopeRootSelectors(':root > body{a:b} .y:not(:root .z){a:b}')).toBe(
      ':root > body{a:b} .y:not(:root .z){a:b}',
    );
    expect(buildScopedCustomCss(':root .x{color:red}').css).toContain(':root :scope .x{color:red}');
  });

  it('lets explicit pack tokens win over material and typography values left at their defaults', () => {
    const base = {
      schemaVersion: 2,
      id: 'tok-win',
      name: 'Tok Win',
      colorScheme: 'dark',
      tokens: { '--bg': '#111111', '--border-w': '3px', '--depth': '0.9', '--label-tracking': '0.2em' },
    };
    const tokCss = () => document.getElementById('dh-pack-tokens')?.textContent || '';
    paintCompiled(compilePack(validatePack(base).pack, 'dark'));
    expect(document.documentElement.style.getPropertyValue('--border-w')).toBe('');
    expect(tokCss()).toContain('--border-w:3px');
    expect(tokCss()).toContain('--depth:0.9');
    expect(tokCss()).toContain('--label-tracking:0.2em');

    const withMats = { ...base, materials: { borders: 'bold', depth: 0.2 }, typography: { labelTracking: 0.1 } };
    paintCompiled(compilePack(validatePack(withMats).pack, 'dark'));
    expect(tokCss()).toContain('--border-w:2px');
    expect(tokCss()).toContain('--depth:0.2');
    expect(tokCss()).toContain('--label-tracking:0.1em');
  });

  it('applies chrome.density as the density default when a pack is picked', () => {
    appearance.applyPackDefaults({ chrome: { density: 'compact' } });
    expect(appearance.get().density).toBe('compact');
    appearance.applyPackDefaults({ appearance: { density: 'spacious' }, chrome: { density: 'compact' } });
    expect(appearance.get().density).toBe('spacious');
  });

  it('declares kit accents directly on :root in @layer effects (above @layer pack tokens)', () => {
    const css = compileMaterialsCss({ dynamic: { kitAccents: true } });
    expect(css).toContain('@layer effects');
    expect(css).toMatch(/:root\[data-kit-accents='true'\]\[data-active-kit='debug'\] \{/);
    expect(css).not.toContain('body {');
  });

  it('skips rewriting unchanged style tags and attributes during incremental paintCompiled calls', () => {
    const pack = validatePack({
      schemaVersion: 3,
      id: 'diff-paint',
      name: 'Diff Paint',
      colorScheme: 'dark',
      tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#6b8cff' },
      fonts: [{ role: 'sans', family: 'DiffSans', dataUri: 'data:font/woff2;base64,d09GMgABAAAAAA==' }],
      materials: { depth: 0.45 },
      components: { card: { background: '#171c22' } },
    }).pack;
    const c1 = compilePack(pack, 'dark');
    paintCompiled(c1);

    const fontEl = document.getElementById('dh-pack-fonts');
    const v3El = document.getElementById('dh-pack-v3');
    const tokEl = document.getElementById('dh-pack-tokens');
    expect(fontEl?.textContent).toContain('DiffSans');
    expect(v3El?.textContent).toContain('#171c22');

    let mutations = 0;
    const obs = new MutationObserver(() => {
      mutations++;
    });
    obs.observe(document.documentElement, { attributes: true });
    obs.observe(fontEl, { childList: true, characterData: true, subtree: true });
    obs.observe(v3El, { childList: true, characterData: true, subtree: true });

    // Identical repaint touches neither style tags nor root attributes/styles
    paintCompiled(c1);
    obs.takeRecords();
    expect(mutations).toBe(0);

    // Changing only depth updates dh-pack-tokens while leaving dh-pack-fonts and dh-pack-v3 untouched
    const c2 = compilePack({ ...pack, materials: { depth: 0.8 } }, 'dark');
    paintCompiled(c2);
    expect(tokEl?.textContent).toContain('--depth:0.8');
    const fontAndV3Mut = obs
      .takeRecords()
      .filter(m => m.target === fontEl || m.target === v3El || fontEl.contains(m.target) || v3El.contains(m.target));
    obs.disconnect();
    expect(fontAndV3Mut).toHaveLength(0);
  });
});
