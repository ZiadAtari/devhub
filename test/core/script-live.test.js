import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateCustomTool } from '../../src/core/tool-schema.js';
import {
  buildWorkerSource,
  normalizeScriptResult,
  createLiveSession,
  createScriptRunner,
  LIVE_FRAME_TIMEOUT_MS,
} from '../../src/core/tool-worker.js';

// A stand-in for the blob Worker: records what DevHub posts and lets the test answer.
function fakeWorker() {
  const w = {
    posted: [],
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(msg, transfer) {
      w.posted.push({ msg, transfer });
    },
    terminate() {
      w.terminated = true;
    },
    reply(data) {
      w.onmessage?.({ data });
    },
  };
  return w;
}

afterEach(() => vi.useRealTimers());

describe('script tools: slider and colour fields', () => {
  const base = { schemaVersion: 1, id: 'fx', name: 'FX', mode: 'script', code: 'return 1' };

  it('keeps min/max/step on range and number params and fixes bad defaults', () => {
    const res = validateCustomTool({
      ...base,
      params: [
        { key: 'speed', type: 'range', min: 0, max: 3, step: 0.05, default: '1' },
        { key: 'size', type: 'range' },
        { key: 'n', type: 'number', min: '2', step: -1 },
        { key: 'tint', type: 'color', default: '#38D9FF' },
        { key: 'bad', type: 'color', default: 'red' },
      ],
    });
    expect(res.ok).toBe(true);
    const [speed, size, n, tint, bad] = res.tool.params;
    expect(speed).toMatchObject({ type: 'range', min: 0, max: 3, step: 0.05, default: '1' });
    expect(size).toMatchObject({ min: 0, max: 100, default: '0' });
    expect(n).toMatchObject({ min: 2 });
    expect(n.step).toBeUndefined();
    expect(tint.default).toBe('#38D9FF');
    expect(bad.default).toBe('#000000');
  });

  it('rejects a range whose max is not above its min', () => {
    const res = validateCustomTool({ ...base, params: [{ key: 'r', type: 'range', min: 5, max: 5 }] });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/max greater than min/);
  });
});

describe('script tools: canvas and live results', () => {
  it('exposes a canvas helper and the live protocol in the worker source without eval', () => {
    const src = buildWorkerSource('return 1;');
    expect(src).toContain('canvas: (w, h)');
    expect(src).toContain("msg.type === 'attach'");
    expect(src).toContain("msg.type === 'frame'");
    expect(src).toContain('transferToImageBitmap');
    expect(src).not.toMatch(/\bnew Function\b|\beval\(/);
  });

  it('builds worker source that parses', () => {
    // A template-literal escape slip once shipped a worker that could not start; parse it to be sure.
    expect(
      () => new Function(buildWorkerSource('return { live: { width: 8, height: 8, frame() {} } };')),
    ).not.toThrow();
  });

  it('normalizes image and live results', () => {
    const bmp = { width: 4, height: 2 };
    expect(normalizeScriptResult({ image: bmp, caption: 'hi', pixelated: 1 })).toEqual({
      kind: 'image',
      image: bmp,
      caption: 'hi',
      pixelated: true,
    });
    expect(normalizeScriptResult({ live: { width: 320, height: 200, fps: 30, wide: true } })).toEqual({
      kind: 'live',
      live: { width: 320, height: 200, fps: 30, pixelated: false, wide: true, caption: '' },
    });
  });

  it('keeps the worker alive for a live result and hands back a session', () => {
    const w = fakeWorker();
    const runner = createScriptRunner({ workerFactory: () => w });
    const done = vi.fn();
    runner.run({ code: 'x', input: '', params: { a: 1 } }, done);
    w.reply({ ok: true, res: { live: { width: 100, height: 50, fps: 60 } } });
    expect(done).toHaveBeenCalledTimes(1);
    const res = done.mock.calls[0][0];
    expect(res.kind).toBe('live');
    expect(res.live).toMatchObject({ width: 100, height: 50 });
    expect(typeof res.session.frame).toBe('function');
    expect(w.terminated).toBe(false);
    runner.cancel();
    expect(w.terminated).toBe(true);
  });

  it('attaches a canvas, runs one frame at a time and returns the HUD text', async () => {
    const w = fakeWorker();
    const stop = vi.fn();
    const s = createLiveSession(w, () => true, stop);
    const canvas = { offscreen: true };
    const attached = s.attach(canvas, { width: 10 });
    expect(w.posted[0].msg).toMatchObject({ type: 'attach', canvas });
    expect(w.posted[0].transfer).toEqual([canvas]);
    w.reply({ type: 'attached' });
    await attached;

    const f = s.frame({ t: 0.5 });
    expect(s.busy).toBe(true);
    await expect(s.frame({ t: 0.6 })).rejects.toThrow(/already in flight/);
    w.reply({ type: 'frame-done', hud: '42 stars' });
    await expect(f).resolves.toEqual({ hud: '42 stars', stop: false });
    expect(s.busy).toBe(false);
    expect(stop).not.toHaveBeenCalled();
  });

  it('stops the worker when a frame overruns its budget or the script throws', async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const stop = vi.fn();
    const s = createLiveSession(w, () => true, stop);
    const f = s.frame({ t: 0 });
    vi.advanceTimersByTime(LIVE_FRAME_TIMEOUT_MS + 1);
    await expect(f).rejects.toThrow(/took longer than/);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(s.stopped).toBe(true);
    await expect(s.frame({ t: 1 })).rejects.toThrow(/stopped/);

    const w2 = fakeWorker();
    const stop2 = vi.fn();
    const s2 = createLiveSession(w2, () => true, stop2);
    const f2 = s2.frame({ t: 0 });
    w2.reply({ type: 'live-error', error: 'boom' });
    await expect(f2).rejects.toThrow('boom');
    expect(stop2).toHaveBeenCalled();
  });
});

