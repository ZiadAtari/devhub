/* =============================================================================
   DEVHUB VISUAL REGRESSION BASELINE (`npm run visual`)
   Captures or compares 1440x900 screenshots across built-in themes and showcase
   Style Packs (Home, JSON, Diff, and Command Palette modal).
   Usage:
     node scripts/checks/visual-baseline.mjs [--update] [--require-browser]
   ============================================================================= */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const BUILD_PATH = resolve(ROOT, 'dist/DevHub.html');
const BASELINE_DIR = resolve(ROOT, 'test/visual-baselines');
const UPDATE = process.argv.includes('--update');
const REQUIRE_BROWSER = process.argv.includes('--require-browser');
const MAX_DIFF_RATIO = 0.005; // 0.5% pixels differing by > 4/255

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  const msg =
    'Playwright is not installed (`npm i --no-save playwright && npx playwright install chromium`). Visual baseline skipped.';
  if (REQUIRE_BROWSER) {
    console.error('FAIL: ' + msg);
    process.exit(1);
  }
  console.log(msg);
  process.exit(0);
}

if (!existsSync(BUILD_PATH)) {
  console.error('dist/DevHub.html is missing. Run `npm run build` first.');
  process.exit(1);
}

const MATRIX = [
  { id: 'default-dark', packPath: null, themeId: 'dark', scheme: 'dark' },
  { id: 'default-light', packPath: null, themeId: 'light', scheme: 'light' },
  { id: 'patchbay-v3-dark', packPath: resolve(ROOT, 'test/fixtures/packs/patchbay-v3.json'), scheme: 'dark' },
  { id: 'dune-dark', packPath: resolve(ROOT, 'test/fixtures/packs/dune.json'), scheme: 'dark' },
  { id: 'dune-light', packPath: resolve(ROOT, 'test/fixtures/packs/dune.json'), scheme: 'light' },
  { id: 'liquid-glass-dark', packPath: resolve(ROOT, 'test/fixtures/packs/liquid-glass.json'), scheme: 'dark' },
  { id: 'liquid-glass-light', packPath: resolve(ROOT, 'test/fixtures/packs/liquid-glass.json'), scheme: 'light' },
];

const VIEWS = [
  { name: 'home', hash: '#/home' },
  { name: 'json', hash: '#/json' },
  { name: 'diff', hash: '#/diff' },
  { name: 'palette', hash: '#/home', modal: true },
];

async function diffPngBuffers(page, bufA, bufB) {
  const aB64 = bufA.toString('base64');
  const bB64 = bufB.toString('base64');
  return page.evaluate(
    async ([a, b]) => {
      const load = src =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = 'data:image/png;base64,' + src;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) {
        return { sameSize: false, diffRatio: 1, maxDelta: 255 };
      }
      const w = ia.width;
      const h = ia.height;
      const draw = img => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const da = draw(ia);
      const db = draw(ib);
      let diffPixels = 0;
      let maxDelta = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        if (d > maxDelta) maxDelta = d;
        if (d > 4) diffPixels++;
      }
      return { sameSize: true, diffRatio: diffPixels / (w * h), maxDelta };
    },
    [aB64, bB64],
  );
}

const url = pathToFileURL(BUILD_PATH).href;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
mkdirSync(BASELINE_DIR, { recursive: true });

let failures = 0;
try {
  const cmpCtx = await browser.newContext();
  const cmpPage = await cmpCtx.newPage();

  for (const entry of MATRIX) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForSelector('#sidebar .nav-item');

    if (entry.packPath) {
      const jsonText = readFileSync(entry.packPath, 'utf8');
      await page.evaluate(
        ([t, sch]) => {
          const th = window.DevHub.themes.importTheme(t, true);
          window.DevHub.appearance.applyPackDefaults(th);
          window.DevHub.themes.apply(th.id, true, sch);
        },
        [jsonText, entry.scheme],
      );
    } else {
      await page.evaluate(id => window.DevHub.themes.apply(id, true), entry.themeId);
    }
    await page.waitForTimeout(800);

    for (const view of VIEWS) {
      await page.goto(url + view.hash);
      await page.waitForTimeout(450);
      if (view.modal) {
        await page.keyboard.press('Control+k');
        await page.waitForTimeout(350);
      }
      await page.evaluate(() => document.fonts?.ready);
      const shot = await page.screenshot({ animations: 'disabled' });
      const file = resolve(BASELINE_DIR, `${entry.id}__${view.name}.png`);
      if (UPDATE) {
        writeFileSync(file, shot);
        console.log(`saved ${entry.id}__${view.name}.png`);
      } else if (!existsSync(file)) {
        console.error(`MISS  ${entry.id}__${view.name}.png (run with --update first)`);
        failures++;
      } else {
        const expected = readFileSync(file);
        if (Buffer.compare(shot, expected) === 0) {
          console.log(`ok    ${entry.id}__${view.name}.png`);
        } else {
          const d = await diffPngBuffers(cmpPage, expected, shot);
          if (!d.sameSize || d.diffRatio > MAX_DIFF_RATIO) {
            console.error(
              `DIFF  ${entry.id}__${view.name}.png (ratio=${(d.diffRatio * 100).toFixed(3)}%, maxDelta=${d.maxDelta})`,
            );
            failures++;
          } else {
            console.log(`ok    ${entry.id}__${view.name}.png (ratio=${(d.diffRatio * 100).toFixed(3)}%)`);
          }
        }
      }
      if (view.modal) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
      }
    }
    await ctx.close();
  }
  await cmpCtx.close();
} finally {
  await browser.close();
}

if (failures > 0) process.exit(1);
