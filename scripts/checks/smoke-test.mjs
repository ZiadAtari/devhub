// Opens dist/DevHub.html from disk in headless Chrome and clicks through every tool.
// Needs Playwright: `npm i --no-save playwright && npx playwright install chromium`, or set CHROME_PATH
// to an installed Chrome. Fails when Playwright is missing; set SKIP_SMOKE=1 to skip on purpose.
// Run `npm run build` first.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  if (process.env.SKIP_SMOKE) {
    console.log('SKIP_SMOKE is set and Playwright is not installed: smoke test skipped.');
    process.exit(0);
  }
  console.error(
    [
      'FAIL: Playwright is not installed, so the smoke test cannot run.',
      'Install it with: npm i --no-save playwright && npx playwright install chromium',
      '(or set SKIP_SMOKE=1 to skip on purpose).',
    ].join('\n'),
  );
  process.exit(1);
}

const file = resolve('dist/DevHub.html');
if (!existsSync(file)) {
  console.error('dist/DevHub.html is missing. Run `npm run build` first.');
  process.exit(1);
}
const url = pathToFileURL(file).href;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext();
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => {
  if (m.type() === 'error') errors.push('console: ' + m.text());
});
const fail = msg => {
  console.error('FAIL: ' + msg);
  process.exitCode = 1;
};
const ok = msg => console.log('ok   ' + msg);

// 1. Data from the old single-file prototype (devhub:tasks) is picked up.
await page.goto(url);
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem(
    'devhub:tasks',
    JSON.stringify({
      app: 'devhub',
      version: 1,
      prefix: 'T',
      seq: 1,
      savedAt: 1,
      tasks: [{ id: 'T-1', title: 'Legacy ticket', status: 'doing', priority: 2 }],
    }),
  );
});
await page.goto(url + '#/home');
await page.reload();
(await page.locator('.next-item', { hasText: 'Legacy ticket' }).count())
  ? ok('legacy tasks migrated')
  : fail('legacy tasks not shown on Home');

// 2. Every tool in the sidebar renders.
const ids = await page.$$eval('.nav-item', els => els.map(e => e.dataset.id));
ids.length >= 30
  ? ok(`${ids.length} tools in sidebar: ${ids.join(', ')}`)
  : fail('expected at least 30 tools, got ' + ids.join(','));
for (const id of ids) {
  await page.goto(url + '#/' + id);
  await page.waitForTimeout(150);
  const bad = await page.locator('#view .msg.err', { hasText: 'failed to load' }).count();
  const empty = await page.$eval('#view', v => !v.innerHTML.trim());
  bad || empty ? fail('tool did not render: ' + id) : ok('renders: ' + id);
}

// 3. Creating a ticket persists across reloads.
await page.goto(url + '#/tasks');
await page.locator('.card', { hasText: 'Legacy ticket' }).waitFor();
await page.keyboard.press('n');
await page.fill('.tk-title', 'Smoke test ticket');
await page.keyboard.press('Escape');
await page.reload();
(await page.locator('.card', { hasText: 'Smoke test ticket' }).count())
  ? ok('ticket saved and reloaded')
  : fail('ticket missing after reload');
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('devhub:data')));
stored && stored.items && stored.items.tasks && stored.items.tasks.tasks.length === 2
  ? ok('stored under devhub:data')
  : fail('unexpected storage: ' + JSON.stringify(stored).slice(0, 200));

