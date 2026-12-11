/* =============================================================================
   CUSTOM TOOLS: zero-CLI runtime tool registry, DevHub.data persistence,
   3-way sync reconciliation, local-only script trust, and 4-mode renderer.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, hlJSON, debounce } from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, download, confirmDialog } from './ui.js';
import { store, data } from './storage.js';
import { renderCheatSheet, cheatPaletteSource } from '../lib/cheats-ui.js';
import {
  PIPELINE_OPS,
  TOOL_SCHEMA_VERSION,
  renderTemplate,
  runPipeline,
  sha256Hex,
  slugifyToolId,
  validateCustomTool,
  validateToolPack,
} from './tool-schema.js';
import { createScriptRunner } from './tool-worker.js';

export const CUSTOM_TOOLS_DATA_KEY = 'custom-tools';
export const CUSTOM_TOOL_TRUST_KEY = 'custom-tool-trust';
export const BUILTIN_TOOL_KIND = 'devhub-builtin-tool';

// A tool JSON that points at a built-in tool ({ kind: 'devhub-builtin-tool', id }), or null.
export function parseBuiltinToolRef(text) {
  let obj;
  try {
    obj = typeof text === 'string' ? JSON.parse(text) : text;
  } catch (e) {
    return null;
  }
  return obj && obj.kind === BUILTIN_TOOL_KIND && typeof obj.id === 'string' && obj.id ? obj : null;
}

let initialized = false;
let offDataSub = null;
const registeredSpecs = new Map();

function builtinIdSet() {
  const s = new Set(['home']);
  for (const t of Hub.tools) {
    if (t.builtin) s.add(t.id);
  }
  for (const t of Hub.removedBuiltinTools?.() || []) {
    s.add(t.id);
  }
  return s;
}

function readRawItems() {
  const doc = data.get(CUSTOM_TOOLS_DATA_KEY, null);
  return doc && Array.isArray(doc.items) ? doc.items : [];
}

function readTrustMap() {
  const m = store.get(CUSTOM_TOOL_TRUST_KEY, {});
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}

function writeTrustMap(map) {
  store.set(CUSTOM_TOOL_TRUST_KEY, map);
}

function toSheets(spec) {
  const sheets = {};
  for (const sec of spec.sections || []) {
    sheets[sec.id] = [sec.name, sec.rows.map(r => [r.title, r.command, r.note || ''])];
  }
  return sheets;
}

function defaultValuesForFields(fields, inputText) {
  const vals = {};
  let injected = false;
  for (const f of fields || []) {
    if (f.type === 'checkbox') {
      vals[f.key] = Boolean(f.default);
    } else if (inputText != null && !injected && (f.type === 'textarea' || f.type === 'text')) {
      vals[f.key] = String(inputText);
      injected = true;
    } else if (f.type === 'select' && f.options && f.options.length) {
      vals[f.key] = f.default && f.options.includes(f.default) ? f.default : f.options[0];
    } else {
      vals[f.key] = f.default ?? '';
    }
  }
  return vals;
}

function renderFieldInputs(container, fields, values, onChange) {
  if (!fields || !fields.length) {
    container.innerHTML = '<div class="muted" style="font-size:12.5px">No input fields configured.</div>';
    return;
  }
  container.innerHTML = fields
    .map(f => {
      const val = values[f.key];
      if (f.type === 'checkbox') {
        return `<label class="check ct-field"><input type="checkbox" data-ct-f="${esc(f.key)}" ${val ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
      }
      if (f.type === 'select') {
        const opts = f.options || [];
        return `<div class="ct-field"><label class="field-lbl">${esc(f.label)}</label><select class="input sm" data-ct-f="${esc(f.key)}">${opts.map(o => `<option value="${esc(o)}"${val === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
      }
      if (f.type === 'textarea') {
        return `<div class="ct-field"><label class="field-lbl">${esc(f.label)}</label><textarea class="input mono" rows="4" data-ct-f="${esc(f.key)}" placeholder="${esc(f.placeholder || '')}">${esc(val ?? '')}</textarea></div>`;
      }
      const typeAttr = f.type === 'number' ? 'number' : 'text';
      return `<div class="ct-field"><label class="field-lbl">${esc(f.label)}</label><input type="${typeAttr}" class="input sm" data-ct-f="${esc(f.key)}" value="${esc(val ?? '')}" placeholder="${esc(f.placeholder || '')}"></div>`;
    })
    .join('');

  for (const f of fields) {
    if (f.type === 'select') {
      const selEl = $(`[data-ct-f="${CSS.escape(f.key)}"]`, container);
      if (selEl && values[f.key] !== undefined) selEl.value = values[f.key];
    }
  }

  const syncVal = target => {
    const k = target.dataset.ctF;
    if (!k) return;
    values[k] = target.type === 'checkbox' ? target.checked : target.value;
    onChange();
  };
  container.oninput = e => {
    if (e.target.dataset && e.target.dataset.ctF && e.target.tagName !== 'SELECT' && e.target.type !== 'checkbox') {
      syncVal(e.target);
    }
  };
  container.onchange = e => {
    if (e.target.dataset && e.target.dataset.ctF) syncVal(e.target);
  };
}

function handoffButtonsHtml() {
  const btns = [];
  if (Hub.has('json'))
    btns.push(`<button type="button" class="btn ghost sm" data-ct-send="json">Send to JSON</button>`);
  if (Hub.has('diff'))
    btns.push(`<button type="button" class="btn ghost sm" data-ct-send="diff">Send to Diff</button>`);
  return btns.join('');
}

function wireHandoff(root, getText) {
  $$('[data-ct-send]', root).forEach(btn => {
    btn.addEventListener('click', () => {
      const text = getText();
      if (!text) return toast('Nothing to send', 'error');
      Hub.send(btn.dataset.ctSend, text);
    });
  });
}

function renderTemplateMode(spec, el, ctx) {
  const vals = defaultValuesForFields(spec.fields, ctx.input);
  let outIdx = 0;
  const outputs = spec.outputs || [];

  el.innerHTML = `<div class="split">
    <div class="panel">
      <div class="panel-head"><h3>Inputs</h3></div>
      <div class="ct-fields"></div>
    </div>
    <div class="panel">
      <div class="panel-head">
        <h3>Output</h3>
        <div class="spacer"></div>
        ${outputs.length > 1 ? `<div class="seg ct-out-tabs">${outputs.map((o, i) => `<button type="button" data-ct-ot="${i}" class="${i === 0 ? 'on' : ''}">${esc(o.label)}</button>`).join('')}</div>` : ''}
      </div>
      <pre class="code ct-out-pre" style="min-height:180px"></pre>
      <div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap">
        <button type="button" class="btn sm primary ct-copy">${icon('copy', 14)} Copy</button>
        ${handoffButtonsHtml()}
      </div>
    </div>
  </div>`;

  const pre = $('.ct-out-pre', el);
  const paint = () => {
    const cur = outputs[outIdx] || outputs[0];
    pre.textContent = cur ? renderTemplate(cur.template, vals) : '';
  };
  renderFieldInputs($('.ct-fields', el), spec.fields, vals, paint);
  paint();

  $('.ct-out-tabs', el)?.addEventListener('click', e => {
    const b = e.target.closest('[data-ct-ot]');
    if (!b) return;
    outIdx = Number(b.dataset.ctOt) || 0;
    $$('[data-ct-ot]', el).forEach(x => x.classList.toggle('on', Number(x.dataset.ctOt) === outIdx));
    paint();
  });
  $('.ct-copy', el).addEventListener('click', () => Hub.copy(pre.textContent));
  wireHandoff(el, () => pre.textContent);
}

function renderPipelineMode(spec, el, ctx) {
  const steps = (spec.steps || []).map(s => ({ ...s }));
  const initialInput = ctx.input != null ? String(ctx.input) : spec.sampleInput || '';

  el.innerHTML = `<div class="panel" style="margin-bottom:12px;padding:10px 14px">
    <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <span class="faint" style="font-size:12px;font-weight:600">Steps</span>
      <div class="ct-step-pills" style="display:flex;gap:5px;flex-wrap:wrap">${steps
        .map(
          (s, i) =>
            `<button type="button" class="btn sm${s.enabled !== false ? ' primary' : ' ghost'}" data-ct-step="${i}" title="Toggle step">${i + 1}. ${esc(PIPELINE_OPS[s.op]?.label || s.op)}</button>`,
        )
        .join('')}</div>
    </div>
  </div>
  <div class="io">
    <div class="panel">
      <div class="panel-head"><h3>Input</h3><div class="spacer"></div><span class="faint ct-in-meta" style="font-size:12px"></span></div>
      <textarea class="input mono ct-pipe-in" spellcheck="false" placeholder="Paste or type input…"></textarea>
    </div>
    <div class="panel">
      <div class="panel-head"><h3>Output</h3><div class="spacer"></div><span class="faint ct-out-meta" style="font-size:12px"></span></div>
      <pre class="code ct-pipe-out" style="min-height:260px"></pre>
      <div class="ct-pipe-err" style="margin-top:8px"></div>
      <div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap">
        <button type="button" class="btn sm primary ct-copy">${icon('copy', 14)} Copy</button>
        ${handoffButtonsHtml()}
      </div>
    </div>
  </div>`;

  const inp = $('.ct-pipe-in', el);
  const out = $('.ct-pipe-out', el);
  const errBox = $('.ct-pipe-err', el);
  const inMeta = $('.ct-in-meta', el);
  const outMeta = $('.ct-out-meta', el);
  inp.value = initialInput;

  const paint = () => {
    const raw = inp.value;
    inMeta.textContent = `${raw.length} chars`;
    const res = runPipeline(raw, steps);
    if (!res.ok) {
      out.textContent = '';
      outMeta.textContent = 'Error';
      errBox.innerHTML = `<div class="msg err">Step ${res.failedStep + 1} failed: ${esc(res.error)}</div>`;
      return;
    }
    errBox.innerHTML = '';
    out.textContent = res.output;
    outMeta.textContent = `${res.output.length} chars`;
  };

  inp.addEventListener('input', paint);
  $('.ct-step-pills', el).addEventListener('click', e => {
    const b = e.target.closest('[data-ct-step]');
    if (!b) return;
    const idx = Number(b.dataset.ctStep);
    steps[idx].enabled = steps[idx].enabled === false;
    b.className = `btn sm${steps[idx].enabled ? ' primary' : ' ghost'}`;
    paint();
  });
  $('.ct-copy', el).addEventListener('click', () => Hub.copy(out.textContent));
  wireHandoff(el, () => out.textContent);
  paint();
}

function renderScriptResult(outBox, res) {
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
    outBox.innerHTML = `<table class="tbl"><thead><tr>${res.table.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.table.rows.map(r => `<tr>${r.map(c => `<td class="mono">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return [res.table.cols.join('\t'), ...res.table.rows.map(r => r.join('\t'))].join('\n');
  }
  if (res.kind === 'findings') {
    const cls = lvl => (lvl === 'err' ? 'err' : lvl === 'warn' ? 'warn' : lvl === 'ok' ? 'ok' : '');
    outBox.innerHTML = res.findings.length
      ? res.findings.map(f => `<div class="msg ${cls(f.level)}" style="margin-bottom:6px">${esc(f.msg)}</div>`).join('')
      : '<div class="muted">No findings.</div>';
    return res.findings.map(f => `[${f.level}] ${f.msg}`).join('\n');
  }
  if (res.kind === 'json') {
    outBox.innerHTML = `<pre class="code">${hlJSON(res.output)}</pre>`;
    return res.output;
  }
  outBox.innerHTML = `<pre class="code">${esc(res.output)}</pre>`;
  return res.output;
}

function renderScriptMode(spec, el, ctx, { preview = false } = {}) {
  const trusted = preview || customTools.isTrusted(spec);
  if (!trusted) {
    el.innerHTML = `<div class="narrow"><div class="panel">
      <div class="panel-head"><h3>Review Sandboxed Script Before Running</h3><span class="chip warn">Untrusted</span></div>
      <p class="muted" style="margin:0 0 10px">This script tool arrived via import or sync. Scripts run inside an isolated Web Worker with no DOM, storage, or network access, but you should review the code before enabling it.</p>
      <pre class="code" style="max-height:240px;margin-bottom:12px">${esc(spec.code)}</pre>
      <div class="row" style="gap:8px">
        <button type="button" class="btn sm primary ct-trust-run">${icon('shield', 14)} Trust &amp; enable script</button>
        ${Hub.openToolBuilder && !preview ? `<button type="button" class="btn sm ct-edit-untrusted">${icon('sliders', 14)} Edit tool</button>` : ''}
      </div>
    </div></div>`;
    $('.ct-trust-run', el).addEventListener('click', () => {
      customTools.trustScript(spec);
      toast(`Enabled script for ${spec.name}`);
      renderScriptMode(spec, el, ctx, { preview });
    });
    $('.ct-edit-untrusted', el)?.addEventListener('click', () => Hub.openToolBuilder(spec.id));
    return;
  }

  const params = defaultValuesForFields(spec.params || [], null);
  const initialInput = ctx.input != null ? String(ctx.input) : spec.sampleInput || '';
  const runner = createScriptRunner();
  let lastCopyText = '';

  el.innerHTML = `<div class="split">
    <div class="panel">
      <div class="panel-head"><h3>Input</h3><div class="spacer"></div><button type="button" class="btn sm primary ct-run-btn">${icon('zap', 13)} Run</button></div>
      ${spec.params && spec.params.length ? '<div class="ct-fields" style="margin-bottom:12px"></div>' : ''}
      <textarea class="input mono ct-scr-in" rows="9" style="width:100%" spellcheck="false" placeholder="Paste or type input…"></textarea>
      <div class="row" style="margin-top:8px;gap:10px">
        <label class="check" style="font-size:12.5px"><input type="checkbox" class="ct-auto" checked> <span>Run as you type</span></label>
        <span class="faint" style="font-size:12px">${Hub.isMac ? '⌘' : 'Ctrl'}+Enter to run</span>
      </div>
    </div>
    <div class="panel">
      <div class="panel-head"><h3>Output</h3><div class="spacer"></div><span class="chip ct-ms" hidden></span></div>
      <div class="ct-scr-out"></div>
      <div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap">
        <button type="button" class="btn sm primary ct-copy">${icon('copy', 14)} Copy</button>
        ${handoffButtonsHtml()}
      </div>
    </div>
  </div>`;

  const inp = $('.ct-scr-in', el);
  const outBox = $('.ct-scr-out', el);
  const msChip = $('.ct-ms', el);
  const autoChk = $('.ct-auto', el);
  inp.value = initialInput;

  const exec = () => {
    runner.run({ code: spec.code, input: inp.value, params }, res => {
      if (!el.isConnected) return;
      msChip.hidden = typeof res.ms !== 'number';
      if (!msChip.hidden) msChip.textContent = `${res.ms} ms`;
      lastCopyText = renderScriptResult(outBox, res);
    });
  };

  const debouncedExec = debounce(() => {
    if (autoChk.checked) exec();
  }, 180);

  if (spec.params && spec.params.length) {
    renderFieldInputs($('.ct-fields', el), spec.params, params, debouncedExec);
  }
  inp.addEventListener('input', debouncedExec);
  $('.ct-run-btn', el).addEventListener('click', exec);
  $('.ct-copy', el).addEventListener('click', () => Hub.copy(lastCopyText));
  wireHandoff(el, () => lastCopyText);

  if (ctx.onKey) {
    ctx.onKey(e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        exec();
      }
    });
  }

  exec();
  return () => runner.cancel();
}

export function renderCustomToolView(spec, el, ctx = {}, { preview = false } = {}) {
  if (!preview && ctx.actions) {
    ctx.actions.innerHTML = `<button type="button" class="btn ghost sm" id="ct-act-edit">${icon('sliders', 13)} Edit</button><button type="button" class="btn ghost sm" id="ct-act-exp">${icon('download', 13)} Export</button><button type="button" class="btn ghost sm danger" id="ct-act-del" title="Delete custom tool">${icon('trash', 13)} Delete</button>`;
    $('#ct-act-edit', ctx.actions).addEventListener('click', () => {
      if (Hub.openToolBuilder) Hub.openToolBuilder(spec.id);
    });
    $('#ct-act-exp', ctx.actions).addEventListener('click', () => {
      download(`devhub-tool-${spec.id}.json`, customTools.exportTool(spec.id));
      toast(`Exported ${spec.name}`);
    });
    $('#ct-act-del', ctx.actions).addEventListener('click', () => {
      confirmDeleteCustomTool(spec.id);
    });
  }

  if (spec.mode === 'template') return renderTemplateMode(spec, el, ctx);
  if (spec.mode === 'pipeline') return renderPipelineMode(spec, el, ctx);
  if (spec.mode === 'script') return renderScriptMode(spec, el, ctx, { preview });
  if (spec.mode === 'reference') {
    const prevFocus = preview ? document.activeElement : null;
    renderCheatSheet(el, ctx, toSheets(spec), `ct-ref-${spec.id}`);
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus !== document.body) {
      prevFocus.focus();
    }
    return undefined;
  }
  el.innerHTML = `<div class="msg err">Unsupported custom tool mode: ${esc(spec.mode)}</div>`;
}

function buildHubTool(spec, index) {
  const sheets = spec.mode === 'reference' ? toSheets(spec) : null;
  let detectCfg;
  if (spec.detect && spec.detect.pattern) {
    const re = new RegExp(spec.detect.pattern, spec.detect.flags || '');
    detectCfg = {
      priority: spec.detect.priority ?? 45,
      test: ({ raw }) =>
        raw.length <= 20000 && re.test(raw) ? { what: spec.detect.what, label: spec.detect.label } : false,
    };
  }
  return {
    id: spec.id,
    kit: 'custom',
    custom: true,
    builtin: false,
    order: 900 + index,
    name: spec.name,
    group: spec.group || 'Custom',
    icon: spec.icon || 'bolt',
    desc: spec.desc || '',
    keywords: [spec.keywords || '', spec.mode, 'custom'].filter(Boolean).join(' '),
    ...(detectCfg ? { detect: detectCfg } : {}),
    ...(sheets ? { palette: cheatPaletteSource(sheets, spec.icon || 'book') } : {}),
    render(el, ctx) {
      return renderCustomToolView(spec, el, ctx);
    },
  };
}

export const customTools = {
  init() {
    if (!initialized) {
      initialized = true;
      offDataSub = data.on(CUSTOM_TOOLS_DATA_KEY, () => this.reconcile());
    }
    this.reconcile();
  },

  destroy() {
    if (offDataSub) {
      offDataSub();
      offDataSub = null;
    }
    initialized = false;
  },

  reconcile() {
    const reserved = builtinIdSet();
    const rawItems = readRawItems();
    const valid = [];
    const seen = new Set();

    for (const raw of rawItems) {
      const res = validateCustomTool(raw, { reservedIds: reserved, knownIcons: ICONS });
      if (!res.ok || seen.has(res.tool.id)) continue;
      seen.add(res.tool.id);
      valid.push(res.tool);
    }

    let changed = false;
    for (const oldId of [...registeredSpecs.keys()]) {
      if (!seen.has(oldId)) {
        Hub.unregister(oldId, { silent: true });
        registeredSpecs.delete(oldId);
        changed = true;
      }
    }

    valid.forEach((spec, idx) => {
      const prev = registeredSpecs.get(spec.id);
      const nextSig = JSON.stringify(spec) + '@' + idx;
      if (prev && prev.sig === nextSig && Hub.byId[spec.id]) return;
      Hub.register(buildHubTool(spec, idx), { replace: true });
      registeredSpecs.set(spec.id, { spec, sig: nextSig });
      changed = true;
    });

    if (changed && $('#nav')) {
      Hub.refreshNav();
      if (Hub.current() === 'home') Hub.reload();
    }
  },

  list() {
    return [...registeredSpecs.values()].map(x => x.spec);
  },

  get(id) {
    return registeredSpecs.get(id)?.spec || null;
  },

  isTrusted(spec) {
    if (!spec || spec.mode !== 'script') return true;
    const map = readTrustMap();
    return map[spec.id] === sha256Hex(spec.code);
  },

  trustScript(spec) {
    if (!spec || spec.mode !== 'script') return;
    const map = readTrustMap();
    map[spec.id] = sha256Hex(spec.code);
    writeTrustMap(map);
  },

  revokeTrust(id) {
    const map = readTrustMap();
    if (Object.prototype.hasOwnProperty.call(map, id)) {
      delete map[id];
      writeTrustMap(map);
    }
  },

  save(rawSpec, { trust = true } = {}) {
    const reserved = builtinIdSet();
    const res = validateCustomTool(rawSpec, { reservedIds: reserved, knownIcons: ICONS });
    if (!res.ok) throw new Error(res.error);
    const spec = { ...res.tool, updated: Date.now() };
    const items = readRawItems().filter(x => x && x.id !== spec.id);
    items.push(spec);
    if (spec.mode === 'script') {
      if (trust) this.trustScript(spec);
      else this.revokeTrust(spec.id);
    }
    data.set(CUSTOM_TOOLS_DATA_KEY, { items });
    this.reconcile();
    if (Hub.isHidden(spec.id)) Hub.setHidden(spec.id, false);
    return spec;
  },

  remove(id) {
    if (!id || !registeredSpecs.has(id)) return false;
    const items = readRawItems().filter(x => x && x.id !== id);
    this.revokeTrust(id);
    const pins = Hub.store.get('pins', []);
    if (pins.includes(id)) {
      Hub.store.set(
        'pins',
        pins.filter(x => x !== id),
      );
    }
    if (Hub.isHidden(id)) Hub.setHidden(id, false);
    Hub.unregister(id);
    registeredSpecs.delete(id);
    data.set(CUSTOM_TOOLS_DATA_KEY, { items });
    return true;
  },

  exportTool(id) {
    const tool = Hub.byId[id];
    if (tool && tool.builtin && id !== 'home') {
      // Built-in tools ship in DevHub's code, so their JSON is a reference that re-adds the tool on import.
      return JSON.stringify(
        { schemaVersion: TOOL_SCHEMA_VERSION, kind: BUILTIN_TOOL_KIND, id, name: tool.name },
        null,
        2,
      );
    }
    const spec = this.get(id);
    if (!spec) throw new Error(`Custom tool "${id}" not found`);
    return JSON.stringify({ schemaVersion: TOOL_SCHEMA_VERSION, kind: 'devhub-tool', ...spec }, null, 2);
  },

  exportPack(ids = null) {
    const list = ids ? this.list().filter(t => ids.includes(t.id)) : this.list();
    return JSON.stringify({ schemaVersion: TOOL_SCHEMA_VERSION, kind: 'devhub-tool-pack', tools: list }, null, 2);
  },

  importPack(rawText, { trustScripts = false, onConflict = 'suffix' } = {}) {
    const res = validateToolPack(rawText, { knownIcons: ICONS });
    if (!res.ok) throw new Error(res.error);

    const reserved = builtinIdSet();
    const existing = readRawItems().filter(x => x && typeof x === 'object' && x.id);
    const usedIds = new Set([...reserved, ...existing.map(x => x.id)]);
    const byId = new Map(existing.map(x => [x.id, x]));
    const imported = [];

    for (const t of res.tools) {
      let next = { ...t, updated: Date.now() };
      if (reserved.has(next.id)) {
        if (onConflict !== 'suffix') throw new Error(`Tool id "${next.id}" conflicts with a built-in tool`);
        const base = slugifyToolId(`${next.id}-custom`);
        let candidate = base;
        let n = 2;
        while (usedIds.has(candidate)) candidate = slugifyToolId(`${base}-${n++}`);
        next.id = candidate;
      }
      usedIds.add(next.id);
      if (next.mode === 'script') {
        if (trustScripts) this.trustScript(next);
        else this.revokeTrust(next.id);
      }
      byId.set(next.id, next);
      imported.push(next);
    }

    data.set(CUSTOM_TOOLS_DATA_KEY, { items: [...byId.values()] });
    this.reconcile();
    return imported;
  },
};

Hub.customTools = customTools;

// Ask first, then delete the custom tool for good. To get it back, import its tool JSON.
export function confirmDeleteCustomTool(id, { onDone } = {}) {
  const spec = customTools.get(id);
  if (!spec) return null;
  return confirmDialog({
    title: `Delete ${spec.name}?`,
    message: `${spec.name} will be removed from DevHub for good. To use it again later, import its tool JSON (Export saves one).`,
    confirmLabel: 'Delete tool',
    onConfirm: () => {
      if (!customTools.remove(id)) return;
      toast(`Deleted ${spec.name}`);
      onDone?.(id);
    },
  });
}
