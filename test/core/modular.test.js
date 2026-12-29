import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { KITS, TOOLS, THEMES, ADAPTERS } from '../../src/kits/catalog.js';
import { validateTheme } from '../../src/core/theme-schema.js';
import {
  loadConfig,
  validateAndResolveConfig,
  buildCsp,
  listPresets,
  generateVirtualEntry,
} from '../../scripts/config.mjs';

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
    expect(minimal.runtimeCustomTools).toBe(false);
    expect(minimal.styleStudio).toBe(false);
    expect(minimal.liquidGlass).toBe(false);
    const minimalEntry = generateVirtualEntry(minimal);
    expect(minimalEntry).not.toContain('tool-builder-ui.js');
    expect(minimalEntry).not.toContain('style-studio.js');
    expect(minimalEntry).not.toContain('liquid-glass.js');
    const minimalCsp = buildCsp(minimal);
    expect(minimalCsp).toContain("connect-src 'none'");
    expect(minimalCsp).toContain('worker-src blob:');

    const full = validateAndResolveConfig(loadConfig({ preset: 'full' }).raw, { presetName: 'full' });
    expect(full.runtimeCustomTools).toBe(true);
    expect(full.styleStudio).toBe(true);
    expect(full.liquidGlass).toBe(true);
    const fullEntry = generateVirtualEntry(full);
    expect(fullEntry).toContain('tool-builder-ui.js');
    expect(fullEntry).toContain('style-studio.js');
    expect(fullEntry).toContain('liquid-glass.js');
    expect(full.tools.length).toBe(Object.keys(TOOLS).length);

    expect(() =>
      validateAndResolveConfig({
        schemaVersion: 1,
        kits: [],
        tools: ['json'],
        themes: ['dark'],
        styleStudio: 'nope',
      }),
    ).toThrow(/styleStudio must be a boolean/);
    expect(() =>
      validateAndResolveConfig({
        schemaVersion: 1,
        kits: [],
        tools: ['json'],
        themes: ['dark'],
        liquidGlass: 123,
      }),
    ).toThrow(/liquidGlass must be a boolean/);
    expect(full.connection.mode).toBe('online');
    expect(full.connection.adapters).toEqual(['file', 'gist', 'rest']);
    const fullCsp = buildCsp(full);
    expect(fullCsp).toContain('connect-src https: http://localhost:* http://127.0.0.1:*');
    expect(fullCsp).toContain('worker-src blob:');

    const gist = validateAndResolveConfig(loadConfig({ preset: 'connected-gist' }).raw, {
      presetName: 'connected-gist',
    });
    expect(gist.connection.allowedHosts).toContain('https://api.github.com');
    expect(buildCsp(gist)).toContain('connect-src https://api.github.com https://gist.githubusercontent.com;');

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

  it('bundles the tool network broker only where the build can reach the network', () => {
    const resolve = (preset, extra = {}) => {
      const raw = { ...loadConfig({ preset }).raw, ...extra };
      return validateAndResolveConfig(raw, { presetName: preset });
    };
    for (const preset of ['minimal', 'web', 'node']) {
      const r = resolve(preset);
      expect(r.toolNetwork, preset).toBe(false);
      expect(generateVirtualEntry(r)).not.toContain('net-ui.js');
      // asking for it changes nothing: the offline CSP blocks the network anyway
      expect(resolve(preset, { toolNetwork: true }).toolNetwork).toBe(false);
    }
    expect(resolve('full').toolNetwork).toBe(true);
    expect(generateVirtualEntry(resolve('full'))).toContain('net-ui.js');
    expect(resolve('connected-gist').toolNetwork).toBe(true);
    expect(generateVirtualEntry(resolve('full', { toolNetwork: false }))).not.toContain('net-ui.js');
    expect(loadConfig({ preset: 'full', toolNetwork: 'off' }).raw.toolNetwork).toBe(false);
    expect(() => loadConfig({ preset: 'full', toolNetwork: 'maybe' })).toThrow(/on or off/);
    expect(() => resolve('full', { toolNetwork: 'yes' })).toThrow(/toolNetwork must be a boolean/);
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

  it('keeps catalog.js metadata in sync with DevHub.register(...) across all built-in tools', () => {
    for (const kit of Object.values(KITS)) {
      expect(typeof kit.defaultGroup).toBe('string');
      expect(kit.defaultGroup.length).toBeGreaterThan(0);
    }

    for (const [tid, meta] of Object.entries(TOOLS)) {
      const src = readFileSync(resolve(ROOT, meta.entry.slice(1)), 'utf8');
      const regIdx = src.indexOf('DevHub.register(');
      expect(regIdx).toBeGreaterThanOrEqual(0);
      const head = src.slice(regIdx, regIdx + 600);
      const idMatch = /\bid:\s*['"]([^'"]+)['"]/.exec(head);
      const kitMatch = /\bkit:\s*['"]([^'"]+)['"]/.exec(head);
      const groupMatch = /\bgroup:\s*['"]([^'"]+)['"]/.exec(head);

      expect(idMatch?.[1]).toBe(tid);
      expect(kitMatch?.[1]).toBe(meta.kit);
      expect(groupMatch?.[1]).toBe(meta.group);
    }
  });

  it('validates customTools build-time entries and rejects unsafe paths', () => {
    const tmp = mkdtempSync(resolve(tmpdir(), 'devhub-custom-tools-'));
    try {
      mkdirSync(resolve(tmp, 'custom-tools/hello'), { recursive: true });
      writeFileSync(resolve(tmp, 'custom-tools/hello/index.js'), 'export default 1;\n');

      const resolved = validateAndResolveConfig(
        {
          schemaVersion: 1,
          kits: [],
          tools: ['json'],
          customTools: ['./custom-tools/hello/index.js', 'custom-tools/hello/index.js'],
          themes: ['dark'],
          defaultTheme: 'dark',
          connection: { mode: 'offline', adapters: ['file'], allowedHosts: [] },
        },
        { rootDir: tmp },
      );
      expect(resolved.customTools).toEqual(['/custom-tools/hello/index.js']);
      expect(generateVirtualEntry(resolved)).toContain("import '/custom-tools/hello/index.js';");

      expect(() =>
        validateAndResolveConfig(
          {
            schemaVersion: 1,
            kits: [],
            tools: ['json'],
            customTools: ['../outside.js'],
            themes: ['dark'],
          },
          { rootDir: tmp },
        ),
      ).toThrow(/stay inside the workspace root/);

      expect(() =>
        validateAndResolveConfig(
          {
            schemaVersion: 1,
            kits: [],
            tools: ['json'],
            customTools: ['custom-tools/missing.js'],
            themes: ['dark'],
          },
          { rootDir: tmp },
        ),
      ).toThrow(/not found/);

      expect(() =>
        validateAndResolveConfig(
          {
            schemaVersion: 1,
            kits: [],
            tools: ['json'],
            customTools: ['custom-tools/hello/index.txt'],
            themes: ['dark'],
          },
          { rootDir: tmp },
        ),
      ).toThrow(/\.js or \.mjs/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