// 3b. Rich text, ticket links, context and "working on".
page.on('dialog', d => d.accept());
await page.click('.card:has-text("Legacy ticket")');
// paste markup into the description: it shows formatted, unsafe parts stay inert, and it's saved as markup
await page.click('#tk-desc .rx-ed');
await page.evaluate(text => {
  const dt = new DataTransfer();
  dt.setData('text/plain', text);
  document
    .querySelector('#tk-desc .rx-ed')
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, 'Waits on T-2 and *ships* `soon`\n- [ ] step one\n<img src=x onerror="window.__xss=1"> [bad](javascript:alert(1)) [ok](https://example.com)');
await page.waitForTimeout(100);
// typing formats as you go
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('Typed *live* text ');
await page.click('.tk-title');
await page.waitForTimeout(300);
const descOk = await page.evaluate(() => {
  const d = document.querySelector('#tk-desc .rx-ed');
  return (
    !!d.querySelector('a.tref[data-tref="T-2"]') &&
    d.querySelectorAll('strong').length === 2 &&
    !!d.querySelector('code') &&
    !!d.querySelector('li.task') &&
    !d.querySelector('img') &&
    !d.querySelector('a[href^="javascript"]') &&
    !!d.querySelector('a[href="https://example.com"]') &&
    !window.__xss
  );
});
descOk
  ? ok('description formats as you type and stays safe')
  : fail('description editor: ' + (await page.innerHTML('#tk-desc .rx-ed')));
const savedDesc = await page.evaluate(() => DevHub.tasks.all().find(t => t.id === 'T-1').desc);
/- \[ \] step one/.test(savedDesc) && /\*\*live\*\*/.test(savedDesc) && /T-2/.test(savedDesc)
  ? ok('description saved as markup')
  : fail('saved description: ' + JSON.stringify(savedDesc));
await page.click('[data-toggle="tk-addlink"]');
await page.selectOption('#ln-type', 'blocked-by', { force: true }); // native <select> is visually hidden behind the enhanced dropdown
await page.fill('#ln-target', 'T-2');
await page.press('#ln-target', 'Enter');
await page.fill('#tk-subadd input', 'Smoke subtask');
await page.press('#tk-subadd input', 'Enter');
await page.click('[data-toggle="tk-addres"]');
await page.fill('#res-in', 'https://github.com/ZiadAtari/devhub/pull/1');
await page.press('#res-in', 'Enter');
await page.click('#tk-work');
await page.keyboard.press('Escape');
// Saves are debounced, so poll until all four writes land instead of reading once after a fixed wait.
const linked = await page
  .waitForFunction(
    () => {
      const data = JSON.parse(localStorage.getItem('devhub:data') || 'null');
      const ts = data?.items?.tasks?.tasks || [];
      const a = ts.find(t => t.id === 'T-1'),
        b = ts.find(t => t.id === 'T-2'),
        c = ts.find(t => t.title === 'Smoke subtask');
      return !!(
        a?.links?.some(l => l.type === 'blocked-by' && l.id === 'T-2') &&
        b?.links?.some(l => l.type === 'blocks' && l.id === 'T-1') &&
        c?.links?.some(l => l.type === 'parent' && l.id === 'T-1') &&
        a?.resources?.[0]?.kind === 'url'
      );
    },
    null,
    { timeout: 5000 },
  )
  .then(
    () => true,
    () => false,
  );
linked ? ok('links stored on both tickets, subtask and context item saved') : fail('links not stored');
(await page.locator('#tk-focus:not([hidden])', { hasText: 'T-1' }).count())
  ? ok('working-on ticket shown in sidebar')
  : fail('no working-on chip');
(await page.locator('.card[data-id="T-1"] .blk', { hasText: 'T-2' }).count())
  ? ok('card shows its blocker')
  : fail('blocker not on card');
await page.fill('#tk-q', 'is:blocked');
await page.waitForTimeout(150);
(await page.locator('.card').count()) === 1
  ? ok('search is:blocked')
  : fail('is:blocked matched ' + (await page.locator('.card').count()));
await page.fill('#tk-q', '');
await page.waitForTimeout(150);
await page.goto(url + '#/tasks/T-2');
await page.waitForTimeout(200);
(await page.locator('#tk-backrefs [data-open="T-1"]').count()) ? ok('backlink: mentioned in T-1') : fail('no backlink');
await page.keyboard.press('Escape');

// 4. Version, CSP, palette, data dialog.
const ver = await page.textContent('#version');
/^v\d+\.\d+\.\d+/.test(ver) ? ok('version shown: ' + ver) : fail('version text: ' + ver);
const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', m => m.content).catch(() => '');
csp.includes("default-src 'none'") && csp.includes('connect-src') && csp.includes('worker-src blob:')
  ? ok('CSP present with worker-src blob:')
  : fail('CSP missing');
await page.keyboard.press('Control+k');
await page.fill('.palette input', 'json');
(await page.locator('.pal-item', { hasText: 'JSON' }).count()) ? ok('palette finds tools') : fail('palette');
await page.keyboard.press('Escape');
await page.click('#version');
(await page.locator('.data-dlg', { hasText: 'Where your data lives' }).count())
  ? ok('data dialog opens')
  : fail('data dialog');
await page.keyboard.press('Escape');

// 5. Visiting a tool twice doesn't double its handlers (export runs once).
let downloads = 0;
page.on('download', () => downloads++);
await page.goto(url + '#/home');
for (const id of ['tasks', 'home', 'tasks']) {
  await page.click(`.nav-item[data-id="${id}"]`);
  await page.waitForTimeout(100);
}
await page.click('#tk-menu');
await page.click('#tk-menu-pop [data-a="export"]');
await page.waitForTimeout(500);
downloads === 1 ? ok('export runs once') : fail('export ran ' + downloads + ' times');

// 6. Saving to a data file. The file pickers are stubbed with a file in the browser's private file system,
//    which behaves like a real file handle (it can be remembered in IndexedDB). That file system isn't
//    available on file:// pages, so this part serves the same file from localhost.
const server = createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(readFileSync(file));
});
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
await fsPage.evaluate(async () => {
  localStorage.clear();
  indexedDB.deleteDatabase('devhub');
  const d = await navigator.storage.getDirectory();
  await d.removeEntry('devhub-data.json').catch(() => {});
});
await fsPage.reload();
(await fsPage.locator('.banner', { hasText: 'Save data to a local JSON file' }).count())
  ? ok('first-run storage banner')
  : fail('no first-run banner');
await fsPage.click('[data-storage="link"]');
await fsPage.waitForTimeout(300);
(await fsPage.locator('#storage-status .chip.ok').count()) ? ok('linked to data file') : fail('not linked');
await fsPage.goto(httpUrl + '#/tasks');
await fsPage.keyboard.press('n');
await fsPage.fill('.tk-title', 'Saved to file');
await fsPage.keyboard.press('Escape');
await fsPage.waitForTimeout(800);
const readFile = () =>
  fsPage.evaluate(async () =>
    (await (await (await navigator.storage.getDirectory()).getFileHandle('devhub-data.json')).getFile()).text(),
  );
let fileDoc = JSON.parse(await readFile());
fileDoc.format === 2 && fileDoc.data.tasks.tasks.some(t => t.title === 'Saved to file')
  ? ok('change written to file')
  : fail('file content: ' + JSON.stringify(fileDoc).slice(0, 200));
