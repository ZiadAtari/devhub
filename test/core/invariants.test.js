import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Hub from '../../src/core/hub.js';
import { themes } from '../../src/core/themes.js';
import { appearance } from '../../src/core/appearance.js';
import { inspectPackCapabilities } from '../../src/core/capabilities.js';
import { resolvePackChain } from '../../src/core/pack-engine.js';
import { compileMaterialsCss } from '../../src/core/material-presets.js';
import { buildDesignPackCss } from '../../src/core/pack-v3.js';
import { buildEffectsCss } from '../../src/core/effects.js';
import { compileDesignSections } from '../../src/core/painter.js';
import { mergeDocs, mergeTasks } from '../../src/core/merge.js';
import { validateToolPack, runPipeline } from '../../src/core/tool-schema.js';
import { connection } from '../../src/core/connection.js';
import { store } from '../../src/core/storage.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

describe('audit bug fixes & invariants', () => {
  beforeEach(() => {
    localStorage.clear();
    if (!themes.get('dark')) themes.register(loadThemeJson('dark'));
    if (!themes.get('light')) themes.register(loadThemeJson('light'));
  });

  it('detects, consents, and strips per-scheme customCss consistently', () => {
    const raw = JSON.stringify({
      schemaVersion: 3,
      id: 'per-scheme-css',
      name: 'Per-Scheme CSS',
      colorScheme: 'dual',
      schemes: {
        dark: { tokens: { '--bg': '#101214', '--accent': '#ff6b35' }, customCss: '.panel { opacity: 0.9; }' },
        light: { tokens: { '--bg': '#f4f4f0', '--accent': '#c84214' } },
      },
    });
    const caps = inspectPackCapabilities(JSON.parse(raw));
    expect(caps.elevated.length).toBe(1);
    expect(caps.digest).toMatch(/^[0-9a-f]{64}$/);

    const stripped = themes.importTheme(raw, false, { stripCustomCss: true });
    expect(stripped.schemes.dark.customCss).toBeUndefined();
    expect(inspectPackCapabilities(stripped).elevated.length).toBe(0);

    const trusted = themes.importTheme(raw, false, { trustCustomCss: true });
    expect(inspectPackCapabilities(trusted).elevated.length).toBe(1);
  });

  it('preserves per-scheme v3 blocks across extends inheritance', () => {
    const parent = {
      id: 'base-v3',
      schemes: {
        dark: {
          palette: { ink: '#eeeeee' },
          components: { button: { radius: 8, color: '{ink}' } },
        },
      },
    };
    const child = {
      id: 'child-v3',
      extends: 'base-v3',
      schemes: {
        dark: {
          components: { button: { background: '#222222' }, panel: { radius: 12 } },
        },
      },
    };
    const resolved = resolvePackChain(child, id => (id === 'base-v3' ? parent : null));
    expect(resolved.schemes.dark.palette.ink).toBe('#eeeeee');
    expect(resolved.schemes.dark.components.button).toEqual({ radius: 8, color: '{ink}', background: '#222222' });
    expect(resolved.schemes.dark.components.panel).toEqual({ radius: 12 });
  });

  it('allows registered custom skins and shells without resetting appearance state', () => {
    appearance.registerSkin({ id: 'blueprint', name: 'Blueprint' });
    appearance.registerShell({ id: 'focus', name: 'Focus' });
    appearance.set({ density: 'compact', skin: 'blueprint', shell: 'focus' });
    expect(appearance.get().density).toBe('compact');
    expect(appearance.get().skin).toBe('blueprint');
    expect(appearance.get().shell).toBe('focus');
  });

  it('aligns stacked micro-grid arrays, implements tactile motion & glow strength, and caches effects cleanly', () => {
    const css = buildDesignPackCss({
      palette: {},
      zones: {
        canvas: [
          { pattern: 'micro-grid', pitch: 12 },
          { color: 'rgba(0,0,0,0.2)', blend: 'multiply' },
        ],
      },
    });
    expect(css).toContain('background-size:12px 12px, 12px 12px, auto');
    expect(css).toContain('background-repeat:repeat, repeat, no-repeat');

    const tactileCss = compileMaterialsCss({ materials: { motion: 'tactile' }, dynamic: { kitAccents: true } });
    expect(tactileCss).toContain('0.09s');
    expect(tactileCss).toContain('--kit-work');
    expect(compileMaterialsCss({ dynamic: { kitAccents: true } }, { safeMode: true })).not.toContain('--kit-work');

    const fxCss = buildEffectsCss(
      { glow: { radius: 10, strength: 0.4, color: '#ff0000', targets: ['panel'] } },
      { palette: {}, compileColor: c => c, partSelector: () => '.panel' },
    );
    expect(fxCss).toContain('color-mix(in srgb, #ff0000 40%, transparent)');

    const s1 = compileDesignSections({ effects: { customGlow: { a: 1 } } });
    const s2 = compileDesignSections({ effects: { customGlow: { a: 2 } } });
    expect(s1).not.toBe(s2);
  });

  it('preserves non-id arrays in mergeDocs and escapes regex metacharacters in task prefix', () => {
    const base = { savedAt: 1, items: { tags: ['a'] } };
    const ours = { savedAt: 2, items: { tags: ['a', 'b'] } };
    const theirs = { savedAt: 3, items: { tags: ['a', 'c'] } };
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.items.tags).toEqual(['a', 'c']);

    const res = mergeTasks(
      { prefix: 'PRJ+1', seq: 0, tasks: [] },
      { prefix: 'PRJ+1', seq: 1, tasks: [{ id: 'PRJ+1-9', title: 'O', updated: 1 }], savedAt: 1 },
      { prefix: 'PRJ+1', seq: 1, tasks: [{ id: 'PRJ+1-9', title: 'T', updated: 2 }], savedAt: 2 },
    );
    expect(res.seq).toBe(10);
    expect(res.tasks.map(t => t.id)).toContain('PRJ+1-10');
  });

  it('falls back defaultTheme to system in exportBuildConfig when a custom pack is active', () => {
    const custom = themes.importTheme(
      JSON.stringify({
        schemaVersion: 1,
        id: 'custom-export-test',
        name: 'Custom Export Test',
        colorScheme: 'dark',
        tokens: { '--bg': '#101214', '--accent': '#7aa2ff' },
      }),
      true,
    );
    expect(custom.id).toBe('custom-export-test');
    const cfg = JSON.parse(Hub.exportBuildConfig());
    expect(cfg.defaultTheme).toBe('system');
  });

  it('strips g flag in pipeline filter-lines so alternating lines do not miss matches', () => {
    const v = validateToolPack({
      schemaVersion: 1,
      id: 'filter-g',
      name: 'Filter G',
      mode: 'pipeline',
      steps: [{ op: 'filter-lines', pattern: 'err', regex: true, flags: 'gi' }],
    });
    expect(v.ok).toBe(true);
    expect(v.tools[0].steps[0].flags).toBe('i');
    const out = runPipeline('err 1\nerr 2\nerr 3', v.tools[0].steps);
    expect(out.ok).toBe(true);
    expect(out.output).toBe('err 1\nerr 2\nerr 3');
  });

  it('allows remote sync retries after a transient error status', async () => {
    let calls = 0;
    let lastError = 'HTTP 502';
    store.set('network-offline', false);
    connection.registerAdapter({
      id: 'flaky-test',
      name: 'Flaky',
      kind: 'remote',
      requiresNetwork: false,
      defaultHosts: [],
      status: () => (lastError ? 'error' : 'connected'),
      statusLabel: () => lastError || 'Connected',
      async pull() {
        calls++;
        lastError = '';
        return null;
      },
      async push() {},
    });
    connection.setActiveAdapter('flaky-test');
    const ok = await connection.syncNow(false);
    expect(ok).toBe(true);
    expect(calls).toBe(1);
    expect(lastError).toBe('');
  });
});
