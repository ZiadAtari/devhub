/* =============================================================================
   DEVHUB BUILD VERIFICATION SUITE (`npm run verify`)
   Verifies real Vite single-file builds across presets and cleans up temp files.
   ============================================================================= */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// A built-in tool is registered as id:"x" (or with the minifier's preferred quote, ' or `).
const hasTool = (html, id) => new RegExp('id:\\s*["\'`]' + id + '["\'`]').test(html);

const ROOT = process.cwd();

function runCliBuild(args) {
  const res = spawnSync(process.execPath, ['scripts/devhub.mjs', 'build', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `Build failed for ${args.join(' ')}:\n${res.stdout}\n${res.stderr}`);
  return res.stdout;
}

test('Real single-file builds: minimal, connected-gist, and full', () => {
  try {
    // 1. Minimal offline build (must tree-shake js-yaml, editor, tasks, lockfile)
    runCliBuild(['--preset', 'minimal']);
    const minPath = resolve(ROOT, 'dist/DevHub-Minimal.html');
    assert.ok(existsSync(minPath), 'dist/DevHub-Minimal.html exists');
    const minSizeKb = statSync(minPath).size / 1024;
    const minHtml = readFileSync(minPath, 'utf8');
    // An HTML parser turns a raw NUL into U+FFFD, which changes what an inline script does.
    assert.ok(!minHtml.includes('\0'), 'Minimal build has no raw NUL byte');
    assert.ok(minSizeKb < 500, `Minimal bundle should be < 500 KB, got ${minSizeKb.toFixed(1)} KB`);
    assert.ok(!minHtml.includes('studio-drawer'), 'Minimal tree-shakes Style Studio');
    assert.ok(!minHtml.includes('dh-lg-defs'), 'Minimal tree-shakes Liquid Glass SVG runtime');
    assert.ok(!minHtml.includes('X-DevHub-Target'), 'Minimal leaves out the tool network broker');
    assert.ok(minHtml.includes("connect-src 'none'"), 'Minimal build has offline CSP');
    assert.ok(minHtml.includes('worker-src blob:'), 'Minimal build preserves worker-src blob: CSP');
    assert.ok(hasTool(minHtml, 'regex') || hasTool(minHtml, 'json'), 'Minimal includes selected tools');
    assert.ok(!hasTool(minHtml, 'lockfile'), 'Minimal excludes lockfile');
    assert.ok(!hasTool(minHtml, 'tasks'), 'Minimal excludes tasks');
    assert.ok(
      !minHtml.includes('YAMLReferenceError') && !minHtml.includes('YAMLException'),
      'Minimal tree-shakes js-yaml',
    );
    assert.ok(!minHtml.includes('domToMarkup'), 'Minimal tree-shakes rich text editor/markup');

    // 2. Connected Gist build
    runCliBuild(['--preset', 'connected-gist']);
    const gistPath = resolve(ROOT, 'dist/DevHub-Gist.html');
    assert.ok(existsSync(gistPath), 'dist/DevHub-Gist.html exists');
    const gistHtml = readFileSync(gistPath, 'utf8');
    assert.ok(!gistHtml.includes('\0'), 'Gist build has no raw NUL byte');
    assert.ok(
      gistHtml.includes('connect-src https://api.github.com https://gist.githubusercontent.com;'),
      'Gist build has allowlisted CSP',
    );
    assert.ok(gistHtml.includes('api.github.com'), 'Gist build bundles GitHub Gist adapter');
    assert.ok(!hasTool(gistHtml, 'node-cheats'), 'Gist build excludes node kit');
  } finally {
    rmSync(resolve(ROOT, 'dist/DevHub-Minimal.html'), { force: true });
    rmSync(resolve(ROOT, 'dist/DevHub-Gist.html'), { force: true });
  }

  // 3. Full default online-capable build (starts Offline by default; leaves dist/DevHub.html clean and ready)
  runCliBuild(['--preset', 'full']);
  const fullPath = resolve(ROOT, 'dist/DevHub.html');
  assert.ok(existsSync(fullPath), 'dist/DevHub.html exists');
  const fullHtml = readFileSync(fullPath, 'utf8');
  assert.ok(
    fullHtml.includes('connect-src https: http://localhost:* http://127.0.0.1:*'),
    'Full build allows runtime Online toggle via HTTPS/localhost CSP',
  );
  assert.ok(fullHtml.includes('worker-src blob:'), 'Full build preserves worker-src blob: CSP');
  assert.ok(fullHtml.includes('api.github.com'), 'Full build includes GitHub Gist sync adapter');
  assert.ok(fullHtml.includes('X-DevHub-Target'), 'Full build includes the tool network broker');
  assert.ok(
    hasTool(fullHtml, 'tasks') && hasTool(fullHtml, 'node-cheats') && hasTool(fullHtml, 'clock'),
    'Full build includes all tools',
  );
});
