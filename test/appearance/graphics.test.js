import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildEffectsCss } from '../../src/core/effects.js';
import { compileDesignSections } from '../../src/core/painter.js';
import { graphicsMode, isLowGraphics, setGraphicsMode, onGraphicsChange } from '../../src/core/graphics.js';

const ctx = { palette: {}, compileColor: c => c, partSelector: p => '.' + p };

describe('Low graphics', () => {
  afterEach(() => setGraphicsMode('full'));

  it('defaults to full, persists the choice and mirrors it on <html>', () => {
    expect(graphicsMode()).toBe('full');
    const seen = [];
    const off = onGraphicsChange(m => seen.push(m));
    setGraphicsMode('low');
    expect(isLowGraphics()).toBe(true);
    expect(document.documentElement.dataset.graphics).toBe('low');
    setGraphicsMode('nonsense');
    expect(graphicsMode()).toBe('low');
    off();
    expect(seen).toEqual(['low']);
  });

  it('drops costly effects and swaps glass for solid surfaces', () => {
    const fx = {
      glow: { radius: 10, strength: 0.4, color: '#ff0000', targets: ['panel'] },
      glass: { targets: ['sidebar', 'modal'], fallbackBlur: 20, saturate: 1.4, opaque: '#112233' },
      backdrop: { blur: 12, targets: ['menu'] },
    };
    const full = buildEffectsCss(fx, ctx);
    expect(full).toContain('backdrop-filter');
    const low = buildEffectsCss(fx, { ...ctx, lowGraphics: true });
    expect(low).not.toContain('backdrop-filter');
    expect(low).not.toContain('#ff0000');
    expect(low).toContain('.sidebar, .modal{background-color:#112233}');
    expect(low).toContain('.menu{background-color:var(--panel)}');
  });

  it('recompiles the effects section when the mode changes', () => {
    const design = { effects: { glow: { radius: 10, strength: 0.4, color: '#ff0000', targets: ['panel'] } } };
    const a = compileDesignSections(design, {});
    const b = compileDesignSections(design, { lowGraphics: true });
    expect(a.effects).not.toBe(b.effects);
    expect(compileDesignSections(design, { lowGraphics: true, safeMode: true }).effects).toBe('');
  });

  it('turns off motion, blur and dialog shadows in CSS that outranks packs', () => {
    const css = readFileSync(resolve(__dirname, '../../src/styles/base.css'), 'utf8');
    const block = css.slice(css.indexOf(":root[data-graphics='low']"));
    for (const decl of [
      'transition: none !important',
      'animation: none !important',
      'backdrop-filter: none !important',
    ])
      expect(block).toContain(decl);
  });
});