// browser storage wiped, handle still remembered: data comes back from the file
await fsPage.evaluate(() => localStorage.clear());
await fsPage.reload();
await fsPage.waitForTimeout(500);
(await fsPage.locator('.card', { hasText: 'Saved to file' }).count())
  ? ok('restored from file after localStorage was cleared')
  : fail('not restored from file');
// everything wiped (like "clear data on exit"): open the existing file again
await fsPage.evaluate(async () => {
  localStorage.clear();
  await new Promise(r => {
    const q = indexedDB.deleteDatabase('devhub');
    q.onsuccess = q.onerror = q.onblocked = r;
  });
});
await fsPage.goto(httpUrl + '#/home');
await fsPage.reload();
await fsPage.waitForTimeout(300);
await fsPage.click('.banner [data-storage="open"]');
await fsPage.waitForTimeout(500);
await fsPage.goto(httpUrl + '#/tasks');
await fsPage.waitForTimeout(200);
(await fsPage.locator('.card', { hasText: 'Saved to file' }).count())
  ? ok('reopened existing data file')
  : fail('open existing failed');

// Another PC changed the synced file while this browser also changed: both changes are kept.
await fsPage.waitForTimeout(500);
await fsPage.evaluate(async () => {
  const fh = await (await navigator.storage.getDirectory()).getFileHandle('devhub-data.json');
  const doc = JSON.parse(await (await fh.getFile()).text());
  const t = doc.data.tasks;
  t.tasks.push({ id: 'T-90', title: 'From the other PC', status: 'todo', priority: 3, created: 1, updated: 1 });
  t.seq = 90;
  doc.savedAt = Date.now() + 5000;
  const w = await fh.createWritable();
  await w.write(JSON.stringify(doc));
  await w.close();
});
await fsPage.keyboard.press('n');
await fsPage.fill('.tk-title', 'Made on this PC');
await fsPage.keyboard.press('Escape');
await fsPage.waitForTimeout(1000);
await fsPage.evaluate(() => DevHub.dataFile.sync(true));
await fsPage.waitForTimeout(300);
fileDoc = JSON.parse(await readFile());
const synced = fileDoc.data.tasks.tasks.map(t => t.title);
synced.includes('From the other PC') && synced.includes('Made on this PC') && synced.includes('Saved to file')
  ? ok('changes from two PCs merged in the file')
  : fail('merge lost a ticket: ' + synced.join(', '));
(await fsPage.locator('.card', { hasText: 'From the other PC' }).count()) &&
(await fsPage.locator('.card', { hasText: 'Made on this PC' }).count())
  ? ok('merged tickets shown on the board')
  : fail('merged tickets not on the board');

// Undo: delete a ticket, then bring it back with the toast's Undo button and with Ctrl+Z.
await fsPage.click('.card:has-text("Made on this PC")');
await fsPage.locator('#tk-delete').evaluate(b => b.click());
await fsPage.waitForTimeout(200);
(await fsPage.locator('.card', { hasText: 'Made on this PC' }).count())
  ? fail('delete did nothing')
  : ok('ticket deleted');
await fsPage.click('#toasts .toast-btn');
await fsPage.waitForTimeout(200);
(await fsPage.locator('.card', { hasText: 'Made on this PC' }).count())
  ? ok('Undo button restores a deleted ticket')
  : fail('Undo button did not restore the ticket');
await fsPage.click('.card:has-text("From the other PC")');
await fsPage.locator('#tk-archive').evaluate(b => b.click());
await fsPage.waitForTimeout(200);
await fsPage.keyboard.press('Control+z');
await fsPage.waitForTimeout(200);
(await fsPage.locator('.card:not(.archived)', { hasText: 'From the other PC' }).count())
  ? ok('Ctrl+Z undoes an archive')
  : fail('Ctrl+Z did not undo the archive');

// 7. The new tools do real work. Each check sends input the way paste detection does (DevHub.send).
const tool = async (id, input) => {
  await page.evaluate(([i, t]) => (t == null ? DevHub.go(i) : DevHub.send(i, t)), [id, input]);
  await page.waitForTimeout(250);
};
const has = async (sel, text, label) =>
  (await page.locator(sel, { hasText: text }).count()) ? ok(label) : fail(label + ` (no "${text}" in ${sel})`);
