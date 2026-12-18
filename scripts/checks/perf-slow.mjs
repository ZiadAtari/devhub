/* =============================================================================
   DEVHUB SLOW-MACHINE INTERACTION BENCH (`npm run perf:slow`)
   Drives dist/DevHub.html with the CPU slowed down (default 6x) the way a weak
   laptop feels it, in Full and Low graphics, on the default theme and on the
   showcase Style Packs. It measures everyday interactions (boot, switching
   tools, opening a ticket, typing in it, the command palette) and counts the
   things that made earlier releases stutter:
     - endless animations (each one restyles/repaints every frame),
     - elements with backdrop-filter (re-blurred on every frame they cover),
     - localStorage writes per keystroke.
   Counts are deterministic, so their budgets are tight. Times depend on the
   machine, so their budgets are loose and catch only big regressions.
   Usage:
     node scripts/checks/perf-slow.mjs [--build dist/DevHub.html] [--throttle 6] [--only <scenario>] [--json out.json] [--check]
   ============================================================================= */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const argVal = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
};
const BUILD_PATH = resolve(ROOT, argVal('--build', 'dist/DevHub.html'));
const fixture = name => resolve(ROOT, 'test/fixtures/packs', name);

const THROTTLE = Math.max(1, Number(argVal('--throttle', '6')) || 6);
const ONLY = argVal('--only', '');
const JSON_OUT = argVal('--json', '');
const CHECK = process.argv.includes('--check');

/* Scenarios: light theme is what Ziad's slow laptop runs day to day. */
export const SCENARIOS = [
  { id: 'light-full', theme: 'light', graphics: 'full' },
  { id: 'light-low', theme: 'light', graphics: 'low' },
  { id: 'press-full', pack: fixture('press.json'), scheme: 'dark', graphics: 'full' },
  { id: 'press-low', pack: fixture('press.json'), scheme: 'dark', graphics: 'low' },
  { id: 'patchbay-full', pack: fixture('patchbay-v3.json'), scheme: 'dark', graphics: 'full' },
  { id: 'glass-full', pack: fixture('liquid-glass.json'), scheme: 'dark', graphics: 'full' },
  { id: 'glass-low', pack: fixture('liquid-glass.json'), scheme: 'dark', graphics: 'low' },
];

/* Tools visited by the tool-switch step: a mix of heavy and light ones. */
const SWITCH_TOOLS = ['json', 'diff', 'logs', 'regex', 'tasks', 'home'];

/* Budgets. Counts: exact limits. Times (ms, at 6x): about 2.5x what a CI runner measures. */
export const BUDGETS = {
  all: {
    // Saves are batched (2.0.2): at most one localStorage write per 250 ms window, not one per
    // keystroke. Counted per window, not per key: when keys arrive slower than the window (Liquid
    // Glass on a GPU-less CI runner types at ~225 ms/key) one write per key is still batching.
    typingWritesPerWindowMax: 1,
    overlayBackdropMax: 0, // 2.0.2: blurred dialog scrims made typing 5x slower
    bootMsMax: 2500,
    switchMsMax: 450,
    ticketOpenMsMax: 1400,
    // Click to the dialog's first painted frame (Event Timing). 2.2.3 builds the side panel and
    // the checklist/activity sections a frame later: 128 -> 64 ms locally.
    ticketPaintMsMax: 500,
    // Main-thread work per key. Wall time per key isn't used: headless Chromium has no GPU, so
    // with liquid glass it measures software compositing, not DevHub (158 ms on CI vs 28 ms of work).
    typingTaskPerKeyMax: 60,
    paletteOpenMsMax: 700,
  },
  low: {
    infiniteAnimationsMax: 0, // Low graphics must stop every endless animation
    runningAnimationsMax: 0,
    backdropElsMax: 0,
    switchAnimatedMax: 0,
  },
  // Per-scenario overrides of the `all` time budgets.
  scenarios: {
    // 2.2.3: Liquid Glass refracts its sidebar again. Without a GPU (CI, headless) the big sidebar
    // lens is redrawn in software on every frame. Locally that doubles tool-switch wall time (worst
    // ~365 ms) and adds ~15% main-thread work per key, but GitHub's runner swings 2x between runs of
    // the same commit with it (switch worst 569 / 807 ms, typing 44 / 92 ms/key; main at 2.2.2 was
    // already 51 of 60). Low graphics, which slow machines use, keeps the normal budgets.
    'glass-full': { switchMsMax: 1100, typingTaskPerKeyMax: 140 },
  },
  full: {
    infiniteAnimationsMax: 40,
    switchAnimatedMax: 120, // 2.0.2 animated 310 elements per tool switch; 0.8 animated 57
  },
};

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('FAIL: Playwright is not installed (`npm i --no-save playwright && npx playwright install chromium`).');
  process.exit(1);
}
if (!existsSync(BUILD_PATH)) {
  console.error('dist/DevHub.html is missing. Run `npm run build` first.');
  process.exit(1);
}

