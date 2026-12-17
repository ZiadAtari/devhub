/* =============================================================================
   DEVHUB VISUAL COMPARE (`npm run visual:compare`)
   Screenshots two builds side by side (usually main and a pull request) across
   built-in themes, showcase Style Packs and Low graphics, and reports every
   screen that changed. Nothing is committed: both builds are shot in the same
   browser on the same machine, so fonts and anti-aliasing match.
   Output (--out, default visual-report/): report.md, plus <screen>.base.png,
   <screen>.head.png and <screen>.diff.png for each changed screen.
   Usage:
     node scripts/checks/visual-compare.mjs --base base/DevHub.html [--head dist/DevHub.html]
                                     [--out visual-report] [--only <id>] [--strict]
   Exit code is 0 unless --strict is given and a screen changed, or a build fails to load.
   ============================================================================= */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const argVal = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
};
const BASE = argVal('--base', '');
const HEAD = resolve(ROOT, argVal('--head', 'dist/DevHub.html'));
const OUT = resolve(ROOT, argVal('--out', 'visual-report'));
const ONLY = argVal('--only', '');
const STRICT = process.argv.includes('--strict');
const DELTA = 4; // a pixel counts as changed when a channel moves more than 4/255
const MIN_RATIO = 0.0005; // ignore changes under 0.05% of the screen (caret blink, sub-pixel text)
const FIXED_TIME = new Date('2026-03-02T09:30:00Z'); // same clock for both builds

if (!BASE) {
  console.error('Usage: node scripts/checks/visual-compare.mjs --base <base DevHub.html> [--head dist/DevHub.html]');
  process.exit(1);
}
for (const f of [resolve(ROOT, BASE), HEAD]) {
  if (!existsSync(f)) {
    console.error(`Missing build: ${f}`);
    process.exit(1);
  }
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('FAIL: Playwright is not installed (`npm i --no-save playwright && npx playwright install chromium`).');
  process.exit(1);
}

const pack = name => resolve(ROOT, 'test/fixtures/packs', name);
const MATRIX = [
  { id: 'dark', theme: 'dark' },
  { id: 'light', theme: 'light' },
  { id: 'light-low', theme: 'light', graphics: 'low' },
  { id: 'press-dark', pack: pack('press.json'), scheme: 'dark' },
  { id: 'press-light', pack: pack('press.json'), scheme: 'light' },
  { id: 'patchbay-dark', pack: pack('patchbay-v3.json'), scheme: 'dark' },
  { id: 'dune-light', pack: pack('dune.json'), scheme: 'light' },
  { id: 'glass-dark', pack: pack('liquid-glass.json'), scheme: 'dark' },
  { id: 'glass-light-low', pack: pack('liquid-glass.json'), scheme: 'light', graphics: 'low' },
].filter(e => !ONLY || e.id === ONLY);

const VIEWS = [
  { name: 'home', hash: '#/home' },
  { name: 'json', hash: '#/json' },
  { name: 'tasks', hash: '#/tasks' },
  { name: 'logs', hash: '#/logs' },
  { name: 'pkg', hash: '#/pkg' },
  { name: 'palette', hash: '#/home', palette: true },
  { name: 'ticket', hash: '#/tasks', ticket: true },
];

