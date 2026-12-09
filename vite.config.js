import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, renameSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const repoUrl = String((pkg.repository && (pkg.repository.url || pkg.repository)) || '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');

// Blocks every network request from the built page: everything runs locally.
// Added only to the build, because the dev server needs to load modules over HTTP.
// worker-src blob: lets the Regex tester run patterns in a worker it builds in memory, so a slow
// pattern can be stopped. A blob: worker inherits this policy, so it can't reach the network either.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const offlineCsp = () => ({
  name: 'devhub-offline-csp',
  apply: 'build',
  transformIndexHtml: html =>
    html.replace(
      '<meta name="referrer"',
      `<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer"`,
    ),
});

// Name the output dist/DevHub.html instead of dist/index.html.
const renameOutput = () => ({
  name: 'devhub-rename-output',
  apply: 'build',
  closeBundle() {
    const from = resolve('dist/index.html');
    if (existsSync(from)) renameSync(from, resolve('dist/DevHub.html'));
  },
});

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __REPO_URL__: JSON.stringify(repoUrl),
  },
  plugins: [offlineCsp(), viteSingleFile({ removeViteModuleLoader: true }), renameOutput()],
  build: { target: 'es2020', outDir: 'dist', emptyOutDir: true, reportCompressedSize: false },
});
