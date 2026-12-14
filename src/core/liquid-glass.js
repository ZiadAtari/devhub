/* =============================================================================
   LIQUID GLASS: refraction for Style Pack v3 `effects.glass`.
   A Snell's-law displacement map bends whatever sits behind a surface through
   an SVG filter used as `backdrop-filter: url(#id)`, with chromatic aberration,
   frost and a rim specular highlight baked into the same filter.

   - refract: Chromium (backdrop-filter accepts url()); one map + filter per
     distinct surface size, shared by every element of that size.
   - frost:   other browsers; the plain blur + saturate rule from pack-v3.js.
   - opaque:  prefers-reduced-transparency; solid surfaces (CSS in pack-v3.js).

 * The map maths is pure and exported for tests; the runtime needs a DOM.
 * ============================================================================= */
import { attachEffectRuntime } from './effects.js';

/* ---------- Displacement map (pure) ---------- */

/** Signed distance to a rounded box centred at the origin. < 0 inside. */
export function sdRoundedBox(px, py, halfW, halfH, r) {
  const qx = Math.abs(px) - halfW + r;
  const qy = Math.abs(py) - halfH + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return inside + outside - r;
}

/** Squircle-dome slope -> Snell's-law bend (n = 1.5). x = 0 at the rim, 1 at the flat top. */
export function bendFromDepth(x) {
  const u = 1 - Math.min(1, Math.max(0, x));
  const denom = (1 - u ** 4) ** 0.75;
  if (denom < 1e-6) return 0;
  const thetaI = Math.atan(Math.min(u ** 3 / denom, 8));
  const sinT = Math.sin(thetaI) / 1.5;
  if (sinT >= 1) return Math.sin(thetaI);
  return Math.sin(thetaI - Math.asin(sinT));
}

/**
 * RGBA displacement map for a rounded box.
 * R = horizontal bend, G = vertical bend (128 = none), B = rim specular, A = shape mask.
 * The bend is the gradient of the integrated dome height, so it is computed directly as
 * bend(depth) along the inward normal: only the rim band does any work, the flat top is neutral.
 */
export function computeDisplacementMap({ width, height, radius, bevel, gain = 1.35, light = { x: -0.55, y: -0.85 } }) {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const halfW = W / 2;
  const halfH = H / 2;
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const b = Math.max(1, Math.min(bevel, halfW, halfH));
  const ll = Math.hypot(light.x, light.y) || 1;
  const lx = light.x / ll;
  const ly = light.y / ll;
  const n = Math.max(1, Math.ceil(b));
  const bendTable = new Float32Array(n + 2);
  for (let d = 0; d <= n + 1; d++) bendTable[d] = bendFromDepth(d / n);
  const data = new Uint8ClampedArray(W * H * 4);

  for (let y = 0; y < H; y++) {
    const py = y - halfH + 0.5;
    const ay = Math.abs(py);
    const sy = py < 0 ? -1 : 1;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) << 2;
      const px = x - halfW + 0.5;
      const ax = Math.abs(px);
      const qx = ax - halfW + r;
      const qy = ay - halfH + r;
      // Signed distance and its outward normal, inline (hot loop).
      let d;
      let nx;
      let ny;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy);
        d = len - r;
        nx = (qx / (len || 1)) * (px < 0 ? -1 : 1);
        ny = (qy / (len || 1)) * sy;
      } else if (qx > qy) {
        d = qx - r;
        nx = px < 0 ? -1 : 1;
        ny = 0;
      } else {
        d = qy - r;
        nx = 0;
        ny = sy;
      }
      if (d > 0) {
        data[i] = data[i + 1] = data[i + 2] = 128;
        data[i + 3] = 0;
        continue;
      }
      const depth = -d;
      data[i + 3] = 255;
      if (depth >= b) {
        data[i] = data[i + 1] = 128;
        data[i + 2] = 0;
        continue;
      }
      // Depth grows inwards, so the height gradient points along -normal.
      const f = depth * (n / b);
      const k = Math.floor(f);
      const bend = bendTable[k] + (bendTable[k + 1] - bendTable[k]) * (f - k);
      const dx = Math.max(-1, Math.min(1, -nx * bend * gain));
      const dy = Math.max(-1, Math.min(1, -ny * bend * gain));
      const dot = nx * lx + ny * ly;
      const rim = 1 - depth / b;
      const spec = (Math.max(0, dot) + Math.max(0, -dot) * 0.35) * rim * rim;
      data[i] = 128 + dx * 127;
      data[i + 1] = 128 + dy * 127;
      data[i + 2] = Math.round(spec * 255);
    }
  }
  return { data, width: W, height: H };
}