const round1 = n => Math.round(n * 10) / 10;
const metrics = async cdp =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
const taskMs = (a, b) => ((b.TaskDuration || 0) - (a.TaskDuration || 0)) * 1000;
const styleMs = (a, b) => ((b.RecalcStyleDuration || 0) - (a.RecalcStyleDuration || 0)) * 1000;
const layoutMs = (a, b) => ((b.LayoutDuration || 0) - (a.LayoutDuration || 0)) * 1000;

/* Counts of things that cost the browser work on every frame. */
const frameCosts = page =>
  page.evaluate(() => {
    const anims = document.getAnimations();
    const running = anims.filter(a => a.playState === 'running');
    const infinite = running.filter(a => a.effect?.getTiming?.().iterations === Infinity);
    const animatedEls = new Set(running.map(a => a.effect?.target).filter(Boolean));
    let backdrop = 0;
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      const bf = cs.backdropFilter || cs.webkitBackdropFilter;
      if (bf && bf !== 'none') backdrop++;
    }
    return { running: running.length, infinite: infinite.length, animatedEls: animatedEls.size, backdrop };
  });

/* Wait for two animation frames: the work a click causes has been painted. */
const settle = page =>
  page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

async function setupScenario(browser, sc, url) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    const st = (window.__slow = { set: 0 });
    const s = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      st.set++;
      return s.call(this, k, v);
    };
    // Click-to-next-paint for each interaction (Event Timing, like INP).
    st.events = [];
    try {
      new PerformanceObserver(l => {
        for (const e of l.getEntries()) st.events.push({ name: e.name, start: e.startTime, duration: e.duration });
      }).observe({ type: 'event', durationThreshold: 16, buffered: true });
    } catch {}
  });
  const page = await ctx.newPage();
  await page.goto(url + '#/home');
  await page.waitForSelector('#sidebar .nav-item');
  await page.evaluate(
    ([sc, packText]) => {
      const H = window.DevHub;
      if (packText) {
        const th = H.themes.importTheme(packText, true);
        H.appearance.applyPackDefaults(th);
        H.themes.apply(th.id, true, sc.scheme);
      } else {
        H.themes.apply(sc.theme, true);
      }
    },
    [sc, sc.pack ? readFileSync(sc.pack, 'utf8') : ''],
  );
  // ?graphics= overrides the saved setting for this visit (src/core/graphics.js).
  const scUrl = url + (sc.graphics ? `?graphics=${sc.graphics}` : '') + '#/home';
  await page.goto(scUrl);
  await page.waitForSelector('#sidebar .nav-item');
  await page.waitForTimeout(800);
  return { ctx, page, scUrl };
}

