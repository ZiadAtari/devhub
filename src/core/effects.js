/* =============================================================================
   EFFECT PLUGIN REGISTRY: modular CSS & runtime effect plugins for Style Packs.
   Pure validators & CSS generators live here; heavy DOM runtimes attach via
   `attachEffectRuntime(id, { update, unmount })` so Minimal builds tree-shake them.
   ============================================================================= */
import { clamp, isObj, round } from './lib/guards.js';

const plugins = new Map();

export function registerEffect(plugin) {
  if (!plugin || !plugin.id || typeof plugin.validate !== 'function') {
    throw new Error('Effect plugin needs { id, validate(raw, ctx) }');
  }
  const existing = plugins.get(plugin.id);
  const entry = {
    ...plugin,
    runtime: plugin.runtime || existing?.runtime || null,
  };
  plugins.set(plugin.id, entry);
  return entry;
}

export function unregisterEffect(id) {
  const entry = plugins.get(id);
  if (!entry) return false;
  try {
    entry.runtime?.unmount?.();
  } catch (e) {}
  return plugins.delete(id);
}

export function attachEffectRuntime(id, runtime) {
  const entry = plugins.get(id);
  if (!entry) return false;
  entry.runtime =
    runtime && typeof runtime.update === 'function' && typeof runtime.unmount === 'function' ? runtime : null;
  return true;
}

export function getEffect(id) {
  return plugins.get(id) || null;
}

export function listEffects() {
  return [...plugins.values()];
}

export function effectIds() {
  return [...plugins.keys()];
}

export function validateRegisteredEffects(raw, ctx = {}) {
  const { warn = () => {}, label = 'effects' } = ctx;
  if (!isObj(raw)) {
    warn(`${label} must be an object`);
    return undefined;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const l = `${label}.${k}`;
    if (!isObj(v)) {
      warn(`${l} must be an object`);
      continue;
    }
    const plugin = plugins.get(k);
    if (!plugin) {
      warn(`${label}: unknown effect "${k}" (effects: ${effectIds().join(', ')})`);
      continue;
    }
    const validated = plugin.validate(v, { ...ctx, label: l });
    if (validated) out[k] = validated;
  }
  return out;
}

export function collectEffectZoneLayers(effects = {}, ctx = {}) {
  const zoneLayers = {};
  if (!effects || typeof effects !== 'object') return zoneLayers;
  for (const [id, cfg] of Object.entries(effects)) {
    const plugin = plugins.get(id);
    if (!plugin || typeof plugin.zoneLayers !== 'function' || !cfg) continue;
    const layersByZone = plugin.zoneLayers(cfg, ctx);
    if (!layersByZone || typeof layersByZone !== 'object') continue;
    for (const [zone, layers] of Object.entries(layersByZone)) {
      if (!Array.isArray(layers) || !layers.length) continue;
      zoneLayers[zone] = [...layers, ...(zoneLayers[zone] || [])];
    }
  }
  return zoneLayers;
}

export function buildEffectsCss(effects = {}, ctx = {}) {
  if (ctx.safeMode || !effects || typeof effects !== 'object') return '';
  const vars = [];
  const rules = [];
  for (const [id, cfg] of Object.entries(effects)) {
    const plugin = plugins.get(id);
    if (!plugin || !cfg) continue;
    // Low graphics: an effect contributes only its cheap stand-in (e.g. glass → solid surfaces), or nothing.
    if (ctx.lowGraphics) {
      const c = typeof plugin.lowCss === 'function' ? plugin.lowCss(cfg, ctx) : '';
      if (c) rules.push(c);
      continue;
    }
    if (typeof plugin.vars === 'function') {
      const v = plugin.vars(cfg, ctx);
      if (Array.isArray(v)) vars.push(...v);
    }
    if (typeof plugin.css === 'function') {
      const c = plugin.css(cfg, ctx);
      if (c) rules.push(c);
    }
  }
  const body = [...(vars.length ? [`:root{${vars.join(';')}}`] : []), ...rules].filter(Boolean).join('\n');
  return body ? `@layer effects {\n${body}\n}` : '';
}