/* ---------- SVG filter (pure) ---------- */

const num = (v, d = 3) => Number(Number(v).toFixed(d));

/** The <filter> element for one map. o: { id, mapUrl, width, height, scale, aberration, frost, specular }. */
export function buildFilterMarkup(o) {
  const scale = Math.max(0, o.scale);
  const ab = Math.max(0, Math.min(o.aberration, scale));
  const pad = Math.ceil(scale + ab + 4);
  const px = (pad / Math.max(1, o.width)) * 100;
  const py = (pad / Math.max(1, o.height)) * 100;
  const region = `x="-${num(px)}%" y="-${num(py)}%" width="${num(100 + 2 * px)}%" height="${num(100 + 2 * py)}%"`;
  const url = String(o.mapUrl).replace(/"/g, '%22');
  const map = `<feImage href="${url}" x="0" y="0" width="${o.width}" height="${o.height}" preserveAspectRatio="none" result="map"/>`;
  const disp = (s, res) =>
    `<feDisplacementMap in="SourceGraphic" in2="map" scale="${num(s, 2)}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
  const body =
    ab <= 0
      ? disp(scale, 'rgb')
      : [
          disp(scale + ab, 'dr'),
          '<feColorMatrix in="dr" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/>',
          disp(scale, 'dg'),
          '<feColorMatrix in="dg" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/>',
          disp(scale - ab, 'db'),
          '<feColorMatrix in="db" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/>',
          '<feBlend in="r" in2="g" mode="screen" result="rg"/>',
          '<feBlend in="rg" in2="b" mode="screen" result="rgb"/>',
        ].join('');
  const frost = `<feGaussianBlur in="rgb" stdDeviation="${num(Math.max(0, o.frost), 2)}" result="lens"/>`;
  const spec =
    o.specular > 0
      ? `<feColorMatrix in="map" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 ${num(o.specular)} 0 0" result="hl"/><feComposite in="hl" in2="lens" operator="over"/>`
      : '';
  return `<filter id="${o.id}" color-interpolation-filters="sRGB" ${region}>${map}${body}${frost}${spec}</filter>`;
}

/** Backdrop-filter value for refract mode. */
export function refractBackdrop(id, cfg) {
  const parts = [`url(#${id})`];
  if (cfg.saturate && cfg.saturate !== 1) parts.push(`saturate(${cfg.saturate})`);
  if (cfg.brightness && cfg.brightness !== 1) parts.push(`brightness(${cfg.brightness})`);
  return parts.join(' ');
}

/** Pick a render mode from the environment. env: { reducedTransparency, userAgent, supportsUrl }. */
export function pickGlassMode(env) {
  if (env.reducedTransparency) return 'opaque';
  const ua = env.userAgent || '';
  const chromium = /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\/|FxiOS/.test(ua);
  return chromium && env.supportsUrl ? 'refract' : 'frost';
}

/* ---------- Runtime (DOM) ---------- */

// Lenses at once. Only on-screen surfaces count, so a pack can refract a whole grid of cards and
// still pay for just the ones in view. Off-screen and over-budget surfaces keep the frost rule.
const MAX_ELEMENTS = 48;
const MAX_CANDIDATES = 400;
const MAX_MAP_PIXELS = 1800 * 1100;
const SVG_NS = 'http://www.w3.org/2000/svg';
export const OVERLAY_GLASS_PARTS = new Set(['modal', 'menu', 'toast']);

let state = null;

export function selectRefractParts(cfg, parts = []) {
  if (!Array.isArray(parts) || !parts.length) return [];
  const refract = cfg?.refract;
  let chosen;
  if (Array.isArray(refract)) {
    const allow = new Set(refract);
    chosen = parts.filter(p => allow.has(p.part));
  } else if (refract === 'all') {
    chosen = parts.slice();
  } else {
    chosen = parts.filter(p => OVERLAY_GLASS_PARTS.has(p.part));
  }
  return [
    ...chosen.filter(p => OVERLAY_GLASS_PARTS.has(p.part)),
    ...chosen.filter(p => !OVERLAY_GLASS_PARTS.has(p.part)),
  ];
}

function glassSig(cfg, parts, mode, safeMode) {
  return JSON.stringify({ mode, safeMode: Boolean(safeMode), parts, cfg });
}

function envNow() {
  const w = typeof window !== 'undefined' ? window : null;
  let supportsUrl = false;
  try {
    supportsUrl =
      typeof CSS !== 'undefined' &&
      Boolean(CSS.supports) &&
      (CSS.supports('backdrop-filter', 'url(#x)') || CSS.supports('-webkit-backdrop-filter', 'url(#x)'));
  } catch (e) {}
  return {
    reducedTransparency: Boolean(w?.matchMedia?.('(prefers-reduced-transparency: reduce)').matches),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    supportsUrl,
  };
}

function defsRoot() {
  let svg = document.getElementById('dh-lg-defs');
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'dh-lg-defs';
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;left:-9px;top:-9px';
    document.body.appendChild(svg);
  }
  return svg;
}

