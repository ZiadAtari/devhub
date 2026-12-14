/* =============================================================================
   FINDINGS: the "doctor" output shared by the Node tools (package.json, .env,
   npm scripts, tsconfig): a severity summary and a list of findings.
   A finding: { sev: 'err' | 'warn' | 'info', title, detail?, where? }  (detail/title may use `code`)
   ============================================================================= */
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import './findings.css';

export const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const ICON = { err: 'alert', warn: 'alert', info: 'info', ok: 'check' };
const ORDER = { err: 0, warn: 1, info: 2, ok: 3 };

export function summary(list, okText = 'No problems found') {
  const n = s => list.filter(f => f.sev === s).length;
  const e = n('err'),
    w = n('warn'),
    i = n('info');
  if (!e && !w && !i) return `<span class="chip ok">${icon('check', 13)} ${esc(okText)}</span>`;
  return [
    e && `<span class="chip err">${e} error${e === 1 ? '' : 's'}</span>`,
    w && `<span class="chip warn">${w} warning${w === 1 ? '' : 's'}</span>`,
    i && `<span class="chip">${i} note${i === 1 ? '' : 's'}</span>`,
  ]
    .filter(Boolean)
    .join('');
}
export function renderFindings(list, { empty = '' } = {}) {
  if (!list.length)
    return empty ? `<div class="fd fd-ok alert ok">${icon('check', 15)}<div><b>${esc(empty)}</b></div></div>` : '';
  return list
    .slice()
    .sort((a, b) => ORDER[a.sev] - ORDER[b.sev])
    .map(
      f =>
        `<div class="fd fd-${f.sev} alert ${f.sev}">${icon(ICON[f.sev] || 'info', 15)}<div><b>${md(f.title)}</b>${f.where ? ` <code class="fd-w">${esc(f.where)}</code>` : ''}${f.detail ? `<div class="fd-d">${md(f.detail)}</div>` : ''}</div></div>`,
    )
    .join('');
}
