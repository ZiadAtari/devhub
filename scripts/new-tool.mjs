// Usage: npm run new-tool -- <id> ["Display name"] [--kit <kitId>]
// Creates src/tools/<id>/index.js from templates/tool.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { KITS } from '../src/kits/catalog.js';

const args = process.argv.slice(2);
let kit = 'transform';
const clean = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--kit' && args[i + 1]) {
    kit = args[++i];
    continue;
  }
  clean.push(args[i]);
}

const [id, ...nameParts] = clean;
if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
  console.error(
    'Usage: npm run new-tool -- <id> ["Display name"] [--kit <kitId>]\n  <id>: lowercase letters, digits and dashes, e.g. "regex" or "cron-parser"',
  );
  process.exit(1);
}
if (!KITS[kit]) {
  console.error(`Unknown kit "${kit}". Available: ${Object.keys(KITS).join(', ')}`);
  process.exit(1);
}

const name = nameParts.join(' ') || id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
const dir = `src/tools/${id}`;
if (existsSync(dir)) {
  console.error(`${dir} already exists`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const src = readFileSync('templates/tool/index.js', 'utf8')
  .replaceAll('__ID__', id)
  .replaceAll('__NAME__', name)
  .replaceAll('__KIT__', kit);
writeFileSync(`${dir}/index.js`, src);

console.log(`Created ${dir}/index.js (kit: ${kit}).`);
console.log(`Next: register "${id}" in src/kits/catalog.js under KITS.${kit}.tools and TOOLS:`);
console.log(
  `  ${id}: { id: '${id}', kit: '${kit}', name: '${name}', group: 'Tools', desc: 'One-line description', entry: '/src/tools/${id}/index.js' },`,
);
