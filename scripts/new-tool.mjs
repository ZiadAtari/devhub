// Usage:
//   npm run new-tool -- <id> ["Display name"] [--kit <kitId>] [--register]
//   npm run new-tool -- <id> ["Display name"] --custom
// Creates src/tools/<id>/index.js (or custom-tools/<id>/index.js with --custom) from scripts/templates/tool.js.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { KITS, TOOLS } from '../src/kits/catalog.js';

const args = process.argv.slice(2);
let kit = 'transform';
let isCustom = false;
let autoRegister = false;
const clean = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--kit' && args[i + 1]) {
    kit = args[++i];
    continue;
  }
  if (args[i] === '--custom') {
    isCustom = true;
    continue;
  }
  if (args[i] === '--register') {
    autoRegister = true;
    continue;
  }
  clean.push(args[i]);
}

const [id, ...nameParts] = clean;
if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
  console.error(
    'Usage:\n' +
      '  npm run new-tool -- <id> ["Display name"] [--kit <kitId>] [--register]\n' +
      '  npm run new-tool -- <id> ["Display name"] --custom\n' +
      '  <id>: lowercase letters, digits and dashes, e.g. "regex" or "cron-parser"',
  );
  process.exit(1);
}
if (!isCustom && !KITS[kit]) {
  console.error(`Unknown kit "${kit}". Available: ${Object.keys(KITS).join(', ')}`);
  process.exit(1);
}
if (id === 'home' || (!isCustom && TOOLS[id])) {
  console.error(`Tool ID "${id}" is already registered in catalog.js`);
  process.exit(1);
}

const name = nameParts.join(' ') || id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
const dir = isCustom ? `custom-tools/${id}` : `src/tools/${id}`;
if (existsSync(dir)) {
  console.error(`${dir} already exists`);
  process.exit(1);
}

const group = isCustom ? 'Custom' : KITS[kit].defaultGroup || 'Tools';
const effectiveKit = isCustom ? 'custom' : kit;
const hubImport = isCustom ? '../../src/core/hub.js' : '../../core/hub.js';

mkdirSync(dir, { recursive: true });
const src = readFileSync('scripts/templates/tool.js', 'utf8')
  .replaceAll('__ID__', id)
  .replaceAll('__NAME__', name)
  .replaceAll('__KIT__', effectiveKit)
  .replaceAll('__GROUP__', group)
  .replaceAll('__HUB_IMPORT__', hubImport);
writeFileSync(`${dir}/index.js`, src);

if (isCustom) {
  console.log(`Created ${dir}/index.js (gitignored custom build tool, group: "${group}").`);
  console.log('\nAdd it to devhub.config.json:');
  console.log(`  "customTools": ["./${dir}/index.js"]`);
  console.log('\nOr build immediately via CLI:');
  console.log(`  npm run devhub -- build --custom-tools ./${dir}/index.js`);
  process.exit(0);
}

if (autoRegister) {
  let catalog = readFileSync('src/kits/catalog.js', 'utf8');
  const kitToolsRe = new RegExp(`(${kit}:\\s*\\{[\\s\\S]*?tools:\\s*\\[)([^\\]]*)(\\])`);
  const m = kitToolsRe.exec(catalog);
  if (!m) {
    console.error(`Could not locate KITS.${kit}.tools in src/kits/catalog.js`);
    process.exit(1);
  }
  const existing = m[2].trim();
  const nextList = existing ? `${existing}${existing.endsWith(',') ? '' : ','} '${id}'` : `'${id}'`;
  catalog = catalog.replace(kitToolsRe, `$1${nextList}$3`);

  const toolEntry = [
    `  ${id.includes('-') ? `'${id}'` : id}: {`,
    `    id: '${id}',`,
    `    kit: '${kit}',`,
    `    name: '${name.replace(/'/g, "\\'")}',`,
    `    group: '${group.replace(/'/g, "\\'")}',`,
    `    desc: 'One-line description',`,
    `    entry: '/src/tools/${id}/index.js',`,
    `  },`,
  ].join('\n');
  const toolsEndRe = /(\r?\n\};\r?\n\r?\nexport const THEMES)/;
  const endMatch = toolsEndRe.exec(catalog);
  if (!endMatch) {
    console.error('Could not locate end of TOOLS in src/kits/catalog.js');
    process.exit(1);
  }
  const eol = catalog.includes('\r\n') ? '\r\n' : '\n';
  catalog = catalog.replace(toolsEndRe, `\n${toolEntry}$1`.replace(/\r?\n/g, eol));
  writeFileSync('src/kits/catalog.js', catalog);
  console.log(
    `Created ${dir}/index.js and registered "${id}" in src/kits/catalog.js (kit: ${kit}, group: "${group}").`,
  );
} else {
  const key = id.includes('-') ? `'${id}'` : id;
  console.log(`Created ${dir}/index.js (kit: ${kit}, group: "${group}").`);
  console.log(
    `Next: register "${id}" in src/kits/catalog.js under KITS.${kit}.tools and TOOLS (or re-run with --register):`,
  );
  console.log(
    `  ${key}: { id: '${id}', kit: '${kit}', name: '${name}', group: '${group}', desc: 'One-line description', entry: '/src/tools/${id}/index.js' },`,
  );
}