async function mapToUrl(map) {
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(new ImageData(map.data, map.width, map.height), 0, 0);
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
  const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
  // Decode before the filter attaches, so the first frame is not a flat pass-through.
  await new Promise(res => {
    const img = new Image();
    img.onload = img.onerror = () => res();
    img.src = url;
  });
  return url;
}

function radiusOf(el, w, h) {
  const v = getComputedStyle(el).borderTopLeftRadius || '0';
  const n = parseFloat(v) || 0;
  return v.trim().endsWith('%') ? (n / 100) * Math.min(w, h) : n;
}

function lensFor(st, cfg, w, h, r, part) {
  const minSide = Math.min(w, h);
  const bevel = Math.max(2, Math.min(cfg.bevel, minSide / 2));
  // Small controls get a gentler lens so labels stay put and the rim still reads.
  const scale = Math.min(cfg.refraction, Math.max(6, minSide * 0.9));
  const key = lensKey(w, h, r, part, st);
  let lens = st.lenses.get(key);
  if (lens) return lens;
  lens = { key, id: `dh-lg-${++st.seq}`, users: 0, ready: false, url: '', node: null };
  st.lenses.set(key, lens);
  const gen = st.gen;
  (async () => {
    const map = computeDisplacementMap({ width: w, height: h, radius: r, bevel });
    const url = await mapToUrl(map);
    if (gen !== st.gen || !st.lenses.has(key) || !url) {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      return;
    }
    lens.url = url;
    const g = document.createElementNS(SVG_NS, 'g');
    g.innerHTML = buildFilterMarkup({
      id: lens.id,
      mapUrl: url,
      width: w,
      height: h,
      scale,
      aberration: Math.min(cfg.aberration, scale / 2),
      frost: cfg.frost,
      specular: cfg.specular,
    });
    defsRoot().appendChild(g);
    lens.node = g;
    lens.ready = true;
    for (const [el, rec] of st.els) if (rec.key === key) paintEl(st, el, rec);
  })();
  return lens;
}

