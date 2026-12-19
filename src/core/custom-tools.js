/* =============================================================================
   CUSTOM TOOLS: zero-CLI runtime tool registry, DevHub.data persistence,
   3-way sync reconciliation, local-only script trust, and 4-mode renderer.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, debounce } from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, download, confirmDialog } from './ui.js';
import { data } from './storage.js';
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
import { setupPrefill } from './secret-ops.js';
import { openQuickSecretDialog, promptUnlock } from './secrets-ui.js';
import { networkRequest, secretUseNote } from './permissions.js';
import { scheduleRequest, describeEvery } from './schedule.js';
import { toolRuns, scriptToolHost } from './tool-runs.js';
import { renderScriptResult } from './script-output.js';
import { renderToolWidget } from './tool-widget.js';
import {
  liveKeepKey,
  deleteKeptToolImage,
  safeLiveFileName,
  readLiveTheme,
  collectThemeFonts,
  startLiveView,
} from './custom-tool-live.js';
export { liveKeepKey, deleteKeptToolImage, safeLiveFileName, readLiveTheme, collectThemeFonts };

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
          `<label class="ct-perm-opt"><input type="checkbox" class="ct-grant-secret" value="${esc(s.id)}" checked> ${esc(s.label)} <span class="faint">(${esc(s.kind)}, ${esc(secretUseNote(s))})</span></label>`,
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
  // Network calls (helpers.net.*) go to the broker, which only builds that let tools use the network include.
  let netCtrl = new AbortController();
  let netPending = 0;
  const host = scriptToolHost(spec, {
    signal: () => netCtrl.signal,
    openSetup: prefill => openQuickSecretDialog({ prefill, onSaved: () => exec() }),
  });
  const netHost = host.net;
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
      if (!netHost || !String(method).startsWith('net.')) return host.call(method, args).catch(offerSetup);
      netPending++;
      showCancel();
      return host
        .call(method, args)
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