async function shootBuild(browser, file, entry) {
  const url = pathToFileURL(resolve(ROOT, file)).href;
  const q = entry.graphics ? `?graphics=${entry.graphics}` : '';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(url + q + '#/home');
  await page.waitForSelector('#sidebar .nav-item');
  const packText = entry.pack ? readFileSync(entry.pack, 'utf8') : '';
  await page.evaluate(
    ([e, t]) => {
      const H = window.DevHub;
      if (t) {
        const th = H.themes.importTheme(t, true);
        H.appearance.applyPackDefaults(th);
        H.themes.apply(th.id, true, e.scheme);
      } else {
        H.themes.apply(e.theme, true);
      }
    },
    [entry, packText],
  );
  await page.waitForTimeout(500);
  const shots = {};
  for (const v of VIEWS) {
    // Close any dialog the previous view opened, then switch tools in place (no reload).
    for (let i = 0; i < 3 && (await page.$('.overlay')); i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
    await page.evaluate(h => {
      if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else location.hash = h;
    }, v.hash);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    if (v.palette) {
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(300);
    }
    if (v.ticket) {
      await page.click('#tk-new').catch(() => {});
      await page.waitForTimeout(400);
      await page.keyboard.type('Visual check ticket');
    }
    await page.evaluate(() => {
      // Every PR bumps the version, so pin the version label or every screen would differ.
      const ver = document.querySelector('#version');
      if (ver && ver.textContent !== 'v0.0.0') ver.textContent = 'v0.0.0';
      document.activeElement?.blur?.();
      return document.fonts?.ready;
    });
    shots[v.name] = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  }
  await ctx.close();
  return shots;
}

/* Pixel diff in the browser (no image libraries needed). Returns the changed share and a diff PNG. */
async function diffPng(page, a, b) {
  return page.evaluate(
    async ([a64, b64, delta]) => {
      const load = src =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = 'data:image/png;base64,' + src;
        });
      const [ia, ib] = await Promise.all([load(a64), load(b64)]);
      const w = Math.max(ia.width, ib.width);
      const h = Math.max(ia.height, ib.height);
      const pixels = img => {
        const c = new OffscreenCanvas(w, h);
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        return x.getImageData(0, 0, w, h);
      };
      const da = pixels(ia).data;
      const db = pixels(ib).data;
      const out = new ImageData(w, h);
      let changed = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        // Faded copy of the new screen, with changed pixels in magenta.
        const g = (db[i] + db[i + 1] + db[i + 2]) / 3;
        if (d > delta) {
          changed++;
          out.data.set([255, 0, 200, 255], i);
        } else {
          const v = 200 + g / 5;
          out.data.set([v, v, v, 255], i);
        }
      }
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d').putImageData(out, 0, 0);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { ratio: changed / (w * h), sizeChanged: ia.width !== ib.width || ia.height !== ib.height, png: btoa(s) };
    },
    [a.toString('base64'), b.toString('base64'), DELTA],
  );
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const rows = [];
try {
  const cmp = await (await browser.newContext()).newPage();
  for (const entry of MATRIX) {
    if (entry.pack && !existsSync(entry.pack)) {
      console.warn(`skip ${entry.id}: missing ${entry.pack}`);
      continue;
    }
    const base = await shootBuild(browser, BASE, entry);
    const head = await shootBuild(browser, HEAD, entry);
    for (const v of VIEWS) {
      const screen = `${entry.id}__${v.name}`;
      const a = base[v.name];
      const b = head[v.name];
      if (Buffer.compare(a, b) === 0) {
        rows.push({ screen, ratio: 0 });
        continue;
      }
      const d = await diffPng(cmp, a, b);
      rows.push({ screen, ratio: d.ratio });
      if (d.ratio >= MIN_RATIO || d.sizeChanged) {
        writeFileSync(resolve(OUT, `${screen}.base.png`), a);
        writeFileSync(resolve(OUT, `${screen}.head.png`), b);
        writeFileSync(resolve(OUT, `${screen}.diff.png`), Buffer.from(d.png, 'base64'));
      }
    }
    console.log(`shot ${entry.id}`);
  }
} finally {
  await browser.close();
}

const changed = rows.filter(r => r.ratio >= MIN_RATIO);
const pct = r => (r * 100).toFixed(2) + '%';
const md = [
  '## Visual changes',
  '',
  changed.length
    ? `${changed.length} of ${rows.length} screens look different from the base build. Before, after and diff images are in the **visual-report** artifact (diff: changed pixels in magenta).`
    : `No visual changes: all ${rows.length} screens match the base build.`,
  '',
  ...(changed.length
    ? ['| Screen | Pixels changed |', '| --- | ---: |', ...changed.map(r => `| \`${r.screen}\` | ${pct(r.ratio)} |`)]
    : []),
  '',
].join('\n');
writeFileSync(resolve(OUT, 'report.md'), md);
console.log('\n' + md);

if (STRICT && changed.length) process.exit(1);