await page.goto(url + '#/home');
await page.waitForTimeout(150);
// detection from the palette
await page.keyboard.press('Control+k');
await page.fill('.palette input', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln');
await has('.pal-item', 'Decode this token', 'palette recognises a JWT');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
(await page.evaluate(() => DevHub.current())) === 'jwt'
  ? ok('…and opens the JWT tool')
  : fail('JWT tool not opened from palette');
// paste anywhere
await page.goto(url + '#/home');
await page.waitForTimeout(150);
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', 'TypeError: x is not a function\n    at run (/app/src/main.js:3:5)');
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
});
await has('.pal-item', 'Analyze this error', 'paste anywhere recognises a stack trace');
await page.keyboard.press('Escape');
await tool(
  'errors',
  'Exception in thread "main" java.lang.IllegalStateException: boom\n\tat org.springframework.Foo.bar(Foo.java:10)\n\tat com.acme.App.main(App.java:5)\nCaused by: java.lang.NullPointerException: Cannot invoke "String.length()" because "name" is null\n\tat com.acme.UserService.load(UserService.java:31)\n\tat java.base/java.lang.Thread.run(Thread.java:833)',
);
await has('.err-type', 'NullPointerException', 'error lens finds the root cause');
await has('.err-start', 'UserService.java:31', 'error lens points at the first app frame of the root cause');
await has('.err-kb h3', 'Null reference', 'error lens explains the error');
await tool(
  'logs',
  '2026-12-05 10:00:00 INFO start\n2026-12-05 10:00:01 ERROR db failed id=1\n2026-12-05 10:00:02 ERROR db failed id=2\n    at x (a.js:1:1)\n2026-12-05 10:00:03 WARN slow',
);
await has('.lg-lv.lv-ERROR', '2', 'log analyzer counts errors');
await has('.lg-g', '2×', 'log analyzer groups repeated errors');
await tool('chars', 'pass​word “quoted”');
await has('.ch-issue', 'Zero-width', 'text inspector finds zero-width characters');
// A raw NUL byte in the built file once made the YAML parser freeze the page (only in a browser, not in Node).
readFileSync(file).includes(0) ? fail('built HTML holds a raw NUL byte') : ok('built HTML has no raw NUL byte');
await page.evaluate(() => DevHub.send('convert', 'name: web\nports: [80]'));
await page
  .waitForFunction(() => document.querySelector('#cv-out')?.value.includes('  - 80'), null, {
    timeout: 5000,
  })
  .then(
    () => ok('convert reads YAML in the built file'),
    () => fail('convert did not read YAML'),
  );
await tool('codes', '137');
await has('.cd-row.hit', 'SIGKILL', 'codes looks up exit 137');
await tool('diff', 'a\nb\nc');
await page.fill('#df-b', 'a\nB\nc\nd');
await page.waitForTimeout(350);
await has('#df-stat .chip.ok', '+2', 'diff counts added lines');
await tool('regex');
await page.fill('#rx-src', '\\d+');
await page.fill('#rx-text', 'a1 b22 c333');
await page.waitForTimeout(200);
await has('#rx-count', '3 matches', 'regex tester counts matches');
await tool('convert', '{"name":"api","replicas":3}');
await page.selectOption('#cv-to', 'yaml', { force: true });
await page.waitForTimeout(250);
(await page.inputValue('#cv-out')).includes('name: api')
  ? ok('convert JSON → YAML')
  : fail('convert output: ' + (await page.inputValue('#cv-out')));
await tool('sql', 'select a,b from t where x=1 and y=2');
(await page.inputValue('#sq-in')).includes('\nFROM t')
  ? ok('SQL formatter')
  : fail('sql: ' + (await page.inputValue('#sq-in')));
await tool('types', '{"id":1,"tags":["a"],"items":[{"x":1},{"x":2,"y":"b"}]}');
await has('#ty-out', 'y?: string', 'JSON → TypeScript with optional fields');
await tool('curl', "curl 'https://api.example.com/x' -H 'Content-Type: application/json' --data-raw '{\"a\":1}'");
await has('#cu-out', 'method: "POST"', 'curl → fetch');
await tool('cron', '0 9 * * 1-5');
await has('#cr-desc', 'weekdays', 'cron explained');
(await page.locator('#cr-next > div').count()) === 12 ? ok('cron next runs') : fail('cron next runs missing');
await tool('cidr', '192.168.1.0/24');
await has('#ci-out', '254', 'subnet host count');
await tool(
  'cert',
  '-----BEGIN CERTIFICATE-----\nMIIDZjCCAk6gAwIBAgIUc6Utbhi0/ydqSEgLG12zVCgwlRcwDQYJKoZIhvcNAQELBQAwKTEYMBYGA1UEAwwPYXBpLmV4YW1wbGUuY29tMQ0wCwYDVQQKDARBY21lMB4XDTI2MTIwNTIxNTY1NVoXDTI2MTIyNTIxNTY1NVowKTEYMBYGA1UEAwwPYXBpLmV4YW1wbGUuY29tMQ0wCwYDVQQKDARBY21lMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAoURN0n1UhttEW3n3fQR5bJIo0ZoSbcZv7dkfd9mL9bEQPRbbTjFTR3oJuePj1qVz0iN9oYwNC8+RW0vg6PZ8QZbtb5w+U9sAa99EEuDr0auTY09mX3luz9jDrZLpECACjuSvEbjbfBF5BMgsQWMnY7Tar1b+aMKRpZEBhpLUKIESqzmqZYjeV9BzKTw6RFRioU1ckSSWpr+HzaM28tE8DkW/AzR+sBRUto9+4XIZA+dBF5rxsXFr1CBfMIvLSdUCJif3ZyHctpzD7LbmrbiN1+tvHLTLb3l376nBk5Lm5bgYbKSfYiUee4fLQ0wEP53WVVwdz7fVtX5j+UJPNS3K6wIDAQABo4GFMIGCMB0GA1UdDgQWBBQGKEowsXhaNYIYnqiyj+ZhAb7smjAfBgNVHSMEGDAWgBQGKEowsXhaNYIYnqiyj+ZhAb7smjAPBgNVHRMBAf8EBTADAQH/MC8GA1UdEQQoMCaCD2FwaS5leGFtcGxlLmNvbYINKi5leGFtcGxlLmNvbYcECgAABTANBgkqhkiG9w0BAQsFAAOCAQEAn94r0PyL38O7Wo/huDXaehOkY0in2cNRPd39q+QwJddhL4YWVTWC3KpGooFuiH8/AHi1HqZ9RzCYxBjaRp6S6/bT+Uu9Y2piSxaTPKDgSHrIkcuSyt+WLjBAmT1WmitTPq33kbH1e22hlzTWHpqLk5e5it0fJuSGjZzbUyh/9c8ITV7lPZHG6nUV7kAixBhLNzijdRKq7lUE9PY0Zf7YaKlkYs1uMo9Zri7rCxfsfCic1VZa/7f+2lsi1SG9levlWVwNdjrWyCUBPihYoL4MW2Ln4JVvYiihPrzcCiDyaV/qn6wqO7/ZyVJI5WzJAbv3HY9fN7I4C6qPnPMcYuGt/w==\n-----END CERTIFICATE-----',
);
await page.waitForTimeout(300);
await has('#ce-out', 'DNS:*.example.com', 'certificate SANs decoded');
await tool('ids', '018f3c5e-7a2b-7c11-9a5e-2f4d1b3c6a77');
await has('#id-out', '2024-05-03', 'UUID v7 time decoded');
await tool('numbers', '0xff');
await has('#nb-out', '255', 'numbers: hex → decimal');
await tool('chmod', '755');
(await page.inputValue('#cm-sym')) === 'rwxr-xr-x'
  ? ok('chmod 755')
  : fail('chmod sym ' + (await page.inputValue('#cm-sym')));
