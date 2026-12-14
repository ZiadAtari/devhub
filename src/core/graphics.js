/* =============================================================================
   GRAPHICS MODE: a per-device "Low graphics" setting for slower computers.
   Low turns off motion (transitions and animations), shadows, blur and
   Style Pack effects (glow, grain, vignette, liquid glass) so each click
   costs the browser less restyling and repainting. Colours, fonts, layout
   and pack backgrounds stay as they are.
   Stored per browser (not per theme or pack): it describes the machine.
   `?graphics=low` or `?graphics=full` in the URL overrides it for that visit.
   ============================================================================= */
import { store } from './storage.js';

const KEY = 'graphics';
export const GRAPHICS_MODES = ['full', 'low'];
const listeners = new Set();

function urlMode() {
  try {
    const m = /[?&]graphics=(full|low)(?:&|$)/.exec((typeof location !== 'undefined' && location.search) || '');
    return m ? m[1] : '';
  } catch (e) {
    return '';
  }
}

export function graphicsMode() {
  const fromUrl = urlMode();
  if (fromUrl) return fromUrl;
  const v = store.get(KEY, 'full');
  return GRAPHICS_MODES.includes(v) ? v : 'full';
}

export const isLowGraphics = () => graphicsMode() === 'low';

/** Mirror the mode onto <html data-graphics>, which the low-graphics CSS keys off. */
export function applyGraphicsAttr() {
  if (typeof document === 'undefined') return;
  const mode = graphicsMode();
  if (document.documentElement.dataset.graphics !== mode) document.documentElement.dataset.graphics = mode;
}

export function setGraphicsMode(mode) {
  if (!GRAPHICS_MODES.includes(mode)) return;
  store.set(KEY, mode);
  applyGraphicsAttr();
  listeners.forEach(fn => {
    try {
      fn(mode);
    } catch (e) {
      console.error(e);
    }
  });
}

/** fn(mode) runs after the setting changes (used to repaint pack effects). */
export function onGraphicsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

applyGraphicsAttr();
