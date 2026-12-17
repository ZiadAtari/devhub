#!/usr/bin/env node
/* Release version helper for CI and contributors.

   node scripts/release-version.mjs --tag            prints the release tag (package.json 1.2.3 -> v1.2.3)
   node scripts/release-version.mjs --check [--base <git ref>]
       checks that package.json and package-lock.json agree, that CHANGELOG.md has a "## <tag>"
       section, and, with --base, that the version is higher than the one on that ref. */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const arg = name => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const parts = v => v.split(/[.-]/).slice(0, 3).map(Number);
export const compare = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

const pkg = JSON.parse(read('package.json'));
const formatVersion = v => 'v' + v;
const tag = formatVersion(pkg.version);

if (process.argv.includes('--tag')) {
  console.log(tag);
  process.exit(0);
}

if (process.argv.includes('--check')) {
  const errors = [];
  const lock = JSON.parse(read('package-lock.json'));
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version)
    errors.push(
      `package-lock.json says ${lock.version}, package.json says ${pkg.version}. Run: npm version ${pkg.version} --no-git-tag-version --allow-same-version`,
    );
  if (!read('CHANGELOG.md').split('\n').includes(`## ${pkg.version}`))
    errors.push(
      `CHANGELOG.md has no "## ${pkg.version}" section. Add one at the top that says what changed for users.`,
    );
  const base = arg('--base');
  if (base) {
    let baseVersion;
    try {
      baseVersion = JSON.parse(
        execFileSync('git', ['show', `${base}:package.json`], { cwd: ROOT, encoding: 'utf8' }),
      ).version;
    } catch {
      errors.push(`Couldn't read package.json on ${base}.`);
    }
    if (baseVersion && compare(pkg.version, baseVersion) <= 0)
      errors.push(
        `Version ${pkg.version} (${tag}) isn't higher than ${baseVersion} (${formatVersion(baseVersion)}) on ${base}. Every PR bumps the version (see Versioning in docs/development-and-testing.md).`,
      );
  }
  for (const e of errors) console.log(process.env.GITHUB_ACTIONS ? `::error::${e}` : `✗ ${e}`);
  if (errors.length) process.exit(1);
  console.log(
    `✓ ${tag}: package.json, package-lock.json and CHANGELOG.md agree${base ? `, and it's higher than ${base}` : ''}.`,
  );
}