// snippets with placeholders are saved as data
await tool('snippets');
await page.keyboard.press('n');
await page.fill('#sn-title', 'Smoke snippet');
await page.fill('#sn-body', 'echo {{who=world}}');
await page.waitForTimeout(400);
await has('#sn-out', 'echo world', 'snippet placeholder default');
(await page.evaluate(() => (DevHub.data.get('snippets') || { items: [] }).items.some(s => s.title === 'Smoke snippet')))
  ? ok('snippet saved to data')
  : fail('snippet not saved');
// pinning
await tool('regex');
await page.click('#view');
await page.keyboard.press('p');
await page.reload();
await page.waitForTimeout(200);
await has('.nav-group', 'Pinned', 'pinned tool survives a reload');

// 8. Node.js tools (0.4.0)
await page.goto(url + '#/home');
await page.waitForTimeout(150);
await page.keyboard.press('Control+k');
await page.evaluate(() => {
  const i = document.querySelector('.palette input');
  i.setFull('{"name":"x","version":"1.0.0","scripts":{"build":"tsc"},"dependencies":{"a":"^1"}}');
  i.dispatchEvent(new Event('input'));
});
await has('.pal-item', 'Check this package.json', 'palette recognises a package.json');
await page.keyboard.press('Escape');
await tool(
  'pkg',
  '{"name":"Bad Name","version":"1.0","type":"module","exports":{".":{"default":"./a.js","require":"./a.js"}},"dependencies":{"a":"^1.0.0","a":"latest","b":">=2"},"devDependencies":{"b":"^2.0.0"}}',
);
await has('.fd-err', 'listed twice', 'package.json doctor finds a duplicate dependency');
await has('.fd-err', 'require', 'package.json doctor finds require pointing at ESM');
await has('.fd-warn', 'both dependencies and devDependencies', 'package.json doctor finds a dep in two sections');
await tool('semver', '^1.2.3');
await has('#sv-res', '1.9.4', 'semver: highest match for ^1.2.3');
await page.fill('#sv-range', '^0.2.3');
await page.waitForTimeout(250);
await has('#sv-explain', 'below 0.3.0', 'semver: ^0.x explained');
await tool(
  'lockfile',
  JSON.stringify({
    name: 'app',
    lockfileVersion: 3,
    packages: {
      '': { name: 'app', dependencies: { a: '^1.0.0', b: '^1.0.0' } },
      'node_modules/a': { version: '1.2.0', dependencies: { c: '^1.0.0' } },
      'node_modules/b': { version: '1.0.0', dependencies: { c: '^2.0.0' } },
      'node_modules/c': { version: '1.5.0' },
      'node_modules/b/node_modules/c': { version: '2.1.0' },
    },
  }),
);
await has('#lk-out .chip.warn', '1 with several versions', 'lockfile: duplicate versions counted');
await page.fill('#lk-q', 'c');
await page.waitForTimeout(250);
await has('.lk-chain', 'b', 'lockfile: why chain shown');
await tool('dotenv', 'PORT=3000\nAPI_TOKEN=abcd1234efgh5678\nPORT=4000\nURL=${MISSING}/x');
await has('.fd-warn', 'set twice', '.env: duplicate key');
await has('.fd-warn', 'MISSING', '.env: undefined reference');
await page.click('#ev-tabs [data-v="mask"]');
await page.waitForTimeout(150);
(await page.textContent('#ev-masked')).includes('API_TOKEN=****')
  ? ok('.env: secret masked')
  : fail('.env mask: ' + (await page.textContent('#ev-masked')));
