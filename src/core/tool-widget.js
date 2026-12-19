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
import { networkRequest } from './permissions.js';
import { promptUnlock } from './secrets-ui.js';
import { toolRuns, scheduleBlocker } from './tool-runs.js';
import { renderScriptResult } from './script-output.js';

const inMins = ms => (ms <= 0 ? 'due now' : ms < 60000 ? 'under a minute' : `${Math.round(ms / 60000)} min`);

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
    <div class="hm-slot-body">
      <div class="ct-w-banner" hidden></div>
      <div class="ct-w-out"></div>
      <div class="row ct-w-foot"><span class="hm-slot-meta ct-w-meta"></span><span class="faint ct-w-note"></span></div>
    </div>
  </div>`;
  const banner = $('.ct-w-banner', slot);
  const out = $('.ct-w-out', slot);
  const meta = $('.ct-w-meta', slot);
  const note = $('.ct-w-note', slot);
  const refresh = $('.ct-w-refresh', slot);
  let lastEntryRef = undefined;
  let lastTrusted = null;
  const paint = () => {
    const entry = toolRuns.peek(spec.id);
    const trusted = trustStore.isTrusted('tool', spec);
    const busy = toolRuns.isRunning(spec.id);
    const blocker = scheduleBlocker(spec);
    refresh.disabled = busy;
    refresh.classList.toggle('spin', busy);
    // Only re-render output HTML when the cached entry or trust state actually changes,
    // so the 30s clock tick preserves selection and scroll position.
    if (entry !== lastEntryRef || trusted !== lastTrusted) {
      lastEntryRef = entry;
      lastTrusted = trusted;
      if (entry) renderScriptResult(out, entry.result);
      else
        out.innerHTML = `<div class="muted">${trusted ? 'No result yet. Run the tool once to fill this slot.' : 'Open the tool to review its script first.'}</div>`;
      out.classList.toggle('is-scrollable', out.scrollHeight > out.clientHeight + 2);
    }

    const errMsg = entry?.lastError?.message || '';
    const showBanner = Boolean(errMsg || blocker);
    banner.hidden = !showBanner;
    if (showBanner) {
      const text = errMsg || blocker;
      let actionHtml = '';
      if (/offline/i.test(text) && Hub.connection?.canToggleOnline?.())
        actionHtml = '<button type="button" class="btn sm ct-w-act" data-act="online">Go Online</button>';
      else if (/locked/i.test(text))
        actionHtml = '<button type="button" class="btn sm ct-w-act" data-act="unlock">Unlock</button>';
      else if (/review/i.test(text))
        actionHtml = '<button type="button" class="btn sm ct-w-act" data-act="review">Review</button>';
      else if (/schedule/i.test(text) && Hub.openCustomize)
        actionHtml = '<button type="button" class="btn sm ct-w-act" data-act="perms">Open permissions</button>';
      banner.innerHTML = `<div class="msg warn row" style="gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap"><span style="flex:1;min-width:140px">${esc(text)}</span>${actionHtml}</div>`;
      $('.ct-w-act', banner)?.addEventListener('click', async e => {
        const act = e.currentTarget.dataset.act;
        if (act === 'online') Hub.confirmGoOnline?.(() => toolRuns.run(spec, 'manual'));
        else if (act === 'unlock') {
          if (await promptUnlock()) toolRuns.run(spec, 'manual');
        } else if (act === 'review') ctx.go(spec.id);
        else if (act === 'perms') Hub.openCustomize?.('permissions');
      });
    }

    const parts = [];
    if (busy) parts.push('Running…');
    else if (entry) parts.push(`Updated ${relTime(entry.at)}`);
    const sch = scheduleRequest(spec.permissions);
    if (sch && !blocker && entry && !busy) parts.push(`next in ${inMins(toolRuns.dueIn(spec))}`);
    meta.textContent = parts.join(' · ');
    note.textContent = '';
    note.hidden = true;
  };
  refresh.addEventListener('click', () => {
    if (!trustStore.isTrusted('tool', spec)) return ctx.go(spec.id);
    if (networkRequest(spec.permissions) && Hub.connection?.isOffline?.() && Hub.connection?.canToggleOnline?.()) {
      Hub.confirmGoOnline?.(() => toolRuns.run(spec, 'manual'));
      return;
    }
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
