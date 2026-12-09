// Usage: npm run new-tool -- <id> ["Display name"]
// Creates src/tools/<id>/index.js from templates/tool. It shows up after the next build or dev reload.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const [id, ...nameParts] = process.argv.slice(2);
if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
  console.error(
    'Usage: npm run new-tool -- <id> ["Display name"]\n  <id>: lowercase letters, digits and dashes, e.g. "regex" or "cron-parser"',
  );
  process.exit(1);
}
const name = nameParts.join(' ') || id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
const dir = `src/tools/${id}`;
if (existsSync(dir)) {
  console.error(`${dir} already exists`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const src = readFileSync('templates/tool/index.js', 'utf8').replaceAll('__ID__', id).replaceAll('__NAME__', name);
writeFileSync(`${dir}/index.js`, src);
console.log(`Created ${dir}/index.js. Run \`npm run dev\` to try it.`);