await tool(
  'npm-scripts',
  '{"scripts":{"prebuild":"rm -rf dist","build":"NODE_ENV=production tsc","test":"npm run build && vitest"}}',
);
await has('.fd-warn', 'not a Windows command', 'npm scripts: rm flagged');
await has('.ns-seq', 'prebuild', 'npm scripts: pre hook in run order');
await tool(
  'routes',
  "const r = express.Router();\nr.get('/:id', getUser);\nr.post('/', auth, createUser);\napp.use('/api/users', r);",
);
await has('.rt-tbl', '/api/users/:id', 'route mapper applies the mount prefix');
await has('.rt-curl', "curl -X POST 'http://localhost:3000/api/users'", 'route mapper builds curl');
await tool(
  'profile',
  JSON.stringify({
    nodes: [
      { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: -1, columnNumber: -1 }, children: [2] },
      {
        id: 2,
        callFrame: { functionName: 'main', url: 'file:///app/main.js', lineNumber: 0, columnNumber: 0 },
        children: [3],
      },
      { id: 3, callFrame: { functionName: 'hotLoop', url: 'file:///app/main.js', lineNumber: 9, columnNumber: 2 } },
    ],
    startTime: 0,
    endTime: 3000,
    samples: [3, 3, 2],
    timeDeltas: [0, 1000, 1000],
  }),
);
await has('.tbl', 'hotLoop', 'profile viewer lists hot functions');
(await page.locator('#pf-cv').count()) ? ok('profile viewer draws a flame graph') : fail('no flame graph canvas');
await tool(
  'tsconfig',
  '{\n  // comment\n  "compilerOptions": { "module": "nodenext", "moduleResolution": "node", "strictNullCheck": true, },\n}',
);
await has('.fd-err', 'needs', 'tsconfig: module/moduleResolution mismatch');
await has('.fd-err', 'strictNullChecks', 'tsconfig: typo suggestion');
await tool(
  'errors',
  'Error [ERR_REQUIRE_ESM]: require() of ES Module /app/node_modules/chalk/source/index.js from /app/src/log.js not supported.\n    at Object.<anonymous> (/app/src/log.js:1:15)',
);
await has('.err-kb h3', 'ERR_REQUIRE_ESM', 'error lens explains ERR_REQUIRE_ESM');
await tool('node-cheats');
await has('#cs-tabs', 'event loop', 'Node cheat sheets');

// Regressions from the 0.6.0 audit.
await tool('home');
await page.keyboard.press('Control+k');
await page.fill('.palette input', 'password');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
page.url().endsWith('#/password')
  ? ok('palette: typed tool name + Enter opens that tool')
  : fail('palette "password" opened ' + page.url().split('#')[1]);
await tool('numbers');
await page.fill('#nb-in', '5 + 0');
await page.waitForTimeout(200);
await has('#nb-out', '5', 'numbers: 5 + 0 (only the chosen operator runs)');
await tool('json', '{"id": 12345678901234567890}');
await page.waitForTimeout(200);
(await page.inputValue('#j-ed')).includes('12345678901234567890')
  ? ok('json: big integers kept as written')
  : fail('json rounded a big integer');
// Home: daily notes are saved per day, and the standup lists tickets
await page.goto(url + '#/home');
await page.waitForTimeout(200);
await page.click('#hn-ed .rx-ed');
await page.keyboard.type('Smoke note for today');
await page.waitForTimeout(500);
await page.reload();
await page.waitForTimeout(300);
(await page.textContent('#hn-ed')).includes('Smoke note for today')
  ? ok("home: today's note saved")
  : fail("home: today's note not saved");
await page.click('#hn-prev');
(await page.textContent('#hn-ed')).includes('Smoke note')
  ? fail('home: note shown on the wrong day')
  : ok('home: notes are per day');
(await page.textContent('#su-out')).includes('Legacy ticket') ? ok('home: standup shown') : fail('home: no standup');
await tool('json', '{"id": 12345678901234567890}');
// New tools: Git helpers, Markdown preview, World clock
await tool('git');
await page.fill('#g-subject', 'Handle expired tokens');
/^feature\/(T-\d+-)?handle-expired-tokens$/.test(await page.textContent('#g-branch'))
  ? ok('git: branch name from the summary')
  : fail('git branch: ' + (await page.textContent('#g-branch')));
await page.fill('#g-lint-in', 'Added stuff.');
await page.waitForTimeout(250);
await has('#g-lint-out', 'imperative', 'git: commit linter flags past tense');
await tool('markdown', '# Title\n\n| a | b |\n| --- | --- |\n| 1 | 2 |');
await has('#md-prev table', '1', 'markdown: table rendered');
await tool('clock');
await page.fill('#wc-q', 'Tokyo');
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
await has('#wc-now', 'Tokyo', 'clock: zone added');
(await page.locator('#wc-grid .wc-row').count()) >= 3
  ? ok('clock: planner has a row per zone')
  : fail('clock: planner rows ' + (await page.locator('#wc-grid .wc-row').count()));
await tool('json', '{"id": 12345678901234567890}');
// JSON: filter, tree view and path copy
await page.fill('#j-q', '$.id');
await page.waitForTimeout(300);
(await page.textContent('#j-res-out')).includes('12345678901234567890')
  ? ok('json: filter keeps big numbers')
  : fail('json filter result: ' + (await page.textContent('#j-res-out')));
await page.fill('#j-q', '');
await page.click('#j-view [data-v="tree"]');
await page.waitForTimeout(200);
await page.click('.jt-row:has-text("id")');
(await page.textContent('#j-path code')) === '$.id'
  ? ok('json: tree shows the path of a value')
  : fail('json: no path');
