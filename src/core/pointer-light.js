/* =============================================================================
   POINTER LIGHT: runtime for Style Pack v3 `effects.pointer`.
   Tells pack CSS where the pointer is, so a pack can draw a spotlight, a
   crosshair or edges that catch the light, with plain CSS:

   - `--mx` / `--my` on #app: pointer position in viewport px.
   - `--lx` / `--ly` on the target surface under the pointer (cards, slots...):
     position inside that surface in px, plus a `data-lit` attribute on it.

   Cost: one passive pointermove listener, at most one write per animation
   frame. The properties are registered as non-inheriting <length>s, so moving
   the pointer restyles only #app and the lit surface (and their ::before /
   ::after, which the plugin CSS lets inherit them), not the whole page.
   Off in Low graphics and Safe Style mode; packs then fall back to their
   `var(--mx, ...)` defaults.
 * ============================================================================= */
import { attachEffectRuntime } from './effects.js';

export const POINTER_OFF = '-9999px';

let state = null;

function registerProps() {
  if (typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') return;
  for (const name of ['--mx', '--my', '--lx', '--ly']) {
    try {
      CSS.registerProperty({ name, syntax: '<length>', inherits: false, initialValue: POINTER_OFF });
    } catch (e) {
      // Already registered (hot reload, or a second runtime start).
    }
  }
}

/** The target surface under (x, y), or null. Pure enough to test with a stub element. */
export function litTarget(el, selector) {
  if (!el || !selector || typeof el.closest !== 'function') return null;
  try {
    return el.closest(selector);
  } catch (e) {
    return null;
  }
}

function clearLit() {
  const el = state?.lit;
  if (!el) return;
  el.style.removeProperty('--lx');
  el.style.removeProperty('--ly');
  el.removeAttribute('data-lit');
  state.lit = null;
}

function paint() {
  state.raf = 0;
  const { x, y, app } = state;
  if (app?.isConnected) {
    app.style.setProperty('--mx', x + 'px');
    app.style.setProperty('--my', y + 'px');
  } else {
    state.app = document.getElementById('app');
  }
  const hit = x < 0 ? null : document.elementFromPoint(x, y);
  const el = litTarget(hit, state.selector);
  if (el !== state.lit) {
    clearLit();
    if (el) el.setAttribute('data-lit', '');
    state.lit = el;
  }
  if (el) {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--lx', Math.round(x - r.left) + 'px');
    el.style.setProperty('--ly', Math.round(y - r.top) + 'px');
  }
}

function schedule() {
  if (!state.raf) state.raf = requestAnimationFrame(paint);
}

function onMove(e) {
  state.x = e.clientX;
  state.y = e.clientY;
  schedule();
}

function onLeave(e) {
  if (e.relatedTarget) return;
  state.x = -9999;
  state.y = -9999;
  schedule();
}

export function updatePointerLight(cfg, parts = [], opts = {}) {
  if (opts.safeMode || typeof window === 'undefined' || typeof document === 'undefined') {
    stopPointerLight();
    return;
  }
  const selector = parts
    .map(p => p.sel)
    .filter(Boolean)
    .join(', ');
  if (!state) {
    registerProps();
    state = { x: -9999, y: -9999, raf: 0, lit: null, app: document.getElementById('app'), selector };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onLeave, { passive: true });
  }
  if (state.selector !== selector) {
    clearLit();
    state.selector = selector;
  }
}

export function stopPointerLight() {
  if (!state) return;
  window.removeEventListener('pointermove', onMove);
  document.removeEventListener('pointerout', onLeave);
  if (state.raf) cancelAnimationFrame(state.raf);
  clearLit();
  state.app?.style.removeProperty('--mx');
  state.app?.style.removeProperty('--my');
  state = null;
}

/** For tests and diagnostics. */
export function pointerLightStats() {
  return state ? { on: true, selector: state.selector, lit: Boolean(state.lit) } : { on: false };
}

/** Register the pointer runtime as the `pointer` effect plugin runtime. */
export function initPointerLightFeature() {
  attachEffectRuntime('pointer', {
    update: (cfg, ctx) => updatePointerLight(cfg, ctx.partQueryList(cfg.targets), { safeMode: ctx.safeMode }),
    unmount: stopPointerLight,
  });
}
