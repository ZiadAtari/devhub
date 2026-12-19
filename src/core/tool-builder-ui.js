/* =============================================================================
   TOOL BUILDER UI: zero-CLI visual creator, editor, live preview, and
   validated JSON pack importer with script trust confirmation.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, debounce } from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, modal, pickFile, confirmDialog } from './ui.js';
import { customTools, confirmDeleteCustomTool, parseBuiltinToolRef, renderCustomToolView } from './custom-tools.js';
import { initPermissionsSection, permissionSummaryHtml } from './permissions-ui.js';
import { initSecretsSection, kindOptionsHtml, OFFLINE_KINDS } from './secrets-ui.js';
import { describeEvery } from './schedule.js';
import {
  PIPELINE_OPS,
  TOOL_SCHEMA_VERSION,
  slugifyToolId,
  validateCustomTool,
  validateToolPack,
} from './tool-schema.js';
import '../styles/tool-builder.css';

const MODE_CARDS = [
  {
    mode: 'template',
    title: 'Template Form',
    icon: 'snippet',
    badge: 'Zero JS',
    desc: 'Build a structured form with {{field}} placeholders and filters to generate CLI commands, configs, or URLs.',
  },
  {
    mode: 'reference',
    title: 'Cheat Sheet / Lookup',
    icon: 'book',
    badge: 'Ctrl+K indexed',
    desc: 'Create searchable tables of internal commands, error codes, or runbooks with fillable <placeholders>.',
  },
  {
    mode: 'pipeline',
    title: 'Text Pipeline',
    icon: 'repeat',
    badge: 'Zero JS',
    desc: 'Chain trim, regex replace, line filtering, sort, dedupe, Base64/URL encoding, and JSON transforms.',
  },
  {
    mode: 'script',
    title: 'Sandboxed JS Script',
    icon: 'code',
    badge: 'Advanced · Worker',
    desc: 'Isolated Web Worker with optional brokered network, saved secrets, schedule, and Home slot.',
  },
];

function makeStarter(mode) {
  const base = {
    schemaVersion: TOOL_SCHEMA_VERSION,
    id: '',
    name: '',
    group: 'Custom',
    icon: mode === 'reference' ? 'book' : mode === 'pipeline' ? 'repeat' : mode === 'script' ? 'code' : 'snippet',
    desc: '',
    keywords: '',
    mode,
    detect: null,
  };
  if (mode === 'template') {
    return {
      ...base,
      name: 'Command Builder',
      id: 'command-builder',
      desc: 'Generate a formatted command from inputs',
      fields: [
        { key: 'target', label: 'Target', type: 'text', default: 'app', placeholder: 'Service or file' },
        { key: 'env', label: 'Environment', type: 'select', default: 'staging', options: ['dev', 'staging', 'prod'] },
        { key: 'dry', label: 'Dry run flag', type: 'text', default: '--dry-run', placeholder: 'Optional flag' },
      ],
      outputs: [{ label: 'Command', template: 'deploy {{target | kebab}} --env {{env}} {{dry}}' }],
    };
  }
  if (mode === 'reference') {
    return {
      ...base,
      name: 'Team Runbook',
      id: 'team-runbook',
      desc: 'Searchable team commands and checks',
      sections: [
        {
          id: 'common',
          name: 'Common',
          rows: [
            {
              title: 'Check service logs',
              command: 'kubectl logs -f deploy/<service> -n <namespace>',
              note: 'Replace placeholders above',
            },
            { title: 'Test local port', command: 'curl -i http://localhost:<port>/health', note: 'e.g. port 3000' },
          ],
        },
      ],
    };
  }
  if (mode === 'pipeline') {
    return {
      ...base,
      name: 'List Cleaner',
      id: 'list-cleaner',
      desc: 'Clean, sort, and deduplicate lines',
      sampleInput: 'banana\napple\n\nbanana\ncherry',
      steps: [
        { op: 'strip-blank', enabled: true },
        { op: 'sort', enabled: true },
        { op: 'dedupe', enabled: true },
      ],
    };
  }
  return {
    ...base,
    name: 'Custom Transform',
    id: 'custom-transform',
    desc: 'Pure JS transform in an isolated worker',
    params: [{ key: 'prefix', label: 'Prefix', type: 'text', default: '> ' }],
    sampleInput: 'alpha\nbeta\ngamma',
    code: [
      '// Available: input (string), params (object),',
      '// helpers: { lines, parseJson, prettyJson, urlEncode, urlDecode, b64Encode, b64Decode, canvas }',
      '// Return a string, { output }, { kv: [[k,v]] }, { table: { cols, rows } }, or { findings }.',
      '// Draw: return helpers.canvas(w, h) after painting it. Animate: return { live: { width, height,',
      '//   frame(ctx, { t, dt, frame, width, height, mouse, wheel, keys, events, params, input, theme }) { ... } } }',
      'const rows = helpers.lines(input).filter(Boolean);',
      'return rows.map(line => (params.prefix || "") + line.toUpperCase()).join("\\n");',
    ].join('\n'),
  };
}

function cloneSpec(spec) {
  return JSON.parse(JSON.stringify(spec));
}

function builtinIdSet() {
  const s = new Set(['home']);
  for (const t of Hub.tools) if (t.builtin) s.add(t.id);
  for (const t of Hub.removedBuiltinTools?.() || []) s.add(t.id);
  return s;
}

export function openToolBuilder(editIdOrMode = null, { onSaved } = {}) {
  const existing = editIdOrMode && customTools.get(editIdOrMode);
  const isEdit = Boolean(existing);
  let draft = existing
    ? cloneSpec(existing)
    : ['template', 'reference', 'pipeline', 'script'].includes(editIdOrMode)
      ? makeStarter(editIdOrMode)
      : null;

  let step = draft ? 'edit' : 'pick';
  let idTouched = isEdit;
  let iconOpen = false;
  let detectOpen = Boolean(draft?.detect?.pattern);
  let permsOpen = false;
  let previewCleanup = null;
  let lastFocusedOutIdx = 0;
  let initialSnapshot = draft ? JSON.stringify(draft) : '';
  const isDirty = () => step === 'edit' && Boolean(draft) && JSON.stringify(draft) !== initialSnapshot;

  const m = modal({
    cls: 'tb-dlg data-dlg dh-safe-overlay',
    label: isEdit ? `Edit ${existing.name}` : 'Create custom tool',
  });

  const stopPreview = () => {
    if (previewCleanup) {
      try {
        previewCleanup();
      } catch (e) {}
      previewCleanup = null;
    }
  };

  const prevClose = m.close;
  const forceClose = () => {
    stopPreview();
    prevClose();
  };
  m.close = () => {
    if (!isDirty()) return forceClose();
    confirmDialog({
      title: 'Discard unsaved changes?',
      message: 'Your edits to this custom tool have not been saved.',
      confirmLabel: 'Discard',
      onConfirm: forceClose,
    });
  };

  const validateDraft = () =>
    validateCustomTool(draft, {
      reservedIds: builtinIdSet(),
      knownIcons: ICONS,
    });

  const updateValidationOnly = () => {
    const msgEl = $('#tb-val-msg', m.box);
    const saveBtns = $$('[data-tb-save]', m.box);
    const res = validateDraft();
    if (msgEl) {
      msgEl.className = res.ok ? 'chip ok' : 'chip warn';
      msgEl.textContent = res.ok ? 'Ready to save' : res.error;
    }
    saveBtns.forEach(b => {
      b.disabled = !res.ok;
    });
    return res;
  };

  const refreshValidationAndPreview = () => {
    const host = $('#tb-preview-host', m.box);
    const res = updateValidationOnly();
    if (!host) return;
    stopPreview();
    if (!res.ok) {
      host.innerHTML = `<div class="msg warn">${esc(res.error)}</div>`;
      return;
    }
    host.innerHTML = '';
    try {
      const cl = renderCustomToolView(res.tool, host, { input: res.tool.sampleInput }, { preview: true });
      if (typeof cl === 'function') previewCleanup = cl;
    } catch (e) {
      host.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
    }
  };

  const debouncedPreview = debounce(refreshValidationAndPreview, 150);

  function fieldsEditorHtml(fields, title) {
    const typeOpts = [
      ['text', 'Text'],
      ['textarea', 'Textarea'],
      ['select', 'Select'],
      ['number', 'Number'],
      ['range', 'Slider'],
      ['color', 'Colour'],
      ['checkbox', 'Checkbox'],
    ];
    return `<div class="tb-sec">
        <div class="tb-sec-head"><h4>${esc(title)}</h4><div class="spacer"></div><button type="button" class="btn sm" id="tb-add-field">${icon('plus', 13)} Add field</button></div>
        ${
          fields
            .map(
              (f, i) => `<div class="tb-item-card" data-f-idx="${i}">
              <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap">
                <input class="input sm mono" data-f-prop="key" value="${esc(f.key)}" placeholder="key" aria-label="Field key" style="width:110px">
                <input class="input sm" data-f-prop="label" value="${esc(f.label)}" placeholder="Label" aria-label="Field label" style="flex:1;min-width:110px">
                <select class="input sm" data-f-prop="type" aria-label="Field type" style="width:105px">
                  ${typeOpts.map(([v, l]) => `<option value="${v}"${f.type === v ? ' selected' : ''}>${l}</option>`).join('')}
                </select>
                <button type="button" class="btn ghost sm icon" data-f-del="${i}" title="Remove field" aria-label="Remove field ${esc(f.label || f.key || i + 1)}">${icon('trash', 13)}</button>
              </div>
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <input class="input sm" data-f-prop="default" value="${esc(f.type === 'checkbox' ? '' : f.default || '')}" placeholder="Default value" aria-label="Default value" style="flex:1;min-width:110px">
                ${f.type === 'select' ? `<input class="input sm" data-f-prop="options" value="${esc((f.options || []).join(', '))}" placeholder="Options (comma-separated)" aria-label="Select options" style="flex:1.4;min-width:140px">` : ''}
                ${f.type === 'number' || f.type === 'range' ? ['min', 'max', 'step'].map(k => `<input class="input sm mono" type="number" data-f-prop="${k}" value="${esc(f[k] ?? '')}" placeholder="${k}" aria-label="${k}" style="width:70px">`).join('') : ''}
              </div>
            </div>`,
            )
            .join('') || '<div class="muted" style="font-size:12.5px">No fields yet. Add one above.</div>'
        }
      </div>`;
  }

  function renderModeEditor() {
    if (draft.mode === 'template') {
      const fields = draft.fields || [];
      const outputs = draft.outputs || [];
      const chips = fields
        .filter(f => f.key)
        .map(f => `<button type="button" class="tb-chip" data-tb-ins="${esc(f.key)}">{{${esc(f.key)}}}</button>`)
        .join('');
      return `${fieldsEditorHtml(fields, 'Form Fields')}
      <div class="tb-sec">
        <div class="tb-sec-head"><h4>Output Templates</h4><div class="spacer"></div><button type="button" class="btn sm" id="tb-add-out">${icon('plus', 13)} Add tab</button></div>
        ${chips ? `<div class="tb-chips">${chips}</div>` : ''}
        ${outputs
          .map(
            (o, i) => `<div class="tb-item-card" data-o-idx="${i}">
              <div class="row" style="gap:6px;margin-bottom:6px">
                <input class="input sm" data-o-prop="label" value="${esc(o.label)}" placeholder="Tab label" aria-label="Tab label" style="flex:1">
                ${outputs.length > 1 ? `<button type="button" class="btn ghost sm icon" data-o-del="${i}" title="Remove output" aria-label="Remove output ${esc(o.label || i + 1)}">${icon('trash', 13)}</button>` : ''}
              </div>
              <textarea class="input mono" rows="3" data-o-prop="template" aria-label="Output template" style="width:100%" placeholder="Use {{key}} or {{key | upper}}">${esc(o.template)}</textarea>
            </div>`,
          )
          .join('')}
      </div>`;
    }

    if (draft.mode === 'reference') {
      const secs = draft.sections || [];
      return `<div class="tb-sec">
        <div class="tb-sec-head"><h4>Sections &amp; Entries</h4><div class="spacer"></div><button type="button" class="btn sm" id="tb-add-sec">${icon('plus', 13)} Add section</button></div>
        ${secs
          .map(
            (sec, si) => `<div class="tb-item-card" data-s-idx="${si}">
              <div class="row" style="gap:6px;margin-bottom:8px">
                <input class="input sm" data-s-name="${si}" value="${esc(sec.name)}" placeholder="Section name" aria-label="Section name" style="flex:1;font-weight:600">
                <button type="button" class="btn sm" data-s-addrow="${si}">${icon('plus', 12)} Row</button>
                ${secs.length > 1 ? `<button type="button" class="btn ghost sm icon" data-s-del="${si}" title="Delete section" aria-label="Delete section ${esc(sec.name || si + 1)}">${icon('trash', 13)}</button>` : ''}
              </div>
              ${(sec.rows || [])
                .map(
                  (r, ri) => `<div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap" data-r-idx="${ri}">
                    <input class="input sm" data-r-prop="title" value="${esc(r.title)}" placeholder="Title" aria-label="Entry title" style="flex:1;min-width:110px">
                    <input class="input sm mono" data-r-prop="command" value="${esc(r.command)}" placeholder="Command / value" aria-label="Command or value" style="flex:1.4;min-width:140px">
                    <input class="input sm" data-r-prop="note" value="${esc(r.note || '')}" placeholder="Note (optional)" aria-label="Note" style="flex:1;min-width:100px">
                    ${sec.rows.length > 1 ? `<button type="button" class="btn ghost sm icon" data-r-del="${si}:${ri}" title="Remove row" aria-label="Remove row ${esc(r.title || ri + 1)}">${icon('x', 13)}</button>` : ''}
                  </div>`,
                )
                .join('')}
            </div>`,
          )
          .join('')}
      </div>`;
    }

    if (draft.mode === 'pipeline') {
      const steps = draft.steps || [];
      const opGroups = [
        ['Text & Case', ['trim', 'lower', 'upper', 'title', 'kebab', 'camel', 'snake']],
        ['Lines', ['sort', 'sort-desc', 'dedupe', 'reverse-lines', 'strip-blank', 'number-lines', 'prefix-suffix']],
        ['Regex & Filter', ['replace', 'filter-lines', 'extract', 'split-join']],
        [
          'Encode & Format',
          ['base64-encode', 'base64-decode', 'url-encode', 'url-decode', 'json-pretty', 'json-minify'],
        ],
      ];
      const grouped = new Set(opGroups.flatMap(([, ks]) => ks));
      const extra = Object.keys(PIPELINE_OPS).filter(k => !grouped.has(k));
      const allGroups = extra.length ? [...opGroups, ['Other', extra]] : opGroups;
      const opOpts = allGroups
        .map(([lbl, ks]) => {
          const items = ks
            .filter(k => PIPELINE_OPS[k])
            .map(k => `<option value="${esc(k)}">${esc(PIPELINE_OPS[k].label)}</option>`)
            .join('');
          return items ? `<optgroup label="${esc(lbl)}">${items}</optgroup>` : '';
        })
        .join('');
      return `<div class="tb-sec">
        <div class="tb-sec-head">
          <h4>Transform Steps</h4>
          <div class="spacer"></div>
          <select class="input sm" id="tb-new-op" aria-label="Select operation to add" style="width:175px">${opOpts}</select>
          <button type="button" class="btn sm" id="tb-add-step">${icon('plus', 13)} Add</button>
        </div>
        ${steps
          .map((st, i) => {
            const meta = PIPELINE_OPS[st.op] || { label: st.op };
            let paramHtml = '';
            if (st.op === 'prefix-suffix') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px"><input class="input sm mono" data-p-prop="prefix" value="${esc(st.prefix || '')}" placeholder="Prefix" aria-label="Prefix" style="flex:1"><input class="input sm mono" data-p-prop="suffix" value="${esc(st.suffix || '')}" placeholder="Suffix" aria-label="Suffix" style="flex:1"></div>`;
            } else if (st.op === 'replace') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="find" value="${esc(st.find || '')}" placeholder="Find" aria-label="Find" style="flex:1;min-width:90px"><input class="input sm mono" data-p-prop="replace" value="${esc(st.replace || '')}" placeholder="Replace" aria-label="Replace" style="flex:1;min-width:90px"><label class="check" style="font-size:13px"><input type="checkbox" data-p-prop="regex" ${st.regex ? 'checked' : ''}> Regex</label><input class="input sm mono" data-p-prop="flags" value="${esc(st.flags || 'g')}" placeholder="Flags" aria-label="Flags" style="width:55px"></div>`;
            } else if (st.op === 'filter-lines') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="pattern" value="${esc(st.pattern || '')}" placeholder="Contains / pattern" aria-label="Pattern" style="flex:1;min-width:120px"><label class="check" style="font-size:13px"><input type="checkbox" data-p-prop="regex" ${st.regex ? 'checked' : ''}> Regex</label><label class="check" style="font-size:13px"><input type="checkbox" data-p-prop="invert" ${st.invert ? 'checked' : ''}> Exclude</label></div>`;
            } else if (st.op === 'extract') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="pattern" value="${esc(st.pattern || '')}" placeholder="Regex pattern" aria-label="Regex pattern" style="flex:1.4;min-width:130px"><input class="input sm mono" data-p-prop="flags" value="${esc(st.flags || 'g')}" placeholder="Flags" aria-label="Flags" style="width:55px"><input class="input sm mono" data-p-prop="join" value="${esc(st.join ?? '\\n')}" placeholder="Join" aria-label="Join string" style="width:70px"></div>`;
            } else if (st.op === 'split-join') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px"><input class="input sm mono" data-p-prop="sep" value="${esc(st.sep ?? ',')}" placeholder="Split separator" aria-label="Split separator" style="flex:1"><input class="input sm mono" data-p-prop="join" value="${esc(st.join ?? '\\n')}" placeholder="Join with" aria-label="Join with" style="flex:1"></div>`;
            }
            return `<div class="tb-item-card" data-p-idx="${i}">
              <div class="row" style="gap:6px">
                <input type="checkbox" data-p-prop="enabled" ${st.enabled !== false ? 'checked' : ''} title="Enable step" aria-label="Enable step ${i + 1}: ${esc(meta.label)}">
                <b style="font-size:13px;flex:1">${i + 1}. ${esc(meta.label)}</b>
                <button type="button" class="btn ghost sm icon" data-p-mv="-1" data-p-i="${i}" aria-label="Move step ${i + 1} up" ${i === 0 ? 'disabled' : ''}>${icon('chevron-up', 13)}</button>
                <button type="button" class="btn ghost sm icon" data-p-mv="1" data-p-i="${i}" aria-label="Move step ${i + 1} down" ${i === steps.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 13)}</button>
                ${steps.length > 1 ? `<button type="button" class="btn ghost sm icon" data-p-del="${i}" aria-label="Remove step ${i + 1}">${icon('trash', 13)}</button>` : ''}
              </div>
              ${paramHtml}
            </div>`;
          })
          .join('')}
        <div style="margin-top:8px">
          <label class="tb-field-lbl" for="tb-sample-in">Sample input</label>
          <textarea class="input mono" id="tb-sample-in" rows="3" style="width:100%" spellcheck="false">${esc(draft.sampleInput || '')}</textarea>
        </div>
      </div>`;
    }

    const netPerm =
      draft.permissions?.network && typeof draft.permissions.network === 'object' ? draft.permissions.network : null;
    const hostsVal = (netPerm?.hosts || []).join('\n');
    const userHostsOn = Boolean(netPerm?.userHosts);
    const secRows = draft.permissions?.secrets || [];
    const secretsHtml = secRows
      .map((s, i) => {
        const k = s.kind || 'api-key';
        const isOff = OFFLINE_KINDS.has(k);
        return `<div class="tb-perm-sec-row" data-ps-idx="${i}">
          <input class="input sm mono" data-ps-prop="id" value="${esc(s.id || '')}" placeholder="api-key" aria-label="Secret ID">
          <input class="input sm" data-ps-prop="label" value="${esc(s.label || '')}" placeholder="API Key" aria-label="Secret label">
          <select class="input sm" data-ps-prop="kind" aria-label="Secret kind">${kindOptionsHtml(k)}</select>
          <input class="input sm mono" data-ps-prop="hosts" value="${isOff ? '' : esc((s.hosts || []).join(', '))}" placeholder="${isOff ? 'Offline only (no hosts)' : 'https://api.example.com'}" aria-label="Allowed hosts for secret"${isOff ? ' disabled' : ''}>
          <button type="button" class="btn ghost sm icon" data-ps-del="${i}" title="Remove secret" aria-label="Remove secret">${icon('trash', 13)}</button>
        </div>`;
      })
      .join('');
    const rawSched = draft.permissions?.schedule;
    const schedMs = rawSched && typeof rawSched === 'object' ? rawSched.everyMs || 0 : 0;
    const presetMs = { 300000: '5m', 900000: '15m', 1800000: '30m', 3600000: '1h', 21600000: '6h' };
    const schedEvery = presetMs[schedMs] || (typeof rawSched?.every === 'string' ? rawSched.every : '');
    const customSched = schedMs > 0 && !presetMs[schedMs];
    const customEveryVal = customSched ? `${Math.round(schedMs / 1000)}s` : '';
    const widgetOn = Boolean(draft.widget);
    const widgetSpan =
      draft.widget && typeof draft.widget === 'object' && draft.widget.span ? draft.widget.span : 'third';
    const hasPermsOrWidget = Boolean(
      permsOpen || hostsVal || userHostsOn || secRows.length || schedEvery || customSched || widgetOn,
    );
    return `${fieldsEditorHtml(draft.params || [], 'Parameters')}<div class="tb-sec">
      <div class="tb-sec-head"><h4>Sandboxed JS Script</h4><span class="chip">Isolated blob worker</span></div>
      <label class="tb-field-lbl" for="tb-scr-code">Function body <code>(input, params, helpers) =&gt; result</code></label>
      <textarea class="input mono" id="tb-scr-code" rows="9" style="width:100%" spellcheck="false">${esc(draft.code || '')}</textarea>
      <div style="margin-top:8px">
        <label class="tb-field-lbl" for="tb-sample-in">Sample input</label>
        <textarea class="input mono" id="tb-sample-in" rows="2" style="width:100%" spellcheck="false">${esc(draft.sampleInput || '')}</textarea>
      </div>
    </div>
    <details class="tb-sec tb-perms-adv"${hasPermsOrWidget ? ' open' : ''}>
      <summary><span class="dh-chev" aria-hidden="true">${icon('chevron-right', 14)}</span><span>Permissions &amp; Home Slot</span></summary>
      <div class="tb-perms-body">
        <p class="faint" style="margin:0 0 10px;font-size:11px">Optional. Users review and approve every declared host, secret, and schedule on first open.</p>
        <div style="margin-bottom:10px">
          <label class="tb-field-lbl" for="tb-perm-hosts">Allowed hosts (one origin per line, e.g. <code>https://api.github.com</code>)</label>
          <textarea class="input mono" id="tb-perm-hosts" rows="2" style="width:100%" spellcheck="false" placeholder="https://api.example.com">${esc(hostsVal)}</textarea>
          <label class="check" style="margin-top:6px"><input type="checkbox" id="tb-perm-userhosts"${userHostsOn ? ' checked' : ''}> <span>Allow user-typed hosts (asks per host)</span></label>
        </div>
        <div style="margin-bottom:10px">
          <div class="tb-sec-head" style="margin-bottom:6px"><span class="tb-field-lbl" style="margin:0">Saved secrets</span><button type="button" class="btn sm" id="tb-add-perm-sec">${icon('plus', 12)} Add secret</button></div>
          <div id="tb-perm-sec-list">${secretsHtml || '<div class="faint" style="font-size:11px">No saved secrets declared.</div>'}</div>
        </div>
        <div class="tb-perms-grid">
          <div>
            <label class="tb-field-lbl" for="tb-perm-every">Run on a schedule</label>
            <select class="input sm" id="tb-perm-every" style="width:100%">
              <option value=""${!schedEvery && !customSched ? ' selected' : ''}>Off</option>
              <option value="5m"${schedEvery === '5m' ? ' selected' : ''}>Every 5 min</option>
              <option value="15m"${schedEvery === '15m' ? ' selected' : ''}>Every 15 min</option>
              <option value="30m"${schedEvery === '30m' ? ' selected' : ''}>Every 30 min</option>
              <option value="1h"${schedEvery === '1h' ? ' selected' : ''}>Every hour</option>
              <option value="6h"${schedEvery === '6h' ? ' selected' : ''}>Every 6 hours</option>
              ${customSched ? `<option value="${esc(customEveryVal)}" selected>Custom (${esc(describeEvery(schedMs))})</option>` : ''}
            </select>
          </div>
          <label class="check" style="margin-bottom:6px;white-space:nowrap"><input type="checkbox" id="tb-widget-on"${widgetOn ? ' checked' : ''}> <span>Show as Home slot</span></label>
          <div>
            <label class="tb-field-lbl" for="tb-widget-span">Slot width</label>
            <select class="input sm" id="tb-widget-span" style="width:100%"${widgetOn ? '' : ' disabled'}>
              <option value="third"${widgetSpan === 'third' ? ' selected' : ''}>Third (4 col)</option>
              <option value="half"${widgetSpan === 'half' ? ' selected' : ''}>Half (6 col)</option>
              <option value="full"${widgetSpan === 'full' ? ' selected' : ''}>Full (12 col)</option>
            </select>
          </div>
        </div>
      </div>
    </details>`;
  }

  // Template tools call their inputs "fields"; script tools call them "params". Both use the same editor.
  function fieldList() {
    if (draft.mode === 'script') return (draft.params = draft.params || []);
    return (draft.fields = draft.fields || []);
  }

  function syncSelectValues() {
    if (!draft) return;
    if (draft.mode === 'template' || draft.mode === 'script') {
      $$('[data-f-idx]', m.box).forEach(card => {
        const i = Number(card.dataset.fIdx);
        const sel = $('[data-f-prop="type"]', card);
        if (sel && fieldList()[i]) sel.value = fieldList()[i].type;
      });
    }
  }

  function render({ focusSelector = null } = {}) {
    const prevScroll = $('.tb-body', m.box)?.scrollTop || 0;
    const prevPermsEl = $('.tb-perms-adv', m.box);
    if (prevPermsEl) permsOpen = prevPermsEl.open;
    stopPreview();
    m.box.classList.toggle('tb-pick-mode', step === 'pick');
    if (step === 'pick') {
      m.box.innerHTML = `<div class="dlg">
        <div class="dlg-head"><b>Create Custom Tool</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close">${icon('x')}</button></div>
        <div class="tb-body">
          <p class="muted" style="margin:0 0 10px">Choose how your tool works. Custom tools are saved with your DevHub data and work offline with zero CLI.</p>
          <div class="tb-starters">${MODE_CARDS.map(
            c => `<button type="button" class="tb-starter" data-tb-pick="${c.mode}">
              <div class="tb-starter-top">
                <span class="tb-starter-ic">${icon(c.icon, 15)}</span>
                <b>${esc(c.title)}</b>
                <span class="spacer"></span>
                <span class="chip">${esc(c.badge)}</span>
              </div>
              <p>${esc(c.desc)}</p>
            </button>`,
          ).join('')}</div>
        </div>
        <div class="tb-foot">
          <button type="button" class="btn sm" id="tb-pick-imp">${icon('upload', 13)} Import tool JSON…</button>
          <div class="spacer"></div>
          <button type="button" class="btn sm ghost" data-close>Cancel</button>
        </div>
      </div>`;
      $$('[data-tb-pick]', m.box).forEach(b => {
        b.onclick = () => {
          draft = makeStarter(b.dataset.tbPick);
          initialSnapshot = JSON.stringify(draft);
          step = 'edit';
          idTouched = false;
          render();
        };
      });
      $('#tb-pick-imp', m.box).onclick = () => {
        m.close();
        openToolImportFlow({ onImported: onSaved });
      };
      return;
    }

    const iconKeys = Object.keys(ICONS).sort();
    const det = draft.detect || { pattern: '', flags: '', what: '', label: '', priority: 45 };

    m.box.innerHTML = `<div class="dlg">
      <div class="dlg-head">
        ${!isEdit && !['template', 'reference', 'pipeline', 'script'].includes(editIdOrMode) ? `<button type="button" class="btn ghost sm" id="tb-back">← Modes</button>` : ''}
        <b>${esc(isEdit ? `Edit: ${draft.name || draft.id}` : `New ${MODE_CARDS.find(c => c.mode === draft.mode)?.title || 'Tool'}`)}</b>
        <span class="chip">${esc(draft.mode)}</span>
        <div class="spacer"></div>
        <button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close">${icon('x')}</button>
      </div>
      <div class="tb-body">
        <div class="tb-grid">
          <div class="tb-col">
            <div class="tb-sec">
              <div class="tb-sec-head">
                <h4>Basics</h4>
                <div class="spacer"></div>
                <button type="button" class="btn sm" id="tb-icon-toggle">${icon(draft.icon || 'bolt', 14)} Icon</button>
              </div>
              <div class="tb-form-grid">
                <div>
                  <label class="tb-field-lbl" for="tb-name">Name</label>
                  <input class="input sm" id="tb-name" value="${esc(draft.name)}" placeholder="My tool" style="width:100%">
                </div>
                <div>
                  <label class="tb-field-lbl" for="tb-id">ID (URL slug)</label>
                  <input class="input sm mono" id="tb-id" value="${esc(draft.id)}" ${isEdit ? 'readonly' : ''} placeholder="my-tool" style="width:100%">
                </div>
                <div>
                  <label class="tb-field-lbl" for="tb-group">Sidebar group</label>
                  <input class="input sm" id="tb-group" value="${esc(draft.group || 'Custom')}" placeholder="Custom" style="width:100%">
                </div>
                <div>
                  <label class="tb-field-lbl" for="tb-desc">Description</label>
                  <input class="input sm" id="tb-desc" value="${esc(draft.desc || '')}" placeholder="One-line summary" style="width:100%">
                </div>
              </div>
              ${iconOpen ? `<input class="input sm" id="tb-ic-filter" placeholder="Filter icons…" aria-label="Filter icons" style="width:100%;margin-top:8px"><div class="tb-icon-grid">${iconKeys.map(k => `<button type="button" class="tb-ic-btn${draft.icon === k ? ' on' : ''}" data-tb-ic="${esc(k)}" title="${esc(k)}" aria-label="Icon: ${esc(k)}" aria-pressed="${draft.icon === k}">${icon(k, 15)}</button>`).join('')}</div>` : ''}
            </div>

            ${renderModeEditor()}

            <div class="tb-sec">
              <button type="button" class="btn ghost sm" id="tb-det-toggle" aria-expanded="${detectOpen}">${icon('wand', 13)} ${detectOpen ? 'Hide' : 'Configure'} paste auto-detect (optional)</button>
              ${
                detectOpen
                  ? `<div class="tb-form-grid" style="margin-top:8px">
                <div><label class="tb-field-lbl" for="tb-det-pat">Regex pattern</label><input class="input sm mono" id="tb-det-pat" value="${esc(det.pattern || '')}" placeholder="^MYAPP-[0-9]+" style="width:100%"></div>
                <div><label class="tb-field-lbl" for="tb-det-flags">Flags (imsu)</label><input class="input sm mono" id="tb-det-flags" value="${esc(det.flags || '')}" placeholder="i" style="width:100%"></div>
                <div><label class="tb-field-lbl" for="tb-det-what">Detected as</label><input class="input sm" id="tb-det-what" value="${esc(det.what || '')}" placeholder="a ticket ID" style="width:100%"></div>
                <div><label class="tb-field-lbl" for="tb-det-lbl">Action label</label><input class="input sm" id="tb-det-lbl" value="${esc(det.label || '')}" placeholder="Open in tool" style="width:100%"></div>
              </div>`
                  : ''
              }
            </div>
          </div>

          <div class="tb-col tb-preview-wrap">
            <div class="tb-sec-head" style="margin-bottom:8px"><h4>Live Preview</h4><div class="spacer"></div><button type="button" class="btn ghost sm" id="tb-ref-prev">${icon('refresh', 12)} Refresh</button></div>
            <div class="tb-preview-host" id="tb-preview-host"></div>
          </div>
        </div>
      </div>
      <div class="tb-foot">
        <span class="chip" id="tb-val-msg">Checking…</span>
        ${isEdit ? `<button type="button" class="btn sm ghost danger" id="tb-del">${icon('trash', 13)} Delete</button>` : ''}
        <div class="spacer"></div>
        <button type="button" class="btn sm ghost" data-close>Cancel</button>
        <button type="button" class="btn sm" id="tb-save-only" data-tb-save="stay">Save</button>
        <button type="button" class="btn sm primary" id="tb-save-open" data-tb-save="open">Save &amp; Open</button>
      </div>
    </div>`;

    syncSelectValues();
    refreshValidationAndPreview();

    const body = $('.tb-body', m.box);
    if (body) body.scrollTop = prevScroll;
    if (focusSelector) setTimeout(() => $(focusSelector, m.box)?.focus({ preventScroll: true }), 0);
    $('#tb-ic-filter', m.box)?.addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase();
      $$('.tb-ic-btn', m.box).forEach(btn => {
        btn.hidden = Boolean(q && !btn.dataset.tbIc.toLowerCase().includes(q));
      });
    });
    $('#tb-back', m.box)?.addEventListener('click', () => {
      const goBack = () => {
        step = 'pick';
        render();
      };
      if (!isDirty()) return goBack();
      confirmDialog({
        title: 'Discard unsaved changes?',
        message: 'Going back to tool modes discards your edits.',
        confirmLabel: 'Discard',
        onConfirm: goBack,
      });
    });
    $('#tb-ref-prev', m.box)?.addEventListener('click', refreshValidationAndPreview);
    $('#tb-icon-toggle', m.box).onclick = () => {
      iconOpen = !iconOpen;
      render();
    };
    $('#tb-det-toggle', m.box).onclick = () => {
      detectOpen = !detectOpen;
      if (detectOpen && !draft.detect) draft.detect = { pattern: '', flags: '', what: '', label: '', priority: 45 };
      render();
    };

    const doSave = openAfter => {
      try {
        const saved = customTools.save(draft, { trust: true });
        toast(`${isEdit ? 'Updated' : 'Created'} ${saved.name}`);
        forceClose();
        if (onSaved) onSaved(saved);
        if (openAfter) Hub.go(saved.id);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    $('#tb-save-only', m.box).onclick = () => doSave(false);
    $('#tb-save-open', m.box).onclick = () => doSave(true);
    const delBtn = $('#tb-del', m.box);
    if (delBtn) {
      delBtn.onclick = () => {
        confirmDeleteCustomTool(draft.id, {
          onDone: () => {
            forceClose();
            onSaved?.(null);
          },
        });
      };
    }

    body.oninput = e => {
      const t = e.target;
      if (t.id === 'tb-name') {
        draft.name = t.value;
        if (!idTouched && !isEdit) {
          draft.id = slugifyToolId(t.value);
          const idInp = $('#tb-id', m.box);
          if (idInp) idInp.value = draft.id;
        }
        return debouncedPreview();
      }
      if (t.id === 'tb-id') {
        idTouched = true;
        draft.id = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-group') {
        draft.group = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-desc') {
        draft.desc = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-det-pat' || t.id === 'tb-det-flags' || t.id === 'tb-det-what' || t.id === 'tb-det-lbl') {
        draft.detect = draft.detect || { pattern: '', flags: '', what: '', label: '', priority: 45 };
        if (t.id === 'tb-det-pat') draft.detect.pattern = t.value;
        if (t.id === 'tb-det-flags') draft.detect.flags = t.value;
        if (t.id === 'tb-det-what') draft.detect.what = t.value;
        if (t.id === 'tb-det-lbl') draft.detect.label = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-sample-in') {
        draft.sampleInput = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-scr-code') {
        draft.code = t.value;
        return debouncedPreview();
      }
      if (t.id === 'tb-perm-hosts' || t.closest('[data-ps-idx]')) {
        syncScriptPermsFromUi();
        return;
      }

      const fCard = t.closest('[data-f-idx]');
      if (fCard && t.dataset.fProp) {
        const f = fieldList()[Number(fCard.dataset.fIdx)];
        if (!f) return;
        const prop = t.dataset.fProp;
        if (prop === 'options')
          f.options = t.value
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
        else f[prop] = t.value;
        return debouncedPreview();
      }

      const oCard = t.closest('[data-o-idx]');
      if (oCard && t.dataset.oProp) {
        const idx = Number(oCard.dataset.oIdx);
        lastFocusedOutIdx = idx;
        draft.outputs[idx][t.dataset.oProp] = t.value;
        return debouncedPreview();
      }

      if (t.dataset.sName !== undefined) {
        draft.sections[Number(t.dataset.sName)].name = t.value;
        return debouncedPreview();
      }
      const rRow = t.closest('[data-r-idx]');
      const sCard = t.closest('[data-s-idx]');
      if (rRow && sCard && t.dataset.rProp) {
        const sec = draft.sections[Number(sCard.dataset.sIdx)];
        const row = sec?.rows[Number(rRow.dataset.rIdx)];
        if (row) row[t.dataset.rProp] = t.value;
        return debouncedPreview();
      }

      const pCard = t.closest('[data-p-idx]');
      if (pCard && t.dataset.pProp && t.type !== 'checkbox') {
        const st = draft.steps[Number(pCard.dataset.pIdx)];
        if (st) st[t.dataset.pProp] = t.value;
        return debouncedPreview();
      }
    };

    function syncScriptPermsFromUi() {
      const hostsText = ($('#tb-perm-hosts', body)?.value || '').trim();
      const hosts = hostsText
        .split(/[\s,]+/)
        .map(s => s.trim())
        .filter(Boolean);
      const userHosts = Boolean($('#tb-perm-userhosts', body)?.checked);
      const secrets = $$('[data-ps-idx]', body)
        .map(row => {
          const id = ($('[data-ps-prop="id"]', row)?.value || '').trim();
          const label = ($('[data-ps-prop="label"]', row)?.value || '').trim();
          const kind = $('[data-ps-prop="kind"]', row)?.value || 'api-key';
          const isOff = OFFLINE_KINDS.has(kind);
          const hostsEl = $('[data-ps-prop="hosts"]', row);
          if (hostsEl) {
            hostsEl.disabled = isOff;
            hostsEl.placeholder = isOff ? 'Offline only (no hosts)' : 'https://api.example.com';
            if (isOff) hostsEl.value = '';
          }
          const hText = isOff ? '' : (hostsEl?.value || '').trim();
          const rowHosts = hText
            .split(/[\s,]+/)
            .map(s => s.trim())
            .filter(Boolean);
          return { id, label: label || id, kind, hosts: rowHosts };
        })
        .filter(s => s.id || s.label || s.hosts.length);
      const every = $('#tb-perm-every', body)?.value || '';
      const perms = {};
      if (hosts.length || userHosts)
        perms.network = { ...(hosts.length ? { hosts } : {}), ...(userHosts ? { userHosts: true } : {}) };
      if (secrets.length) perms.secrets = secrets;
      if (every) perms.schedule = { every };
      draft.permissions = Object.keys(perms).length ? perms : null;
      const widgetOn = Boolean($('#tb-widget-on', body)?.checked);
      const spanEl = $('#tb-widget-span', body);
      if (spanEl) spanEl.disabled = !widgetOn;
      draft.widget = widgetOn ? { span: spanEl?.value || 'third' } : null;
      updateValidationOnly();
    }

    body.onchange = e => {
      const t = e.target;
      if (
        t.id === 'tb-perm-userhosts' ||
        t.id === 'tb-perm-every' ||
        t.id === 'tb-widget-on' ||
        t.id === 'tb-widget-span' ||
        t.closest('[data-ps-idx]')
      ) {
        syncScriptPermsFromUi();
        return;
      }
      const fCard = t.closest('[data-f-idx]');
      if (fCard && t.dataset.fProp === 'type') {
        const f = fieldList()[Number(fCard.dataset.fIdx)];
        if (f) {
          f.type = t.value;
          if (f.type === 'select' && (!f.options || !f.options.length)) f.options = ['option-1', 'option-2'];
          render();
        }
        return;
      }
      const pCard = t.closest('[data-p-idx]');
      if (pCard && t.dataset.pProp && t.type === 'checkbox') {
        const st = draft.steps[Number(pCard.dataset.pIdx)];
        if (st) st[t.dataset.pProp] = t.checked;
        debouncedPreview();
      }
    };

    body.onclick = e => {
      const t = e.target;
      if (t.closest('#tb-add-perm-sec')) {
        syncScriptPermsFromUi();
        permsOpen = true;
        const cur = draft.permissions?.secrets || [];
        draft.permissions = {
          ...(draft.permissions || {}),
          secrets: [...cur, { id: '', label: '', kind: 'api-key', hosts: [] }],
        };
        return render({ focusSelector: `[data-ps-idx="${cur.length}"] [data-ps-prop="id"]` });
      }
      const psDel = t.closest('[data-ps-del]');
      if (psDel) {
        syncScriptPermsFromUi();
        permsOpen = true;
        const idx = Number(psDel.dataset.psDel);
        const cur = (draft.permissions?.secrets || []).filter((_, i) => i !== idx);
        const next = { ...(draft.permissions || {}) };
        if (cur.length) next.secrets = cur;
        else delete next.secrets;
        draft.permissions = Object.keys(next).length ? next : null;
        return render({ focusSelector: '#tb-add-perm-sec' });
      }
      const icBtn = t.closest('[data-tb-ic]');
      if (icBtn) {
        draft.icon = icBtn.dataset.tbIc;
        iconOpen = false;
        return render();
      }
      const ins = t.closest('[data-tb-ins]');
      if (ins) {
        const token = `{{${ins.dataset.tbIns}}}`;
        const card = $(`[data-o-idx="${lastFocusedOutIdx}"]`, body) || $('[data-o-idx]', body);
        const ta = card ? $('[data-o-prop="template"]', card) : null;
        if (ta) {
          const start = ta.selectionStart ?? ta.value.length;
          const end = ta.selectionEnd ?? start;
          ta.value = ta.value.slice(0, start) + token + ta.value.slice(end);
          const idx = Number(card.dataset.oIdx);
          draft.outputs[idx].template = ta.value;
          ta.focus();
          debouncedPreview();
        }
        return;
      }
      if (t.closest('#tb-add-field')) {
        const list = fieldList();
        list.push({
          key: `field${list.length + 1}`,
          label: `Field ${list.length + 1}`,
          type: 'text',
          default: '',
          placeholder: '',
        });
        return render({ focusSelector: `[data-f-idx="${list.length - 1}"] [data-f-prop="key"]` });
      }
      const fDel = t.closest('[data-f-del]');
      if (fDel) {
        fieldList().splice(Number(fDel.dataset.fDel), 1);
        return render({ focusSelector: '#tb-add-field' });
      }
      if (t.closest('#tb-add-out')) {
        draft.outputs.push({ label: `Output ${draft.outputs.length + 1}`, template: '' });
        return render({ focusSelector: `[data-o-idx="${draft.outputs.length - 1}"] [data-o-prop="label"]` });
      }
      const oDel = t.closest('[data-o-del]');
      if (oDel) {
        draft.outputs.splice(Number(oDel.dataset.oDel), 1);
        return render({ focusSelector: '#tb-add-out' });
      }
      if (t.closest('#tb-add-sec')) {
        draft.sections.push({
          id: `sec-${draft.sections.length + 1}`,
          name: `Section ${draft.sections.length + 1}`,
          rows: [{ title: 'Item', command: 'echo hi', note: '' }],
        });
        return render({ focusSelector: `[data-s-idx="${draft.sections.length - 1}"] [data-s-name]` });
      }
      const sAddRow = t.closest('[data-s-addrow]');
      if (sAddRow) {
        const si = Number(sAddRow.dataset.sAddrow);
        const rows = draft.sections[si].rows;
        rows.push({ title: 'Item', command: 'echo hi', note: '' });
        return render({
          focusSelector: `[data-s-idx="${si}"] [data-r-idx="${rows.length - 1}"] [data-r-prop="title"]`,
        });
      }
      const sDel = t.closest('[data-s-del]');
      if (sDel) {
        draft.sections.splice(Number(sDel.dataset.sDel), 1);
        return render({ focusSelector: '#tb-add-sec' });
      }
      const rDel = t.closest('[data-r-del]');
      if (rDel) {
        const [si, ri] = rDel.dataset.rDel.split(':').map(Number);
        draft.sections[si]?.rows.splice(ri, 1);
        return render({ focusSelector: `[data-s-addrow="${si}"]` });
      }
      if (t.closest('#tb-add-step')) {
        const op = $('#tb-new-op', body)?.value || 'trim';
        draft.steps.push({ op, enabled: true });
        return render({ focusSelector: `[data-p-idx="${draft.steps.length - 1}"] [data-p-prop="enabled"]` });
      }
      const pMv = t.closest('[data-p-mv]');
      if (pMv) {
        const i = Number(pMv.dataset.pI);
        const dir = Number(pMv.dataset.pMv);
        const target = i + dir;
        if (target >= 0 && target < draft.steps.length) {
          const [item] = draft.steps.splice(i, 1);
          draft.steps.splice(target, 0, item);
          render({ focusSelector: `[data-p-idx="${target}"] [data-p-mv="${dir}"]` });
        }
        return;
      }
      const pDel = t.closest('[data-p-del]');
      if (pDel) {
        draft.steps.splice(Number(pDel.dataset.pDel), 1);
        return render({ focusSelector: '#tb-add-step' });
      }
    };
  }

  render();
  return m;
}

export async function openToolImportFlow({ onImported } = {}) {
  const f = await pickFile('.json,application/json');
  if (!f) return null;
  const ref = parseBuiltinToolRef(f.text);
  if (ref) {
    // JSON exported from a built-in tool: adding it back re-enables that tool.
    if (Hub.byId[ref.id]) {
      toast(`${Hub.byId[ref.id].name} is already in DevHub`);
      return null;
    }
    if (!Hub.readdBuiltinTool(ref.id)) {
      toast(`This DevHub build has no built-in tool "${ref.id}"`, 'error');
      return null;
    }
    toast(`Added ${Hub.byId[ref.id]?.name || ref.id} back`);
    if (onImported) onImported([Hub.byId[ref.id]]);
    return [Hub.byId[ref.id]];
  }
  const res = validateToolPack(f.text, { knownIcons: ICONS });
  if (!res.ok) {
    toast(res.error, 'error');
    return null;
  }

  const finishImport = trustScripts => {
    try {
      const imported = customTools.importPack(f.text, { trustScripts, onConflict: 'suffix' });
      toast(`Imported ${imported.length} custom tool${imported.length === 1 ? '' : 's'}`);
      if (onImported) onImported(imported);
      return imported;
    } catch (err) {
      toast(err.message, 'error');
      return null;
    }
  };

  const scriptTools = res.tools.filter(t => t.mode === 'script');
  if (!scriptTools.length) return finishImport(false);

  const confirmDlg = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Review sandboxed script tools' });
  confirmDlg.box.innerHTML = `<div class="dlg">
    <div class="dlg-head"><b>Review Sandboxed Scripts (${scriptTools.length})</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">These imported tools include JavaScript that runs inside an isolated Web Worker. Review the code, and any hosts, secrets, or schedules requested, before trusting. Choosing <b>Import (ask before running)</b> lets you toggle individual hosts, secrets, and schedules on first open.</p>
    <div style="max-height:55vh;overflow:auto;margin-bottom:8px">${scriptTools.map(t => `<div style="margin-bottom:10px"><div style="font-size:13px;font-weight:600;margin-bottom:4px">${esc(t.name)} <span class="faint">(${esc(t.id)})</span></div>${permissionSummaryHtml(t)}<pre class="code" style="max-height:140px">${esc(t.code)}</pre></div>`).join('')}</div>
    <div class="dlg-actions">
      <div class="spacer"></div>
      <button type="button" class="btn sm ghost" data-close>Cancel</button>
      <button type="button" class="btn sm" id="ct-imp-trust">Trust &amp; enable scripts</button>
      <button type="button" class="btn sm primary" id="ct-imp-ask">Import (ask before running)</button>
    </div>
  </div>`;
  confirmDlg.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => confirmDlg.close()));
  $('#ct-imp-ask', confirmDlg.box).onclick = () => {
    confirmDlg.close();
    finishImport(false);
  };
  $('#ct-imp-trust', confirmDlg.box).onclick = () => {
    confirmDlg.close();
    finishImport(true);
  };
  setTimeout(() => $('#ct-imp-ask', confirmDlg.box)?.focus(), 0);
  return confirmDlg;
}

let featureInitialized = false;
export function initCustomToolsFeature() {
  customTools.init();
  Hub.openToolBuilder = openToolBuilder;
  Hub.openToolImportFlow = openToolImportFlow;
  if (featureInitialized) return;
  featureInitialized = true;
  initPermissionsSection();
  initSecretsSection();
  Hub.paletteSources.push(() => [
    {
      section: 'Actions',
      label: 'Create custom tool',
      icon: 'plus',
      kw: 'new custom tool builder create add template pipeline script reference',
      run: () => openToolBuilder(),
    },
    {
      section: 'Actions',
      label: 'Import custom tool…',
      icon: 'upload',
      kw: 'import custom tool pack json add',
      run: () => openToolImportFlow(),
    },
  ]);
}
