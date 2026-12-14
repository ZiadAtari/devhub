/* =============================================================================
   PACKAGE.JSON DOCTOR: paste a package.json. Finds bad or risky semver ranges,
   the same dependency listed twice, missing engines/type, ESM vs CommonJS
   mix-ups and broken "exports" maps. Everything runs locally.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import * as semver from '../../lib/semver.js';
import { duplicateKeys, errorPos } from '../../lib/jsonc.js';
import { summary, renderFindings } from '../../lib/findings.js';

const { $, esc, icon } = DevHub;
let last = '';

// Oldest Node.js major still getting security fixes (Node 22 until 30 Apr 2027; see nodejs.org/about/releases).
export const OLDEST_SUPPORTED_NODE = 22;
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const DEV_TOOLS =
  /^(@types\/.+|typescript|eslint|eslint-.+|@eslint\/.+|prettier|jest|vitest|mocha|chai|nodemon|ts-node|tsx|husky|lint-staged|@typescript-eslint\/.+|webpack-cli|rimraf|cross-env|npm-run-all2?|concurrently|@vitest\/.+|c8|nyc|playwright|@playwright\/test|cypress|supertest|sinon|vite)$/;

const SAMPLE = `{
  "name": "Acme-API",
  "version": "1.4",
  "main": "dist/index.js",
  "exports": {
    ".": {
      "default": "./dist/index.js",
      "require": "./dist/index.js",
      "types": "./dist/index.d.ts"
    },
    "utils": "./dist/utils.js"
  },
  "scripts": {
    "build": "rm -rf dist && tsc",
    "start": "NODE_ENV=production node dist/index.js"
  },
  "dependencies": {
    "express": "^4.21.2",
    "lodash": "*",
    "zod": "latest",
    "typescript": "~5.6.0",
    "left-pad": ">=1.0.0",
    "dotenv": "^16.4.5",
    "dotenv": "^17.2.0"
  },
  "devDependencies": {
    "express": "^5.1.0",
    "@types/node": "^24.0.0",
    "vitest": "^3.2.0 || ^4"
  }
}`;

/* ---- checks ---- */
function checkName(p, F) {
  const n = p.name;
  if (n == null) {
    if (!p.private)
      F.push({
        sev: 'warn',
        title: 'No `name`',
        detail:
          'Needed to publish, and many tools use it. Add `"private": true` if this is an app that is never published.',
      });
    return;
  }
  if (typeof n !== 'string' || !n) return F.push({ sev: 'err', title: '`name` must be a non-empty string' });
  const probs = [];
  if (n.length > 214) probs.push('longer than 214 characters');
  if (/[A-Z]/.test(n)) probs.push('has capital letters (npm only allows lowercase)');
  if (/^[._]/.test(n)) probs.push('starts with . or _');
  if (/\s/.test(n)) probs.push('has spaces');
  if (n !== n.trim()) probs.push('has leading or trailing spaces');
  if (n.startsWith('@') && !/^@[a-z0-9-~][a-z0-9-._~]*\/[a-z0-9-~][a-z0-9-._~]*$/.test(n.toLowerCase()))
    probs.push('is not a valid @scope/name');
  if (!n.startsWith('@') && (/[~'!()*\/]/.test(n) || (!/\s/.test(n) && encodeURIComponent(n) !== n)))
    probs.push('has characters that are not URL-safe');
  if (/^(node_modules|favicon\.ico)$/.test(n)) probs.push('is a reserved name');
  if (probs.length)
    F.push({
      sev: 'err',
      title: `\`name\` "${n}" ${probs.join(', ')}`,
      detail: 'npm rejects this name on publish. Use lowercase letters, digits, `-`, `.` and `_`.',
      where: 'name',
    });
}
function checkVersion(p, F) {
  if (p.version == null) {
    if (!p.private) F.push({ sev: 'warn', title: 'No `version`', detail: 'Required to publish.' });
    return;
  }
  if (!semver.valid(p.version))
    F.push({
      sev: 'err',
      title: `\`version\` "${p.version}" is not valid semver`,
      detail: 'Use MAJOR.MINOR.PATCH, for example `1.4.0`. npm refuses to install or publish an invalid version.',
      where: 'version',
    });
}
function checkDeps(p, F, rows) {
  const seen = Object.create(null); // a dependency may be called `constructor`
  for (const field of DEP_FIELDS) {
    const deps = p[field];
    if (deps == null) continue;
    if (typeof deps !== 'object' || Array.isArray(deps)) {
      F.push({ sev: 'err', title: `\`${field}\` must be an object of name: range`, where: field });
      continue;
    }
    for (const [name, spec] of Object.entries(deps)) {
      (seen[name] = seen[name] || []).push(field);
      const kind = semver.specKind(spec);
      rows.push({ name, spec: String(spec), field, kind });
      const where = `${field}.${name}`;
      if (typeof spec !== 'string') {
        F.push({ sev: 'err', title: `\`${name}\`: the range must be a string`, where });
        continue;
      }
      if (kind === 'invalid')
        F.push({
          sev: 'err',
          title: `\`${name}\`: "${spec}" is not a valid semver range`,
          detail: 'npm will refuse to install it. Examples: `^1.2.3`, `~1.2.3`, `1.2.x`, `>=1.2.3 <2`.',
          where,
        });
      else if (kind === 'tag')
        F.push({
          sev: field === 'peerDependencies' ? 'err' : 'warn',
          title: `\`${name}\`: "${spec}" is a dist-tag, not a range`,
          detail:
            'Every fresh install can pick a different major version. Pin a range like `^x.y.z` (the lockfile only protects existing installs).',
          where,
        });
      else if (kind === 'range' && (spec.trim() === '' || /^[*xX]$/.test(spec.trim())))
        F.push({
          sev: field === 'peerDependencies' ? 'info' : 'warn',
          title: `\`${name}\`: "${spec || '(empty)'}" accepts any version`,
          detail: 'A breaking major release will be installed without warning. Use `^` with the version you tested.',
          where,
        });
      else if (kind === 'range' && semver.unbounded(spec) && field !== 'peerDependencies')
        F.push({
          sev: 'warn',
          title: `\`${name}\`: "${spec}" has no upper bound`,
          detail: `It allows ${semver.describe(spec)}, including future major versions with breaking changes. Prefer \`^\`.`,
          where,
        });
      else if (kind === 'git' || kind === 'url')
        F.push({
          sev: 'info',
          title: `\`${name}\` comes from ${kind === 'git' ? 'a git repository' : 'a URL'}`,
          detail:
            kind === 'git' && !/#[0-9a-f]{7,40}$|#semver:/.test(spec)
              ? 'No commit or `#semver:` is pinned, so installs follow the branch. Pin a commit or tag for repeatable builds.'
              : 'It bypasses the registry, so `npm audit` and `npm outdated` cannot check it.',
          where,
        });
      else if (kind === 'file' && !p.private && field === 'dependencies')
        F.push({
          sev: 'warn',
          title: `\`${name}\` points at a local path`,
          detail: "Consumers of a published package can't resolve `file:` dependencies. Use a workspace or publish it.",
          where,
        });
      if (field === 'dependencies' && DEV_TOOLS.test(name) && (p.private || !p.bin))
        F.push({
          sev: 'info',
          title: `\`${name}\` is in dependencies`,
          detail:
            'It looks like a build or test tool. In `devDependencies` it is skipped by `npm ci --omit=dev` and by consumers of your package.',
          where,
        });
    }
  }
  for (const [name, fields] of Object.entries(seen)) {
    if (fields.length < 2) continue;
    const set = new Set(fields);
    if (set.has('dependencies') && set.has('devDependencies'))
      F.push({
        sev: 'warn',
        title: `\`${name}\` is in both dependencies and devDependencies`,
        detail: `npm keeps the \`dependencies\` entry (${p.dependencies[name]}) and ignores the dev one (${p.devDependencies[name]}). Remove one.`,
        where: name,
      });
    if (set.has('dependencies') && set.has('optionalDependencies'))
      F.push({
        sev: 'warn',
        title: `\`${name}\` is in both dependencies and optionalDependencies`,
        detail: 'The optional entry overrides the other one. Keep it in one place.',
        where: name,
      });
    if (set.has('dependencies') && set.has('peerDependencies'))
      F.push({
        sev: 'info',
        title: `\`${name}\` is both a dependency and a peer dependency`,
        detail: 'Consumers may end up with two copies. Libraries usually list it as a peer plus a devDependency.',
        where: name,
      });
  }
}
function checkEngines(p, F) {
  const e = p.engines && p.engines.node;
  if (!e) {
    F.push({
      sev: 'warn',
      title: 'No `engines.node`',
      detail: `Nothing tells people or CI which Node.js version this needs. Add for example \`"engines": { "node": ">=${OLDEST_SUPPORTED_NODE}" }\`. npm only warns on a mismatch unless \`engine-strict\` is set.`,
    });
    return;
  }
  if (!semver.validRange(e))
    return F.push({ sev: 'err', title: `\`engines.node\` "${e}" is not a valid range`, where: 'engines.node' });
  const min = semver.minVersion(e);
  if (min && min.major < OLDEST_SUPPORTED_NODE)
    F.push({
      sev: 'info',
      title: `\`engines.node\` "${e}" allows Node ${min.major}, which is end-of-life`,
      detail: `As of December 2026 the oldest supported release line is Node ${OLDEST_SUPPORTED_NODE}. Raising the floor lets you rely on newer APIs and tells users to upgrade.`,
      where: 'engines.node',
    });
  if (!semver.unbounded(e))
    F.push({
      sev: 'info',
      title: `\`engines.node\` "${e}" has an upper bound`,
      detail:
        'Users on a newer Node get an engine warning (or an install failure with `engine-strict`). Usually `>=X` is enough.',
      where: 'engines.node',
    });
}
// Walk an exports map: returns [{ path: ['.', 'import'], target }]
function walkExports(x, path, out, F) {
  if (typeof x === 'string' || x === null) {
    out.push({ path, target: x });
    return;
  }
  if (Array.isArray(x)) {
    x.forEach(v => walkExports(v, path, out, F));
    return;
  }
  if (typeof x !== 'object') {
    F.push({
      sev: 'err',
      title: `exports${path.map(k => `["${k}"]`).join('')} must be a string, object, array or null`,
    });
    return;
  }
  const keys = Object.keys(x),
    sub = keys.filter(k => k.startsWith('.')),
    cond = keys.filter(k => !k.startsWith('.'));
  const where = 'exports' + path.map(k => `["${k}"]`).join('');
  if (sub.length && cond.length)
    F.push({
      sev: 'err',
      title: 'Subpaths and conditions are mixed in one object',
      detail: `\`${where}\` has both \`${sub[0]}\` and \`${cond[0]}\`. Node throws ERR_INVALID_PACKAGE_CONFIG. Put conditions under \`"."\`.`,
      where,
    });
  if (sub.length && path.length)
    F.push({
      sev: 'err',
      title: `Subpath key \`${sub[0]}\` is nested inside a condition`,
      detail: 'Subpaths (keys starting with `.`) are only allowed at the top level of exports.',
      where,
    });
  if (cond.length) {
    const di = cond.indexOf('default');
    if (di >= 0 && di !== cond.length - 1)
      F.push({
        sev: 'warn',
        title: '`default` is not the last condition',
        detail: `Node picks the first matching key in order, and \`default\` always matches, so ${cond
          .slice(di + 1)
          .map(c => `\`${c}\``)
          .join(', ')} after it will never be used.`,
        where,
      });
    const ti = cond.indexOf('types');
    if (ti > 0)
      F.push({
        sev: 'warn',
        title: '`types` is not the first condition',
        detail:
          'TypeScript resolves conditions in order too. Put `types` first or it may pick up the JavaScript file and lose the typings.',
        where,
      });
    cond.forEach(c => walkExports(x[c], path.concat(c), out, F));
  }
  sub.forEach(k => walkExports(x[k], path.concat(k), out, F));
}
function checkModules(p, F) {
  const type = p.type,
    isModule = type === 'module';
  if (type != null && type !== 'module' && type !== 'commonjs')
    F.push({
      sev: 'err',
      title: `\`type\` "${type}" is not valid`,
      detail: 'Only `"module"` or `"commonjs"`.',
      where: 'type',
    });
  if (type == null)
    F.push({
      sev: 'info',
      title: 'No `type` field',
      detail:
        'Node treats `.js` files as CommonJS. Set `"type": "module"` for ES modules (or `"commonjs"` to be explicit). Since Node 22.7 a `.js` file with `import` syntax is detected as ESM, but being explicit avoids the double parse and the warning.',
    });
  const ext = f => (/\.(c|m)?[jt]sx?$/.exec(f || '') || [])[0] || '';
  const kindOf = f =>
    /\.c[jt]s$/.test(f) ? 'cjs' : /\.m[jt]s$/.test(f) ? 'esm' : /\.[jt]sx?$/.test(f) ? (isModule ? 'esm' : 'cjs') : '';
  if (typeof p.main === 'string' && /\.tsx?$/.test(p.main) && !/\.d\.ts$/.test(p.main))
    F.push({
      sev: 'warn',
      title: '`main` points at a TypeScript file',
      detail: 'Node and consumers need compiled JavaScript. Point `main` at the build output.',
      where: 'main',
    });
  if (typeof p.module === 'string' && !p.exports)
    F.push({
      sev: 'info',
      title: '`module` is only read by bundlers',
      detail:
        'Node ignores it. Add an `exports` map with an `import` condition if Node users should get the ESM build.',
      where: 'module',
    });
  if (p.exports === undefined) {
    if (!p.private && (p.main || p.module))
      F.push({
        sev: 'info',
        title: 'No `exports` map',
        detail:
          'Without it, consumers can import any file in the package. An exports map defines the public entry points and lets you ship both ESM and CommonJS.',
      });
    return;
  }
  const targets = [];
  walkExports(p.exports, [], targets, F);
  const top = p.exports && typeof p.exports === 'object' && !Array.isArray(p.exports) ? Object.keys(p.exports) : [];
  const hasSubpaths = top.some(k => k.startsWith('.'));
  if (p.main && hasSubpaths && !top.includes('.'))
    F.push({
      sev: 'warn',
      title: '`main` is set but exports has no `"."` entry',
      detail:
        '`exports` replaces `main`, so `import "pkg"` fails with ERR_PACKAGE_PATH_NOT_EXPORTED. Add a `"."` entry.',
      where: 'exports',
    });
  if (hasSubpaths && !top.includes('./package.json'))
    F.push({
      sev: 'info',
      title: '`./package.json` is not exported',
      detail:
        'Some tools (bundlers, React Native, version checks) read it with `require("pkg/package.json")`. Add `"./package.json": "./package.json"`.',
      where: 'exports',
    });
  for (const { path, target } of targets) {
    if (target === null) continue;
    const where = 'exports' + path.map(k => `["${k}"]`).join('');
    if (!target.startsWith('./')) {
      F.push({
        sev: 'err',
        title: `Export target "${target}" must start with \`./\``,
        detail: 'Node rejects targets that are not relative to the package root (ERR_INVALID_PACKAGE_TARGET).',
        where,
      });
      continue;
    }
    if (/(^|\/)\.\.?\/|node_modules/.test(target.slice(2)))
      F.push({
        sev: 'err',
        title: `Export target "${target}" leaves the package`,
        detail: '`..` and `node_modules` segments are not allowed in targets.',
        where,
      });
    const key = path.find(k => k.startsWith('.'));
    if (key && key.split('*').length !== target.split('*').length)
      F.push({ sev: 'err', title: `Pattern "${key}" and target "${target}" have different numbers of *`, where });
    const conds = path.filter(k => !k.startsWith('.')),
      k = kindOf(target);
    if (conds.includes('require') && k === 'esm')
      F.push({
        sev: 'err',
        title: `\`require\` condition points at ESM: "${target}"`,
        detail:
          isModule && /\.[jt]s$/.test(target)
            ? 'With `"type": "module"`, `.js` files are ES modules. Name the CommonJS build `.cjs`.'
            : 'A `.mjs` file is always an ES module. On Node before 22.12, `require()` of ESM throws ERR_REQUIRE_ESM; newer Node can require it only if it has no top-level await.',
        where,
      });
    if (conds.includes('import') && k === 'cjs')
      F.push({
        sev: 'warn',
        title: `\`import\` condition points at CommonJS: "${target}"`,
        detail:
          !isModule && /\.[jt]s$/.test(target)
            ? 'Without `"type": "module"`, `.js` files are CommonJS. Name the ESM build `.mjs`, or set `"type": "module"` and rename the CommonJS build to `.cjs`.'
            : 'Importing CommonJS works, but named exports may not be detected. If this is meant to be the ESM build, use `.mjs`.',
        where,
      });
    if (conds.includes('types') && !/\.d\.[cm]?ts$/.test(target))
      F.push({
        sev: 'warn',
        title: `\`types\` condition points at "${target}"`,
        detail: 'It should be a declaration file (`.d.ts`, `.d.mts` or `.d.cts`).',
        where,
      });
    if (ext(target) === '' && !target.includes('*') && !target.endsWith('/'))
      F.push({
        sev: 'info',
        title: `Export target "${target}" has no file extension`,
        detail: 'Node ESM does not add extensions, so this only works if the file really has no extension.',
        where,
      });
  }
  const conds = new Set(targets.flatMap(t => t.path.filter(k => !k.startsWith('.'))));
  if (conds.has('require') && !conds.has('import') && !conds.has('default') && !conds.has('node'))
    F.push({
      sev: 'info',
      title: 'Only a `require` condition',
      detail: '`import` from an ES module will fail to resolve. Add `import` or `default`.',
      where: 'exports',
    });
}
function checkMisc(p, F) {
  if (!p.private && p.version && !p.license)
    F.push({
      sev: 'info',
      title: 'No `license`',
      detail: 'Use an SPDX id like `MIT`, or `UNLICENSED` for private code.',
    });
  if (!p.private && p.version && !p.files && !p.bin && p.name)
    F.push({
      sev: 'info',
      title: 'No `files` list and not `private`',
      detail:
        'Everything not in `.npmignore`/`.gitignore` gets published. Add `"files": ["dist"]`, or `"private": true` for an app.',
    });
  if (p.packageManager && !/^(npm|pnpm|yarn|bun)@\d+\.\d+\.\d+/.test(p.packageManager))
    F.push({
      sev: 'warn',
      title: `\`packageManager\` "${p.packageManager}" is not name@x.y.z`,
      detail: 'Corepack needs an exact version, for example `pnpm@10.12.1`.',
      where: 'packageManager',
    });
  if (p.resolutions && !/^yarn/.test(p.packageManager || '') && !p.overrides)
    F.push({
      sev: 'info',
      title: '`resolutions` is only read by Yarn',
      detail: 'npm uses `overrides`, pnpm uses `pnpm.overrides` (or `overrides` in pnpm-workspace.yaml).',
      where: 'resolutions',
    });
  const s = p.scripts || {};
  if (s.postinstall || s.preinstall || s.install)
    F.push({
      sev: p.private ? 'info' : 'warn',
      title: 'Has an install script',
      detail: `\`${s.preinstall ? 'preinstall' : s.install ? 'install' : 'postinstall'}\` runs on every machine that installs ${p.private ? 'this project' : 'your package'}. ${p.private ? '' : 'Many users install with scripts disabled, and pnpm 10 blocks them by default. Prefer `prepare` (runs only in the repo).'}`,
      where: 'scripts',
    });
  if (p.bin && typeof p.bin === 'object')
    for (const [k, v] of Object.entries(p.bin))
      if (/\.ts$/.test(v))
        F.push({ sev: 'warn', title: `bin \`${k}\` points at a TypeScript file`, where: 'bin.' + k });
}
export function doctor(text) {
  const F = [],
    rows = [];
  let p;
  try {
    p = JSON.parse(text);
  } catch (e) {
    const pos = errorPos(text, e);
    return { error: e.message + (pos ? ` (line ${pos.line}, column ${pos.col})` : ''), F, rows };
  }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { error: 'package.json must be a JSON object', F, rows };
  for (const d of duplicateKeys(text)) {
    const inDeps = DEP_FIELDS.includes(d.path);
    F.push({
      sev: inDeps ? 'err' : 'warn',
      title: `\`${d.key}\` is listed twice${d.path ? ` in \`${d.path}\`` : ''} (line ${d.line})`,
      detail: inDeps
        ? `JSON keeps only the last one, so ${d.path}.${d.key} is "${p[d.path][d.key]}" and the earlier entry is silently ignored.`
        : 'JSON keeps only the last value.',
      where: d.path ? d.path + '.' + d.key : d.key,
    });
  }
  checkName(p, F);
  checkVersion(p, F);
  checkModules(p, F);
  checkEngines(p, F);
  checkDeps(p, F, rows);
  checkMisc(p, F);
  return { p, F, rows };
}

const KIND_TAG = {
  range: '',
  tag: '<span class="badge nd-tag warn">tag</span>',
  git: '<span class="badge nd-tag">git</span>',
  url: '<span class="badge nd-tag">url</span>',
  file: '<span class="badge nd-tag">local</span>',
  workspace: '<span class="badge nd-tag acc">workspace</span>',
  alias: '<span class="badge nd-tag">alias</span>',
  catalog: '<span class="badge nd-tag acc">catalog</span>',
  invalid: '<span class="badge nd-tag err">invalid</span>',
};
const FIELD_SHORT = {
  dependencies: 'prod',
  devDependencies: 'dev',
  peerDependencies: 'peer',
  optionalDependencies: 'optional',
};

DevHub.register({
  id: 'pkg',
  order: 80,
  name: 'package.json doctor',
  group: 'Node.js',
  icon: 'box',
  kit: 'node',
  desc: 'Bad semver ranges, duplicate deps, engines, type, ESM/CJS mix-ups and exports maps',
  keywords:
    'package.json npm lint validate check dependencies semver exports esm cjs commonjs module type engines node doctor',
  detect: {
    priority: 20,
    test({ json }) {
      if (!json || Array.isArray(json)) return null;
      if (
        json.lockfileVersion != null ||
        json.compilerOptions ||
        json.snapshot?.meta ||
        json.head?.callFrame ||
        (Array.isArray(json.nodes) && json.nodes[0]?.callFrame)
      )
        return null;
      if (
        (json.name || json.version) &&
        (json.dependencies ||
          json.devDependencies ||
          json.scripts ||
          json.main ||
          json.exports ||
          json.engines ||
          json.type)
      ) {
        return { what: 'a package.json', label: 'Check this package.json' };
      }
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    el.innerHTML = `<div class="nd-wrap nd">
      <div class="nd-left">
        <div class="field-row"><label>package.json</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="pk-open">${icon('upload', 13)} Open…</button><button class="btn sm ghost" id="pk-sample">Example</button><button class="btn sm ghost" id="pk-clear">Clear</button></div></div>
        <textarea class="input mono" id="pk-in" spellcheck="false" placeholder="Paste a package.json…"></textarea>
      </div>
      <div id="pk-out"></div></div>`;
    const inp = $('#pk-in', el),
      out = $('#pk-out', el);
    function render() {
      last = inp.value;
      if (!inp.value.trim()) {
        out.innerHTML = `<div class="nd-empty">${icon('box', 28)}<div><b>Paste a package.json to check it.</b><br><span>Ranges, duplicates, engines, module type and the exports map are checked locally.</span></div></div>`;
        return;
      }
      const r = doctor(inp.value);
      if (r.error) {
        out.innerHTML = `<div class="msg err">${esc(r.error)}</div>`;
        return;
      }
      const p = r.p,
        scripts = p.scripts && typeof p.scripts === 'object' ? Object.keys(p.scripts) : [];
      let h = `<div class="panel"><div class="nd-sum">${p.name ? `<b class="mono">${esc(p.name)}</b>` : ''}${p.version ? `<span class="chip">${esc(p.version)}</span>` : ''}<span class="chip">${esc(p.type || 'commonjs (default)')}</span>${p.engines && p.engines.node ? `<span class="chip">node ${esc(p.engines.node)}</span>` : ''}<span class="chip">${r.rows.length} deps</span><div class="spacer"></div>${summary(r.F)}</div>
        ${renderFindings(r.F, { empty: 'This package.json looks healthy' })}
        ${scripts.length ? `<div class="row" style="margin-top:10px"><button class="btn sm" id="pk-scripts">${icon('terminal', 13)} Explain the ${scripts.length} npm script${scripts.length === 1 ? '' : 's'}</button></div>` : ''}</div>`;
      if (r.rows.length)
        h += `<div class="panel"><div class="panel-head"><h3>Dependencies</h3><span class="faint" style="font-size:12px">click a range to test it</span></div><div class="nd-scroll"><table class="tbl"><thead><tr><th>Package</th><th>Range</th><th>Type</th><th>Allows</th></tr></thead><tbody>${r.rows.map(d => `<tr class="${d.kind === 'range' ? 'click' : ''}" data-range="${d.kind === 'range' ? esc(d.spec) : ''}"><td class="mono">${esc(d.name)}</td><td class="mono">${esc(d.spec || '(empty)')}${KIND_TAG[d.kind] || ''}</td><td class="muted">${FIELD_SHORT[d.field]}</td><td class="muted" style="font-size:12.5px">${esc(semver.describe(d.spec) || '')}</td></tr>`).join('')}</tbody></table></div></div>`;
      out.innerHTML = h;
      const sb = $('#pk-scripts', out);
      if (sb) sb.onclick = () => DevHub.send('npm-scripts', inp.value);
    }
    out.addEventListener('click', e => {
      const tr = e.target.closest('tr[data-range]');
      if (tr && tr.dataset.range) DevHub.send('semver', tr.dataset.range);
    });
    inp.addEventListener('input', DevHub.debounce(render, 150));
    $('#pk-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.json,application/json');
      if (f) {
        inp.value = f.text;
        render();
      }
    };
    $('#pk-sample', el).onclick = () => {
      inp.value = SAMPLE;
      render();
    };
    $('#pk-clear', el).onclick = () => {
      inp.value = '';
      render();
      inp.focus();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
