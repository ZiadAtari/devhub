/* =============================================================================
   SHORTCUTS HELP: read-only keyboard shortcut reference modal (?).
   ============================================================================= */
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { modal } from './ui.js';

export function showShortcutsModal({ isMac, activeTool }) {
  if ($('.modal.keys-dlg')) return;
  const m = modal({ cls: 'keys-dlg data-dlg', label: 'Keyboard shortcuts' }),
    mod = isMac ? '⌘' : 'Ctrl';
  const rows = [
    [mod + ' K', 'Command palette (jump, run action, or paste data)'],
    [mod + ' V', 'Paste anywhere to auto-detect and open the right tool'],
    ['[', 'Collapse or expand sidebar'],
    ['Alt S', 'Toggle split pane'],
    ['Alt ↵', 'Open search or palette match in split pane'],
    ['Alt W', 'Close active workbench tab'],
    ['Arrows / Home / End', 'Resize split pane (when divider is focused)'],
    ['G  H', 'Go home'],
    ['P', 'Pin or unpin current tool'],
    ['?', 'Keyboard shortcuts'],
    ['Esc', 'Close dialog'],
    [mod + ' Enter', 'Run or format in tools'],
    ['N', 'New ticket (Tasks) or snippet (Snippets)'],
    [mod + ' Shift Alt R', 'Restore safe style mode'],
  ];
  const toolRows =
    activeTool === 'tasks'
      ? [
          ['/', 'Search tickets'],
          ['B / L', 'Switch Board / List view'],
          [mod + ' Z', 'Undo last ticket change'],
          ['N', 'New ticket'],
        ]
      : null;
  m.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Keyboard shortcuts</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close">${icon('x')}</button></div>
    <div class="kv" style="grid-template-columns:130px 1fr;gap:10px 14px">${rows.map(([k, v]) => `<div><span class="kbd">${esc(k)}</span></div><div>${esc(v)}</div>`).join('')}</div>${
      toolRows
        ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border)"><div class="lbl" style="margin-bottom:8px">Tasks</div><div class="kv" style="grid-template-columns:130px 1fr;gap:8px 14px">${toolRows.map(([k, v]) => `<div><span class="kbd">${esc(k)}</span></div><div>${esc(v)}</div>`).join('')}</div></div>`
        : ''
    }</div>`;
}