/** Elements of one size and effective lens parameters share a lens across repaints. */
function lensKey(w, h, r, part, st) {
  const c = cfgFor(st, part);
  return `${w}x${h}r${Math.round(r)}:${c.refraction}|${c.aberration}|${c.bevel}|${c.frost}|${c.specular}`;
}

function cfgFor(st, part) {
  const o = st.cfg.parts?.[part];
  return o ? { ...st.cfg, ...o } : st.cfg;
}

function paintEl(st, el, rec) {
  const lens = st.lenses.get(rec.key);
  if (!lens?.ready) return;
  const v = refractBackdrop(lens.id, st.cfg);
  el.style.setProperty('backdrop-filter', v);
  el.style.setProperty('-webkit-backdrop-filter', v);
  el.dataset.glass = 'refract';
}

function release(st, el) {
  const rec = st.els.get(el);
  if (!rec) return;
  st.els.delete(el);
  st.ro?.unobserve(el);
  el.style.removeProperty('backdrop-filter');
  el.style.removeProperty('-webkit-backdrop-filter');
  delete el.dataset.glass;
  const lens = st.lenses.get(rec.key);
  if (lens && --lens.users <= 0) dropLensSoon(st, lens);
}

function dropLensSoon(st, lens) {
  setTimeout(() => {
    if (lens.users > 0 || st.lenses.get(lens.key) !== lens) return;
    st.lenses.delete(lens.key);
    lens.node?.remove();
    if (lens.url.startsWith('blob:')) URL.revokeObjectURL(lens.url);
  }, 4000);
}

function measure(st, el, box, forcePaint = false) {
  const w = Math.round(box ? box.inlineSize : el.offsetWidth);
  const h = Math.round(box ? box.blockSize : el.offsetHeight);
  const rec = st.els.get(el);
  if (!rec) return;
  if (w < 8 || h < 8 || w * h > MAX_MAP_PIXELS) {
    // Hidden, tiny or huge: keep the frosted fallback for this one.
    if (rec.key) {
      const old = st.lenses.get(rec.key);
      if (old && --old.users <= 0) dropLensSoon(st, old);
      rec.key = '';
    }
    el.style.removeProperty('backdrop-filter');
    el.style.removeProperty('-webkit-backdrop-filter');
    el.dataset.glass = 'frost';
    return;
  }
  const r = radiusOf(el, w, h);
  const key = lensKey(w, h, r, rec.part, st);
  if (key === rec.key) {
    if (forcePaint) paintEl(st, el, rec);
    return;
  }
  const prev = rec.key ? st.lenses.get(rec.key) : null;
  const lens = lensFor(st, cfgFor(st, rec.part), w, h, r, rec.part);
  lens.users++;
  rec.key = key;
  if (prev && prev !== lens && --prev.users <= 0) dropLensSoon(st, prev);
  // While a new size is being built the old lens stays (slightly off) rather than flashing flat.
  paintEl(st, el, rec);
}

function scan(st) {
  st.scanQueued = false;
  if (!st.parts.length || (typeof document !== 'undefined' && document.hidden)) return;
  // Candidates in priority order (overlays first, then the pack's target order). Only the ones on
  // screen get a lens (see assign), so a long grid of cards doesn't spend the budget off screen.
  const cands = new Map();
  for (const { part, sel } of st.parts) {
    for (const el of document.querySelectorAll(sel)) {
      if (cands.size >= MAX_CANDIDATES) break;
      if (!cands.has(el)) cands.set(el, part);
    }
  }
  for (const el of Array.from(st.cands.keys())) {
    if (!cands.has(el) || !el.isConnected) {
      st.io?.unobserve(el);
      st.onScreen.delete(el);
    }
  }
  for (const el of cands.keys()) if (!st.cands.has(el)) st.io?.observe(el);
  st.cands = cands;
  assign(st);
}