export function syncEffectRuntimes(design, ctx = {}) {
  const fx = design?.effects || {};
  for (const plugin of plugins.values()) {
    if (!plugin.runtime) continue;
    const cfg = fx[plugin.id];
    if (cfg && !ctx.safeMode) plugin.runtime.update(cfg, ctx);
    else plugin.runtime.unmount();
  }
}

/* ---------- Built-in Effect Plugins ---------- */

function grainUri(e) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${e.size}' height='${e.size}'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${e.frequency}' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(%23g)' opacity='${e.opacity}'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, '%22')}")`;
}

registerEffect({
  id: 'glow',
  validate(v, { palette, warn, label, checkColor, px, validateTargets }) {
    const e = {
      radius: px(v.radius ?? 12, 0, 48) ?? 12,
      targets: validateTargets(v.targets, warn, `${label}.targets`),
    };
    if (v.color !== undefined && checkColor(v.color, palette, warn, `${label}.color`)) e.color = v.color.trim();
    if (v.strength !== undefined) e.strength = round(clamp(Number(v.strength) || 0, 0, 1));
    if (!e.targets.length) {
      warn(`${label} needs at least one target`);
      return null;
    }
    return e;
  },
  vars(cfg, { palette, compileColor }) {
    const v = [`--fx-glow-radius:${cfg.radius}px`];
    const baseCol = cfg.color ? compileColor(cfg.color, palette) : 'var(--accent)';
    if (cfg.strength !== undefined && cfg.strength < 1) {
      const col =
        cfg.strength <= 0
          ? 'transparent'
          : `color-mix(in srgb, ${baseCol} ${round(cfg.strength * 100, 1)}%, transparent)`;
      v.push(`--fx-glow-color:${col}`);
    } else if (cfg.color) {
      v.push(`--fx-glow-color:${baseCol}`);
    }
    return v;
  },
  css(cfg, { partSelector }) {
    return cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .map(sel => `${sel}{filter:drop-shadow(0 0 var(--fx-glow-radius) var(--fx-glow-color, var(--accent)))}`)
      .join('\n');
  },
});

registerEffect({
  id: 'bloom',
  validate(v, { palette, warn, label, checkColor, px, validateTargets }) {
    const e = {
      radius: px(v.radius ?? 12, 0, 48) ?? 12,
      targets: validateTargets(v.targets, warn, `${label}.targets`),
    };
    if (v.color !== undefined && checkColor(v.color, palette, warn, `${label}.color`)) e.color = v.color.trim();
    if (v.strength !== undefined) e.strength = round(clamp(Number(v.strength) || 0, 0, 1));
    if (!e.targets.length) {
      warn(`${label} needs at least one target`);
      return null;
    }
    return e;
  },
  vars(cfg, { palette, compileColor }) {
    const v = [`--fx-bloom-radius:${cfg.radius}px`];
    const baseCol = cfg.color ? compileColor(cfg.color, palette) : 'var(--accent)';
    if (cfg.strength !== undefined && cfg.strength < 1) {
      const col =
        cfg.strength <= 0
          ? 'transparent'
          : `color-mix(in srgb, ${baseCol} ${round(cfg.strength * 100, 1)}%, transparent)`;
      v.push(`--fx-bloom-color:${col}`);
    } else if (cfg.color) {
      v.push(`--fx-bloom-color:${baseCol}`);
    }
    return v;
  },
  css(cfg, { partSelector }) {
    return cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .map(sel => `${sel}{text-shadow:0 0 var(--fx-bloom-radius) var(--fx-bloom-color, var(--accent))}`)
      .join('\n');
  },
});

