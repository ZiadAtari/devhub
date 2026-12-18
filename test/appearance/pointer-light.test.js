import { describe, it, expect, afterEach } from 'vitest';
import { buildEffectsCss } from '../../src/core/effects.js';
import { partQueryList } from '../../src/core/pack-v3.js';
import { validatePack } from '../../src/core/theme-schema.js';
import { litTarget, pointerLightStats, stopPointerLight, updatePointerLight } from '../../src/core/pointer-light.js';

const ctx = { palette: {}, compileColor: c => c, partSelector: p => '.' + p };
const pack = pointer => ({
  schemaVersion: 3,
  id: 'pointer-test',
  name: 'Pointer Test',
  colorScheme: 'dark',
  tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#6b8cff' },
  effects: { pointer },
});

describe('effects.pointer', () => {
  afterEach(() => stopPointerLight());

  it('validates targets and defaults them', () => {
    const r = validatePack(pack({}));
    expect(r.ok).toBe(true);
    expect(r.pack.effects.pointer.targets).toEqual(['card', 'slot', 'smart-input', 'panel', 'button']);
    const r2 = validatePack(pack({ targets: ['card', 'nope'] }), { lenient: true });
    expect(r2.pack.effects.pointer.targets).toEqual(['card']);
  });

  it('hands the non-inheriting properties to the pseudo-elements packs draw with', () => {
    const css = buildEffectsCss({ pointer: { targets: ['card', 'slot'] } }, ctx);
    expect(css).toContain('#app::before,#app::after{--mx:inherit;--my:inherit}');
    expect(css).toContain('.card::before,.card::after,.slot::before,.slot::after{--lx:inherit;--ly:inherit}');
  });

  it('is off in Low graphics', () => {
    expect(buildEffectsCss({ pointer: { targets: ['card'] } }, { ...ctx, lowGraphics: true })).toBe('');
  });

  it('starts, follows the target list, and stops in safe mode', () => {
    updatePointerLight({ targets: ['card'] }, partQueryList(['card']));
    expect(pointerLightStats()).toEqual({ on: true, selector: '.tool-card', lit: false });
    updatePointerLight({ targets: ['card', 'slot'] }, partQueryList(['card', 'slot']));
    expect(pointerLightStats().selector).toBe('.tool-card, .hm-slot-card');
    updatePointerLight({ targets: ['card'] }, partQueryList(['card']), { safeMode: true });
    expect(pointerLightStats()).toEqual({ on: false });
  });

  it('finds the lit surface from the element under the pointer', () => {
    document.body.innerHTML = '<div class="tool-card"><b id="t">x</b></div><p id="o">y</p>';
    expect(litTarget(document.getElementById('t'), '.tool-card')).toBe(document.querySelector('.tool-card'));
    expect(litTarget(document.getElementById('o'), '.tool-card')).toBe(null);
    expect(litTarget(null, '.tool-card')).toBe(null);
    expect(litTarget(document.getElementById('t'), '')).toBe(null);
  });
});
