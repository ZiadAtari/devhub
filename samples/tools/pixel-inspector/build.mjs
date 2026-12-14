// Builds devhub-tool-pixel-inspector.json from pixel-inspector.js.
// Run: node samples/tools/pixel-inspector/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'pixel-inspector.js'), 'utf8');
const icon =
  '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/><circle cx="15" cy="15" r="2.5"/>';
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'pixel-inspector',
  name: 'Pixel Inspector',
  group: 'Showcase',
  icon,
  desc: 'Paste a screenshot to measure gaps with edge snapping, pick colours and check WCAG contrast',
  keywords:
    'screenshot ruler measure spacing pixel perfect design qa eyedropper colour picker color contrast wcag accessibility a11y loupe zoom retina',
  mode: 'script',
  params: [
    {
      key: 'scale',
      label: 'Screenshot scale',
      type: 'select',
      options: ['1x', '2x (Retina / HiDPI)', '3x'],
      default: '1x',
    },
    { key: 'tolerance', label: 'Edge tolerance', type: 'range', min: 0, max: 64, step: 1, default: '6' },
    { key: 'colour', label: 'Measure colour', type: 'color', default: '#ff2d6f' },
    { key: 'grid', label: 'Pixel grid when zoomed in', type: 'checkbox', default: true },
  ],
  code,
  sampleInput:
    'Paste (Ctrl+V) or drop a screenshot onto the canvas on the right.\nThis input box is not used: the canvas takes images directly.',
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-pixel-inspector.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