registerEffect({
  id: 'grain',
  validate(v, { warn, label, validateTargets, BACKGROUND_ZONES, BLENDS }) {
    const zones = validateTargets(v.zones ?? ['canvas'], warn, `${label}.zones`, Object.keys(BACKGROUND_ZONES));
    if (!zones.length) return null;
    const out = {
      opacity: round(clamp(Number(v.opacity ?? 0.08) || 0, 0, 0.4)),
      size: clamp(Math.round(Number(v.size) || 180), 64, 512),
      frequency: round(clamp(Number(v.frequency ?? 0.8) || 0.8, 0.2, 2)),
      zones,
    };
    if (v.blend !== undefined && BLENDS.includes(v.blend)) out.blend = v.blend;
    return out;
  },
  zoneLayers(cfg) {
    const layer = {
      raw: grainUri(cfg),
      size: cfg.size,
      repeat: 'repeat',
      blend: cfg.blend || 'overlay',
    };
    const out = {};
    for (const z of cfg.zones || []) out[z] = [layer];
    return out;
  },
});

registerEffect({
  id: 'vignette',
  validate(v, { palette, warn, label, checkColor, validateTargets, BACKGROUND_ZONES }) {
    const e = {
      opacity: round(clamp(Number(v.opacity ?? 0.35) || 0, 0, 0.9)),
      zones: validateTargets(v.zones ?? ['canvas'], warn, `${label}.zones`, Object.keys(BACKGROUND_ZONES)),
    };
    if (v.color !== undefined && checkColor(v.color, palette, warn, `${label}.color`)) e.color = v.color.trim();
    return e.zones.length ? e : null;
  },
  zoneLayers(cfg) {
    const col = cfg.color || '#000000';
    const out = {};
    for (const z of cfg.zones || []) {
      out[z] = [
        {
          gradient: {
            type: 'radial',
            shape: 'ellipse',
            at: 'center',
            stops: [{ color: 'transparent', pos: '55%' }, { color: col }],
          },
          opacity: cfg.opacity,
          attachment: z === 'canvas' ? 'local' : undefined,
        },
      ];
    }
    return out;
  },
});

registerEffect({
  id: 'backdrop',
  validate(v, { warn, label, px, validateTargets }) {
    const e = {
      blur: px(v.blur ?? 12, 0, 40) ?? 12,
      targets: validateTargets(v.targets ?? ['modal', 'menu'], warn, `${label}.targets`),
    };
    if (v.saturate !== undefined) e.saturate = round(clamp(Number(v.saturate) || 1, 0.5, 2));
    return e.targets.length ? e : null;
  },
  css(cfg, { partSelector }) {
    const f = `blur(${cfg.blur}px)${cfg.saturate ? ` saturate(${cfg.saturate})` : ''}`;
    return cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .map(sel => `${sel}{backdrop-filter:${f};-webkit-backdrop-filter:${f}}`)
      .join('\n');
  },
  lowCss(cfg, { partSelector }) {
    return cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .map(sel => `${sel}{background-color:var(--panel)}`)
      .join('\n');
  },
});

