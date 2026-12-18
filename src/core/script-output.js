/* =============================================================================
   SCRIPT OUTPUT: paints a script tool's result (text, JSON, markdown, key-value,
   table, findings, image or error) into a box. Used by the tool view and by
   the tool's Home slot.
   ============================================================================= */
import { $, esc, hlJSON } from './util.js';
import { render as renderMarkup } from '../lib/markup.js';
import '../lib/editor.css';

/** Paints `res` into `outBox` and returns the plain text to copy or hand to another tool. */
export function renderScriptResult(outBox, res) {
  if (!res) {
    outBox.innerHTML = '<div class="muted">Run the script to see output.</div>';
    return '';
  }
  if (res.kind === 'error') {
    outBox.innerHTML = `<div class="msg err">${esc(res.error || 'Script error')}</div>`;
    return '';
  }
  if (res.kind === 'kv') {
    outBox.innerHTML = res.kv.length
      ? `<div class="kv">${res.kv.map(([k, v]) => `<div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>`).join('')}</div>`
      : '<div class="muted">Empty key-value result.</div>';
    return res.kv.map(([k, v]) => `${k}: ${v}`).join('\n');
  }
  if (res.kind === 'table') {
    outBox.innerHTML = `${res.caption ? `<div class="ct-table-cap muted">${esc(res.caption)}</div>` : ''}<table class="tbl"><thead><tr>${res.table.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.table.rows.map(r => `<tr>${r.map(c => `<td class="mono">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return [res.table.cols.join('\t'), ...res.table.rows.map(r => r.join('\t'))].join('\n');
  }
  if (res.kind === 'findings') {
    const cls = lvl => (lvl === 'err' ? 'err' : lvl === 'warn' ? 'warn' : lvl === 'ok' ? 'ok' : '');
    outBox.innerHTML = res.findings.length
      ? res.findings.map(f => `<div class="msg ${cls(f.level)}" style="margin-bottom:6px">${esc(f.msg)}</div>`).join('')
      : '<div class="muted">No findings.</div>';
    return res.findings.map(f => `[${f.level}] ${f.msg}`).join('\n');
  }
  if (res.kind === 'image') {
    const bmp = res.image;
    const w = bmp && bmp.width ? bmp.width : 0;
    const h = bmp && bmp.height ? bmp.height : 0;
    outBox.innerHTML = `<div class="ct-canvas-wrap"><canvas class="ct-canvas${res.pixelated ? ' pixelated' : ''}" width="${w}" height="${h}"></canvas></div>${res.caption ? `<div class="ct-canvas-cap">${esc(res.caption)}</div>` : ''}`;
    try {
      $('canvas', outBox).getContext('2d').drawImage(bmp, 0, 0);
      bmp.close?.();
    } catch (e) {}
    return res.caption || '';
  }
  if (res.kind === 'markdown') {
    // The safe Markup renderer escapes everything first; links stay http(s) and mailto only.
    outBox.innerHTML = `<div class="md ct-md">${renderMarkup(res.output)}</div>`;
    return res.output;
  }
  if (res.kind === 'json') {
    outBox.innerHTML = `<pre class="code">${hlJSON(res.output)}</pre>`;
    return res.output;
  }
  outBox.innerHTML = `<pre class="code">${esc(res.output)}</pre>`;
  return res.output;
}
