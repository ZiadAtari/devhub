/* =============================================================================
   TOOL HOME SLOT: the Home slot of a script tool that declares `widget`. Shows
   the latest result (from a manual or scheduled run), when it ran, when the
   next scheduled run is due, and Refresh / Open buttons.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { trustStore } from './capabilities.js';
import { scheduleRequest } from './schedule.js';
import { toolRuns, scheduleBlocker } from './tool-runs.js';
import { renderScriptResult } from './script-output.js';

const inMins = ms => (ms < 60000 ? 'under a minute' : `${Math.round(ms / 60000)} min`);

/** The Home slot of a script tool that declares `widget`: its latest result, with Refresh and Open. */
export function renderToolWidget(spec, slot, ctx) {
  slot.innerHTML = `<div class="ct-widget">
    <div class="hm-slot-head">
      <i class="hm-slot-notch" aria-hidden="true"></i>
      <span class="hm-slot-title ct-w-title">${esc(spec.name)}</span>
      <div class="spacer"></div>
      <button type="button" class="btn sm icon ghost ct-w-refresh" title="Run now" aria-label="Run ${esc(spec.name)} now">${icon('refresh', 14)}</button>
      <button type="button" class="btn sm ghost ct-w-open">Open</button>
    </div>
    <div class="hm-slot-body"><div class="ct-w-out"></div><div class="row ct-w-foot"><span class="hm-slot-meta ct-w-meta"></span><span class="faint ct-w-note"></span></div></div>
  </div>`;
  const out = $('.ct-w-out', slot);
  const meta = $('.ct-w-meta', slot);
  const note = $('.ct-w-note', slot);
  const refresh = $('.ct-w-refresh', slot);
  const paint = () => {
    const entry = toolRuns.peek(spec.id);
    const busy = toolRuns.isRunning(spec.id);
    refresh.disabled = busy;
    refresh.classList.toggle('spin', busy);
    if (entry) renderScriptResult(out, entry.result);
    else
      out.innerHTML = `<div class="muted">${trustStore.isTrusted('tool', spec) ? 'No result yet. Run the tool once to fill this slot.' : 'Open the tool to review its script first.'}</div>`;
    const parts = [];
    if (busy) parts.push('Running…');
    else if (entry) parts.push(`Updated ${relTime(entry.at)}`);
    const sch = scheduleRequest(spec.permissions);
    const blocker = scheduleBlocker(spec);
    if (sch && !blocker && entry && !busy) parts.push(`next in ${inMins(toolRuns.dueIn(spec))}`);
    meta.textContent = parts.join(' · ');
    note.textContent = blocker;
    note.hidden = !blocker;
  };
  refresh.addEventListener('click', () => {
    if (!trustStore.isTrusted('tool', spec)) return ctx.go(spec.id);
    toolRuns.run(spec, 'manual');
  });
  $('.ct-w-open', slot).addEventListener('click', () => ctx.go(spec.id));
  const off = toolRuns.onChange(id => {
    if (id === spec.id) paint();
  });
  const offConn = Hub.connection?.onChange ? Hub.connection.onChange(paint) : () => {};
  const clock = setInterval(paint, 30000);
  paint();
  toolRuns.latest(spec.id).then(paint);
  return () => {
    off();
    offConn();
    clearInterval(clock);
  };
}
