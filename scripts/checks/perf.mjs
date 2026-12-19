/* =============================================================================
   DEVHUB PERFORMANCE BENCHMARK & BUDGET CHECKER (`npm run perf`)
   Drives dist/DevHub.html in headless Chromium across the default theme and
   the showcase Style Packs (test/fixtures/packs/*.json).
   Usage:
     node scripts/checks/perf.mjs [--throttle 1|4] [--runs 3] [--json out.json] [--check] [--time-scale 1.6] [--require-browser]
   ============================================================================= */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const BUILD_PATH = resolve(ROOT, 'dist/DevHub.html');
const PACKS = [
  { id: 'default', path: null },
  { id: 'patchbay-v3', path: resolve(ROOT, 'test/fixtures/packs/patchbay-v3.json') },
  { id: 'dune', path: resolve(ROOT, 'test/fixtures/packs/dune.json') },
  { id: 'liquid-glass', path: resolve(ROOT, 'test/fixtures/packs/liquid-glass.json') },
];

function argVal(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const THROTTLE = Math.max(1, Number(argVal('--throttle', '1')) || 1);
const RUNS = Math.max(1, Number(argVal('--runs', '3')) || 3);
const PACK_FILTER = argVal('--pack', '');
const JSON_OUT = argVal('--json', '');
const CHECK_BUDGETS = process.argv.includes('--check');
// Time budgets were calibrated on a fast dev machine. Slower machines (CI runners) scale
// them up with --time-scale or PERF_TIME_SCALE; count budgets never scale.
const TIME_SCALE = Math.max(1, Number(argVal('--time-scale', process.env.PERF_TIME_SCALE || '1')) || 1);
const REQUIRE_BROWSER = process.argv.includes('--require-browser') || CHECK_BUDGETS;

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  const msg =
    'Playwright is not installed (`npm i --no-save playwright && npx playwright install chromium`). Perf run skipped.';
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

const med = arr => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const round1 = n => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);
const roundObj = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round1(v)]));

const metrics = async cdp =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));

const delta = (a, b) => ({
  task: ((b.TaskDuration || 0) - (a.TaskDuration || 0)) * 1000,
  script: ((b.ScriptDuration || 0) - (a.ScriptDuration || 0)) * 1000,
  style: ((b.RecalcStyleDuration || 0) - (a.RecalcStyleDuration || 0)) * 1000,
  layout: ((b.LayoutDuration || 0) - (a.LayoutDuration || 0)) * 1000,
});

const BUDGETS_1X = {
  customBootGetBytesMax: 65000,
  bootIdbOpenMax: 2,
  bootFontPaintsMax: 2,
  bootV3PaintsMax: 3,
  idleTaskMaxMs: 30 * TIME_SCALE,
  studioDefsMax: 0,
  studioFontPaintsMax: 0,
  studioWritesPerInputMax: 0.25,
  studioScriptPerInputMaxMs: 5 * TIME_SCALE,
  studioTaskPerInputMaxMs: 28 * TIME_SCALE,
  studioP50MaxMs: 25 * TIME_SCALE,
  // 2.2.3: the Liquid Glass pack refracts its sidebar and cards again (effects.glass.refract).
  // Headless Chromium has no GPU, so the big sidebar lens alone takes frames from ~35 to ~95 ms
  // here; main-thread work per input (gated above) barely moves. Local unscaled runs only.
  studioGlassP50MaxMs: 130 * TIME_SCALE,
  // Lenses go only to on-screen surfaces, at most MAX_ELEMENTS (48) in src/core/liquid-glass.js.
  liquidGlassHomeElsMax: 48,
};

const launchOpts = {
  args: ['--enable-gpu-rasterization'],
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
};

const url = pathToFileURL(BUILD_PATH).href;
const browser = await chromium.launch(launchOpts);
const results = [];

