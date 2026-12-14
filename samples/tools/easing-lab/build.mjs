// Builds devhub-tool-easing-lab.json from easing-lab.js. Run: node samples/tools/easing-lab/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'easing-lab.js'), 'utf8');
const icon =
  '<path d="M3 20c6 0 6-16 18-16"/><circle cx="3" cy="20" r="1.6"/><circle cx="21" cy="4" r="1.6"/><line x1="3" y1="20" x2="9" y2="9"/><circle cx="9" cy="9" r="2"/>';
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'easing-lab',
  name: 'Easing Lab',
  group: 'Showcase',
  icon,
  desc: 'Design CSS easing curves: drag bezier handles or tune a spring, watch live previews, copy the CSS',
  keywords:
    'css easing cubic-bezier bezier spring linear() steps animation transition timing function motion curve tailwind web animations',
  mode: 'script',
  detect: {
    pattern: '^\\s*(cubic-bezier\\([^)]*\\)|linear\\([^)]*\\)|steps\\([^)]*\\))\\s*;?\\s*$',
    flags: 'i',
    what: 'CSS easing',
    label: 'Preview it in Easing Lab',
    priority: 40,
  },
  params: [
    { key: 'duration', label: 'Duration (ms, bezier)', type: 'range', min: 100, max: 3000, step: 50, default: '700' },
    {
      key: 'compare',
      label: 'Compare with',
      type: 'select',
      options: ['none', 'linear', 'ease', 'ease-in-out', 'ease-out'],
      default: 'ease',
    },
    { key: 'stiffness', label: 'Spring stiffness', type: 'range', min: 10, max: 800, step: 5, default: '170' },
    { key: 'damping', label: 'Spring damping', type: 'range', min: 1, max: 80, step: 0.5, default: '14' },
    { key: 'mass', label: 'Spring mass', type: 'range', min: 0.2, max: 5, step: 0.1, default: '1' },
    { key: 'velocity', label: 'Spring start velocity', type: 'range', min: -20, max: 20, step: 0.5, default: '0' },
  ],
  code,
  sampleInput: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-easing-lab.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
