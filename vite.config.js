import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, renameSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, validateAndResolveConfig, buildCsp, generateVirtualEntry } from './scripts/config.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const repoUrl = String((pkg.repository && (pkg.repository.url || pkg.repository)) || '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');

const loaded = loadConfig();
const resolved = validateAndResolveConfig(loaded.raw, loaded);
const CSP = buildCsp(resolved);
const VIRTUAL_ID = 'virtual:devhub-bundle';
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID;

const devhubCssLayers = () => ({
  name: 'devhub-css-layers',
  transform(code, id) {
    const clean = id.replace(/\\/g, '/').split('?')[0];
    if (!clean.endsWith('.css') || clean.includes('/src/styles/') || /@layer\b/.test(code)) return null;
    let layer = 'tool';
    if (clean.includes('/src/lib/')) layer = 'primitives';
    else if (clean.includes('/src/core/')) layer = 'app';
    return { code: `@layer ${layer} {\n${code}\n}`, map: null };
  },
});

const devhubComposer = () => ({
  name: 'devhub-composer',
  buildStart() {
    console.log(
      `[DevHub] preset=${resolved.preset} tools=${resolved.tools.length} themes=${resolved.themes.length} connection=${resolved.connection.mode} out=dist/${resolved.output.filename}`,
    );
  },
  resolveId(id) {
    if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
  },
  load(id) {
    if (id === RESOLVED_VIRTUAL_ID) return generateVirtualEntry(resolved);
  },
});

// Blocks or scopes network requests in the built HTML based on connection.mode.
// Added only to the build, because the dev server needs to load modules over HTTP.
// worker-src blob: lets the Regex tester run patterns in a worker it builds in memory, so a slow
// pattern can be stopped. A blob: worker inherits this policy, so it can't reach the network either.
const dynamicCsp = () => ({
  name: 'devhub-csp',
  apply: 'build',
  transformIndexHtml: html =>
    html.replace(
      '<meta name="referrer"',
      `<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer"`,
    ),
});

// The minifier can write a NUL character as a raw byte (js-yaml marks the end of its input with one).
// Node runs that script, but an HTML parser turns a raw NUL into U+FFFD, so in the built page the YAML
// parser never found the end and froze the tab. Write it as an escape instead.
const escapeNul = () => ({
  name: 'devhub-escape-nul',
  apply: 'build',
  enforce: 'post',
  generateBundle: {
    order: 'pre',
    handler(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') file.code = file.code.replaceAll('\0', '\\x00');
      }
    },
  },
});

// Credits the third-party code bundled into the single file (see THIRD_PARTY_NOTICES.md).
const notices = () => ({
  name: 'devhub-notices',
  apply: 'build',
  transformIndexHtml: html =>
    html.replace(
      /<head>/i,
      `<head>\n<!-- DevHub ${pkg.version} ${repoUrl}\n     Includes js-yaml (MIT License, Copyright (C) 2011-2015 by Vitaly Puzrin).\n     Third-party notices: ${repoUrl}/blob/main/THIRD_PARTY_NOTICES.md -->`,
    ),
});

// Name the output dist/<output.filename> instead of dist/index.html.
const renameOutput = () => ({
  name: 'devhub-rename-output',
  apply: 'build',
  closeBundle() {
    const from = resolve('dist/index.html');
    const to = resolve('dist', resolved.output.filename);
    if (existsSync(from) && from !== to) renameSync(from, to);
  },
});

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __REPO_URL__: JSON.stringify(repoUrl),
    __DEVHUB_BUILD__: JSON.stringify({
      preset: resolved.preset,
      name: resolved.name,
      kits: resolved.kits,
      tools: resolved.tools,
      themes: resolved.themes,
      defaultTheme: resolved.defaultTheme,
      connection: resolved.connection,
    }),
  },
  plugins: [
    devhubCssLayers(),
    devhubComposer(),
    dynamicCsp(),
    notices(),
    escapeNul(),
    viteSingleFile({ removeViteModuleLoader: true }),
    renameOutput(),
  ],
  build: {
    target: 'es2020',
    // Vite 8 minifies CSS with Lightning CSS by default, which drops `backdrop-filter: none !important`
    // when `-webkit-backdrop-filter` sits next to it, so Low graphics stopped turning blur off.
    // esbuild (as in Vite 7) keeps both. Needs the esbuild dev dependency.
    cssMinify: 'esbuild',
    outDir: 'dist',
    emptyOutDir: process.env.DEVHUB_EMPTY_OUT !== '0',
    reportCompressedSize: false,
  },
});