try {
  const activePacks = PACK_FILTER ? PACKS.filter(p => p.id === PACK_FILTER) : PACKS;
  for (const pack of activePacks) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => {
      const st = (window.__perf = {
        get: 0,
        getBytes: 0,
        set: 0,
        setBytes: 0,
        idbOpen: 0,
        v3Paints: 0,
        fontPaints: 0,
        defsCreated: 0,
      });
      const g = Storage.prototype.getItem;
      const s = Storage.prototype.setItem;
      Storage.prototype.getItem = function (k) {
        const v = g.call(this, k);
        st.get++;
        st.getBytes += v ? v.length : 0;
        return v;
      };
      Storage.prototype.setItem = function (k, v) {
        st.set++;
        st.setBytes += String(v).length;
        return s.call(this, k, v);
      };
      const o = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        st.idbOpen++;
        return o.apply(this, args);
      };
      new MutationObserver(ms => {
        for (const m of ms) {
          const el = m.target.nodeType === 3 ? m.target.parentNode : m.target;
          if (el?.id === 'dh-pack-v3') st.v3Paints++;
          if (el?.id === 'dh-pack-fonts') st.fontPaints++;
          for (const n of m.addedNodes || []) {
            if (n.id === 'dh-lg-defs') st.defsCreated++;
            if (n.id === 'dh-pack-v3') st.v3Paints++;
            if (n.id === 'dh-pack-fonts') st.fontPaints++;
          }
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });

    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.goto(url);
    await page.waitForSelector('#sidebar .nav-item');

    if (pack.path) {
      const text = readFileSync(pack.path, 'utf8');
      await page.evaluate(t => {
        const th = window.DevHub.themes.importTheme(t, true);
        window.DevHub.appearance.applyPackDefaults(th);
      }, text);
      await page.waitForTimeout(1200);
    }

    if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

    const boots = [];
    for (let i = 0; i < RUNS; i++) {
      await page.reload();
      await page.waitForSelector('#sidebar .nav-item');
      await page.waitForTimeout(1500);
      const b = await metrics(cdp);
      const snap = await page.evaluate(() => ({
        ...window.__perf,
        fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0,
        dcl: performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd || 0,
        styleTagBytes: [...document.querySelectorAll('style')].reduce((n, s) => n + s.textContent.length, 0),
        glassMode: document.documentElement.dataset.glass || 'off',
        glassEls: document.querySelectorAll('body [data-glass]').length,
        lensNodes: document.querySelectorAll('#dh-lg-defs filter').length,
      }));
      boots.push({ ...delta({}, b), ...snap });
    }
    const boot = roundObj(
      Object.fromEntries(
        Object.keys(boots[0]).map(k => [k, typeof boots[0][k] === 'number' ? med(boots.map(r => r[k])) : boots[0][k]]),
      ),
    );

    // 5s idle CPU
    let a = await metrics(cdp);
    await page.waitForTimeout(5000);
    let b = await metrics(cdp);
    const idle5s = roundObj(delta(a, b));

    // Theme toggle x4
    const togs = [];
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => {
        window.__perf.v3Paints = 0;
        window.__perf.fontPaints = 0;
        window.__perf.defsCreated = 0;
      });
      a = await metrics(cdp);
      const sync = await page.evaluate(() => {
        const t0 = performance.now();
        document.querySelector('#theme').click();
        document.body.offsetHeight;
        return performance.now() - t0;
      });
      await page.waitForTimeout(500);
      b = await metrics(cdp);
      const counts = await page.evaluate(() => ({
        v3Paints: window.__perf.v3Paints,
        fontPaints: window.__perf.fontPaints,
        defsCreated: window.__perf.defsCreated,
      }));
      togs.push({ sync, ...delta(a, b), ...counts });
    }
    const toggle = roundObj(Object.fromEntries(Object.keys(togs[0]).map(k => [k, med(togs.map(r => r[k]))])));

    // Studio slider drag (20 steps on #st-depth)
    await page.evaluate(() => window.DevHub.openCustomize('themes'));
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('#cu-open-studio')?.click());
    await page.waitForTimeout(500);
    a = await metrics(cdp);
    const studioEval = await page.evaluate(async () => {
      const el = document.querySelector('#st-depth');
      if (!el) return null;
      const w0 = window.__perf.set;
      const b0 = window.__perf.setBytes;
      const defs0 = window.__perf.defsCreated;
      const fonts0 = window.__perf.fontPaints;
      const frames = [];
      let last = performance.now();
      for (let i = 0; i < 20; i++) {
        el.value = String((i * 5) % 100);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => requestAnimationFrame(() => r()));
        const now = performance.now();
        frames.push(now - last);
        last = now;
      }
      await new Promise(r => setTimeout(r, 450));
      frames.sort((x, y) => x - y);
      return {
        p50: frames[Math.floor(frames.length * 0.5)],
        p95: frames[Math.floor(frames.length * 0.95)],
        lsWritesPerInput: (window.__perf.set - w0) / 20,
        lsBytesPerInput: (window.__perf.setBytes - b0) / 20,
        defsCreated: window.__perf.defsCreated - defs0,
        fontPaints: window.__perf.fontPaints - fonts0,
      };
    });
    b = await metrics(cdp);
    const studioDelta = delta(a, b);
    const studio = studioEval
      ? {
          ...studioEval,
          scriptPerInput: studioDelta.script / 20,
          taskPerInput: studioDelta.task / 20,
        }
      : null;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // 5 window resizes
    a = await metrics(cdp);
    for (const w of [1300, 1200, 1100, 1000, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(500);
    b = await metrics(cdp);
    const resize5 = roundObj(delta(a, b));

    // Command palette open rAF frames
    const palette = await page.evaluate(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      const ts = [];
      await new Promise(r => {
        let n = 0;
        const step = t => {
          ts.push(t);
          if (++n < 60) requestAnimationFrame(step);
          else r();
        };
        requestAnimationFrame(step);
      });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const d = ts.slice(1).map((t, i) => t - ts[i]);
      d.sort((x, y) => x - y);
      return {
        p50: d[Math.floor(d.length * 0.5)],
        p95: d[Math.floor(d.length * 0.95)],
      };
    });

    const row = {
      pack: pack.id,
      throttle: THROTTLE,
      boot,
      idle5s,
      toggle,
      studio: studio ? roundObj(studio) : null,
      resize5,
      palette: roundObj(palette),
    };
    results.push(row);
    console.log(
      `${pack.id.padEnd(13)} | boot=${boot.task}ms fcp=${boot.fcp}ms ls=${boot.get}/${boot.getBytes}B idb=${boot.idbOpen} paints(v3=${boot.v3Paints},fonts=${boot.fontPaints}) | idle5s=${idle5s.task}ms | studio=${studio ? `${round1(studio.p50)}ms/f task=${round1(studio.taskPerInput)}ms js=${round1(studio.scriptPerInput)}ms writes=${round1(studio.lsWritesPerInput)} defs=${studio.defsCreated}` : 'n/a'} | glassEls=${boot.glassEls}`,
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (JSON_OUT) {
  const outAbs = resolve(ROOT, JSON_OUT);
  mkdirSync(dirname(outAbs), { recursive: true });
  writeFileSync(outAbs, JSON.stringify({ throttle: THROTTLE, runs: RUNS, results }, null, 2) + '\n');
}

if (CHECK_BUDGETS) {
  if (THROTTLE !== 1) {
    console.warn('Budget checks are calibrated for --throttle 1.');
  }
  const failures = [];
  for (const r of results) {
    if (r.pack !== 'default') {
      if (r.boot.getBytes > BUDGETS_1X.customBootGetBytesMax)
        failures.push(`${r.pack}: boot.getBytes=${r.boot.getBytes} > ${BUDGETS_1X.customBootGetBytesMax}`);
      if (r.boot.idbOpen > BUDGETS_1X.bootIdbOpenMax)
        failures.push(`${r.pack}: boot.idbOpen=${r.boot.idbOpen} > ${BUDGETS_1X.bootIdbOpenMax}`);
      if (r.boot.fontPaints > BUDGETS_1X.bootFontPaintsMax)
        failures.push(`${r.pack}: boot.fontPaints=${r.boot.fontPaints} > ${BUDGETS_1X.bootFontPaintsMax}`);
      if (r.boot.v3Paints > BUDGETS_1X.bootV3PaintsMax)
        failures.push(`${r.pack}: boot.v3Paints=${r.boot.v3Paints} > ${BUDGETS_1X.bootV3PaintsMax}`);
    }
    if (r.idle5s.task > BUDGETS_1X.idleTaskMaxMs)
      failures.push(`${r.pack}: idle5s.task=${r.idle5s.task}ms > ${BUDGETS_1X.idleTaskMaxMs}ms`);
    if (r.studio) {
      if (r.studio.defsCreated > BUDGETS_1X.studioDefsMax)
        failures.push(`${r.pack}: studio.defsCreated=${r.studio.defsCreated} > ${BUDGETS_1X.studioDefsMax}`);
      if (r.studio.fontPaints > BUDGETS_1X.studioFontPaintsMax)
        failures.push(`${r.pack}: studio.fontPaints=${r.studio.fontPaints} > ${BUDGETS_1X.studioFontPaintsMax}`);
      if (r.studio.lsWritesPerInput > BUDGETS_1X.studioWritesPerInputMax)
        failures.push(
          `${r.pack}: studio.lsWritesPerInput=${r.studio.lsWritesPerInput} > ${BUDGETS_1X.studioWritesPerInputMax}`,
        );
      if (r.studio.scriptPerInput > BUDGETS_1X.studioScriptPerInputMaxMs)
        failures.push(
          `${r.pack}: studio.scriptPerInput=${r.studio.scriptPerInput}ms > ${BUDGETS_1X.studioScriptPerInputMaxMs}ms`,
        );
      if (r.studio.taskPerInput > BUDGETS_1X.studioTaskPerInputMaxMs)
        failures.push(
          `${r.pack}: studio.taskPerInput=${r.studio.taskPerInput}ms > ${BUDGETS_1X.studioTaskPerInputMaxMs}ms`,
        );
      const maxP50 = r.pack === 'liquid-glass' ? BUDGETS_1X.studioGlassP50MaxMs : BUDGETS_1X.studioP50MaxMs;
      // Frame-time p50 snaps to whole frames (16.7, 33.3, 50 ms), so on a shared CI runner one
      // late frame flips it (32.5 -> 50.7 ms on the same commit). With --time-scale the gate is
      // the main-thread work per input above; p50 is still reported.
      if (TIME_SCALE === 1 && r.studio.p50 > maxP50)
        failures.push(`${r.pack}: studio.p50=${r.studio.p50}ms > ${maxP50}ms`);
    }
    if (r.pack === 'liquid-glass' && r.boot.glassEls > BUDGETS_1X.liquidGlassHomeElsMax) {
      failures.push(`${r.pack}: boot.glassEls=${r.boot.glassEls} > ${BUDGETS_1X.liquidGlassHomeElsMax}`);
    }
  }
  if (failures.length) {
    console.error('Perf budget failures:\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('All perf budgets passed.');
}
