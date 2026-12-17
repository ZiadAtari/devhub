/* Shared helpers for the sample pack generators (samples/packs/<id>/build.mjs).
   Fonts come from Fontsource on npm and are cached in samples/packs/.cache (git-ignored),
   so a generator needs nothing but Node 20+ and npm on the PATH. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { validatePack } from '../../../src/core/theme-schema.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '..', '.cache');

/** A Fontsource WOFF2 file as a data URI: font('@fontsource-variable/fraunces', 'fraunces-latin-wght-normal.woff2'). */
export function fontDataUri(pkg, file) {
  const dir = path.join(CACHE, pkg.replace(/[@/]/g, '_'));
  const target = path.join(dir, 'package', 'files', file);
  if (!fs.existsSync(target)) {
    fs.mkdirSync(dir, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const tgz = execFileSync(npmCmd, ['pack', pkg, '--silent', '--pack-destination', dir], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
    })
      .trim()
      .split('\n')
      .pop();
    execFileSync('tar', ['xzf', path.join(dir, tgz), '-C', dir]);
  }
  return 'data:font/woff2;base64,' + fs.readFileSync(target).toString('base64');
}

/** Pack font entry. weight '100 900' for variable fonts. */
export const font = (role, family, pkg, file, weight = '100 900') => ({
  role,
  family,
  weight,
  dataUri: fontDataUri(pkg, file),
});

/** SVG markup -> data URI (base64, so quotes and # need no escaping). */
export const svgUri = svg =>
  'data:image/svg+xml;base64,' + Buffer.from(svg.trim().replace(/\s*\n\s*/g, ' ')).toString('base64');

/** CSS that delays the nth child, for staggered entrances. */
export const stagger = (sel, n, step, base = 0) =>
  Array.from({ length: n }, (_, i) => `${sel}:nth-child(${i + 1}){animation-delay:${base + (i + 1) * step}ms}`).join(
    '',
  );

/** Collapse whitespace in a CSS template (keeps packs readable in diffs and under the 16 KB customCss cap). */
export const css = s =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** Split "a, b" at top-level commas (not inside alpha(...)), so multi-layer shadows can be written as one string. */
export function splitTop(str) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of str) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/* Packs take several shadows as a list: turn "x, y" strings into lists everywhere components appear. */
function listShadows(components) {
  for (const part of Object.values(components || {})) {
    for (const k of ['shadow', 'textShadow']) {
      if (typeof part[k] === 'string' && part[k] !== 'none') {
        const l = splitTop(part[k]);
        part[k] = l.length > 1 ? l : l[0];
      }
    }
  }
}

/** Write the pack next to the generator and print a size summary. Fails loudly if customCss is over the cap. */
export async function writePack(dir, pack) {
  listShadows(pack.components);
  for (const s of ['dark', 'light']) listShadows(pack.schemes?.[s]?.components);
  for (const s of ['dark', 'light']) {
    const c = pack.schemes?.[s]?.customCss || '';
    if (c.length > 16384) throw new Error(`${s} customCss is ${c.length} chars (cap 16384)`);
    if (/[<>]/.test(c)) throw new Error(`${s} customCss contains < or >, which the sanitizer strips`);
  }
  // Validate exactly as DevHub's importer does, and refuse to write a pack that would lose anything on import.
  const r = validatePack(JSON.stringify(pack), { lenient: true });
  if (!r.ok) throw new Error(r.error);
  if (r.warnings?.length) throw new Error('Pack has warnings:\n  ' + r.warnings.join('\n  '));
  const file = path.join(dir, `devhub-pack-${pack.id}.json`);
  const config = (await prettier.resolveConfig(file)) || {};
  fs.writeFileSync(file, await prettier.format(JSON.stringify(pack), { ...config, parser: 'json' }));
  const kb = n => (n / 1024).toFixed(1) + ' KB';
  console.log(`${path.relative(process.cwd(), file)}  ${kb(fs.statSync(file).size)}`);
  for (const s of ['dark', 'light']) console.log(`  ${s} customCss ${kb((pack.schemes?.[s]?.customCss || '').length)}`);
  return file;
}
