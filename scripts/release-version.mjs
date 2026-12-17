#!/usr/bin/env node
/* Version and changelog helper. See docs/versioning.md.

   node scripts/release-version.mjs --tag
       Prints the release tag (package.json 1.2.3 -> v1.2.3).

   node scripts/release-version.mjs --cut <patch|minor|major|X.Y.Z>
       Maintainers: prepares a release. Moves the "## Unreleased" notes under a new "## X.Y.Z"
       heading and sets the version in package.json and package-lock.json.

   node scripts/release-version.mjs --check [--base <git ref>]
       What CI runs on a pull request. With --base, a PR either:
         - keeps the version and adds notes under "## Unreleased" (a normal PR), or
         - raises the version, with a matching "## X.Y.Z" section and an empty Unreleased
           section (a release PR, maintainers only: set MAINTAINER=true).
       SKIP_CHANGELOG=true skips the Unreleased check (the "skip-changelog" label in CI).
       --release requires a release (PRs from dev into main must raise the version). */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const path = f => new URL('../' + f, import.meta.url);
const read = f => readFileSync(path(f), 'utf8');
const arg = name => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const parts = v => v.split(/[.-]/).slice(0, 3).map(Number);
const compare = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
const UNRELEASED = '## Unreleased';

/** The body of a "## <heading>" section, without the heading. null when there is no such section. */
export function section(changelog, heading) {
  const lines = changelog.split('\n');
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}

const pkg = JSON.parse(read('package.json'));
const fail = errors => {
  for (const e of errors) console.log(process.env.GITHUB_ACTIONS ? `::error::${e}` : `✗ ${e}`);
  process.exit(errors.length ? 1 : 0);
};

if (process.argv.includes('--tag')) {
  console.log('v' + pkg.version);
} else if (process.argv.includes('--cut')) {
  const want = arg('--cut') || '';
  const [M, m, p] = parts(pkg.version);
  const next =
    want === 'major'
      ? `${M + 1}.0.0`
      : want === 'minor'
        ? `${M}.${m + 1}.0`
        : want === 'patch'
          ? `${M}.${m}.${p + 1}`
          : want;
  if (!/^\d+\.\d+\.\d+$/.test(next) || compare(next, pkg.version) <= 0)
    fail([`Give patch, minor, major or a version higher than ${pkg.version} (got "${want}").`]);
  const log = read('CHANGELOG.md');
  const notes = section(log, UNRELEASED);
  if (!notes) fail([`"${UNRELEASED}" in CHANGELOG.md is missing or empty, so there's nothing to release.`]);
  const lines = log.split('\n');
  const start = lines.indexOf(UNRELEASED);
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  lines.splice(start, end - start, UNRELEASED, '', `## ${next}`, '', notes, '');
  writeFileSync(path('CHANGELOG.md'), lines.join('\n'));
  execFileSync('npm', ['version', next, '--no-git-tag-version', '--allow-same-version'], {
    cwd: ROOT,
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  console.log(`Prepared ${next}: package.json, package-lock.json and CHANGELOG.md.`);
  console.log(`Add a one-line summary under "## ${next}", then open a PR titled "Release v${next}".`);
} else if (process.argv.includes('--check')) {
  const errors = [];
  const lock = JSON.parse(read('package-lock.json'));
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version)
    errors.push(
      `package-lock.json says ${lock.version}, package.json says ${pkg.version}. Run: npm version ${pkg.version} --no-git-tag-version --allow-same-version`,
    );
  const log = read('CHANGELOG.md');
  if (section(log, UNRELEASED) === null)
    errors.push(`CHANGELOG.md has no "${UNRELEASED}" section. Keep one at the top, even when it's empty.`);
  const base = arg('--base');
  if (base) {
    let basePkg, baseLog;
    try {
      const show = f => execFileSync('git', ['show', `${base}:${f}`], { cwd: ROOT, encoding: 'utf8' });
      basePkg = JSON.parse(show('package.json'));
      baseLog = show('CHANGELOG.md');
    } catch {
      errors.push(`Couldn't read package.json and CHANGELOG.md on ${base}.`);
    }
    if (basePkg && pkg.version === basePkg.version && process.argv.includes('--release')) {
      errors.push(
        `This PR into main doesn't raise the version (still ${pkg.version}). main only takes releases: run npm run release:prepare -- <patch|minor|major> on dev first (docs/versioning.md).`,
      );
    } else if (basePkg && pkg.version === basePkg.version) {
      // A normal PR: no bump, and its notes go under Unreleased.
      const now = section(log, UNRELEASED) || '';
      const before = section(baseLog, UNRELEASED) || '';
      if (process.env.SKIP_CHANGELOG !== 'true' && now === before)
        errors.push(
          `Add a line under "${UNRELEASED}" in CHANGELOG.md saying what this changes for people using DevHub. Don't change the version: maintainers do that when they release (docs/versioning.md). For a change users can't notice (tests, CI, docs), a maintainer can add the "skip-changelog" label.`,
        );
    } else if (basePkg) {
      // A release PR.
      if (process.env.MAINTAINER !== 'true')
        errors.push(
          `This PR changes the version (${basePkg.version} → ${pkg.version}). Only maintainers release. Put the version back to ${basePkg.version} and add your notes under "${UNRELEASED}" in CHANGELOG.md.`,
        );
      if (compare(pkg.version, basePkg.version) <= 0)
        errors.push(`Version ${pkg.version} isn't higher than ${basePkg.version} on ${base}.`);
      if (!section(log, `## ${pkg.version}`))
        errors.push(
          `CHANGELOG.md has no "## ${pkg.version}" section with notes. Use: npm run release:prepare -- <patch|minor|major>`,
        );
      if (section(log, UNRELEASED))
        errors.push(
          `"${UNRELEASED}" still has notes. Move them under "## ${pkg.version}" (npm run release:prepare does this).`,
        );
    }
  }
  if (!errors.length)
    console.log(
      `✓ ${pkg.version}: package.json, package-lock.json and CHANGELOG.md agree${base ? ` with ${base}` : ''}.`,
    );
  fail(errors);
}
