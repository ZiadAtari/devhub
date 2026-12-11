/* =============================================================================
   NODE CHEAT SHEETS: npm, fs / path / stream snippets, CLI flags, event loop.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { NODE_SHEETS } from '../../lib/node-cheats-data.js';
import { renderCheatSheet, cheatPaletteSource } from '../../lib/cheats-ui.js';

const ONLY = ['nodeapi', 'nodecli', 'eventloop', 'node', 'semver'];
const SUBSET = Object.fromEntries(ONLY.filter(k => NODE_SHEETS[k]).map(k => [k, NODE_SHEETS[k]]));
const nodePalette = cheatPaletteSource(SUBSET, 'hexagon');

DevHub.register({
  id: 'node-cheats',
  order: 88,
  name: 'Node cheat sheets',
  group: 'Node.js',
  icon: 'hexagon',
  kit: 'node',
  desc: 'npm, fs / path / stream snippets, node CLI and --inspect flags, the event loop',
  keywords: 'node cheat sheet fs path stream inspect debug flags event loop nexttick setimmediate npm',
  render(el, ctx) {
    return renderCheatSheet(el, ctx, SUBSET, 'cheat-sheet-node');
  },
  palette: q => (DevHub.has('cheats') ? [] : nodePalette(q)),
});
