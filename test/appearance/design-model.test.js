import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lowerPackToDesign } from '../../src/core/design-model.js';
import { compileMaterialsCss } from '../../src/core/material-presets.js';
import {
  buildDesignPackCss,
  buildV3Css,
  partQueryList,
  registerComponentPart,
  resolveComponentPart,
} from '../../src/core/pack-v3.js';
import { buildEffectsCss, effectIds, registerEffect, unregisterEffect } from '../../src/core/effects.js';
import { paintDesign, registerPaintHook, resetPainterState, unregisterPaintHook } from '../../src/core/painter.js';
import { validatePack } from '../../src/core/theme-schema.js';
import {
  CAPABILITY_TRUST_KEY,
  inspectPackCapabilities,
  inspectToolCapabilities,
  openCapabilityReview,
  trustStore,
} from '../../src/core/capabilities.js';
import { data, store } from '../../src/core/storage.js';
import { isSafeCssValue } from '../../src/core/lib/guards.js';
import '../../src/core/hub.js';

describe('Stage 3: Design Model, @layer cascade, Effect Plugins, Painter Hooks & Capabilities', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPainterState();
    document.body.innerHTML =
      '<div id="app"><aside id="sidebar"><div class="brand"><div class="logo">&lt;/&gt;</div><span>DevHub</span></div></aside><nav id="nav"></nav><div id="view"></div></div><div id="toasts"></div>';
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute('data-mat-enclosure');
  });

  afterEach(() => {
    unregisterEffect('aurora');
    unregisterPaintHook('test-hook');
    document.querySelectorAll('.overlay,.modal').forEach(n => n.remove());
    resetPainterState();
    localStorage.clear();
  });

  it('lowers v1/v2/v3 traits and textures into one canonical Design object with explicit-token precedence', () => {
    const raw = validatePack({
      schemaVersion: 3,
      id: 'unified-demo',
      name: 'Unified Demo',
      colorScheme: 'dark',
      tokens: { '--bg': '#101418', '--border-w': '4px', '--accent': '#38bdf8' },
      materials: { enclosure: 'beveled', borders: 'hairline', radius: { sm: 3, md: 8, lg: 14 }, depth: 0.7 },
      textures: [
        { zone: 'rail-top', pattern: 'speaker-grille', pitch: 6, opacity: 0.2, height: 12 },
        { zone: 'canvas', pattern: 'scanlines', pitch: 4, opacity: 0.1 },
      ],
      backgrounds: { canvas: [{ color: '#101418' }] },
      components: { card: { radius: 10 } },
    }).pack;

    const design = lowerPackToDesign(raw, 'dark', { sidebarCollapsed: false });
    expect(design.meta.packId).toBe('unified-demo');
    expect(design.tokens['--border-w']).toBe('4px'); // explicit token beats default borders='hairline'
    expect(design.tokens['--depth']).toBe('0.7');
    expect(design.tokens['--radius']).toBe('8px');
    expect(design.attrs.matEnclosure).toBe('beveled');
    expect(design.attrs.radius).toBeUndefined(); // numeric object clears data-radius preset
    expect(design.zones['rail-top']?.pattern).toBe('speaker-grille');
    expect(design.zones.canvas).toHaveLength(2); // background + lowered texture layer
  });

  it('declares @layer order cleanly across static stylesheets with zero BOOST specificity hacks', () => {
    const layers = readFileSync(resolve(process.cwd(), 'src/styles/layers.css'), 'utf8');
    expect(layers).toContain('@layer base, primitives, app, tool, materials, pack, effects, user, responsive;');

    const matBase = readFileSync(resolve(process.cwd(), 'src/styles/materials.css'), 'utf8');
    expect(matBase).toContain('@layer materials');
    expect(matBase).not.toContain('[data-mat-enclosure=');

    const matCss = compileMaterialsCss({
      materials: { enclosure: 'beveled', controls: 'keycap' },
      typography: { labelStyle: 'mono-stencil' },
      dynamic: { kitAccents: true },
    });
    expect(matCss).toContain('@layer materials');
    expect(matCss).toContain('@layer effects');
    expect(matCss).toContain(":root[data-kit-accents='true'][data-active-kit='work']");
    expect(matCss).not.toContain('body {');
  });

  it('supports per-tool `tool:<id>` parts and dynamic component part registration in @layer pack', () => {
    registerComponentPart('custom-badge', { sel: '.custom-badge', on: '.is-active' });
    expect(resolveComponentPart('tool:json')).toEqual({ sel: '[data-tool="json"]' });
    expect(partQueryList(['tool:json'])).toEqual([{ part: 'tool:json', sel: '[data-tool="json"]' }]);

    const r = validatePack({
      schemaVersion: 3,
      id: 'tool-skin',
      name: 'Tool Skin',
      colorScheme: 'dark',
      tokens: { '--bg': '#101418', '--accent': '#38bdf8' },
      components: {
        'tool:json': { padding: 12, hover: { background: '#18202c' } },
        'custom-badge:on': { color: '#38bdf8' },
      },
    });
    expect(r.ok, r.error).toBe(true);
    const css = buildDesignPackCss(lowerPackToDesign(r.pack, 'dark'));
    expect(css).toContain('@layer pack');
    expect(css).toContain('[data-tool="json"]{padding:12px}');
    expect(css).toContain('[data-tool="json"]:hover{background-color:#18202c}');
    expect(css).toContain('.custom-badge.is-active{color:#38bdf8}');
    expect(css).not.toContain('#dh-pk-');
  });

  it('supports third-party effect plugins with CSS layers, zone composition, and lifecycle runtimes', () => {
    const update = vi.fn();
    const unmount = vi.fn();
    registerEffect({
      id: 'aurora',
      validate(v, { checkColor, palette, warn, label }) {
        if (!v.color || !checkColor(v.color, palette, warn, `${label}.color`)) return null;
        return { color: v.color.trim(), opacity: Number(v.opacity ?? 0.25) };
      },
      zoneLayers(cfg) {
        return {
          canvas: [{ gradient: { type: 'radial', stops: [cfg.color, 'transparent'] }, opacity: cfg.opacity }],
        };
      },
      css(cfg, { compileColor, palette }) {
        return `:root{--fx-aurora:${compileColor(cfg.color, palette)}}`;
      },
      runtime: { update, unmount },
    });
    expect(effectIds()).toContain('aurora');

    const res = validatePack({
      schemaVersion: 3,
      id: 'fx-pack',
      name: 'FX Pack',
      colorScheme: 'dark',
      tokens: { '--bg': '#0c1017', '--accent': '#2dd4bf' },
      effects: { aurora: { color: '#2dd4bf', opacity: 0.3 } },
    });
    expect(res.ok, res.error).toBe(true);
    const design = lowerPackToDesign(res.pack, 'dark');
    paintDesign(design);

    expect(update).toHaveBeenCalledTimes(1);
    expect(document.getElementById('dh-pack-effects')?.textContent).toContain('--fx-aurora:#2dd4bf');
    expect(document.getElementById('dh-pack-v3')?.textContent).toContain('radial-gradient');
    expect(buildV3Css(design)).toContain('@layer effects');
    expect(buildEffectsCss(design.effects, { safeMode: true })).toBe('');

    // Safe mode triggers runtime unmount without clearing other design sections
    paintDesign(design, { safeMode: true });
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(document.getElementById('dh-pack-effects')).toBeNull();
  });

  it('memoises sections independently and runs extensible UI paint hooks', () => {
    const hook = vi.fn();
    registerPaintHook('test-hook', hook);

    const pack = validatePack({
      schemaVersion: 3,
      id: 'memo-pack',
      name: 'Memo Pack',
      colorScheme: 'dark',
      tokens: { '--bg': '#101418', '--accent': '#38bdf8' },
      materials: { enclosure: 'beveled' },
      components: { card: { radius: 8 } },
      brand: { name: 'CustomHub', logo: 'CH' },
    }).pack;

    const d1 = lowerPackToDesign(pack, 'dark');
    paintDesign(d1);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.brand > span')?.textContent).toBe('CustomHub');
    expect(document.querySelector('.brand .logo')?.textContent).toBe('CH');

    const matEl = document.getElementById('dh-pack-materials');
    const packEl = document.getElementById('dh-pack-v3');
    const tokEl = document.getElementById('dh-pack-tokens');

    let matOrPackMut = 0;
    const obs = new MutationObserver(recs => {
      for (const r of recs) {
        if (r.target === matEl || r.target === packEl || matEl.contains(r.target) || packEl.contains(r.target)) {
          matOrPackMut++;
        }
      }
    });
    obs.observe(matEl, { childList: true, characterData: true, subtree: true });
    obs.observe(packEl, { childList: true, characterData: true, subtree: true });

    // Token-only change updates dh-pack-tokens while skipping dh-pack-materials and dh-pack-v3
    const d2 = lowerPackToDesign(pack, 'dark', { liveTokens: { '--accent': '#f472b6' } });
    paintDesign(d2);
    obs.takeRecords();
    obs.disconnect();

    expect(tokEl?.textContent).toContain('--accent:#f472b6');
    expect(matOrPackMut).toBe(0);
    expect(isSafeCssValue('--accent')).toBe(true);
  });

  it('inspects pack and tool capabilities through one trustStore with digest invalidation and shared modal review', () => {
    const pack = {
      id: 'cap-pack',
      name: 'Cap Pack',
      customCss: '.panel { opacity: 0.95; }',
      effects: { glow: { targets: ['panel'] } },
      fonts: [{ role: 'sans', family: 'Test', dataUri: 'data:font/woff2;base64,d09GMgABAAAAAA==' }],
    };
    const packCap = inspectPackCapabilities(pack);
    expect(packCap.elevated.map(c => c.id)).toEqual(['custom-css']);
    expect(packCap.capabilities.map(c => c.id)).toEqual(['fonts', 'effects', 'custom-css']);
    expect(trustStore.isTrusted('pack', pack)).toBe(false);

    trustStore.grant('pack', pack);
    expect(trustStore.isTrusted('pack', pack)).toBe(true);
    expect(trustStore.isTrusted('pack', { ...pack, customCss: '.panel { opacity: 0.5; }' })).toBe(false);

    const script = { id: 'cap-script', name: 'Cap Script', mode: 'script', code: 'return info.keep || 1;' };
    const toolCap = inspectToolCapabilities(script);
    expect(toolCap.elevated.map(c => c.id)).toEqual(['script']);
    expect(toolCap.capabilities.map(c => c.id)).toEqual(['script', 'theme-read', 'kept-storage']);
    trustStore.grant('tool', script);
    expect(trustStore.isTrusted('tool', script)).toBe(true);
    expect(store.get(CAPABILITY_TRUST_KEY, {})['tool:cap-script']).toBeTruthy();

    // Trust decisions never serialize into DevHub.data backups
    const backup = data.serialize();
    expect(backup).not.toContain(CAPABILITY_TRUST_KEY);

    // Shared modal triggers safe vs trust callbacks cleanly
    const onSafe = vi.fn();
    const onTrust = vi.fn();
    const dlg = openCapabilityReview(packCap, { onSafeAlternative: onSafe, onTrust });
    dlg.box.querySelector('#cap-safe').click();
    expect(onSafe).toHaveBeenCalledTimes(1);

    const dlg2 = openCapabilityReview(packCap, { onSafeAlternative: onSafe, onTrust });
    dlg2.box.querySelector('#cap-trust').click();
    expect(onTrust).toHaveBeenCalledTimes(1);
  });
});