describe('script tools: live outputs', () => {
  it('passes a cursor, a file to save, an image to copy and an image to keep back from a frame', async () => {
    const w = fakeWorker();
    const s = createLiveSession(w, () => true, vi.fn());
    const png = new Blob(['x'], { type: 'image/png' });
    const f = s.frame({ t: 0 });
    w.reply({
      type: 'frame-done',
      hud: '',
      cursor: 'none',
      download: { name: 'a.png', blob: png },
      copy: png,
      keep: png,
    });
    await expect(f).resolves.toEqual({
      hud: '',
      stop: false,
      cursor: 'none',
      download: { name: 'a.png', blob: png },
      copy: png,
      keep: png,
    });
    const g = s.frame({ t: 1 });
    w.reply({ type: 'frame-done', hud: '', download: { name: 'a.png', blob: 'not a blob' }, copy: {}, keep: null });
    await expect(g).resolves.toEqual({ hud: '', stop: false, keep: null });
  });

  it('passes text to copy back from a frame, and drops anything that is not a string', async () => {
    const w = fakeWorker();
    const s = createLiveSession(w, () => true, vi.fn());
    const f = s.frame({ t: 0 });
    w.reply({ type: 'frame-done', hud: '', copyText: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    await expect(f).resolves.toEqual({ hud: '', stop: false, copyText: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    const g = s.frame({ t: 1 });
    w.reply({ type: 'frame-done', hud: '', copyText: { evil: true } });
    await expect(g).resolves.toEqual({ hud: '', stop: false });
  });

  it('reads the active theme snapshot and pack fonts and pushes updates via themes.onChange', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { themes } = await import('../../src/core/themes.js');
    const { readLiveTheme, collectThemeFonts } = await import('../../src/core/custom-tools.js');
    themes.register(JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes/dark.json'), 'utf8')));
    themes.register(JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes/light.json'), 'utf8')));
    themes.init('dark');

    const woff2B64 = 'd09GMgABAAAAAA==';
    const ok = themes.importTheme(
      {
        schemaVersion: 2,
        id: 'snap-pack',
        name: 'Snap Pack',
        colorScheme: 'dark',
        schemes: {
          dark: {
            tokens: { '--bg': '#101218', '--accent': '#38bdf8' },
          },
        },
        fonts: [
          {
            role: 'mono',
            family: 'SnapMono',
            dataUri: `data:font/woff2;base64,${woff2B64}`,
            weight: '400',
            style: 'normal',
          },
        ],
        materials: { radius: { sm: 3, md: 7, lg: 12 } },
      },
      true,
    );
    expect(ok.id).toBe('snap-pack');

    const snap = themes.snapshot();
    for (const k of [
      'bg',
      'bg2',
      'panel',
      'panel2',
      'text',
      'muted',
      'faint',
      'border',
      'border2',
      'accent',
      'accentWeak',
      'onAccent',
      'ok',
      'warn',
      'err',
    ]) {
      expect(snap.theme[k]).toMatch(/^#[0-9a-f]{6,8}$/);
    }
    expect(snap.theme.bg).toBe('#101218');
    expect(snap.theme.accent).toBe('#38bdf8');
    expect(snap.theme.radius).toBe(7);
    expect(snap.theme.mono).toContain('SnapMono');
    expect(snap.fonts).toEqual([{ family: 'SnapMono', data: woff2B64, weight: '400', style: 'normal' }]);

    expect(readLiveTheme()).toEqual(snap.theme);
    expect(collectThemeFonts()).toEqual(snap.fonts);

    const events = [];
    const off = themes.onChange(st => events.push(st.id));
    themes.apply('light', true);
    expect(events).toContain('light');
    expect(readLiveTheme().dark).toBe(false);
    off();
    themes.apply('dark', true);
    expect(events).toEqual(['light']);
    themes.removeTheme('snap-pack');
  });

  it('makes saved file names safe and gives them the right extension', async () => {
    const { safeLiveFileName } = await import('../../src/core/custom-tools.js');
    expect(safeLiveFileName('paint-1.png', 'image/png')).toBe('paint-1.png');
    expect(safeLiveFileName('../../etc/pa:ss', 'image/png')).toBe('etc-pa-ss.png');
    expect(safeLiveFileName('', 'image/jpeg', 'Paint')).toBe('Paint.jpg');
    expect(safeLiveFileName('photo.jpeg', 'image/jpeg')).toBe('photo.jpeg');
    expect(safeLiveFileName('notes.txt', 'text/plain')).toBe('notes.txt');
  });

  it('allows large live tools up to the script size limit', async () => {
    const { MAX_SCRIPT_CODE_CHARS } = await import('../../src/core/tool-schema.js');
    const base = { schemaVersion: 1, id: 'big', name: 'Big', mode: 'script' };
    expect(validateCustomTool({ ...base, code: 'return 1;' + ' '.repeat(100000) }).ok).toBe(true);
    const tooBig = validateCustomTool({ ...base, code: 'x'.repeat(MAX_SCRIPT_CODE_CHARS + 1) });
    expect(tooBig.ok).toBe(false);
    expect(tooBig.error).toMatch(/256 KB/);
  });
});

describe('script tools: field rendering', () => {
  it('renders sliders with a live value readout and colour pickers', async () => {
    const { renderCustomToolView } = await import('../../src/core/custom-tools.js');
    const res = validateCustomTool({
      schemaVersion: 1,
      id: 'tpl-fields',
      name: 'Tpl',
      mode: 'template',
      fields: [
        { key: 'r', type: 'range', min: 1, max: 9, step: 2, default: '3' },
        { key: 'c', type: 'color', default: '#ff6b35' },
      ],
      outputs: [{ template: '{{r}} {{c}}' }],
    });
    const el = document.createElement('div');
    document.body.appendChild(el);
    renderCustomToolView(res.tool, el, {}, { preview: true });
    const range = el.querySelector('input[type="range"]');
    expect(range.getAttribute('min')).toBe('1');
    expect(range.getAttribute('max')).toBe('9');
    expect(range.getAttribute('step')).toBe('2');
    expect(el.querySelector('input[type="color"]').value).toBe('#ff6b35');
    expect(el.querySelector('.ct-out-pre').textContent).toBe('3 #ff6b35');
    range.value = '7';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.querySelector('[data-ct-rv="r"]').textContent).toBe('7');
    expect(el.querySelector('.ct-out-pre').textContent).toBe('7 #ff6b35');
    el.remove();
  });
});
