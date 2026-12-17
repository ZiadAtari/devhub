/* The packs under samples/packs are references for pack authors, so they must import cleanly
   on the current engine: no validator warnings (nothing silently dropped), customCss within the cap,
   and every animation behind prefers-reduced-motion. */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { validatePack, sanitizeCustomCss } from '../../src/core/theme-schema.js';

const DIR = resolve(__dirname, '../../samples/packs');
const ids = readdirSync(DIR, { withFileTypes: true })
  .filter(d => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
  .map(d => d.name);

describe('sample Style Packs', () => {
  it('ships at least one sample', () => expect(ids.length).toBeGreaterThan(0));

  for (const id of ids) {
    describe(id, () => {
      const file = resolve(DIR, id, `devhub-pack-${id}.json`);
      it('has its JSON, generator and README', () => {
        for (const f of [file, resolve(DIR, id, 'build.mjs'), resolve(DIR, id, 'README.md')])
          expect(existsSync(f), f).toBe(true);
      });

      const raw = readFileSync(file, 'utf8');
      const r = validatePack(raw, { lenient: true });

      it('validates without warnings', () => {
        expect(r.ok, r.error).toBe(true);
        expect(r.warnings).toEqual([]);
        expect(r.pack.id).toBe(id);
        expect(r.pack.schemaVersion).toBe(3);
      });

      it('keeps customCss intact through the sanitizer', () => {
        for (const s of ['dark', 'light']) {
          const css = JSON.parse(raw).schemes?.[s]?.customCss || '';
          const san = sanitizeCustomCss(css);
          expect(san.warnings).toEqual([]);
          expect(css.length).toBeLessThanOrEqual(16384);
        }
      });

      it('puts every customCss animation behind prefers-reduced-motion', () => {
        for (const s of ['dark', 'light']) {
          const css = JSON.parse(raw).schemes?.[s]?.customCss || '';
          const gate = css.indexOf('@media (prefers-reduced-motion:no-preference)');
          const firstAnim = css.search(/animation\s*:/);
          if (firstAnim >= 0)
            expect(gate >= 0 && gate < firstAnim, `${s}: animation outside the motion gate`).toBe(true);
        }
      });
    });
  }
});
