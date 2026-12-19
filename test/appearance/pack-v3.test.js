import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  compileColor,
  evalHex,
  isSafeSvg,
  validateAsset,
  buildV3Css,
  kitAccentTokens,
} from '../../src/core/pack-v3.js';
import { validatePack } from '../../src/core/theme-schema.js';
import { compilePack, paintCompiled, setSafeStyleMode } from '../../src/core/pack-engine.js';
import { themes } from '../../src/core/themes.js';
import { appearance } from '../../src/core/appearance.js';
import { validateDesignDraft } from '../../src/core/style-studio.js';
import { buildSchema, schemaText, SCHEMA_PATH } from '../../scripts/pack-schema.mjs';

const svg = body => 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`);

const base = extra => ({
  schemaVersion: 3,
  id: 'v3-test',
  name: 'V3 Test',
  colorScheme: 'dark',
  tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#ff7a45' },
  ...extra,
});

describe('Style Pack v3: colour expressions', () => {
  const palette = { ink: '#101418', amber: '#ffb000', hot: '{amber}' };

  it('compiles palette refs, mixes, alpha and lighten/darken to CSS', () => {
    expect(compileColor('{amber}', palette)).toBe('#ffb000');
    expect(compileColor('{hot}', palette)).toBe('#ffb000');
    expect(compileColor('alpha({amber}, 0.5)', palette)).toMatch(/color-mix\(in srgb, #ffb000 50%, transparent\)/);
    expect(compileColor('mix({amber}, {ink}, 25%)', palette)).toMatch(/color-mix\(in oklab, #ffb000 25%, #101418\)/);
    expect(compileColor('lighten({ink}, 10%)', palette)).toMatch(/color-mix/);
    expect(compileColor('var(--accent)', palette)).toBe('var(--accent)');
  });

  it('rejects unknown refs, CSS injection and runaway recursion', () => {
    expect(compileColor('{nope}', palette)).toBeNull();
    expect(compileColor('red; } body { display:none', palette)).toBeNull();
    expect(compileColor('{a}', { a: '{b}', b: '{a}' })).toBeNull();
  });

  it('evaluates expressions to concrete hex for seeds and previews', () => {
    expect(evalHex('{amber}', palette)).toBe('#ffb000');
    expect(evalHex('mix(#000000, #ffffff, 50%)', palette)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('Style Pack v3: assets', () => {
  it('accepts safe images and rejects scripted SVG or bad data', () => {
    expect(validateAsset(svg('<rect width="4" height="4"/>')).ok).toBe(true);
    expect(isSafeSvg('<svg><script>alert(1)</script></svg>')).toBe(false);
    expect(isSafeSvg('<svg><rect onload="x()"/></svg>')).toBe(false);
    expect(isSafeSvg('<svg><image href="https://evil.example/x.png"/></svg>')).toBe(false);
    expect(validateAsset(svg('<script>alert(1)</script>')).ok).toBe(false);
    expect(validateAsset('data:image/png;base64,AAAA').ok).toBe(false);
    expect(validateAsset('https://example.com/a.png').ok).toBe(false);
  });
});

describe('Style Pack v3: validation', () => {
  it('is strict by default and lenient on request, returning warnings', () => {
    const raw = base({
      components: { 'nav.item': { background: '{amber}', bogus: 1 } },
      palette: { amber: '#ffb000' },
    });
    expect(validatePack(raw).ok).toBe(false);
    const r = validatePack(raw, { lenient: true });
    expect(r.ok).toBe(true);
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.pack.components['nav.item'].background)).toContain('{amber}');
  });

  it('notes unknown top-level keys without failing in lenient mode', () => {
    const r = validatePack(base({ futureThing: true }), { lenient: true });
    expect(r.ok).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/futureThing/);
  });

  it('accepts colour expressions in tokens and per-scheme accents', () => {
    const r = validatePack(
      base({
        colorScheme: 'dual',
        palette: { amber: '#ffb000', paper: '#f4efe6' },
        appearance: { accent: { dark: '#ffb000', light: '#a35b00' } },
        schemes: {
          dark: {
            tokens: {
              '--bg': '#101418',
              '--text': '#e8eaed',
              '--accent': '{amber}',
              '--accent-weak': 'alpha({amber}, 0.2)',
            },
          },
          light: { tokens: { '--bg': '{paper}', '--text': '#1a1a1a' } },
        },
      }),
    );
    expect(r.ok, r.error).toBe(true);
    expect(r.pack.schemes.dark.accent).toBe('#ffb000');
    expect(r.pack.schemes.light.accent).toBe('#a35b00');
  });

  it('validates brand, effects, motion and kit accent maps', () => {
    const r = validatePack(
      base({
        palette: { amber: '#ffb000' },
        assets: { logo: svg('<circle r="4"/>') },
        brand: { name: 'Patch', logo: 'asset:logo' },
        effects: {
          glow: { color: '{amber}', radius: 12, targets: ['slot.notch'] },
          grain: { opacity: 0.08 },
          vignette: { opacity: 0.3 },
        },
        motion: { duration: 180, easing: 'snap', hoverLift: 2, animations: { 'slot.notch': 'glow-pulse' } },
        dynamic: { kitAccents: { debug: '#ff4d6d', web: '{amber}' } },
      }),
    );
    expect(r.ok, r.error).toBe(true);
    expect(validatePack(base({ brand: { logo: 'asset:missing' } })).ok).toBe(false);
    // Stored packs keep images in IndexedDB, so their refs survive a reload.
    expect(validatePack(base({ brand: { logo: 'asset:logo' } }), { externalAssets: true }).pack.brand.logo).toBe(
      'asset:logo',
    );
    expect(validatePack(base({ dynamic: { kitAccents: { nope: '#fff000' } } })).ok).toBe(false);
  });
});

describe('Style Pack v3: CSS output', () => {
  it('wraps component rules in @layer pack without specificity hacks and gates animations on reduced motion', () => {
    const pack = validatePack(
      base({
        palette: { amber: '#ffb000' },
        components: { 'nav.item': { background: '{amber}', radius: 6, hover: { lift: 2 } } },
        motion: { animations: { 'slot.notch': 'pulse' } },
      }),
    ).pack;
    const c = compilePack(pack, 'dark');
    const css = buildV3Css({ palette: c.palette, components: c.components, motion: c.motion });
    expect(css).toContain('@layer pack');
    expect(css).not.toContain('#dh-pk-a');
    expect(css).toMatch(/#ffb000/);
    expect(css).toMatch(/prefers-reduced-motion: no-preference/);
    expect(css).not.toMatch(/<\/style|expression\(|url\(\s*['"]?(https?|javascript):/i);
  });

  it('turns a kit accent map into --kit-* tokens', () => {
    const t = kitAccentTokens({ debug: '#ff4d6d', web: '{amber}' }, { amber: '#ffb000' });
    expect(t['--kit-debug']).toBe('#ff4d6d');
    expect(t['--kit-web']).toBe('#ffb000');
  });

  it('renders glow-pulse via a compositor-friendly ::after opacity animation without animated filter', () => {
    const pack = validatePack(
      base({
        palette: { teal: '#2dd4bf' },
        effects: { glow: { color: '{teal}', radius: 9, targets: ['slot.notch'] } },
        components: { 'slot.notch': { radius: 999, animation: { name: 'glow-pulse', duration: 2600 } } },
      }),
    ).pack;
    const c = compilePack(pack, 'dark');
    const css = buildV3Css({ palette: c.palette, components: c.components, effects: c.effects, motion: c.motion });
    expect(css).toContain('@keyframes dh-glow-pulse{0%,100%{opacity:0}50%{opacity:1}}');
    expect(css).toContain('.hm-slot-notch::after{');
    expect(css).toContain('animation:dh-glow-pulse 2600ms');
    expect(css).not.toMatch(/@keyframes dh-glow-pulse[^}]*filter:/);
  });
});

describe('Style Pack v3: engine, import and export', () => {
  beforeEach(() => {
    localStorage.clear();
    setSafeStyleMode(false);
    document.body.innerHTML =
      '<div id="app"><aside id="sidebar"><div class="brand"><div class="logo">&lt;/&gt;</div><span class="name">DevHub</span></div></aside><nav id="nav"></nav><button id="theme"></button><div id="view"></div></div><div id="toasts"></div>';
    document.documentElement.removeAttribute('style');
    themes.init('dark');
    appearance.reset(false);
  });
  afterEach(() => {
    for (const t of themes.list()) if (!t.builtin) themes.removeCustom(t.id);
    localStorage.clear();
  });

  it('applies per-scheme component overrides and paints the v3 style tag', () => {
    const pack = validatePack(
      base({
        colorScheme: 'dual',
        palette: { amber: '#ffb000' },
        components: { card: { background: '#222222' } },
        schemes: {
          dark: { tokens: { '--bg': '#101418', '--text': '#e8eaed' } },
          light: {
            tokens: { '--bg': '#fafafa', '--text': '#111111' },
            components: { card: { background: '#eeeeee' } },
          },
        },
      }),
    ).pack;
    const dark = compilePack(pack, 'dark');
    const light = compilePack(pack, 'light');
    expect(JSON.stringify(dark.components.card)).toContain('#222222');
    expect(JSON.stringify(light.components.card)).toContain('#eeeeee');
    paintCompiled(light);
    expect(document.getElementById('dh-pack-v3')?.textContent).toMatch(/#eeeeee/);
    setSafeStyleMode(true);
    paintCompiled(light, { safeMode: true });
    expect(document.getElementById('dh-pack-v3')?.textContent || '').toBe('');
  });

  it('imports leniently with warnings and exports v3 blocks plus assets', () => {
    const json = JSON.stringify(
      base({
        id: 'v3-roundtrip',
        palette: { amber: '#ffb000' },
        assets: { logo: svg('<circle r="4"/>') },
        brand: { name: 'Patch', logo: 'asset:logo' },
        components: { tab: { color: '{amber}', wobble: 3 } },
      }),
    );
    const imported = themes.importTheme(json, true);
    expect(imported.warnings.length).toBeGreaterThan(0);
    const out = JSON.parse(themes.exportPack('v3-roundtrip'));
    expect(out.schemaVersion).toBe(3);
    expect(out.brand.name).toBe('Patch');
    expect(out.palette.amber).toBe('#ffb000');
    expect(out.assets.logo).toMatch(/^data:image\/svg\+xml/);
  });

  it('validates Studio design JSON and reports stray blocks', () => {
    expect(validateDesignDraft('{').ok).toBe(false);
    const r = validateDesignDraft(JSON.stringify({ components: { card: { radius: 4 } }, tokens: {} }));
    expect(r.ok).toBe(true);
    expect(r.design.components.card.radius).toEqual([4]);
    expect(r.warnings.join(' ')).toMatch(/tokens/);
  });
});

describe('Pack JSON Schema', () => {
  it('is generated from the validator option lists and committed up to date', () => {
    const schema = buildSchema();
    expect(schema.properties.components).toBeTruthy();
    expect(readFileSync(resolve(process.cwd(), SCHEMA_PATH), 'utf8').replace(/\r\n/g, '\n')).toBe(
      schemaText().replace(/\r\n/g, '\n'),
    );
  });
});

describe('Tool parts: inheritance and tones', () => {
  const pack = components => {
    const r = validatePack({ schemaVersion: 3, id: 'tp', name: 'TP', colorScheme: 'dark', tokens: {}, components });
    if (!r.ok) throw new Error(r.error);
    return r.pack;
  };
  const css = components => buildV3Css({ palette: {}, components: pack(components).components });

  it('gives tool parts the shape of their parent part when the pack does not style them', () => {
    const out = css({
      chip: { radius: 0, border: '2px solid #111111', background: '#222222', font: 'mono' },
      panel: { radius: 0, border: '2px solid #111111', shadow: '6px 6px 0 #000000' },
      input: { radius: 0, border: '2px solid #111111' },
      'input:focus': { border: '2px solid #c8324a' },
      card: { radius: 0, shadow: '4px 4px 0 #000000' },
    });
    expect(out).toMatch(/\.badge\{[^}]*border-radius:0px/);
    expect(out).toMatch(/\.badge\{[^}]*font-family:var\(--mono\)/);
    expect(out).not.toMatch(/\.badge[^{]*\{[^}]*#222222/); // chip paint is not inherited
    expect(out).toMatch(/\.alert, \.msg, \.banner\{[^}]*border:2px solid #111111/);
    expect(out).not.toMatch(/\.alert[^{]*\{[^}]*box-shadow/);
    expect(out).toMatch(/\.rx\{[^}]*border:2px solid #111111/);
    expect(out).toMatch(/\.rx\.is-focused\{[^}]*#c8324a/);
    expect(out).toMatch(/\.board \.card\{[^}]*box-shadow/);
  });

  it('lets a pack style a tool part itself', () => {
    const out = css({ chip: { radius: 0 }, badge: { radius: 9 } });
    expect(out).toContain('.badge{border-radius:9px}');
    expect(out).not.toContain('.badge{border-radius:0px}');
  });

  it('keeps tone colours on toned chips, badges and alerts', () => {
    const out = css({ chip: { background: '#222222', color: '#eeeeee', radius: 0 } });
    expect(out).toContain('.chip:not(.err):not(.warn):not(.ok):not(.info):not(.acc){');
    expect(out).toMatch(/\.chip\{border-radius:0px\}/);
    const paint = out.match(/\.chip:not\(\.err\)[^{]*\{([^}]*)\}/)[1];
    expect(paint).toContain('#222222');
    expect(paint).not.toContain('border-radius');
  });

  it('keeps error toasts red when a pack paints toasts', () => {
    const out = css({ toast: { background: '#ffffff', color: '#111111', radius: 999 } });
    const paint = out.match(/\.toast:not\(\.error\)\{([^}]*)\}/)[1];
    expect(paint).toContain('#ffffff');
    expect(paint).toContain('#111111');
    expect(out).toMatch(/\.toast\{border-radius:999px\}/);
  });

  it('accepts the new parts and the stat on state in validation', () => {
    const p = pack({
      badge: { radius: 0 },
      'stat:on': { border: '2px solid #ffffff' },
      'table.head': { case: 'upper' },
    });
    expect(Object.keys(p.components)).toEqual(['badge', 'stat:on', 'table.head']);
  });
});
