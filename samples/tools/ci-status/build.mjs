// Builds devhub-tool-ci-status.json from ci-status.js. Run: node samples/tools/ci-status/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'ci-status.js'), 'utf8');
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'ci-status',
  name: 'CI Status',
  group: 'Showcase',
  icon: 'status',
  desc: 'GitHub Actions status for your repositories, refreshed every 5 minutes on Home',
  keywords: 'github actions ci build status workflow runs green red pipeline',
  mode: 'script',
  permissions: {
    network: { hosts: ['https://api.github.com'] },
    secrets: [{ id: 'github-token', label: 'GitHub token', kind: 'bearer', hosts: ['https://api.github.com'] }],
    schedule: { every: '5m' },
  },
  widget: { span: 'third' },
  code,
  sampleInput: '# one repository per line: owner/repo or owner/repo@branch\nnodejs/node@main\nvitejs/vite@main',
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-ci-status.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
