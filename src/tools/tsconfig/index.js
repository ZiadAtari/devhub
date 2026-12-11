/* =============================================================================
   TSCONFIG EXPLAINER: paste a tsconfig.json (comments allowed). Every option is
   explained, typos and removed options are caught, and module / moduleResolution
   / target combinations that break are flagged, with working presets.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { parseJsonc, stripJsonc, errorPos, duplicateKeys } from '../../lib/jsonc.js';
import { summary, renderFindings, md } from '../../lib/findings.js';
import { OPTS, TOP, PRESETS } from './options.js';
import './tsconfig.css';

const { $, esc, icon } = DevHub;
let last = '';
// Option names come from the user's file, so the tables must not inherit `constructor`, `hasOwnProperty`...
Object.setPrototypeOf(OPTS, null);
Object.setPrototypeOf(TOP, null);
const LOWER = Object.assign(Object.create(null), Object.fromEntries(Object.keys(OPTS).map(k => [k.toLowerCase(), k])));
const SAMPLE = `{
  // API server
  "extends": "@tsconfig/node22/tsconfig.json",
  "compilerOptions": {
    "target": "es5",
    "module": "nodenext",
    "moduleResolution": "node",
    "lib": ["dom"],
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] },
    "outDir": "dist",
    "strictNullCheck": true,
    "esModuleInterop": false,
    "allowImportingTsExtensions": true,
    "importsNotUsedAsValues": "remove",
    "skipLibCheck": true,
  },
  "include": ["src"],
}`;

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const low = v => (typeof v === 'string' ? v.toLowerCase() : v);

export function check(c) {
  const F = [],
    o = (c && c.compilerOptions) || {};
  if (c && typeof c !== 'object') return [{ sev: 'err', title: 'tsconfig must be a JSON object' }];
  for (const k of Object.keys(c || {}))
    if (!TOP[k]) {
      if (OPTS[k])
        F.push({
          sev: 'err',
          title: `\`${k}\` is outside \`compilerOptions\``,
          detail: 'TypeScript ignores compiler options at the top level. Move it into `compilerOptions`.',
          where: k,
        });
      else F.push({ sev: 'warn', title: `Unknown top-level key \`${k}\``, where: k });
    }
  for (const [k, v] of Object.entries(o)) {
    const def = OPTS[k];
    if (!def) {
      if (LOWER[k.toLowerCase()]) {
        F.push({
          sev: 'err',
          title: `\`${k}\` should be \`${LOWER[k.toLowerCase()]}\``,
          detail: 'Option names are case-sensitive; this one is ignored.',
          where: k,
        });
        continue;
      }
      const best = Object.keys(OPTS)
        .map(n => [n, lev(k.toLowerCase(), n.toLowerCase())])
        .sort((a, b) => a[1] - b[1])[0];
      F.push({
        sev: 'err',
        title: `Unknown option \`${k}\``,
        detail:
          best && best[1] <= 3
            ? `Did you mean \`${best[0]}\`? tsc reports error TS5023 and the option does nothing.`
            : 'tsc reports error TS5023 (unknown compiler option).',
        where: k,
      });
      continue;
    }
    if ((def[3] === null || def[0] === 'Removed') && k !== 'baseUrl')
      F.push({ sev: 'err', title: `\`${k}\` is removed or deprecated`, detail: def[1], where: k });
    if (Array.isArray(def[3]) && typeof v === 'string' && !def[3].includes(v.toLowerCase()))
      F.push({
        sev: 'err',
        title: `\`${k}\`: "${v}" is not a valid value`,
        detail: `Allowed: ${def[3].map(x => '`' + x + '`').join(', ')}.`,
        where: k,
      });
  }
  const mod = low(o.module),
    res = low(o.moduleResolution),
    tgt = low(o.target),
    node = /^node(16|18|20|next)$/;
  // deprecations in TS 6.0
  if (tgt === 'es5' || tgt === 'es3')
    F.push({
      sev: 'err',
      title: `\`target\` "${o.target}" is ${tgt === 'es3' ? 'removed' : 'deprecated in TS 6.0'}`,
      detail: 'The lowest target is now ES2015. Every supported browser and Node version runs ES2020+.',
      where: 'target',
    });
  if (res === 'node' || res === 'node10')
    F.push({
      sev: 'warn',
      title: `\`moduleResolution\` "${o.moduleResolution}" is deprecated in TS 6.0`,
      detail:
        'It ignores package.json `exports`, so it can pick the wrong files or miss subpath exports. Use `nodenext` for Node, or `bundler` with a bundler.',
      where: 'moduleResolution',
    });
  if (res === 'classic')
    F.push({ sev: 'err', title: '`moduleResolution` "classic" was removed in TS 6.0', where: 'moduleResolution' });
  if (/^(amd|umd|system|none)$/.test(mod))
    F.push({ sev: 'err', title: `\`module\` "${o.module}" is no longer supported (TS 6.0)`, where: 'module' });
  if (o.baseUrl != null)
    F.push({
      sev: 'warn',
      title: '`baseUrl` is deprecated in TS 6.0',
      detail: o.paths
        ? '`paths` works without it: write the paths relative to the tsconfig (`"@/*": ["./src/*"]`) and remove baseUrl.'
        : 'Non-relative imports no longer resolve from it. Use `paths`, or package.json `imports` (`#src/*`) which Node also understands.',
      where: 'baseUrl',
    });
  if (o.esModuleInterop === false || o.allowSyntheticDefaultImports === false)
    F.push({
      sev: 'err',
      title: `\`${o.esModuleInterop === false ? 'esModuleInterop' : 'allowSyntheticDefaultImports'}: false\` is no longer allowed (TS 6.0)`,
      detail: 'Remove it. Change `import * as x from "cjs"` used as a function into `import x from "cjs"`.',
      where: 'esModuleInterop',
    });
  if (o.alwaysStrict === false)
    F.push({
      sev: 'warn',
      title: '`alwaysStrict: false` is deprecated',
      detail: 'All code is treated as strict mode in TS 6.0.',
      where: 'alwaysStrict',
    });
  // combinations
  if (node.test(mod) && res && !node.test(res))
    F.push({
      sev: 'err',
      title: `\`module\` "${o.module}" needs \`moduleResolution\` "${o.module}"`,
      detail:
        'TS5110. With node16/nodenext modules, resolution must match. Remove `moduleResolution` (it follows `module`) or set it to the same value.',
      where: 'moduleResolution',
    });
  if (node.test(res) && mod && !node.test(mod))
    F.push({
      sev: 'err',
      title: `\`moduleResolution\` "${o.moduleResolution}" needs \`module\` node16/nodenext`,
      detail: `TS5109 since TS 5.2. Set \`module\` to "${o.moduleResolution}" (it emits ESM or CJS per file based on package.json \`type\`), or use \`bundler\` resolution with a bundler.`,
      where: 'module',
    });
  if (res === 'bundler' && mod === 'commonjs')
    F.push({
      sev: 'err',
      title: '`moduleResolution` "bundler" needs an ES `module`',
      detail:
        'TS5095: use `module` "preserve" or "esnext" with bundler resolution. For Node without a bundler use `nodenext`.',
      where: 'module',
    });
  if (mod === 'preserve' && res && res !== 'bundler')
    F.push({
      sev: 'info',
      title: '`module` "preserve" is meant for `moduleResolution` "bundler"',
      where: 'moduleResolution',
    });
  if (o.allowImportingTsExtensions && !o.noEmit && !o.emitDeclarationOnly && !o.rewriteRelativeImportExtensions)
    F.push({
      sev: 'err',
      title: '`allowImportingTsExtensions` needs `noEmit`, `emitDeclarationOnly` or `rewriteRelativeImportExtensions`',
      detail: 'TS5096: otherwise the emitted JS would import `.ts` files that do not exist at runtime.',
      where: 'allowImportingTsExtensions',
    });
  if (o.verbatimModuleSyntax && mod === 'commonjs')
    F.push({
      sev: 'warn',
      title: '`verbatimModuleSyntax` with `module` "commonjs"',
      detail:
        'ESM `import`/`export` syntax becomes an error (TS1286/TS1287); you would have to write `import x = require()`. Use `nodenext` with `"type": "commonjs"` instead, or drop verbatimModuleSyntax.',
      where: 'verbatimModuleSyntax',
    });
  if (o.emitDecoratorMetadata && !o.experimentalDecorators)
    F.push({
      sev: 'err',
      title: '`emitDecoratorMetadata` needs `experimentalDecorators`',
      where: 'emitDecoratorMetadata',
    });
  if (o.composite && o.declaration === false)
    F.push({ sev: 'err', title: '`composite` needs `declaration`', detail: 'TS6304.', where: 'declaration' });
  if (o.noEmit && o.emitDeclarationOnly)
    F.push({ sev: 'err', title: '`noEmit` and `emitDeclarationOnly` cannot both be set', where: 'noEmit' });
  if (o.noEmit && (o.outDir || o.declaration || o.sourceMap))
    F.push({
      sev: 'info',
      title: '`noEmit` is set, so output options do nothing',
      detail: `${['outDir', 'declaration', 'sourceMap']
        .filter(k => o[k])
        .map(k => '`' + k + '`')
        .join(', ')} are ignored.`,
      where: 'noEmit',
    });
  if (o.checkJs && !o.allowJs)
    F.push({
      sev: 'info',
      title: '`checkJs` without `allowJs`',
      detail: 'Only .js files already pulled in by imports are checked. Add `allowJs` to include all .js files.',
      where: 'checkJs',
    });
  if (Array.isArray(o.lib)) {
    const L = o.lib.map(low);
    if (!L.some(l => /^es(\d+|next|6)(\.full)?$/.test(l)))
      F.push({
        sev: 'err',
        title: '`lib` has no ES library',
        detail: `Setting \`lib\` replaces the defaults, so basics like \`Array.prototype.includes\` or \`Promise\` may be missing. Add one like \`"es2023"\`${L.includes('dom') ? ' next to "dom"' : ''}.`,
        where: 'lib',
      });
    if (o.types && Array.isArray(o.types) && o.types.includes('node') && L.includes('dom'))
      F.push({
        sev: 'info',
        title: 'Both Node types and the DOM lib',
        detail:
          'Fine for code that runs in both places, but `setTimeout` and `fetch` types then mix. Server-only code usually drops `dom`.',
        where: 'lib',
      });
    if (o.jsx && !L.some(l => l.startsWith('dom')))
      F.push({
        sev: 'warn',
        title: '`jsx` is set but `lib` has no "dom"',
        detail: 'Browser types like `document` and `HTMLElement` will be missing.',
        where: 'lib',
      });
  }
  if (o.strict === false)
    F.push({
      sev: 'warn',
      title: '`strict` is off',
      detail:
        'Turning it on catches the most bugs, null/undefined above all. To migrate gradually, enable `strictNullChecks` first.',
      where: 'strict',
    });
  if (o.types === undefined && (node.test(mod) || mod === 'commonjs'))
    F.push({
      sev: 'info',
      title: 'No `types` list',
      detail:
        'TS 6.0 no longer loads every @types package automatically. For Node code add `"types": ["node"]` (and test globals like `"vitest/globals"`), or you get "Cannot find name \'process\'".',
      where: 'types',
    });
  if (o.outDir && !o.rootDir && !o.noEmit)
    F.push({
      sev: 'info',
      title: '`outDir` without `rootDir`',
      detail:
        'TS 6.0 uses the tsconfig folder as rootDir, so `src/index.ts` compiles to `dist/src/index.js`. Set `"rootDir": "./src"`.',
      where: 'rootDir',
    });
  if (o.paths && !o.noEmit)
    F.push({
      sev: 'info',
      title: '`paths` aliases are not rewritten in the output',
      detail:
        'tsc leaves `@/x` as is, so Node fails with "Cannot find module". Use package.json `imports` (`#src/*`), a bundler, or tsc-alias.',
      where: 'paths',
    });
  if (o.isolatedModules === undefined && !o.verbatimModuleSyntax && (o.noEmit || res === 'bundler'))
    F.push({
      sev: 'info',
      title: 'Consider `isolatedModules` or `verbatimModuleSyntax`',
      detail: 'Another tool compiles the files one by one; these options catch code it cannot handle.',
      where: 'isolatedModules',
    });
  if (c && c.exclude && !c.include && !c.files)
    F.push({
      sev: 'info',
      title: '`exclude` without `include`',
      detail:
        'Everything under the tsconfig folder is included except what you exclude. Listing `include` (e.g. `["src"]`) is clearer and faster.',
      where: 'exclude',
    });
  return F;
}

DevHub.register({
  id: 'tsconfig',
  order: 87,
  name: 'tsconfig explainer',
  group: 'Node.js',
  icon: 'sliders',
  kit: 'node',
  desc: 'What each option does, typos, TS 6.0 deprecations and module/target combos that break',
  keywords:
    'tsconfig typescript compilerOptions module moduleResolution nodenext bundler target lib paths strict explain check',
  detect: {
    priority: 20,
    test({ raw, json }) {
      if (
        (json && !Array.isArray(json) && json.compilerOptions && typeof json.compilerOptions === 'object') ||
        (!json && /^\s*\{/.test(raw) && /"compilerOptions"\s*:/.test(raw))
      ) {
        return { what: 'a tsconfig.json', label: 'Explain this tsconfig' };
      }
    },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    el.innerHTML = `<div class="nd-wrap nd">
      <div class="nd-left">
        <div class="field-row"><label>tsconfig.json</label><div class="row" style="gap:6px"><button class="btn sm ghost" id="ts-open">${icon('upload', 13)} Open…</button><button class="btn sm ghost" id="ts-sample">Example</button><button class="btn sm ghost" id="ts-clear">Clear</button></div></div>
        <textarea class="input mono" id="ts-in" spellcheck="false" placeholder="Paste tsconfig.json (comments and trailing commas are fine)"></textarea>
      </div><div id="ts-out"></div></div>`;
    const inp = $('#ts-in', el),
      out = $('#ts-out', el);
    const val = v => esc(JSON.stringify(v));
    function presets() {
      return `<div class="panel"><div class="panel-head"><h3>Combinations that work</h3><span class="faint" style="font-size:12px">click to copy</span></div>${PRESETS.map(
        (p, i) =>
          `<div class="ts-preset" data-p="${i}"><b>${esc(p.name)}</b><div class="faint" style="font-size:12.5px">${md(p.note)}</div><code class="ts-pre-opts">${esc(
            Object.entries(p.opts)
              .slice(0, 4)
              .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
              .join(', '),
          )}…</code></div>`,
      ).join('')}</div>`;
    }
    function render() {
      last = inp.value;
      if (!inp.value.trim()) {
        out.innerHTML =
          `<div class="nd-empty">${icon('sliders', 28)}<div><b>Paste a tsconfig.json.</b><br><span>Each option explained, plus the module/target combinations that break.</span></div></div>` +
          presets();
        return;
      }
      let c;
      const clean = stripJsonc(inp.value);
      try {
        c = parseJsonc(inp.value);
      } catch (e) {
        const p = errorPos(clean, e);
        out.innerHTML = `<div class="msg err">${esc(e.message)}${p ? ` (line ${p.line})` : ''}</div>`;
        return;
      }
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        out.innerHTML = `<div class="msg err">A tsconfig must be a JSON object, like <code>{ "compilerOptions": { } }</code>.</div>`;
        return;
      }
      const F = check(c).concat(
        duplicateKeys(clean).map(d => ({
          sev: 'warn',
          title: `\`${d.key}\` is set twice (line ${d.line})`,
          detail: 'Only the last value counts.',
          where: d.key,
        })),
      );
      const o = c.compilerOptions || {};
      const groups = Object.create(null);
      for (const [k, v] of Object.entries(o)) {
        const d = OPTS[k] || OPTS[LOWER[k.toLowerCase()]];
        const g = d ? d[0] : 'Unknown';
        (groups[g] = groups[g] || []).push([k, v, d]);
      }
      const top = Object.entries(c).filter(([k]) => k !== 'compilerOptions');
      out.innerHTML =
        `<div class="panel"><div class="nd-sum">${o.module ? `<span class="chip">module ${esc(o.module)}</span>` : ''}${o.moduleResolution ? `<span class="chip">resolution ${esc(o.moduleResolution)}</span>` : ''}${o.target ? `<span class="chip">target ${esc(o.target)}</span>` : ''}${c.extends ? `<span class="chip" title="Options from the base file are not shown">extends ${esc([].concat(c.extends).join(', '))}</span>` : ''}<div class="spacer"></div>${summary(F)}</div>${renderFindings(F, { empty: 'No problems found' })}
        ${c.extends ? `<div class="faint" style="font-size:12.5px;margin-top:8px">This file extends another config, which is not loaded here: checks only see the options in this file.</div>` : ''}</div>
        <div class="panel"><div class="panel-head"><h3>What each option does</h3></div>
          ${top.length ? `<div class="ts-group">Top level</div>${top.map(([k, v]) => `<div class="ts-opt"><code>${esc(k)}</code><code class="ts-v">${val(v).slice(0, 120)}</code><div class="ts-d">${md(TOP[k] || (OPTS[k] ? 'This is a compiler option: it belongs inside compilerOptions.' : 'Not a tsconfig key.'))}</div></div>`).join('')}` : ''}
          ${Object.entries(groups)
            .map(
              ([g, rows]) =>
                `<div class="ts-group">${esc(g)}</div>${rows.map(([k, v, d]) => `<div class="ts-opt${!d ? ' bad' : ''}"><code>${esc(k)}</code><code class="ts-v">${val(v).slice(0, 120)}</code><div class="ts-d">${d ? md(d[1]) + (d[2] ? ` <span class="faint">Default: ${md(d[2])}.</span>` : '') : 'Unknown option, ignored.'}</div></div>`).join('')}`,
            )
            .join('')}
        </div>` + presets();
    }
    out.addEventListener('click', e => {
      const p = e.target.closest('[data-p]');
      if (p) {
        const ps = PRESETS[+p.dataset.p];
        DevHub.copy(JSON.stringify({ compilerOptions: ps.opts, include: ['src'] }, null, 2), 'Preset copied');
      }
    });
    inp.addEventListener('input', DevHub.debounce(render, 150));
    $('#ts-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.json');
      if (f) {
        inp.value = f.text;
        render();
      }
    };
    $('#ts-sample', el).onclick = () => {
      inp.value = SAMPLE;
      render();
    };
    $('#ts-clear', el).onclick = () => {
      inp.value = '';
      render();
      inp.focus();
    };
    inp.value = last;
    render();
    inp.focus();
  },
});
