/* =============================================================================
   CUSTOM TOOL LIVE CANVAS: OffscreenCanvas worker driver, pointer/keyboard
   input forwarding, clipboard/file save, theme pushes, and IDB kept images.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast } from './ui.js';
import { idb } from './storage.js';
import { themes } from './themes.js';

const LIVE_KEYS_TO_CAPTURE = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ' ',
  'PageUp',
  'PageDown',
  'Tab',
]);
// Ctrl/Cmd shortcuts a focused live canvas takes for itself (undo, redo, save, copy). Ctrl+V stays native
// so the paste event can hand pasted images to the tool.
const LIVE_MOD_KEYS = new Set(['z', 'y', 's', 'c']);
const LIVE_CURSORS = new Set(
  'auto default none crosshair pointer grab grabbing move text cell copy not-allowed zoom-in zoom-out ew-resize ns-resize nwse-resize nesw-resize'.split(
    ' ',
  ),
);
const LIVE_MAX_FILE_BYTES = 32 * 1024 * 1024;
const LIVE_MAX_EVENTS = 400;

// What a live tool keeps between visits (one image per tool, local to this browser, never synced).
export const liveKeepKey = id => idb.scopedKey('tool', `${id}/keep`);
const legacyKeepKey = id => 'tool-keep:' + id;
async function loadKept(keepKey) {
  if (!keepKey || typeof indexedDB === 'undefined') return null;
  try {
    const v = await idb.getScoped('tool', `${keepKey}/keep`, legacyKeepKey(keepKey));
    return typeof Blob !== 'undefined' && v instanceof Blob ? v : null;
  } catch (e) {
    return null;
  }
}
export function deleteKeptToolImage(id) {
  if (!id || typeof indexedDB === 'undefined') return;
  idb.delScoped('tool', `${id}/keep`, legacyKeepKey(id)).catch(() => {});
}

// A file name a live tool asked to save, made safe for every OS.
export function safeLiveFileName(name, type, fallback = 'devhub-image') {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type] || '';
  let n = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
    .slice(0, 100);
  if (!n) n = fallback;
  if (ext && !new RegExp('\\.' + ext + '$', 'i').test(n) && !(ext === 'jpg' && /\.jpeg$/i.test(n))) n += '.' + ext;
  return n;
}

// Theme snapshot helpers for live canvas tools (pushed directly from compiled theme state).
export function readLiveTheme() {
  return themes.snapshot().theme;
}

export function collectThemeFonts() {
  return themes.snapshot().fonts;
}

function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Shows a live script tool: hands a canvas to the worker and drives it one frame per animation frame,
// passing pointer, wheel and keyboard state plus the current fields and input. A frame may answer with
// a cursor, a file to save, an image to copy, or an image to keep for the next visit.
export function startLiveView(outBox, res, getState, { keepKey = '', name = '' } = {}) {
  const { width, height, fps, pixelated, caption } = res.live;
  const session = res.session;
  outBox.innerHTML = `<div class="ct-canvas-wrap ct-live"><canvas class="ct-canvas${pixelated ? ' pixelated' : ''}" width="${width}" height="${height}" tabindex="0" aria-label="Live tool canvas. Click to focus, then use the mouse and keyboard."></canvas></div>
    <div class="ct-live-bar">
      <button type="button" class="btn ghost sm ct-live-pause">Pause</button>
      <button type="button" class="btn ghost sm ct-live-full">${icon('maximize', 13)} Fullscreen</button>
      <span class="chip ct-live-fps">starting…</span>
      <span class="ct-live-hud mono"></span>
    </div>${caption ? `<div class="ct-canvas-cap">${esc(caption)}</div>` : ''}`;
  const canvas = $('canvas', outBox);
  const pauseBtn = $('.ct-live-pause', outBox);
  const fpsChip = $('.ct-live-fps', outBox);
  const hud = $('.ct-live-hud', outBox);
  let stopped = false;
  let raf = 0;
  let onPaste = null;
  let offTheme = () => {};
  let events = [];

  const showError = err => {
    if (!outBox.isConnected) return;
    const box = document.createElement('div');
    box.className = 'msg err ct-live-err';
    box.textContent = (err && err.message) || String(err);
    outBox.prepend(box);
    fpsChip.textContent = 'stopped';
    pauseBtn.disabled = true;
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    offTheme();
    if (onPaste) document.removeEventListener('paste', onPaste);
    for (const ev of events) ev?.bitmap?.close?.();
    events = [];
    session.stop();
  };
  if (typeof canvas.transferControlToOffscreen !== 'function') {
    stop();
    showError(
      new Error('This browser cannot hand a canvas to a worker (OffscreenCanvas), so live tools cannot run here.'),
    );
    return { stop, stopped: true };
  }

  const mouse = { x: 0, y: 0, down: false, buttons: 0, inside: false, pressure: 0 };
  const keys = new Set();
  let wheel = 0;
  const push = ev => {
    if (events.length < LIVE_MAX_EVENTS) events.push(ev);
  };
  const mods = e => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  // A pen reports real pressure; a mouse reports 0.5 while pressed, which tools read as "normal".
  const pressure = e => (e.pointerType === 'mouse' ? (e.buttons ? 0.5 : 0) : e.pressure || 0);
  const pos = e => {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(r.width / width, r.height / height) || 1;
    const ox = (r.width - width * scale) / 2;
    const oy = (r.height - height * scale) / 2;
    return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
  };
  canvas.addEventListener('pointerdown', e => {
    canvas.focus();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {}
    Object.assign(mouse, pos(e), { down: true, buttons: e.buttons, inside: true, pressure: pressure(e) });
    push({ type: 'down', x: mouse.x, y: mouse.y, button: e.button, pressure: mouse.pressure, ...mods(e) });
  });
  canvas.addEventListener('pointermove', e => {
    Object.assign(mouse, pos(e), { buttons: e.buttons, inside: true, pressure: pressure(e) });
    // While a button is held, every sampled point is passed on so strokes stay smooth at any frame rate.
    if (e.buttons) {
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const c of list.length ? list : [e]) {
        const p = pos(c);
        push({ type: 'move', x: p.x, y: p.y, buttons: e.buttons, pressure: pressure(c) });
      }
    }
  });
  const releasePointer = e => {
    if (!mouse.down) return;
    Object.assign(mouse, e ? pos(e) : {}, { down: false, buttons: 0, pressure: 0 });
    push({ type: 'up', x: mouse.x, y: mouse.y, button: e?.button ?? 0, ...(e ? mods(e) : {}) });
  };
  canvas.addEventListener('pointerup', e => {
    Object.assign(mouse, pos(e), { down: false, buttons: e.buttons, pressure: 0 });
    push({ type: 'up', x: mouse.x, y: mouse.y, button: e.button, ...mods(e) });
  });
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', releasePointer);
  canvas.addEventListener('pointerleave', () => {
    mouse.inside = false;
  });
  canvas.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      wheel += e.deltaY;
      push({ type: 'wheel', x: mouse.x, y: mouse.y, deltaY: e.deltaY });
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', e => {
    if (e.altKey) return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (!LIVE_MOD_KEYS.has(k)) return;
      e.preventDefault();
      e.stopPropagation();
      push({ type: 'key', key: k, ctrl: true, shift: e.shiftKey, repeat: e.repeat });
      return;
    }
    if (LIVE_KEYS_TO_CAPTURE.has(e.key)) e.preventDefault();
    e.stopPropagation();
    // Held keys repeat (marked repeat: true) so text entry and nudging feel native.
    push({ type: 'key', key: e.key, shift: e.shiftKey, repeat: e.repeat });
    keys.add(e.key);
  });
  canvas.addEventListener('keyup', e => keys.delete(e.key));
  canvas.addEventListener('blur', () => {
    keys.clear();
    releasePointer(null);
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  // Images pasted (Ctrl+V with the canvas focused) or dropped on the canvas reach the tool as
  // { type: 'image', bitmap, name, x, y } events.
  const takeImages = async (files, at) => {
    for (const f of files) {
      if (!f || !/^image\//.test(f.type) || f.size > LIVE_MAX_FILE_BYTES) continue;
      try {
        const bitmap = await createImageBitmap(f);
        push({ type: 'image', bitmap, name: f.name || '', ...at });
      } catch (_) {
        toast(`Could not read ${f.name || 'that image'}`);
      }
    }
  };
  onPaste = e => {
    if (document.activeElement !== canvas) return;
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    takeImages(files, { x: mouse.x, y: mouse.y, source: 'paste' });
  };
  document.addEventListener('paste', onPaste);
  canvas.addEventListener('dragover', e => {
    if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) e.preventDefault();
  });
  canvas.addEventListener('drop', e => {
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    canvas.focus();
    takeImages(files, { ...pos(e), source: 'drop' });
  });

  const handleOutput = r => {
    if (typeof r.cursor === 'string' && LIVE_CURSORS.has(r.cursor) && canvas.style.cursor !== r.cursor) {
      canvas.style.cursor = r.cursor;
    }
    if (r.download && r.download.blob.size <= LIVE_MAX_FILE_BYTES) {
      const file = safeLiveFileName(r.download.name, r.download.blob.type, name || 'devhub-image');
      saveBlob(file, r.download.blob);
      toast(`Saved ${file}`);
    }
    if (typeof r.copyText === 'string') {
      Hub.copy(r.copyText);
    } else if (r.copy) {
      const blob = r.copy;
      const ok = typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write;
      (ok ? navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]) : Promise.reject())
        .then(() => toast('Image copied'))
        .catch(() => toast('This browser would not copy the image. Save it instead.'));
    }
    if (r.keep !== undefined && keepKey && typeof indexedDB !== 'undefined') {
      const job =
        r.keep && r.keep.size <= LIVE_MAX_FILE_BYTES
          ? idb.setScoped('tool', `${keepKey}/keep`, r.keep)
          : idb.delScoped('tool', `${keepKey}/keep`, legacyKeepKey(keepKey));
      job.catch(() => {});
    }
  };

  // Pushed ThemeSnapshot via themes.onChange (no DOM probing or polling).
  let snap = themes.snapshot();
  let theme = snap.theme;
  let fontKey = '';
  const fontsIfChanged = list => {
    const key = list.map(f => f.family + f.weight + f.style + f.data.length).join('|');
    if (key === fontKey) return undefined;
    fontKey = key;
    return list;
  };
  let pendingFonts = fontsIfChanged(snap.fonts);
  offTheme = themes.onChange(() => {
    snap = themes.snapshot();
    theme = snap.theme;
    const nextFonts = fontsIfChanged(snap.fonts);
    if (nextFonts) pendingFonts = nextFonts;
  });

  let paused = false;
  let pausedAt = 0;
  let start = performance.now();
  let last = 0;
  let frameNo = 0;
  let fpsCount = 0;
  let fpsT = start;
  const minGap = 1000 / fps - 2;

  const tick = now => {
    if (stopped) return;
    if (!canvas.isConnected) return stop();
    raf = requestAnimationFrame(tick);
    if (paused || session.busy || (last && now - last < minGap)) return;
    const dt = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    const st = getState();
    const fonts = pendingFonts;
    pendingFonts = undefined;
    const info = {
      t: (now - start) / 1000,
      dt,
      frame: frameNo++,
      width,
      height,
      mouse: { ...mouse },
      wheel,
      keys: [...keys],
      events,
      params: st.params,
      input: st.input,
      theme,
    };
    if (fonts) info.fonts = fonts;
    wheel = 0;
    events = [];
    session
      .frame(info)
      .then(r => {
        if (stopped) return;
        fpsCount++;
        const n = performance.now();
        if (n - fpsT >= 500) {
          fpsChip.textContent = `${Math.round((fpsCount * 1000) / (n - fpsT))} fps`;
          fpsCount = 0;
          fpsT = n;
        }
        if (hud.textContent !== r.hud) hud.textContent = r.hud;
        handleOutput(r);
        if (r.stop) {
          stop();
          fpsChip.textContent = 'finished';
          pauseBtn.disabled = true;
        }
      })
      .catch(err => {
        if (stopped) return;
        stop();
        showError(err);
      });
  };

  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    const now = performance.now();
    if (paused) pausedAt = now;
    else {
      start += now - pausedAt;
      last = 0;
    }
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    fpsChip.textContent = paused ? 'paused' : fpsChip.textContent;
  });
  $('.ct-live-full', outBox).addEventListener('click', () => {
    const wrap = $('.ct-canvas-wrap', outBox);
    if (document.fullscreenElement) document.exitFullscreen?.();
    else wrap.requestFullscreen?.().catch(() => {});
    canvas.focus();
  });

  const st = getState();
  const offscreen = canvas.transferControlToOffscreen();
  loadKept(keepKey)
    .then(kept => {
      if (stopped) throw null;
      return session.attach(offscreen, {
        width,
        height,
        params: st.params,
        input: st.input,
        kept,
        theme,
        fonts: (() => {
          const f = pendingFonts;
          pendingFonts = undefined;
          return f;
        })(),
      });
    })
    .then(() => {
      if (stopped) return;
      start = performance.now();
      fpsT = start;
      raf = requestAnimationFrame(tick);
    })
    .catch(err => {
      if (stopped) return;
      stop();
      showError(err);
    });

  return {
    stop,
    get stopped() {
      return stopped;
    },
  };
}