await page.click('#j-view [data-v="text"]');
await page.fill('#j-ed', '{"a": [1, 2,]}');
await page.waitForTimeout(300);
(await page.locator('.j-gut-err').count()) ? ok('json: error line marked') : fail('json: error line not marked');
await tool('regex');
await page.fill('#rx-text', 'a'.repeat(40) + '!');
await page.fill('#rx-src', '(a+)+$');
await page
  .waitForFunction(() => document.querySelector('#rx-count').textContent === 'Timed out', null, { timeout: 6000 })
  .then(
    () => ok('regex: catastrophic pattern times out instead of freezing'),
    () => fail('regex: catastrophic pattern did not time out'),
  );
await page.fill('#rx-src', '\\d+');
await tool('dotenv', 'PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nSECRETBODY\n-----END PRIVATE KEY-----"');
await page.locator('button', { hasText: /mask/i }).first().click();
await page.waitForTimeout(200);
(await page.textContent('#ev-masked')).includes('SECRETBODY')
  ? fail('.env mask leaked a multi-line key')
  : ok('.env: multi-line private key masked');
await tool('cron', '0 0 12 * * ? 1900');
await page.locator('#cr-in').fill('0 0 12 * * ? 1900');
await page.waitForTimeout(150);
await has('#cr-err', 'out of range', 'cron: out-of-range year is an inline error');

// 9. Customize modal: themes, hiding/showing tools, exporting profile/config
await page.click('#customize');
await has('.cust-dlg', 'Customize DevHub', 'customize modal opens');
await page.click('[data-theme-pick="nord"]');
(await page.getAttribute('html', 'data-theme-id')) === 'nord'
  ? ok('switches theme to nord')
  : fail('theme not switched to nord');
(await page.textContent('#cu-sys')).trim() === 'Follow system'
  ? ok('follow system button omits active theme when inactive')
  : fail('unexpected follow system label: ' + (await page.textContent('#cu-sys')));
await page.click('[data-theme-pick="dark"]');
await page.click('#cu-tabs [data-tab="tools"]');
await page.click('[data-tl-vis="regex"]');
(await page.locator('.nav-item[data-id="regex"]').count()) === 0
  ? ok('hides tool from sidebar')
  : fail('hidden tool still in sidebar');
await page.click('[data-tl-vis="regex"]');
(await page.locator('.nav-item[data-id="regex"]').count()) === 1
  ? ok('shows hidden tool again')
  : fail('unhidden tool missing from sidebar');
await page.fill('#cu-tl-q', 'regex');
await page.click('#cu-sel-all');
await page.click('#cu-sel-hide');
(await page.locator('.nav-item[data-id="regex"]').count()) === 0
  ? ok('bulk hides selected tools')
  : fail('bulk hide left tool in sidebar');
await page.click('#cu-sel-all');
await page.click('#cu-sel-show');
(await page.locator('.nav-item[data-id="regex"]').count()) === 1
  ? ok('select all + show restores bulk-hidden tools')
  : fail('select all + show did not restore tool');
await page.fill('#cu-tl-q', '');
const [pfDl] = await Promise.all([page.waitForEvent('download'), page.click('#cu-pf-exp')]);
await page.click('#cu-adv-build > summary');
const [cfgDl] = await Promise.all([page.waitForEvent('download'), page.click('#cu-cfg-exp')]);
pfDl && cfgDl ? ok('exports profile and devhub.config.json') : fail('customize exports missing');
await page.keyboard.press('Escape');

// 10. Runtime Offline/Online toggle
(await page.textContent('#conn-badge')).includes('Offline')
  ? ok('starts in Offline mode')
  : fail('expected Offline badge on boot');
const blockedFetch = await page.evaluate(() =>
  fetch('https://example.com')
    .then(() => 'allowed')
    .catch(e => e.message),
);
blockedFetch.includes('Offline') ? ok('offline guard blocks fetch') : fail('fetch not blocked: ' + blockedFetch);
await page.click('#conn-badge');
await page.click('.dh-confirm [data-confirm-ok]');
(await page.textContent('#conn-badge')).includes('Online')
  ? ok('toggles to Online mode')
  : fail('expected Online badge after toggle');
await page.click('#conn-badge');
(await page.textContent('#conn-badge')).includes('Offline')
  ? ok('toggles back to Offline mode')
  : fail('expected Offline badge after second toggle');

// 11. Each copy of DevHub.html opened from disk keeps its own setup (theme, deleted tools, pins).
await page.evaluate(() => {
  DevHub.removeBuiltinTool('regex');
  DevHub.store.set('theme', 'light');
});
const copyPath = join(mkdtempSync(join(tmpdir(), 'devhub-copy-')), 'DevHub.html');
copyFileSync(file, copyPath);
const copyPage = await ctx.newPage();
copyPage.on('pageerror', e => errors.push('pageerror (copy): ' + e.message));
await copyPage.goto(pathToFileURL(copyPath).href + '#/home');
const copyState = await copyPage.evaluate(() => ({
  regex: Boolean(DevHub.byId.regex),
  theme: DevHub.store.get('theme', 'system'),
}));
copyState.regex && copyState.theme !== 'light'
  ? ok('a second copy of the file starts with its own setup')
  : fail('setup leaked into another copy of the file: ' + JSON.stringify(copyState));
await copyPage.close();
await page.reload();
(await page.evaluate(() => !DevHub.byId.regex && DevHub.store.get('theme') === 'light'))
  ? ok('the original file keeps its setup')
  : fail('the original file lost its setup');

