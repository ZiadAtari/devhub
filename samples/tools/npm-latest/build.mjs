// Builds devhub-tool-npm-latest.json from npm-latest.js. Run: node samples/tools/npm-latest/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'npm-latest.js'), 'utf8');
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'npm-latest',
  name: 'npm Latest',
  group: 'Showcase',
  icon: 'refresh',
  desc: 'Paste a package.json to see which dependencies are behind their latest release on npm',
  keywords: 'npm registry latest outdated dependencies package.json versions upgrade',
  mode: 'script',
  permissions: { network: { hosts: ['https://registry.npmjs.org'] } },
  params: [
    { key: 'include', label: 'Check', type: 'select', options: ['deps', 'all'], default: 'deps' },
    { key: 'sort', label: 'Sort by', type: 'select', options: ['status', 'name'], default: 'status' },
  ],
  code,
  sampleInput: JSON.stringify(
    {
      name: 'my-app',
      dependencies: {
        react: '^17.0.2',
        'react-dom': '^17.0.2',
        express: '^4.18.2',
        zod: '^3.22.0',
        lodash: '^4.17.21',
      },
      devDependencies: {
        vite: '^5.0.0',
        typescript: '^5.3.3',
        vitest: '^1.0.0',
        eslint: '^8.56.0',
        prettier: '^3.1.0',
      },
    },
    null,
    2,
  ),
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-npm-latest.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