async function runScenario(browser, sc, url) {
  const { ctx, page, scUrl } = await setupScenario(browser, sc, url);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  // Boot (reload under throttle).
  // Boot: time from navigation start to the first painted frame with the sidebar in it.
  await page.goto(scUrl);
  await page.waitForSelector('#sidebar .nav-item');
  const boot = await page.evaluate(
    () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now())))),
  );
  let a, b;
  await page.waitForTimeout(1200);
  const graphicsAttr = await page.evaluate(() => document.documentElement.dataset.graphics);
  const homeCosts = await frameCosts(page);

  // Switch tools by clicking the sidebar.
  const switches = [];
  for (const id of SWITCH_TOOLS) {
    a = await metrics(cdp);
    const t0 = Date.now();
    await page.evaluate(id => {
      const link = document.querySelector(`#sidebar a[href="#/${id}"], #sidebar [data-tool="${id}"]`);
      if (link) link.click();
      else location.hash = '#/' + id;
    }, id);
    // Animations and transitions the switch started (each restyles/repaints every frame it runs).
    const started = await page.evaluate(
      () =>
        new Promise(r =>
          requestAnimationFrame(() => {
            const els = new Set(
              document
                .getAnimations()
                .filter(a => a.playState === 'running')
                .map(a => a.effect?.target)
                .filter(Boolean),
            );
            r(els.size);
          }),
        ),
    );
    await settle(page);
    const wall = Date.now() - t0;
    b = await metrics(cdp);
    switches.push({ id, wall, started, task: taskMs(a, b), style: styleMs(a, b), layout: layoutMs(a, b) });
    await page.waitForTimeout(250);
  }
  const switchWorst = switches.reduce((m, s) => (s.wall > m.wall ? s : m), switches[0]);
  const switchAvg = switches.reduce((n, s) => n + s.wall, 0) / switches.length;
  const switchAnimatedMax = Math.max(...switches.map(s => s.started));
  // Main-thread work per switch: steadier than wall time between runs (CI runners swing ~2x in wall time).
  const switchTaskAvg = switches.reduce((n, s) => n + s.task, 0) / switches.length;

  // Open a new ticket.
  await page.goto(scUrl.replace('#/home', '#/tasks'));
  await page.waitForSelector('#tk-new');
  await page.waitForTimeout(600);
  a = await metrics(cdp);
  let t0 = Date.now();
  const clickAt = await page.evaluate(() => performance.now());
  await page.click('#tk-new');
  await page.waitForSelector('.overlay .tk-title');
  await settle(page);
  const ticketOpen = Date.now() - t0;
  // Event Timing entries arrive after the frame they end on; give them a moment.
  await page.waitForTimeout(150);
  const ticketPaint = await page.evaluate(
    at =>
      Math.max(
        0,
        ...window.__slow.events
          .filter(e => e.start >= at && /^(pointerdown|pointerup|mousedown|mouseup|click)$/.test(e.name))
          .map(e => e.duration),
      ),
    clickAt,
  );
  b = await metrics(cdp);
  const ticketOpenTask = taskMs(a, b);
  await page.waitForTimeout(400);
  const dialogCosts = await frameCosts(page);
  const overlayBackdrop = await page.evaluate(() => {
    const ov = document.querySelector('.overlay');
    if (!ov) return 0;
    const cs = getComputedStyle(ov);
    const bf = cs.backdropFilter || cs.webkitBackdropFilter;
    return bf && bf !== 'none' ? 1 : 0;
  });

  // Type 20 characters into the description editor.
  const KEYS = 20;
  const ed = (await page.$('.overlay #tk-desc [contenteditable="true"]')) || (await page.$('.overlay .tk-title'));
  await ed.click();
  await page.waitForTimeout(300);
  await page.evaluate(() => (window.__slow.set = 0));
  a = await metrics(cdp);
  t0 = Date.now();
  for (let i = 0; i < KEYS; i++) {
    await page.keyboard.type('abcdefghij'[i % 10]);
    await settle(page);
  }
  const typingWall = Date.now() - t0;
  b = await metrics(cdp);
  await page.waitForTimeout(600); // let the batched save land, then count writes
  const typingWrites = await page.evaluate(() => window.__slow.set);
  const writeWindows = Math.ceil((typingWall + 600) / 250); // PERSIST_DELAY_MS in src/core/storage.js
  const typing = {
    msPerKey: typingWall / KEYS,
    taskPerKey: taskMs(a, b) / KEYS,
    writesPerKey: typingWrites / KEYS,
    writesPerWindow: Math.round((typingWrites / writeWindows) * 100) / 100,
  };
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Command palette.
  a = await metrics(cdp);
  t0 = Date.now();
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.overlay input, .palette input, #pal-q', { timeout: 10000 }).catch(() => {});
  await settle(page);
  const paletteOpen = Date.now() - t0;
  b = await metrics(cdp);
  await page.keyboard.press('Escape');

  await ctx.close();
  return {
    id: sc.id,
    graphics: sc.graphics,
    graphicsAttr,
    throttle: THROTTLE,
    bootMs: round1(boot),
    switchAvgMs: round1(switchAvg),
    switchTaskAvgMs: round1(switchTaskAvg),
    switchAnimatedMax,
    switchWorst: { id: switchWorst.id, ms: round1(switchWorst.wall), style: round1(switchWorst.style) },
    switches: switches.map(s => ({ id: s.id, wall: s.wall, task: round1(s.task) })),
    ticketOpenMs: ticketOpen,
    ticketPaintMs: ticketPaint,
    ticketOpenTaskMs: round1(ticketOpenTask),
    typing: {
      msPerKey: round1(typing.msPerKey),
      taskPerKey: round1(typing.taskPerKey),
      writesPerKey: typing.writesPerKey,
      writesPerWindow: typing.writesPerWindow,
    },
    paletteOpenMs: paletteOpen,
    paletteTaskMs: round1(taskMs(a, b)),
    home: homeCosts,
    dialog: dialogCosts,
    overlayBackdrop,
  };
}

