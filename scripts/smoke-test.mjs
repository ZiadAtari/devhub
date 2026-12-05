// Opens dist/DevHub.html from disk in headless Chrome and clicks through every tool.
// Needs Playwright: `npm i -D playwright && npx playwright install chromium` (or a Chrome on PATH).
// Run `npm run build` first.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';

let chromium;
try { ({ chromium } = await import('playwright')); }
catch { console.log('Playwright is not installed; skipping smoke test. See the comment at the top of this file.'); process.exit(0); }

const file = resolve('dist/DevHub.html');
if (!existsSync(file)) { console.error('dist/DevHub.html is missing. Run `npm run build` first.'); process.exit(1); }
const url = pathToFileURL(file).href;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext();
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = msg => { console.error('FAIL: ' + msg); process.exitCode = 1; };
const ok = msg => console.log('ok   ' + msg);

// 1. Data from the old single-file prototype (devhub:tasks) is picked up.
await page.goto(url);
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('devhub:tasks', JSON.stringify({ app: 'devhub', version: 1, prefix: 'T', seq: 1, savedAt: 1, tasks: [{ id: 'T-1', title: 'Legacy ticket', status: 'doing', priority: 2 }] }));
});
await page.goto(url + '#/home'); await page.reload();
(await page.locator('.next-item', { hasText: 'Legacy ticket' }).count()) ? ok('legacy tasks migrated') : fail('legacy tasks not shown on Home');

// 2. Every tool in the sidebar renders.
const ids = await page.$$eval('.nav-item', els => els.map(e => e.dataset.id));
ids.length >= 9 ? ok(`${ids.length} tools in sidebar: ${ids.join(', ')}`) : fail('expected at least 9 tools, got ' + ids.join(','));
for (const id of ids) {
  await page.goto(url + '#/' + id);
  await page.waitForTimeout(150);
  const bad = await page.locator('#view .msg.err', { hasText: 'failed to load' }).count();
  const empty = await page.$eval('#view', v => !v.innerHTML.trim());
  bad || empty ? fail('tool did not render: ' + id) : ok('renders: ' + id);
}

// 3. Creating a ticket persists across reloads.
await page.goto(url + '#/tasks');
await page.keyboard.press('n');
await page.fill('.tk-title', 'Smoke test ticket');
await page.keyboard.press('Escape');
await page.reload();
(await page.locator('.card', { hasText: 'Smoke test ticket' }).count()) ? ok('ticket saved and reloaded') : fail('ticket missing after reload');
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('devhub:data')));
stored && stored.items && stored.items.tasks && stored.items.tasks.tasks.length === 2 ? ok('stored under devhub:data') : fail('unexpected storage: ' + JSON.stringify(stored).slice(0, 200));

// 4. Version, CSP, palette, data dialog.
const ver = await page.textContent('#version');
/^v\d+\.\d+\.\d+/.test(ver) ? ok('version shown: ' + ver) : fail('version text: ' + ver);
const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', m => m.content).catch(() => '');
csp.includes("connect-src 'none'") ? ok('offline CSP present') : fail('CSP missing');
await page.keyboard.press('Control+k');
await page.fill('.palette input', 'json');
(await page.locator('.pal-item', { hasText: 'JSON' }).count()) ? ok('palette finds tools') : fail('palette');
await page.keyboard.press('Escape');
await page.click('#version');
(await page.locator('.data-dlg', { hasText: 'Where your data lives' }).count()) ? ok('data dialog opens') : fail('data dialog');
await page.keyboard.press('Escape');

// 5. Visiting a tool twice doesn't double its handlers (export runs once).
let downloads = 0; page.on('download', () => downloads++);
await page.goto(url + '#/home');
for (const id of ['tasks', 'home', 'tasks']) { await page.click(`.nav-item[data-id="${id}"]`); await page.waitForTimeout(100); }
await page.click('#tk-menu'); await page.click('#tk-menu-pop [data-a="export"]');
await page.waitForTimeout(500);
downloads === 1 ? ok('export runs once') : fail('export ran ' + downloads + ' times');

// 6. Saving to a data file. The file pickers are stubbed with a file in the browser's private file system,
//    which behaves like a real file handle (it can be remembered in IndexedDB). That file system isn't
//    available on file:// pages, so this part serves the same file from localhost.
const server = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(readFileSync(file)); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const httpUrl = `http://127.0.0.1:${server.address().port}/DevHub.html`;
const fsPage = await ctx.newPage();
fsPage.on('pageerror', e => errors.push('pageerror: ' + e.message));
await fsPage.addInitScript(() => {
  const h = async () => (await navigator.storage.getDirectory()).getFileHandle('devhub-data.json', { create: true });
  window.showSaveFilePicker = h;
  window.showOpenFilePicker = async () => [await h()];
});
await fsPage.goto(httpUrl + '#/home');
await fsPage.evaluate(async () => { localStorage.clear(); indexedDB.deleteDatabase('devhub'); const d = await navigator.storage.getDirectory(); await d.removeEntry('devhub-data.json').catch(() => {}); });
await fsPage.reload();
(await fsPage.locator('.banner', { hasText: 'Where should DevHub keep your data' }).count()) ? ok('first-run storage banner') : fail('no first-run banner');
await fsPage.click('[data-storage="link"]');
await fsPage.waitForTimeout(300);
(await fsPage.locator('#storage-status .chip.ok').count()) ? ok('linked to data file') : fail('not linked');
await fsPage.goto(httpUrl + '#/tasks');
await fsPage.keyboard.press('n'); await fsPage.fill('.tk-title', 'Saved to file'); await fsPage.keyboard.press('Escape');
await fsPage.waitForTimeout(800);
const readFile = () => fsPage.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('devhub-data.json')).getFile()).text());
let fileDoc = JSON.parse(await readFile());
fileDoc.format === 2 && fileDoc.data.tasks.tasks.some(t => t.title === 'Saved to file') ? ok('change written to file') : fail('file content: ' + JSON.stringify(fileDoc).slice(0, 200));
// browser storage wiped, handle still remembered: data comes back from the file
await fsPage.evaluate(() => localStorage.clear());
await fsPage.reload(); await fsPage.waitForTimeout(500);
(await fsPage.locator('.card', { hasText: 'Saved to file' }).count()) ? ok('restored from file after localStorage was cleared') : fail('not restored from file');
// everything wiped (like "clear data on exit"): open the existing file again
await fsPage.evaluate(async () => { localStorage.clear(); await new Promise(r => { const q = indexedDB.deleteDatabase('devhub'); q.onsuccess = q.onerror = q.onblocked = r; }); });
await fsPage.goto(httpUrl + '#/home'); await fsPage.reload(); await fsPage.waitForTimeout(300);
await fsPage.click('.banner [data-storage="open"]'); await fsPage.waitForTimeout(500);
await fsPage.goto(httpUrl + '#/tasks'); await fsPage.waitForTimeout(200);
(await fsPage.locator('.card', { hasText: 'Saved to file' }).count()) ? ok('reopened existing data file') : fail('open existing failed');

errors.length ? fail('errors:\n  ' + errors.join('\n  ')) : ok('no console errors');
await browser.close();
server.close();