/** Give lenses to the first MAX_ELEMENTS candidates that are on (or near) the screen. */
function assign(st) {
  st.assignQueued = false;
  const active = new Map();
  // Under an open dialog the page sits behind the scrim: its surfaces keep their frost rule and only
  // the dialog's own glass refracts. Saves a displacement pass per frame while typing in a ticket.
  const dialog = typeof document !== 'undefined' ? document.querySelector('.overlay') : null;
  for (const [el, part] of st.cands) {
    if (active.size >= MAX_ELEMENTS) break;
    if (dialog && !OVERLAY_GLASS_PARTS.has(part) && !dialog.contains(el)) continue;
    // Without IntersectionObserver every candidate counts as on screen.
    if (!st.io || st.onScreen.has(el)) active.set(el, part);
  }
  for (const el of Array.from(st.els.keys())) if (!active.has(el) || !el.isConnected) release(st, el);
  for (const [el, part] of active) {
    const existing = st.els.get(el);
    if (existing) {
      existing.part = part;
      continue;
    }
    st.els.set(el, { key: '', part });
    st.ro?.observe(el, { box: 'border-box' });
  }
}

function queueAssign(st) {
  if (st.assignQueued || st.scanQueued) return;
  st.assignQueued = true;
  requestAnimationFrame(() => st === state && st.assignQueued && assign(st));
}

function queueScan(st) {
  if (st.scanQueued) return;
  st.scanQueued = true;
  requestAnimationFrame(() => st === state && scan(st));
}

function mutationAffectsGlass(st, records) {
  if (!st.combinedSel) return false;
  for (const rec of records) {
    for (const list of [rec.addedNodes, rec.removedNodes]) {
      for (const node of list) {
        if (!node || node.nodeType !== 1) continue;
        if (node.id === 'dh-lg-defs' || node.closest?.('#dh-lg-defs')) continue;
        if (
          st.cands.has(node) ||
          node.matches?.('.overlay') ||
          node.matches?.(st.combinedSel) ||
          node.querySelector?.(st.combinedSel)
        ) {
          return true;
        }
        for (const tracked of st.els.keys()) {
          if (node.contains?.(tracked)) return true;
        }
      }
    }
  }
  return false;
}

function attachRefractObservers(st) {
  if (!st.parts.length || typeof ResizeObserver === 'undefined') return;
  if (!st.ro) {
    st.ro = new ResizeObserver(entries => {
      if (st !== state || (typeof document !== 'undefined' && document.hidden)) return;
      for (const e of entries) measure(st, e.target, e.borderBoxSize?.[0]);
    });
  }
  if (!st.io && typeof IntersectionObserver !== 'undefined') {
    // A margin so cards scrolling in already have their lens when they appear.
    st.io = new IntersectionObserver(
      entries => {
        if (st !== state) return;
        for (const e of entries) {
          if (e.isIntersecting) st.onScreen.add(e.target);
          else st.onScreen.delete(e.target);
        }
        queueAssign(st);
      },
      { rootMargin: '200px' },
    );
    for (const el of st.cands.keys()) st.io.observe(el);
  }
  if (!st.mo) {
    st.mo = new MutationObserver(records => {
      if (st !== state || (typeof document !== 'undefined' && document.hidden)) return;
      if (mutationAffectsGlass(st, records)) queueScan(st);
    });
    st.mo.observe(document.body, { childList: true, subtree: true });
  }
  if (!st.onVis) {
    st.onVis = () => {
      if (st === state && !document.hidden) queueScan(st);
    };
    document.addEventListener('visibilitychange', st.onVis);
  }
}

/** Tear down every lens, observer and inline style. */
export function stopLiquidGlass() {
  const st = state;
  state = null;
  if (typeof document === 'undefined') return;
  if (st) {
    st.gen++;
    st.mo?.disconnect();
    st.ro?.disconnect();
    st.io?.disconnect();
    st.mq?.removeEventListener?.('change', st.onMq);
    if (st.onVis) document.removeEventListener('visibilitychange', st.onVis);
    for (const el of Array.from(st.els.keys())) release(st, el);
    for (const lens of st.lenses.values()) {
      lens.node?.remove();
      if (lens.url.startsWith('blob:')) URL.revokeObjectURL(lens.url);
    }
  }
  document.getElementById('dh-lg-defs')?.remove();
  delete document.documentElement.dataset.glass;
}