// 12. A script tool can only reach the network through DevHub, only the hosts it was given, and only use
// secrets it declared, toward the hosts they're bound to. Nothing in the sandbox reaches the network or
// this page's storage directly. Runs in its own browser context with every request to *.test recorded.
const probeCode = `async function run() {
  const r = {};
  const t = async (k, f) => {
    try { r[k] = 'REACHED ' + String(await f()).slice(0, 80); } catch (e) { r[k] = 'blocked ' + String((e && e.message) || e).slice(0, 80); }
  };
  await t('fetch', () => fetch('https://probe.test/fetch'));
  await t('prototype fetch', () => WorkerGlobalScope.prototype.fetch.call(self, 'https://probe.test/proto'));
  await t('XMLHttpRequest', () => { const x = new XMLHttpRequest(); x.open('GET', 'https://probe.test/xhr'); x.send(); });
  await t('nested Worker', () => new Promise((res, rej) => {
    const w = new Worker(URL.createObjectURL(new Blob(["fetch('https://probe.test/nested').then(r => postMessage(r.status))"])));
    w.onmessage = e => res(e.data); w.onerror = () => rej(new Error('worker error')); setTimeout(() => rej(new Error('timeout')), 1500);
  }));
  await t('indexedDB', () => new Promise((res, rej) => { const q = indexedDB.open('devhub'); q.onsuccess = () => res('opened'); q.onerror = () => rej(q.error); }));
  await t('caches', () => caches.keys());
  await t('BroadcastChannel', () => new BroadcastChannel('devhub'));
  await t('WebTransport', () => new WebTransport('https://probe.test:4433/'));
  await t('WebSocket', () => new WebSocket('wss://probe.test/ws'));
  await t('dynamic import', () => import('https://probe.test/m.js'));
  await t('ungranted host', () => helpers.net.get('https://other.test/x').then(x => x.status));
  await t('undeclared secret', () => helpers.net.get('https://allowed.test/x', { headers: { A: '{{secret:smoke-other}}' } }));
  await t('secret list', () => helpers.secrets.list().then(l => JSON.stringify(l)));
  await t('granted host', () => helpers.net.get('https://allowed.test/ok', { headers: { A: '{{secret:smoke-key}}' } }).then(x => x.status));
  return { output: JSON.stringify(r), lang: 'json' };
}
return run();`;
const probePath = join(mkdtempSync(join(tmpdir(), 'devhub-probe-')), 'probe.json');
writeFileSync(
  probePath,
  JSON.stringify({
    schemaVersion: 1,
    kind: 'devhub-tool',
    id: 'smoke-probe',
    name: 'Smoke probe',
    mode: 'script',
    code: probeCode,
    permissions: {
      network: { hosts: ['https://allowed.test'] },
      secrets: [{ id: 'smoke-key', label: 'Smoke key', kind: 'api-key', hosts: ['https://allowed.test'] }],
    },
  }),
);
const sbx = await browser.newContext();
const netHits = [];
await sbx.route(/\.test(:\d+)?\//, route => {
  netHits.push(route.request().url() + ' ' + (route.request().headers().a || ''));
  return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: 'ok' });
});
const sp = await sbx.newPage();
sp.on('pageerror', e => errors.push('pageerror (sandbox): ' + e.message));
await sp.goto(url);
await sp.click('#conn-badge');
await sp.click('.dh-confirm [data-confirm-ok]');
for (const [id, hosts, value] of [
  ['smoke-key', ['https://allowed.test'], 'SMOKE-SECRET-1'],
  ['smoke-other', [], 'SMOKE-SECRET-2'],
]) {
  await sp.evaluate(
    ([id, hosts]) => DevHub.openSecrets({ prefill: { id, label: id, kind: 'api-key', hosts } }),
    [id, hosts],
  );
  await sp.fill('#sf-value', value);
  await sp.click('#sec-form button[type="submit"]');
  await sp.waitForFunction(() => !document.querySelector('#sec-form'));
}
await sp.keyboard.press('Escape');
const chooser = sp.waitForEvent('filechooser');
await sp.evaluate(() => {
  DevHub.openToolImportFlow();
});
await (await chooser).setFiles(probePath);
await sp.click('#ct-imp-trust');
await sp.evaluate(() => {
  location.hash = '#/smoke-probe';
});
await sp.waitForSelector('.ct-run-btn');
await sp.click('.ct-run-btn');
await sp.waitForFunction(() => /granted host/.test(document.querySelector('.ct-scr-out')?.textContent || ''), null, {
  timeout: 15000,
});
const probe = JSON.parse(await sp.textContent('.ct-scr-out'));
const escapes = Object.entries(probe).filter(
  ([k, v]) => !['secret list', 'granted host'].includes(k) && !v.startsWith('blocked'),
);
escapes.length
  ? fail('script tool got past the sandbox: ' + JSON.stringify(escapes))
  : ok('script sandbox has no direct network or storage access');
probe['granted host'] === 'REACHED 200'
  ? ok('a granted host is reachable through DevHub')
  : fail('granted host: ' + probe['granted host']);
!/SMOKE-SECRET/.test(probe['secret list'])
  ? ok('a tool lists secret names, never values')
  : fail('secret value leaked to the tool');
netHits.length === 1 && netHits[0] === 'https://allowed.test/ok SMOKE-SECRET-1'
  ? ok('only the granted host was contacted, with the secret filled in by DevHub')
  : fail('unexpected network requests: ' + JSON.stringify(netHits));
await sbx.close();

errors.length ? fail('errors:\n  ' + errors.join('\n  ')) : ok('no console errors');
await browser.close();
server.close();
