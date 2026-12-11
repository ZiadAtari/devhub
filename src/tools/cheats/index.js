/* =============================================================================
   CHEAT SHEETS: the commands you search for every week. Git rescue, Docker,
   Kubernetes, shell, PowerShell, PostgreSQL, Node, Python, HTTP headers, semver.
   Search across all of them; click to copy; fill <placeholders> once.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { SHEETS } from './data.js';
import { renderCheatSheet, cheatPaletteSource } from '../../lib/cheats-ui.js';

DevHub.register({
  id: 'cheats',
  order: 72,
  name: 'Cheat sheets',
  group: 'Reference',
  icon: 'book',
  kit: 'reference',
  desc: 'Git rescue, Docker, Kubernetes, shell, PowerShell, Postgres, Node, Python, HTTP, semver',
  keywords:
    'cheat sheet git undo reset revert reflog rebase docker kubectl kubernetes linux bash powershell windows postgres psql npm node python venv http headers cors cache semver commands',
  render(el, ctx) {
    return renderCheatSheet(el, ctx, SHEETS, 'cheat-sheet');
  },
  palette: cheatPaletteSource(SHEETS, 'book'),
  detect: {
    priority: 10,
    test(ctx) {
      if (/^(<<<<<<<|=======|>>>>>>>) /m.test(ctx.raw) && /^>>>>>>> /m.test(ctx.raw)) {
        return { what: 'a merge conflict', label: 'Git conflict help' };
      }
    },
  },
});