registerEffect({
  id: 'glass',
  validate(v, { palette, warn, label, checkColor, validateTargets }) {
    const targets = validateTargets(v.targets ?? ['modal', 'menu'], warn, `${label}.targets`);
    if (!targets.length) {
      warn(`${label} needs at least one target`);
      return null;
    }
    const n = (key, def, lo, hi, d = 2) => {
      if (v[key] === undefined) return def;
      const x = Number(v[key]);
      if (!Number.isFinite(x)) {
        warn(`${label}.${key} must be a number (${lo}–${hi})`);
        return def;
      }
      return round(clamp(x, lo, hi), d);
    };
    const e = {
      targets,
      refraction: n('refraction', 48, 0, 120, 1),
      aberration: n('aberration', 6, 0, 24, 1),
      bevel: n('bevel', 18, 2, 64, 1),
      frost: n('frost', 0.5, 0, 12),
      saturate: n('saturate', 1.8, 0.5, 3),
      brightness: n('brightness', 1.02, 0.5, 1.5),
      specular: n('specular', 0.5, 0, 1),
      fallbackBlur: n('fallbackBlur', 20, 0, 40, 1),
    };
    if (v.opaque !== undefined && checkColor(v.opaque, palette, warn, `${label}.opaque`)) e.opaque = v.opaque.trim();
    if (v.scrim !== undefined && checkColor(v.scrim, palette, warn, `${label}.scrim`)) e.scrim = v.scrim.trim();
    if (v.refract !== undefined) {
      if (v.refract === 'overlays' || v.refract === 'all') {
        e.refract = v.refract;
      } else if (Array.isArray(v.refract)) {
        const picked = validateTargets(v.refract, warn, `${label}.refract`, targets);
        if (picked.length) e.refract = picked;
      } else {
        warn(`${label}.refract must be "overlays", "all", or a list of glass target parts`);
      }
    }
    if (v.parts !== undefined) {
      if (!isObj(v.parts)) {
        warn(`${label}.parts must be an object of part: { refraction, aberration, bevel, frost, specular }`);
      } else {
        const parts = {};
        for (const [part, o] of Object.entries(v.parts)) {
          if (!targets.includes(part) || !isObj(o)) {
            warn(`${label}.parts.${part}: not one of the glass targets`);
            continue;
          }
          const sub = {};
          const lim = { refraction: [0, 120], aberration: [0, 24], bevel: [2, 64], frost: [0, 12], specular: [0, 1] };
          for (const [key, val] of Object.entries(o)) {
            const x = Number(val);
            if (!lim[key] || !Number.isFinite(x)) warn(`${label}.parts.${part}.${key} is not allowed`);
            else sub[key] = round(clamp(x, lim[key][0], lim[key][1]));
          }
          if (Object.keys(sub).length) parts[part] = sub;
        }
        if (Object.keys(parts).length) e.parts = parts;
      }
    }
    return e;
  },
  css(cfg, { palette, compileColor, partSelector }) {
    const f = `blur(${cfg.fallbackBlur}px) saturate(${cfg.saturate})`;
    const sel = cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .join(', ');
    if (!sel) return '';
    const rules = [`${sel}{backdrop-filter:${f};-webkit-backdrop-filter:${f}}`];
    if (cfg.targets.includes('modal')) {
      rules.push(
        `.overlay{backdrop-filter:none;-webkit-backdrop-filter:none;background:${cfg.scrim ? compileColor(cfg.scrim, palette) : 'rgba(6, 8, 16, 0.4)'}}`,
      );
    }
    const solid = cfg.opaque ? compileColor(cfg.opaque, palette) : 'var(--panel)';
    rules.push(
      `@media (prefers-reduced-transparency: reduce){${sel}{backdrop-filter:none;-webkit-backdrop-filter:none;background-color:${solid}}}`,
    );
    return rules.join('\n');
  },
  // Without blur, see-through glass makes text unreadable: use the same solid surfaces as reduced transparency.
  lowCss(cfg, { palette, compileColor, partSelector }) {
    const sel = cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .join(', ');
    if (!sel) return '';
    const solid = cfg.opaque ? compileColor(cfg.opaque, palette) : 'var(--panel)';
    const rules = [`${sel}{background-color:${solid}}`];
    if (cfg.targets.includes('modal')) {
      rules.push(`.overlay{background:${cfg.scrim ? compileColor(cfg.scrim, palette) : 'rgba(6, 8, 16, 0.4)'}}`);
    }
    return rules.join('\n');
  },
});

registerEffect({
  id: 'pointer',
  // Runtime in pointer-light.js: --mx/--my (viewport px) on #app, --lx/--ly (px inside) + [data-lit] on the
  // target surface under the pointer. Pack CSS (components or customCss) draws whatever it likes with them.
  validate(v, { warn, label, validateTargets }) {
    const targets = validateTargets(
      v.targets ?? ['card', 'slot', 'smart-input', 'panel', 'button'],
      warn,
      `${label}.targets`,
    );
    return { targets };
  },
  // The properties are registered as non-inheriting, so hand them to the pseudo-elements packs draw with.
  css(cfg, { partSelector }) {
    const lit = cfg.targets
      .map(t => partSelector(t))
      .filter(Boolean)
      .flatMap(sel => sel.split(',').map(s => s.trim()))
      .flatMap(s => [`${s}::before`, `${s}::after`])
      .join(',');
    return ['#app::before,#app::after{--mx:inherit;--my:inherit}', lit ? `${lit}{--lx:inherit;--ly:inherit}` : '']
      .filter(Boolean)
      .join('\n');
  },
});
