/* =============================================================================
   DOCK FIT: keeps the sidebar footer (connection badge + storage status) on one
   row in every pack. Packs change the type (uppercase mono, wide tracking,
   bigger sizes), so the labels can be wider than the rail. Instead of wrapping
   or cutting text, the row steps down until it fits:
     0  full labels
     1  connection badge shows its icon only (state stays in its colour, icon,
        tooltip and aria-label)
     2  storage status shows its icon only too
   The step is measured, not guessed: it is re-checked when the rail resizes,
   either label changes, the theme/pack repaints or fonts finish loading.
   ============================================================================= */

const STEPS = ['', 'conn', 'conn storage'];
// <html> attributes that never change the footer's type or width (its own size changes reach the ResizeObserver).
const IGNORE_ROOT_ATTRS = new Set(['data-active-tool', 'data-switching', 'data-page-hidden', 'data-studio-open']);

function overflows(row) {
  return row.scrollWidth > row.clientWidth + 0.5;
}

/** Pick the first step at which the footer row fits. Exported for tests. */
export function fitDock(dock) {
  const row = dock && dock.querySelector('.sidebar-foot');
  if (!row || !row.clientWidth) return '';
  let fit = STEPS[STEPS.length - 1];
  for (const step of STEPS) {
    if (step) dock.dataset.fit = step;
    else delete dock.dataset.fit;
    if (!overflows(row)) {
      fit = step;
      break;
    }
  }
  if (fit) dock.dataset.fit = fit;
  else delete dock.dataset.fit;
  return fit;
}

export function initDockFit(doc = document) {
  const dock = doc.querySelector('.sidebar-dock');
  if (!dock || typeof requestAnimationFrame !== 'function') return () => {};
  let queued = 0;
  const schedule = () => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      fitDock(dock);
    });
  };
  const cleanups = [];
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(schedule);
    ro.observe(dock);
    cleanups.push(() => ro.disconnect());
  }
  if (typeof MutationObserver === 'function') {
    // Label changes (Online/Offline, Local/Reconnect file...) and theme or pack repaints,
    // which set tokens and data-* attributes on <html> and swap the pack style tags.
    const labels = new MutationObserver(schedule);
    for (const el of dock.querySelectorAll('#conn-badge, #storage-status')) {
      labels.observe(el, { childList: true, subtree: true, characterData: true });
    }
    // <html> also carries per-switch state (data-active-tool, data-switching...). Re-measuring on
    // those forced two extra layouts on every tool switch, so only real changes of other attributes count.
    const root = doc.documentElement;
    const theme = new MutationObserver(recs => {
      if (
        recs.some(
          r =>
            r.target !== root ||
            (!IGNORE_ROOT_ATTRS.has(r.attributeName) && root.getAttribute(r.attributeName) !== r.oldValue),
        )
      )
        schedule();
    });
    theme.observe(root, { attributes: true, attributeOldValue: true });
    theme.observe(doc.head, { childList: true, subtree: true, characterData: true });
    cleanups.push(
      () => labels.disconnect(),
      () => theme.disconnect(),
    );
  }
  if (doc.fonts && typeof doc.fonts.addEventListener === 'function') {
    doc.fonts.addEventListener('loadingdone', schedule);
    cleanups.push(() => doc.fonts.removeEventListener('loadingdone', schedule));
  }
  schedule();
  return () => cleanups.forEach(f => f());
}
