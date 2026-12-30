/* =============================================================================
   NPM SCRIPTS: paste package.json (or just its "scripts") to see what each
   script runs, in what order (pre/post hooks, npm run chains, run-s/run-p),
   and the commands that break on Windows or in other package managers.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { summary, renderFindings, md } from '../../lib/findings.js';
import './npm-scripts.css';

const { $, esc, icon } = DevHub;
let last = '',
  lastSel = '';

const LIFECYCLE = {
  preinstall: 'Runs before the package is installed, on every machine that installs it.',
  install: 'Runs on install (default: node-gyp rebuild if binding.gyp exists).',
  postinstall: 'Runs after install, on every machine that installs it.',
  prepare:
    'Runs after `npm install` in this repo (not for consumers) and before `npm pack`/`publish`. Good for husky or building.',
  prepublishOnly: 'Runs before `npm publish` only.',
  prepack: 'Runs before a tarball is packed.',
  postpack: 'Runs after the tarball is packed.',
  test: '`npm test` / `npm t`.',
  start: '`npm start`. Without it npm runs `node server.js`.',
  stop: '`npm stop`.',
  restart: '`npm restart` (runs stop then start if there is no restart script).',
  version: 'Runs during `npm version` after bumping, before the commit.',
  preversion: 'Runs before `npm version` bumps.',
  postversion: 'Runs after `npm version` commits.',
  dependencies: 'Runs after node_modules changes (npm 8+).',
};
const SAMPLE = `{
  "scripts": {
    "clean": "rm -rf dist coverage",
    "prebuild": "npm run clean",
    "build": "tsc -p . && cp src/*.json dist/",
    "postbuild": "echo Build done; ls dist",
    "dev": "NODE_ENV=development nodemon src/index.ts & npm run watch:css",
    "watch:css": "tailwindcss -i src/app.css -o dist/app.css --watch",
    "start": "node dist/index.js",
    "lint": "eslint src/**/*.ts",
    "test": "vitest run",
    "pretest": "npm run lint",
    "ci": "run-s build test",
    "release": "npm test && npm version patch && git push --follow-tags",
    "postinstall": "patch-package",
    "deploy": "./scripts/deploy.sh $DEPLOY_ENV 2>/dev/null"
  }
}`;

export function readScripts(text) {
  const t = String(text).trim();
  let j;
  try {
    j = JSON.parse(t);
  } catch (e) {
    try {
      j = JSON.parse('{' + t.replace(/,\s*$/, '') + '}');
    } catch (e2) {
      throw new Error('Paste package.json, its "scripts" block, or a JSON object of scripts. ' + e.message);
    }
  }
  // "name" and "version" mean this is a whole package.json, not a bare list of scripts.
  const isPackage =
    j &&
    (['dependencies', 'devDependencies', 'private'].some(k => k in j) ||
      /^\d+\.\d+/.test(String(j.version)) ||
      (typeof j.name === 'string' && /^(@[\w.-]+\/)?[\w.-]+$/.test(j.name)));
  const s = j && typeof j.scripts === 'object' ? j.scripts : isPackage ? null : j;
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('No scripts found.');
  // No prototype: a script named `constructor` or `toString` must not find Object's built-ins.
  return {
    scripts: Object.assign(
      Object.create(null),
      Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v === 'string')),
    ),
    pm: j.packageManager || '',
  };
}

Object.setPrototypeOf(LIFECYCLE, null); // lookups by user-supplied names

// Split a command line on && || ; | & (outside quotes). Returns [{ cmd, sep }] where sep is what follows it.
export function splitCommand(c) {
  const out = [];
  let cur = '',
    q = '',
    i = 0;
  while (i < c.length) {
    const ch = c[i];
    if (q) {
      cur += ch;
      if (ch === '\\' && q === '"') {
        cur += c[i + 1] || '';
        i += 2;
        continue;
      }
      if (ch === q) q = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      i++;
      continue;
    }
    const two = c.slice(i, i + 2);
    if (two === '&&' || two === '||') {
      out.push({ cmd: cur.trim(), sep: two });
      cur = '';
      i += 2;
      continue;
    }
    if (ch === ';' || (ch === '|' && c[i + 1] !== '|') || (ch === '&' && c[i - 1] !== '>' && c[i + 1] !== '>')) {
      out.push({ cmd: cur.trim(), sep: ch });
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.trim()) out.push({ cmd: cur.trim(), sep: '' });
  return out.filter(p => p.cmd);
}
// Which other scripts does a command call?
export function calls(cmd, names) {
  const res = [];
  for (const { cmd: c } of splitCommand(cmd)) {
    let m;
    if (
      (m = /^(?:npm|pnpm|bun)\s+(?:run(?:-script)?\s+|run\s+)?(?:--silent\s+|-s\s+)?([\w:.@/-]+)/.exec(c)) &&
      names.includes(m[1])
    )
      res.push({ name: m[1], how: 'run' });
    else if ((m = /^(?:npm|pnpm)\s+(test|t|start|stop|restart)\b/.exec(c)))
      res.push({ name: m[1] === 't' ? 'test' : m[1], how: 'run' });
    else if ((m = /^yarn\s+(?:run\s+)?([\w:.@/-]+)/.exec(c)) && names.includes(m[1]))
      res.push({ name: m[1], how: 'run' });
    else if ((m = /^(run-s|run-p|npm-run-all2?)\s+(.+)$/.exec(c))) {
      const par = m[1] === 'run-p' || /(\s|^)(-p|--parallel)(\s|$)/.test(m[2]);
      m[2]
        .split(/\s+/)
        .filter(a => a && !a.startsWith('-'))
        .forEach(pat => {
          const re = new RegExp(
            '^' +
              pat
                .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
                .replace(/\*\*/g, '.+')
                .replace(/\*/g, '[^:]+') +
              '$',
          );
          names.filter(n => re.test(n)).forEach(n => res.push({ name: n, how: par ? 'parallel' : 'run' }));
        });
    } else if ((m = /^concurrently\s+(.+)$/.exec(c))) {
      for (const [, q] of m[1].matchAll(/["']([^"']+)["']/g)) {
        const mm = /^(?:npm|pnpm|yarn)\s+(?:run\s+)?([\w:.@/-]+)/.exec(q);
        if (mm && names.includes(mm[1])) res.push({ name: mm[1], how: 'parallel' });
      }
      for (const [, n] of m[1].matchAll(/(?:^|\s)npm:([\w:.@/*-]+)/g))
        names
          .filter(x => x === n || (n.includes('*') && new RegExp('^' + n.replace(/\*/g, '.*') + '$').test(x)))
          .forEach(x => res.push({ name: x, how: 'parallel' }));
    }
  }
  return res;
}

// Things that break on Windows (cmd.exe is npm's default shell there) or in other package managers.
const UNIX_TOOLS = {
  rm: 'rimraf (or `node -e "fs.rmSync(\'dist\',{recursive:true,force:true})"`)',
  cp: 'shx cp, cpy-cli or `node -e "fs.cpSync(…)"`',
  mv: 'shx mv',
  mkdir: '`mkdir` exists on Windows but not `-p`: use shx mkdir -p or make-dir-cli',
  cat: 'shx cat',
  ls: 'shx ls',
  touch: 'shx touch',
  grep: 'a Node script',
  sed: 'a Node script or replace-in-file',
  chmod: 'shx chmod (or drop it: Windows has no mode bits)',
  ln: 'a Node script (fs.symlinkSync)',
  export: 'cross-env',
  which: 'shx which',
  find: 'a glob in a Node script',
  xargs: 'a Node script',
  sleep: 'a Node one-liner',
  true: '`exit 0`',
};
Object.setPrototypeOf(UNIX_TOOLS, null);
export function lint(name, cmd, scripts, pm) {
  const F = [],
    where = name;
  const parts = splitCommand(cmd);
  for (const { cmd: c, sep } of parts) {
    const first = c.split(/\s+/)[0];
    if (UNIX_TOOLS[first] && !(first === 'mkdir' && !/-p\b/.test(c)))
      F.push({
        sev: 'warn',
        title: `\`${first}\` is not a Windows command`,
        detail: `npm runs scripts with cmd.exe on Windows. Use ${UNIX_TOOLS[first]}.`,
        where,
      });
    if (/^[A-Z_][A-Z0-9_]*=\S*\s+\S/.test(c))
      F.push({
        sev: 'warn',
        title: `\`${c.split(/\s/)[0]}\` inline env var fails on Windows`,
        detail:
          'cmd.exe does not understand `VAR=value command`. Use `cross-env VAR=value command`, or `node --env-file=.env` for files.',
        where,
      });
    if (sep === '&')
      F.push({
        sev: 'warn',
        title: 'A single `&` runs in the background on macOS/Linux only',
        detail:
          'On Windows `&` runs the commands one after another, so a long-running first command blocks the second. Use `concurrently` or `run-p`. Background jobs also are not stopped by Ctrl+C reliably.',
        where,
      });
    if (sep === ';')
      F.push({
        sev: 'warn',
        title: '`;` does not separate commands in cmd.exe',
        detail: 'Use `&&` (stops on failure, works everywhere npm runs).',
        where,
      });
    if (/^\.\/\S+\.sh\b|^(bash|sh)\s/.test(c))
      F.push({
        sev: 'info',
        title: 'Runs a shell script',
        detail: 'Windows needs Git Bash or WSL for this. Fine if the project is Linux/macOS only.',
        where,
      });
    if (/\$[A-Za-z_{]/.test(c) && !/^cross-env-shell\b/.test(c))
      F.push({
        sev: 'info',
        title: '`$VAR` is POSIX syntax',
        detail: 'cmd.exe uses `%VAR%`. `cross-env-shell "echo $VAR"` works on both.',
        where,
      });
    if (/(^|\s)'[^']*'/.test(c))
      F.push({
        sev: 'info',
        title: 'Single quotes are passed literally on Windows',
        detail: 'cmd.exe only understands double quotes. Use escaped double quotes in package.json: `\\"…\\"`.',
        where,
      });
    if (/(^|[\s>])\/dev\/null\b/.test(c))
      F.push({
        sev: 'warn',
        title: '`/dev/null` does not exist on Windows',
        detail: 'Drop the redirect or use a tool option like `--silent`.',
        where,
      });
    if (/(^|\s)[^\s'"]*\*\*?[^\s'"]*/.test(c) && !/^(rm|rimraf|shx|echo)\b/.test(c) && /\//.test(c))
      F.push({
        sev: 'info',
        title: 'Unquoted glob',
        detail:
          'sh expands `*` itself (and without `globstar`, `**` acts like `*`), cmd.exe does not expand at all. Quote the glob (`"src/**/*.ts"`) so the tool expands it the same way everywhere.',
        where,
      });
    if (/^sudo\b/.test(c))
      F.push({
        sev: 'err',
        title: '`sudo` in an npm script',
        detail: 'Scripts should never need root. Fix file ownership or use a Node version manager.',
        where,
      });
    if (/(^|\/)node_modules\/\.bin\//.test(c))
      F.push({
        sev: 'info',
        title: 'No need for `node_modules/.bin/`',
        detail: 'npm adds it to PATH for scripts, so the bare command name works (and works on Windows).',
        where,
      });
    if (/^npm (i|install|ci)\b/.test(c) && !/^(pre|post)?install$/.test(name))
      F.push({
        sev: 'info',
        title: 'Installs packages inside a script',
        detail: 'Usually a sign that a dependency is missing from package.json.',
        where,
      });
  }
  if (/^(preinstall|install|postinstall)$/.test(name))
    F.push({
      sev: 'warn',
      title: `\`${name}\` runs on every install`,
      detail:
        'Including for everyone who installs your package. pnpm 10 and Bun skip dependency install scripts unless allowed, and `--ignore-scripts` is common in CI. Use `prepare` for repo setup.',
      where,
    });
  if (/^pre|^post/.test(name)) {
    const base = name.replace(/^(pre|post)/, '');
    // preview (Vite), postcss, prettier… are ordinary script names that merely start with pre/post
    if (
      !scripts[base] &&
      !LIFECYCLE[name] &&
      !LIFECYCLE[base] &&
      !/^(preview|prettier|prettify|preflight|prerender|preprocess|present|postcss|postgres|postgresql|posthog|postman)$/.test(
        name,
      )
    )
      F.push({
        sev: 'info',
        title: `\`${name}\` has no \`${base}\` script to hook into`,
        detail: 'Pre/post scripts only run around a script with the base name.',
        where,
      });
    else if (scripts[base] && !LIFECYCLE[base] && /^(pnpm|yarn@[2-9])/.test(pm))
      F.push({
        sev: 'warn',
        title: `\`${name}\` will not run with ${pm.split('@')[0]}`,
        detail:
          'pnpm (since v7) and Yarn 2+ do not run pre/post hooks for custom scripts. Call it explicitly: `npm run ' +
          base +
          '` → `pnpm ' +
          name +
          ' && …`.',
        where,
      });
  }
  return F;
}

// Full run order for `npm run <name>`, following pre/post hooks and nested npm run calls.
function order(name, scripts, depth = 0, seen = new Set(), how = 'run') {
  if (depth > 12 || seen.has(name)) return [{ name, depth, how, loop: true }];
  const s2 = new Set(seen).add(name),
    out = [],
    names = Object.keys(scripts);
  const one = (n, d, h) => {
    out.push({ name: n, depth: d, how: h, cmd: scripts[n] });
    for (const c of calls(scripts[n] || '', names))
      if (c.name !== n) out.push(...order(c.name, scripts, d + 1, s2, c.how));
  };
  if (scripts['pre' + name]) one('pre' + name, depth, 'pre');
  if (scripts[name] != null) one(name, depth, how);
  else out.push({ name, depth, how, missing: true, cmd: name === 'start' ? 'node server.js' : '' });
  if (scripts['post' + name]) one('post' + name, depth, 'post');
  return out;
}

DevHub.register({
  id: 'npm-scripts',
  order: 84,
  name: 'npm scripts',
  group: 'Node.js',
  icon: 'terminal',
  kit: 'node',
  desc: 'What each script runs, pre/post hooks, and cross-platform pitfalls',
  keywords:
    'npm scripts package.json run pre post hooks lifecycle windows cross-env rimraf run-s run-p concurrently pnpm yarn',
  detect: {
    priority: 21,
    test({ raw, json }) {
      if (json && !Array.isArray(json)) {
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
          json.scripts &&
          (json.dependencies ||
            json.devDependencies ||
            json.scripts ||
            json.main ||
            json.exports ||
            json.engines ||
            json.type)
        ) {
          return { what: 'a package.json', label: 'Explain its npm scripts' };
        }
        if (json.scripts && typeof json.scripts === 'object' && Object.keys(json).length <= 2) {
          return { what: 'npm scripts', label: 'Explain these npm scripts' };
        }
      }
      if (!json && /^\s*"scripts"\s*:\s*\{/.test(raw))
        return { what: 'npm scripts', label: 'Explain these npm scripts' };
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    el.innerHTML = `<div class="nd-wrap nd">
      <div class="nd-left">
        <div class="field-row"><label>package.json or scripts</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="ns-open">${icon('upload', 13)} Open…</button><button class="btn sm ghost" id="ns-sample">Example</button><button class="btn sm ghost" id="ns-clear">Clear</button></div></div>
        <textarea class="input mono" id="ns-in" spellcheck="false" placeholder='{ "scripts": { "build": "tsc" } }'></textarea>
      </div><div id="ns-out"></div></div>`;
    const inp = $('#ns-in', el),
      out = $('#ns-out', el);
    function render() {
      last = inp.value;
      if (!inp.value.trim()) {
        out.innerHTML = `<div class="nd-empty">${icon('terminal', 28)}<div><b>Paste package.json or its scripts.</b><br><span>See what <code>npm run x</code> really runs and what breaks on Windows.</span></div></div>`;
        return;
      }
      let r;
      try {
        r = readScripts(inp.value);
      } catch (e) {
        out.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        return;
      }
      const { scripts, pm } = r,
        names = Object.keys(scripts);
      if (!names.length) {
        out.innerHTML = '<div class="msg warn">No scripts.</div>';
        return;
      }
      if (!scripts[lastSel] && !LIFECYCLE[lastSel]) lastSel = names.find(n => !/^(pre|post)/.test(n)) || names[0];
      const all = names.flatMap(n => lint(n, scripts[n], scripts, pm));
      const hookOf = n => {
        const b = n.replace(/^(pre|post)/, '');
        return /^(pre|post)/.test(n) && (scripts[b] || LIFECYCLE[b]) && !LIFECYCLE[n] ? b : null;
      };
      const seq = order(lastSel, scripts);
      out.innerHTML = `<div class="panel"><div class="nd-sum"><span class="chip">${names.length} scripts</span>${pm ? `<span class="chip">${esc(pm)}</span>` : ''}<div class="spacer"></div>${summary(all, 'Nothing platform-specific found')}</div>
          <div class="ns-grid">${names
            .map(n => {
              const f = all.filter(x => x.where === n),
                h = hookOf(n);
              return `<button class="ns-item${n === lastSel ? ' on' : ''}" data-s="${esc(n)}"><span class="mono">${esc(n)}</span>${h ? `<span class="badge nd-tag">hook: ${esc(h)}</span>` : ''}${LIFECYCLE[n] ? '<span class="badge nd-tag acc">lifecycle</span>' : ''}${f.some(x => x.sev !== 'info') ? `<span class="badge nd-tag warn">${f.filter(x => x.sev !== 'info').length}</span>` : ''}</button>`;
            })
            .join('')}</div></div>
        <div class="panel"><div class="panel-head"><h3><code>npm run ${esc(lastSel)}</code> runs</h3><div class="spacer"></div><button class="btn sm ghost" data-copy-text="npm run ${esc(lastSel)}">${icon('copy', 13)} Copy</button></div>
          ${LIFECYCLE[lastSel] ? `<div class="hint">${md(LIFECYCLE[lastSel])}</div>` : ''}
          <div class="ns-seq">${seq
            .map(
              (s, i) =>
                `<div class="ns-step" style="margin-left:${s.depth * 22}px"><span class="ns-n">${i + 1}</span><div><div><b class="mono">${esc(s.name)}</b>${s.how === 'pre' ? '<span class="badge nd-tag">pre hook</span>' : s.how === 'post' ? '<span class="badge nd-tag">post hook</span>' : s.how === 'parallel' ? '<span class="badge nd-tag acc">in parallel</span>' : ''}${s.loop ? '<span class="badge nd-tag err">loop</span>' : ''}${s.missing ? `<span class="badge nd-tag ${s.cmd ? '' : 'err'}">${s.cmd ? 'default' : 'no such script'}</span>` : ''}</div>${
                  s.cmd
                    ? `<div class="ns-cmd">${splitCommand(s.cmd)
                        .map(
                          p =>
                            `<code>${esc(p.cmd)}</code>${p.sep ? `<span class="ns-sep" title="${esc({ '&&': 'then, if it succeeded', '||': 'or, if it failed', ';': 'then (always)', '|': 'piped into', '&': 'in the background, alongside' }[p.sep] || '')}">${esc(p.sep)}</span>` : ''}`,
                        )
                        .join('')}</div>`
                    : ''
                }</div></div>`,
            )
            .join('')}</div>
          ${/^(pnpm|yarn@[2-9])/.test(pm) && seq.some(s => s.how === 'pre' || s.how === 'post') && !LIFECYCLE[lastSel] ? `<div class="msg warn">With ${esc(pm.split('@')[0])} the pre/post hooks above are skipped.</div>` : ''}</div>
        <div class="panel"><div class="panel-head"><h3>Pitfalls</h3></div>${renderFindings(all, { empty: 'No cross-platform problems found' })}</div>`;
    }
    out.addEventListener('click', e => {
      const b = e.target.closest('[data-s]');
      if (b) {
        lastSel = b.dataset.s;
        render();
      }
    });
    inp.addEventListener('input', DevHub.debounce(render, 150));
    $('#ns-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.json');
      if (f) {
        inp.value = f.text;
        render();
      }
    };
    $('#ns-sample', el).onclick = () => {
      inp.value = SAMPLE;
      lastSel = 'build';
      render();
    };
    $('#ns-clear', el).onclick = () => {
      inp.value = '';
      render();
      inp.focus();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
