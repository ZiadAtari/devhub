import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { KITS, TOOLS, THEMES, ADAPTERS } from '../src/kits/catalog.js';
import { validateTheme } from '../src/core/theme-schema.js';
import { loadConfig, validateAndResolveConfig, buildCsp, listPresets } from '../scripts/config.mjs';

const ROOT = process.cwd();

describe('modular platform catalog & config', () => {
  it('matches every kit, tool folder, theme, adapter, and preset on disk', () => {
    const kitTools = new Set();
    for (const [kitId, kit] of Object.entries(KITS)) {
      expect(kit.id).toBe(kitId);
      expect(kit.tools.length).toBeGreaterThan(0);
      for (const tid of kit.tools) {
        expect(TOOLS[tid]).toBeTruthy();
        expect(TOOLS[tid].kit).toBe(kitId);
        expect(kitTools.has(tid)).toBe(false);
        kitTools.add(tid);
      }
    }

    for (const [tid, tool] of Object.entries(TOOLS)) {
      expect(kitTools.has(tid)).toBe(true);
      expect(existsSync(resolve(ROOT, tool.entry.slice(1)))).toBe(true);
    }

    const diskDirs = readdirSync(resolve(ROOT, 'src/tools'), { withFileTypes: true })
      .filter(d => d.isDirectory() && existsSync(resolve(ROOT, 'src/tools', d.name, 'index.js')))
      .map(d => d.name)
      .sort();
    expect(diskDirs).toEqual(Object.keys(TOOLS).sort());

    for (const [thId, th] of Object.entries(THEMES)) {
      const p = resolve(ROOT, th.entry.slice(1));
      expect(existsSync(p)).toBe(true);
      const res = validateTheme(readFileSync(p, 'utf8'));
      expect(res.ok).toBe(true);
      expect(res.theme.id).toBe(thId);
    }

    for (const ad of Object.values(ADAPTERS)) {
      expect(existsSync(resolve(ROOT, ad.entry.slice(1)))).toBe(true);
    }

    const presets = listPresets(ROOT);
    expect(presets.length).toBeGreaterThanOrEqual(5);
    for (const p of presets) {
      const resolved = validateAndResolveConfig(p, { presetName: p.id, sourceLabel: p.path });
      expect(resolved.themes.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('builds dynamic CSPs with worker-src blob: and rejects invalid configs', () => {
    const minimal = validateAndResolveConfig(loadConfig({ preset: 'minimal' }).raw, { presetName: 'minimal' });
    const minimalCsp = buildCsp(minimal);
    expect(minimalCsp).toContain("connect-src 'none'");
    expect(minimalCsp).toContain('worker-src blob:');

    const full = validateAndResolveConfig(loadConfig({ preset: 'full' }).raw, { presetName: 'full' });
    expect(full.tools.length).toBe(Object.keys(TOOLS).length);
    expect(full.connection.mode).toBe('online');
    expect(full.connection.adapters).toEqual(['file', 'gist', 'rest']);
    const fullCsp = buildCsp(full);
    expect(fullCsp).toContain('connect-src https: http://localhost:* http://127.0.0.1:*');
    expect(fullCsp).toContain('worker-src blob:');

    const gist = validateAndResolveConfig(loadConfig({ preset: 'connected-gist' }).raw, {
      presetName: 'connected-gist',
    });
    expect(gist.connection.allowedHosts).toContain('https://api.github.com');
    expect(buildCsp(gist)).toContain('connect-src https://api.github.com;');

    const online = validateAndResolveConfig({
      schemaVersion: 1,
      kits: ['debug'],
      themes: ['dark'],
      defaultTheme: 'dark',
      connection: { mode: 'online', adapters: ['file', 'rest'], allowedHosts: [] },
      output: { filename: 'Online.html' },
    });
    expect(buildCsp(online)).toContain('connect-src https: http://localhost:* http://127.0.0.1:*');

    expect(() =>
      validateAndResolveConfig({
        schemaVersion: 1,
        kits: [],
        tools: ['json'],
        themes: ['dark'],
        connection: { mode: 'offline', adapters: ['file', 'gist'], allowedHosts: [] },
      }),
    ).toThrow(/forbidden when connection\.mode is "offline"/);

    expect(() =>
      validateAndResolveConfig({
        schemaVersion: 1,
        kits: [],
        tools: ['json'],
        themes: ['dark'],
        connection: { mode: 'allowlist', adapters: ['file'], allowedHosts: ['https://evil.com; script-src *'] },
      }),
    ).toThrow(/Invalid allowedHosts/);
  });

  it('sanitizes Schema v1 theme JSON', () => {
    expect(
      validateTheme({
        schemaVersion: 1,
        id: 'my-theme',
        name: 'My Theme',
        colorScheme: 'dark',
        tokens: { '--bg': '#111111', '--accent': '#7aa2ff' },
      }).ok,
    ).toBe(true);

    for (const badVal of ['#fff; background:url(x)', 'url(https://evil)', '{color:red}', '<script>']) {
      expect(
        validateTheme({
          schemaVersion: 1,
          id: 'bad',
          name: 'Bad',
          colorScheme: 'dark',
          tokens: { '--bg': badVal },
        }).ok,
      ).toBe(false);
    }

    expect(
      validateTheme({
        schemaVersion: 1,
        id: 'bad-key',
        name: 'Bad Key',
        colorScheme: 'dark',
        tokens: { '--unknown-var': '#000' },
      }).ok,
    ).toBe(false);
  });
});
