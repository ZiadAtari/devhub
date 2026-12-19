/* =============================================================================
   CUSTOM TOOLS: zero-CLI runtime tool registry, DevHub.data persistence,
   3-way sync reconciliation, local-only script trust, and 4-mode renderer.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, hlJSON, debounce } from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, download, confirmDialog } from './ui.js';
import { data, idb } from './storage.js';
import { themes } from './themes.js';
import { inspectToolCapabilities, renderCapabilityBadgesHtml, trustStore } from './capabilities.js';
import { renderCheatSheet, cheatPaletteSource } from '../lib/cheats-ui.js';
import {
  PIPELINE_OPS,
  TOOL_SCHEMA_VERSION,
  renderTemplate,
  runPipeline,
  slugifyToolId,
  validateCustomTool,
  validateToolPack,
} from './tool-schema.js';
import { createScriptRunner } from './tool-worker.js';
import { setupPrefill, toolSecretHost } from './secret-ops.js';
import { openQuickSecretDialog, promptUnlock } from './secrets-ui.js';
import { networkRequest } from './permissions.js';
import { scheduleRequest, describeEvery } from './schedule.js';
import { toolRuns, scheduleBlocker } from './tool-runs.js';
import { render as renderMarkup } from '../lib/markup.js';
import '../lib/editor.css';

export const CUSTOM_TOOLS_DATA_KEY = 'custom-tools';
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
      const fid = `ct-f-${esc(f.key)}`;
      if (f.type === 'checkbox') {
        return `<label class="check ct-field"><input type="checkbox" data-ct-f="${esc(f.key)}" ${val ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
      }
      if (f.type === 'select') {
        const opts = f.options || [];
        return `<div class="ct-field"><label class="field-lbl" for="${fid}">${esc(f.label)}</label><select id="${fid}" class="input sm" data-ct-f="${esc(f.key)}">${opts.map(o => `<option value="${esc(o)}"${val === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
      }
      if (f.type === 'textarea') {
        return `<div class="ct-field"><label class="field-lbl" for="${fid}">${esc(f.label)}</label><textarea id="${fid}" class="input mono" rows="4" data-ct-f="${esc(f.key)}" placeholder="${esc(f.placeholder || '')}">${esc(val ?? '')}</textarea></div>`;
      }
      const bounds = ['min', 'max', 'step']
        .filter(k => f[k] !== undefined && f[k] !== null && f[k] !== '')
        .map(k => ` ${k}="${esc(String(f[k]))}"`)
        .join('');
      if (f.type === 'range') {
        return `<div class="ct-field ct-range"><label class="field-lbl" for="${fid}">${esc(f.label)} <output class="ct-range-val" data-ct-rv="${esc(f.key)}">${esc(val ?? '')}</output></label><input id="${fid}" type="range" class="ct-range-in" data-ct-f="${esc(f.key)}" value="${esc(val ?? '')}"${bounds}></div>`;
      }
      if (f.type === 'color') {
        return `<div class="ct-field ct-color"><label class="field-lbl" for="${fid}">${esc(f.label)}</label><input id="${fid}" type="color" class="ct-color-in" data-ct-f="${esc(f.key)}" value="${esc(val || '#000000')}"></div>`;
      }
      const typeAttr = f.type === 'number' ? 'number' : 'text';
      return `<div class="ct-field"><label class="field-lbl" for="${fid}">${esc(f.label)}</label><input id="${fid}" type="${typeAttr}" class="input sm" data-ct-f="${esc(f.key)}" value="${esc(val ?? '')}" placeholder="${esc(f.placeholder || '')}"${f.type === 'number' ? bounds : ''}></div>`;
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
    if (target.type === 'range') {
      const out = $(`[data-ct-rv="${CSS.escape(k)}"]`, container);
      if (out) out.textContent = target.value;
    }
    onChange(k);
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
      <span class="faint" style="font-size:11px;font-weight:600">Steps</span>
      <div class="ct-step-pills" style="display:flex;gap:5px;flex-wrap:wrap">${steps
        .map(
          (s, i) =>
            `<button type="button" class="btn sm${s.enabled !== false ? ' primary' : ' ghost'}" data-ct-step="${i}" aria-pressed="${s.enabled !== false}" title="Toggle step">${i + 1}. ${esc(PIPELINE_OPS[s.op]?.label || s.op)}</button>`,
        )
        .join('')}</div>
    </div>
  </div>
  <div class="io">
    <div class="panel">
      <div class="panel-head"><h3>Input</h3><div class="spacer"></div><span class="faint ct-in-meta" style="font-size:11px"></span></div>
      <textarea class="input mono ct-pipe-in" aria-label="Pipeline input" spellcheck="false" placeholder="Paste or type input…"></textarea>
    </div>
    <div class="panel">
      <div class="panel-head"><h3>Output</h3><div class="spacer"></div><span class="faint ct-out-meta" style="font-size:11px"></span></div>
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
    b.setAttribute('aria-pressed', String(steps[idx].enabled));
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
    outBox.innerHTML = `${res.caption ? `<div class="ct-table-cap muted">${esc(res.caption)}</div>` : ''}<table class="tbl"><thead><tr>${res.table.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.table.rows.map(r => `<tr>${r.map(c => `<td class="mono">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return [res.table.cols.join('\t'), ...res.table.rows.map(r => r.join('\t'))].join('\n');
  }
  if (res.kind === 'findings') {
    const cls = lvl => (lvl === 'err' ? 'err' : lvl === 'warn' ? 'warn' : lvl === 'ok' ? 'ok' : '');
    outBox.innerHTML = res.findings.length
      ? res.findings.map(f => `<div class="msg ${cls(f.level)}" style="margin-bottom:6px">${esc(f.msg)}</div>`).join('')
      : '<div class="muted">No findings.</div>';
    return res.findings.map(f => `[${f.level}] ${f.msg}`).join('\n');
  }
  if (res.kind === 'image') {
    const bmp = res.image;
    const w = bmp && bmp.width ? bmp.width : 0;
    const h = bmp && bmp.height ? bmp.height : 0;
    outBox.innerHTML = `<div class="ct-canvas-wrap"><canvas class="ct-canvas${res.pixelated ? ' pixelated' : ''}" width="${w}" height="${h}"></canvas></div>${res.caption ? `<div class="ct-canvas-cap">${esc(res.caption)}</div>` : ''}`;
    try {
      $('canvas', outBox).getContext('2d').drawImage(bmp, 0, 0);
      bmp.close?.();
    } catch (e) {}
    return res.caption || '';
  }
  if (res.kind === 'markdown') {
    // The safe Markup renderer escapes everything first; links stay http(s) and mailto only.
    outBox.innerHTML = `<div class="md ct-md">${renderMarkup(res.output)}</div>`;
    return res.output;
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
    const manifest = inspectToolCapabilities(spec);
    const hostRows = (manifest.hosts || [])
      .map(
        h =>
          `<label class="ct-perm-opt"><input type="checkbox" class="ct-grant-host" value="${esc(h)}" checked> <span class="mono">${esc(h)}</span></label>`,
      )
      .join('');
    const secretRows = (spec.permissions?.secrets || [])
      .map(
        s =>
          `<label class="ct-perm-opt"><input type="checkbox" class="ct-grant-secret" value="${esc(s.id)}" checked> ${esc(s.label)} <span class="faint">(${esc(s.kind)}${s.hosts.length ? ', sent to ' + esc(s.hosts.join(', ')) : ', offline only'})</span></label>`,
      )
      .join('');
    const sch = scheduleRequest(spec.permissions);
    const scheduleRow = sch
      ? `<div class="ct-perm-group"><div class="ct-perm-title">May run by itself</div><label class="ct-perm-opt"><input type="checkbox" class="ct-grant-schedule" checked> ${esc(describeEvery(sch.everyMs))} while DevHub is open${networkRequest(spec.permissions) ? ' and Online' : ''}</label></div>`
      : '';
    const asksMore = Boolean(hostRows || secretRows || scheduleRow);
    el.innerHTML = `<div class="narrow"><div class="panel">
      <div class="panel-head"><h3>Review Sandboxed Script Before Running</h3><span class="chip warn">Untrusted</span></div>
      <p class="muted" style="margin:0 0 10px">This script tool arrived via import or sync. Scripts run inside an isolated Web Worker with no direct DOM, storage, or network access${asksMore ? ". It also asks for the access below: untick anything you don't want to allow" : ''}. Review the code before enabling it.</p>
      ${renderCapabilityBadgesHtml(manifest)}
      ${hostRows ? `<div class="ct-perm-group"><div class="ct-perm-title">May send requests to (only while DevHub is Online)</div>${hostRows}${spec.permissions?.network?.userHosts ? '<div class="faint ct-perm-note">Addresses you type in the tool are approved one by one when first used.</div>' : ''}</div>` : ''}
      ${secretRows ? `<div class="ct-perm-group"><div class="ct-perm-title">May use these saved secrets (never sees their values)</div>${secretRows}</div>` : ''}
      ${scheduleRow}
      <pre class="code" style="max-height:240px;margin-bottom:12px">${esc(spec.code)}</pre>
      <div class="row" style="gap:8px">
        <button type="button" class="btn sm primary ct-trust-run">${icon('shield', 14)} <span class="ct-trust-lbl">Trust &amp; enable script</span></button>
        ${Hub.openToolBuilder && !preview ? `<button type="button" class="btn sm ct-edit-untrusted">${icon('sliders', 14)} Edit tool</button>` : ''}
      </div>
    </div></div>`;
    const updateTrustLabel = () => {
      const lbl = $('.ct-trust-lbl', el);
      if (!lbl) return;
      const h = [...el.querySelectorAll('.ct-grant-host')].filter(x => x.checked).length;
      const s = [...el.querySelectorAll('.ct-grant-secret')].filter(x => x.checked).length;
      const sc = Boolean($('.ct-grant-schedule', el)?.checked);
      const parts = [];
      if (h) parts.push(`${h} host${h === 1 ? '' : 's'}`);
      if (s) parts.push(`${s} secret${s === 1 ? '' : 's'}`);
      if (sc) parts.push('schedule');
      lbl.textContent = parts.length ? `Trust & enable (${parts.join(', ')})` : 'Trust & enable script';
    };
    el.querySelectorAll('.ct-grant-host, .ct-grant-secret, .ct-grant-schedule').forEach(cb => {
      cb.addEventListener('change', updateTrustLabel);
    });
    updateTrustLabel();
    $('.ct-trust-run', el).addEventListener('click', () => {
      const checked = cls => [...el.querySelectorAll(cls)].filter(x => x.checked).map(x => x.value);
      customTools.trustScript(spec, {
        hosts: checked('.ct-grant-host'),
        secrets: checked('.ct-grant-secret'),
        schedule: Boolean($('.ct-grant-schedule', el)?.checked),
      });
      toast(`Enabled script for ${spec.name}`);
      renderScriptMode(spec, el, ctx, { preview });
    });
    $('.ct-edit-untrusted', el)?.addEventListener('click', () => Hub.openToolBuilder(spec.id));
    return;
  }

  const params = defaultValuesForFields(spec.params || [], null);
  const remember = Boolean(spec.widget || scheduleRequest(spec.permissions));
  const initialInput = ctx.input != null ? String(ctx.input) : spec.sampleInput || '';
  const secretHost = toolSecretHost(spec, { openSetup: prefill => Hub.openSecrets?.({ prefill }) });
  // Network calls (helpers.net.*) go to the broker, which only builds that let tools use the network include.
  let netCtrl = new AbortController();
  let netPending = 0;
  const netHost = Hub.net?.toolHost ? Hub.net.toolHost(spec, { signal: () => netCtrl.signal }) : null;
  let lastSecretErr = null;
  const offerSetup = err => {
    if (err && err.secret) {
      const prefill = err.name === 'MissingSecretError' ? err.secret : setupPrefill(err.secret);
      lastSecretErr = { message: err.message, prefill };
      toast(err.message, 'error', {
        action: {
          label: 'Set up',
          run: () => openQuickSecretDialog({ prefill, onSaved: () => exec() }),
        },
      });
    }
    throw err;
  };
  const showCancel = () => {
    const b = $('.ct-cancel', el);
    if (b) b.hidden = netPending === 0 && !netHost?.openStreams();
  };
  const runner = createScriptRunner({
    hostCall: (method, args) => {
      if (!String(method).startsWith('net.')) return secretHost.call(method, args).catch(offerSetup);
      if (!netHost) return Promise.reject(new Error("This DevHub build doesn't let tools use the network"));
      netPending++;
      showCancel();
      return Promise.resolve()
        .then(() => netHost.call(method, args))
        .catch(offerSetup)
        .finally(() => {
          netPending = Math.max(0, netPending - 1);
          showCancel();
        });
    },
  });
  const abortRequests = () => {
    netCtrl.abort();
    netCtrl = new AbortController();
  };
  let lastCopyText = '';

  el.innerHTML = `<div class="split">
    <div class="panel">
      <div class="panel-head"><h3>Input</h3><div class="spacer"></div><button type="button" class="btn sm primary ct-run-btn">${icon('zap', 13)} Run</button></div>
      ${spec.params && spec.params.length ? '<div class="ct-fields" style="margin-bottom:12px"></div>' : ''}
      <textarea class="input mono ct-scr-in" rows="9" style="width:100%" aria-label="Script input" spellcheck="false" placeholder="Paste or type input…"></textarea>
      <div class="row" style="margin-top:8px;gap:10px;flex-wrap:wrap">
        <label class="check" style="font-size:13px"><input type="checkbox" class="ct-auto" checked> <span>Run as you type</span></label>
        <span class="faint" style="font-size:11px">${Hub.isMac ? '⌘' : 'Ctrl'}+Enter to run</span>
      </div>
      ${remember && !preview ? '<div class="row" style="margin-top:6px;gap:8px;flex-wrap:wrap"><span class="faint" style="font-size:11px">Last input &amp; parameters are saved locally for Home / scheduled runs.</span><button type="button" class="btn sm ghost ct-clear-saved">Clear saved</button></div>' : ''}
    </div>
    <div class="panel">
      <div class="panel-head"><h3>Output</h3><div class="spacer"></div><button type="button" class="btn sm ct-cancel" hidden>${icon('x', 13)} Cancel</button><span class="chip ct-ms" role="status" aria-live="polite" hidden></span></div>
      <div class="ct-scr-out"></div>
      <div class="row ct-scr-actions" style="margin-top:10px;gap:6px;flex-wrap:wrap">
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

  let live = null;
  const stopLive = () => {
    if (live) live.stop();
    live = null;
  };

  // helpers.show() results, painted at most once per frame.
  let partial = null;
  let partialFrame = 0;
  const isNet = Boolean(networkRequest(spec.permissions));
  const exec = () => {
    stopLive();
    abortRequests();
    partial = null;
    lastSecretErr = null;
    cancelAnimationFrame(partialFrame);
    partialFrame = 0;
    if (isNet) {
      msChip.hidden = false;
      msChip.classList.add('is-running');
      msChip.textContent = 'Running…';
    }
    const showPartial = res => {
      partial = res;
      if (partialFrame) return;
      partialFrame = requestAnimationFrame(() => {
        partialFrame = 0;
        if (!partial || !el.isConnected) return;
        msChip.hidden = false;
        msChip.classList.add('is-running');
        msChip.textContent = 'Running…';
        const atBottom = outBox.scrollHeight - outBox.scrollTop - outBox.clientHeight < 24;
        const prevPre = outBox.firstElementChild;
        if (partial.kind === 'text' && prevPre && prevPre.tagName === 'PRE' && prevPre.classList.contains('code')) {
          prevPre.textContent = partial.output;
          lastCopyText = partial.output;
        } else {
          lastCopyText = renderScriptResult(outBox, partial);
        }
        if (atBottom) outBox.scrollTop = outBox.scrollHeight;
      });
    };
    const ranWith = { input: inp.value, params: { ...params } };
    runner.run(
      { code: spec.code, input: ranWith.input, params },
      res => {
        partial = null;
        cancelAnimationFrame(partialFrame);
        partialFrame = 0;
        if (!el.isConnected) {
          res.session?.stop();
          return;
        }
        msChip.classList.remove('is-running');
        msChip.hidden = typeof res.ms !== 'number';
        if (!msChip.hidden) msChip.textContent = `${res.ms} ms`;
        $('.split', el)?.classList.toggle('ct-stack', res.kind === 'live' && res.live.wide);
        // A live canvas has nothing to copy or send to another tool.
        $('.ct-scr-actions', el).hidden = res.kind === 'live';
        if (res.kind === 'live') {
          lastCopyText = res.live.caption || '';
          live = startLiveView(outBox, res, () => ({ params: { ...params }, input: inp.value }), {
            keepKey: preview ? '' : spec.id,
            name: spec.name,
          });
          return;
        }
        lastCopyText = renderScriptResult(outBox, res);
        if (res.kind === 'error') {
          const msgEl = $('.msg.err', outBox);
          if (msgEl) {
            if (lastSecretErr) {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'btn sm';
              b.style.marginLeft = '8px';
              b.textContent = 'Set up secret';
              const pf = lastSecretErr.prefill;
              b.addEventListener('click', () => openQuickSecretDialog({ prefill: pf, onSaved: () => exec() }));
              msgEl.appendChild(b);
            } else if (/locked/i.test(res.error || '')) {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'btn sm';
              b.style.marginLeft = '8px';
              b.textContent = 'Unlock & retry';
              b.addEventListener('click', async () => {
                if (await promptUnlock()) exec();
              });
              msgEl.appendChild(b);
            } else if (/offline/i.test(res.error || '') && Hub.connection?.canToggleOnline?.()) {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'btn sm';
              b.style.marginLeft = '8px';
              b.textContent = 'Go Online & retry';
              b.addEventListener('click', () => Hub.confirmGoOnline?.(exec));
              msgEl.appendChild(b);
            } else if (/didn't allow/i.test(res.error || '') && Hub.net?.clearDenied) {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'btn sm';
              b.style.marginLeft = '8px';
              b.textContent = 'Ask again';
              b.addEventListener('click', () => {
                Hub.net.clearDenied(spec.id);
                exec();
              });
              msgEl.appendChild(b);
            }
          }
        }
        // The worker is gone, so close any stream it left open.
        abortRequests();
        showCancel();
        // Tools with a Home slot or a schedule remember this run: scheduled runs reuse its settings.
        if (remember && !preview) {
          toolRuns.saveSettings(spec.id, { input: ranWith.input, params: ranWith.params });
          toolRuns.record(spec.id, res, 'manual');
        }
      },
      showPartial,
    );
  };

  // A running live tool reads the latest fields and input on every frame, so edits don't restart it.
  // Run (or Ctrl+Enter) always restarts the script from scratch.
  const debouncedExec = debounce(() => {
    if (live && !live.stopped) return;
    if (autoChk.checked) exec();
  }, 180);

  const start = () => {
    if (spec.params && spec.params.length) {
      renderFieldInputs($('.ct-fields', el), spec.params, params, debouncedExec);
    }
    if (isNet && ctx.input == null) {
      outBox.innerHTML = `<div class="muted">Press <b>Run</b> (${Hub.isMac ? '⌘' : 'Ctrl'}+Enter) to send this tool's request.</div>`;
      return;
    }
    exec();
  };
  const cancelRun = () => {
    partial = null;
    cancelAnimationFrame(partialFrame);
    partialFrame = 0;
    abortRequests();
    runner.cancel();
    msChip.classList.remove('is-running');
    msChip.hidden = false;
    msChip.textContent = 'Cancelled';
    showCancel();
  };
  inp.addEventListener('input', debouncedExec);
  $('.ct-run-btn', el).addEventListener('click', exec);
  $('.ct-cancel', el).addEventListener('click', cancelRun);
  $('.ct-clear-saved', el)?.addEventListener('click', async () => {
    await toolRuns.clearSettings(spec.id);
    inp.value = spec.sampleInput || '';
    const defaults = defaultValuesForFields(spec.params || [], null);
    for (const k of Object.keys(defaults)) params[k] = defaults[k];
    if (spec.params?.length) renderFieldInputs($('.ct-fields', el), spec.params, params, debouncedExec);
    toast('Cleared saved input & parameters');
  });
  // A tool that calls the network runs when you press Run, not on every keystroke.
  if (isNet) autoChk.checked = false;
  $('.ct-copy', el).addEventListener('click', () => Hub.copy(lastCopyText));
  wireHandoff(el, () => lastCopyText);

  const onKeyDown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      exec();
    }
  };
  el.addEventListener('keydown', onKeyDown);

  if (remember && !preview) {
    // Open with what the tool last ran with, unless another tool handed it input.
    toolRuns.settings(spec.id).then(saved => {
      if (!el.isConnected) return;
      if (saved) {
        if (ctx.input == null && typeof saved.input === 'string') inp.value = saved.input;
        for (const f of spec.params || []) if (f.key in (saved.params || {})) params[f.key] = saved.params[f.key];
      }
      start();
    });
  } else start();
  return () => {
    el.removeEventListener('keydown', onKeyDown);
    stopLive();
    abortRequests();
    runner.cancel();
  };
}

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
function startLiveView(outBox, res, getState, { keepKey = '', name = '' } = {}) {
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
  canvas.addEventListener('pointerup', e => {
    Object.assign(mouse, pos(e), { down: false, buttons: e.buttons, pressure: 0 });
    push({ type: 'up', x: mouse.x, y: mouse.y, button: e.button, ...mods(e) });
  });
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
  canvas.addEventListener('blur', () => keys.clear());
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

const ago = ms => {
  const s = Math.round(ms / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
const inMins = ms => (ms <= 0 ? 'due now' : ms < 60000 ? 'under a minute' : `${Math.round(ms / 60000)} min`);

/** The Home slot of a script tool that declares `widget`: its latest result, with Refresh and Open. */
function renderToolWidget(spec, slot, ctx) {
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
    const trusted = customTools.isTrusted(spec);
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
    else if (entry) parts.push(`Updated ${ago(Date.now() - entry.at)}`);
    const sch = scheduleRequest(spec.permissions);
    if (sch && !blocker && entry && !busy) parts.push(`next in ${inMins(toolRuns.dueIn(spec))}`);
    meta.textContent = parts.join(' · ');
    note.textContent = '';
    note.hidden = true;
  };
  refresh.addEventListener('click', () => {
    if (!customTools.isTrusted(spec)) return ctx.go(spec.id);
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
    ...(spec.permissions ? { permissions: spec.permissions } : {}),
    ...(detectCfg ? { detect: detectCfg } : {}),
    ...(sheets ? { palette: cheatPaletteSource(sheets, spec.icon || 'book') } : {}),
    ...(spec.mode === 'script' && spec.widget
      ? {
          homeWidget: {
            title: spec.name,
            desc: spec.desc || 'Latest result',
            defaultSpan: spec.widget.span,
            order: 20,
            render: (slot, ctx) => renderToolWidget(spec, slot, ctx),
          },
        }
      : {}),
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
      toolRuns.start({ list: () => this.list(), defaults: spec => defaultValuesForFields(spec.params || [], null) });
    }
    this.reconcile();
  },

  destroy() {
    if (offDataSub) {
      offDataSub();
      offDataSub = null;
    }
    toolRuns.stop();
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
    return trustStore.isTrusted('tool', spec);
  },

  // opts.hosts / opts.secrets: the subset the user approved (default: all the tool asks for).
  trustScript(spec, opts = {}) {
    if (!spec || spec.mode !== 'script') return;
    trustStore.grant('tool', spec, opts);
  },

  revokeTrust(id) {
    trustStore.revoke('tool', id);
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
    deleteKeptToolImage(id);
    toolRuns.forget(id);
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