/**
 * Start (or restart) refraction for a validated `effects.glass` block.
 * parts: [{ part, sel }] for the target parts, in priority order. Returns the mode in use.
 */
export function startLiquidGlass(cfg, parts, opts = {}) {
  stopLiquidGlass();
  if (typeof document === 'undefined' || !cfg || !parts?.length || opts.safeMode) return 'off';
  const mode = pickGlassMode(opts.env || envNow());
  const refractParts = selectRefractParts(cfg, parts);
  const root = document.documentElement;
  root.dataset.glass = mode;
  const mq = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
  const st = {
    cfg,
    allParts: parts,
    parts: refractParts,
    combinedSel: refractParts.map(p => p.sel).join(', '),
    mode,
    sig: glassSig(cfg, refractParts, mode, opts.safeMode),
    els: new Map(),
    cands: new Map(),
    onScreen: new Set(),
    lenses: new Map(),
    seq: 0,
    gen: 1,
    scanQueued: false,
    mq,
    onMq: () => startLiquidGlass(state ? state.cfg : cfg, state ? state.allParts : parts, { safeMode: opts.safeMode }),
  };
  state = st;
  mq?.addEventListener?.('change', st.onMq);
  if (mode !== 'refract' || !refractParts.length || typeof ResizeObserver === 'undefined') return mode;

  attachRefractObservers(st);
  scan(st);
  return mode;
}

/**
 * Incrementally update refraction across repaints, keeping existing displacement lenses
 * when config and part sizes match.
 */
export function updateLiquidGlass(cfg, parts, opts = {}) {
  if (typeof document === 'undefined' || !cfg || !parts?.length || opts.safeMode) {
    stopLiquidGlass();
    return 'off';
  }
  const mode = pickGlassMode(opts.env || envNow());
  const refractParts = selectRefractParts(cfg, parts);
  const sig = glassSig(cfg, refractParts, mode, opts.safeMode);
  if (state && state.mode === mode && state.sig === sig) {
    return mode;
  }
  if (state && state.mode === 'refract' && mode === 'refract') {
    const st = state;
    st.cfg = cfg;
    st.allParts = parts;
    st.parts = refractParts;
    st.combinedSel = refractParts.map(p => p.sel).join(', ');
    st.sig = sig;
    if (!refractParts.length || typeof ResizeObserver === 'undefined') {
      st.mo?.disconnect();
      st.mo = null;
      st.ro?.disconnect();
      st.ro = null;
      st.io?.disconnect();
      st.io = null;
      st.cands = new Map();
      st.onScreen.clear();
      for (const el of Array.from(st.els.keys())) release(st, el);
      return mode;
    }
    attachRefractObservers(st);
    scan(st);
    for (const el of Array.from(st.els.keys())) measure(st, el, null, true);
    return mode;
  }
  return startLiquidGlass(cfg, parts, opts);
}

/** For tests and diagnostics. */
export function liquidGlassStats() {
  if (!state) return { mode: 'off', elements: 0, lenses: 0 };
  return {
    mode: document.documentElement.dataset.glass || 'off',
    elements: state.els.size,
    lenses: state.lenses.size,
    ready: Array.from(state.lenses.values()).filter(l => l.ready).length,
  };
}

/** Register the live Liquid Glass SVG refraction runtime as the `glass` effect plugin runtime. */
export function initLiquidGlassFeature() {
  attachEffectRuntime('glass', {
    update: (cfg, ctx) => updateLiquidGlass(cfg, ctx.partQueryList(cfg.targets), { safeMode: ctx.safeMode }),
    unmount: stopLiquidGlass,
  });
}