function check(r) {
  const f = [];
  const all = { ...BUDGETS.all, ...BUDGETS.scenarios[r.id] };
  const mode = BUDGETS[r.graphics] || {};
  const over = (label, v, max, unit = '') => v > max && f.push(`${r.id}: ${label} ${v}${unit} > ${max}${unit}`);
  if (r.graphicsAttr !== r.graphics)
    f.push(`${r.id}: <html data-graphics> is "${r.graphicsAttr}", expected "${r.graphics}"`);
  if (mode.switchAnimatedMax !== undefined)
    over('elements animated by a tool switch', r.switchAnimatedMax, mode.switchAnimatedMax);
  over('typing writes per 250 ms window', r.typing.writesPerWindow, all.typingWritesPerWindowMax);
  over('dialog scrim backdrop-filter', r.overlayBackdrop, all.overlayBackdropMax);
  over('boot', r.bootMs, all.bootMsMax, 'ms');
  over(`tool switch (${r.switchWorst.id})`, r.switchWorst.ms, all.switchMsMax, 'ms');
  over('new ticket open', r.ticketOpenMs, all.ticketOpenMsMax, 'ms');
  over('new ticket click to first paint', r.ticketPaintMs, all.ticketPaintMsMax, 'ms');
  over('typing main-thread work', r.typing.taskPerKey, all.typingTaskPerKeyMax, 'ms/key');
  over('palette open', r.paletteOpenMs, all.paletteOpenMsMax, 'ms');
  for (const [where, c] of [
    ['home', r.home],
    ['dialog', r.dialog],
  ]) {
    if (mode.infiniteAnimationsMax !== undefined)
      over(`${where} endless animations`, c.infinite, mode.infiniteAnimationsMax);
    if (mode.runningAnimationsMax !== undefined)
      over(`${where} running animations`, c.running, mode.runningAnimationsMax);
    if (mode.backdropElsMax !== undefined) over(`${where} backdrop-filter elements`, c.backdrop, mode.backdropElsMax);
  }
  return f;
}

const url = pathToFileURL(BUILD_PATH).href;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const results = [];
try {
  for (const sc of SCENARIOS.filter(s => !ONLY || s.id === ONLY)) {
    if (sc.pack && !existsSync(sc.pack)) {
      console.warn(`skip ${sc.id}: missing ${sc.pack}`);
      continue;
    }
    const r = await runScenario(browser, sc, url);
    results.push(r);
    console.log(
      `${r.id.padEnd(11)} | boot ${r.bootMs}ms | switch avg ${r.switchAvgMs}ms (${r.switchTaskAvgMs} main) anim ${r.switchAnimatedMax} worst ${r.switchWorst.ms}ms (${r.switchWorst.id}) | ticket ${r.ticketOpenMs}ms (paint ${r.ticketPaintMs}ms) | typing ${r.typing.msPerKey}ms/key (${r.typing.taskPerKey} main) ${r.typing.writesPerKey} writes/key (${r.typing.writesPerWindow}/window) | palette ${r.paletteOpenMs}ms | anims home ${r.home.running}/${r.home.infinite}∞ dialog ${r.dialog.running}/${r.dialog.infinite}∞ | backdrop ${r.home.backdrop}/${r.dialog.backdrop}`,
    );
  }
} finally {
  await browser.close();
}

if (JSON_OUT) {
  const out = resolve(ROOT, JSON_OUT);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ throttle: THROTTLE, results }, null, 2) + '\n');
}

if (CHECK) {
  if (THROTTLE !== 6) console.warn('Time budgets are calibrated for --throttle 6.');
  const failures = results.flatMap(check);
  if (failures.length) {
    console.error('Slow-machine budget failures:\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('All slow-machine budgets passed.');
}
