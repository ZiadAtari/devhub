/* =============================================================================
   TOOL BUILDER UI: zero-CLI visual creator, editor, live preview, and
   validated JSON pack importer with script trust confirmation.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, debounce } from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, modal, pickFile } from './ui.js';
import { customTools, confirmDeleteCustomTool, parseBuiltinToolRef, renderCustomToolView } from './custom-tools.js';
import { initPermissionsSection, permissionSummaryHtml } from './permissions-ui.js';
import { initSecretsSection } from './secrets-ui.js';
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
    desc: 'Write a pure JavaScript transform executed in an isolated blob worker with no DOM or network access.',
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
  let previewCleanup = null;
  let lastFocusedOutIdx = 0;

  const m = modal({
    cls: 'tb-dlg data-dlg',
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
  m.close = () => {
    stopPreview();
    prevClose();
  };

  const validateDraft = () =>
    validateCustomTool(draft, {
      reservedIds: builtinIdSet(),
      knownIcons: ICONS,
    });

  const refreshValidationAndPreview = () => {
    const host = $('#tb-preview-host', m.box);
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
                <input class="input sm mono" data-f-prop="key" value="${esc(f.key)}" placeholder="key" style="width:110px">
                <input class="input sm" data-f-prop="label" value="${esc(f.label)}" placeholder="Label" style="flex:1;min-width:110px">
                <select class="input sm" data-f-prop="type" style="width:105px">
                  ${typeOpts.map(([v, l]) => `<option value="${v}"${f.type === v ? ' selected' : ''}>${l}</option>`).join('')}
                </select>
                <button type="button" class="btn ghost sm icon" data-f-del="${i}" title="Remove field">${icon('trash', 13)}</button>
              </div>
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <input class="input sm" data-f-prop="default" value="${esc(f.type === 'checkbox' ? '' : f.default || '')}" placeholder="Default value" style="flex:1;min-width:110px">
                ${f.type === 'select' ? `<input class="input sm" data-f-prop="options" value="${esc((f.options || []).join(', '))}" placeholder="Options (comma-separated)" style="flex:1.4;min-width:140px">` : ''}
                ${f.type === 'number' || f.type === 'range' ? ['min', 'max', 'step'].map(k => `<input class="input sm mono" type="number" data-f-prop="${k}" value="${esc(f[k] ?? '')}" placeholder="${k}" style="width:70px">`).join('') : ''}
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
                <input class="input sm" data-o-prop="label" value="${esc(o.label)}" placeholder="Tab label" style="flex:1">
                ${outputs.length > 1 ? `<button type="button" class="btn ghost sm icon" data-o-del="${i}" title="Remove output">${icon('trash', 13)}</button>` : ''}
              </div>
              <textarea class="input mono" rows="3" data-o-prop="template" style="width:100%" placeholder="Use {{key}} or {{key | upper}}">${esc(o.template)}</textarea>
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
                <input class="input sm" data-s-name="${si}" value="${esc(sec.name)}" placeholder="Section name" style="flex:1;font-weight:600">
                <button type="button" class="btn sm" data-s-addrow="${si}">${icon('plus', 12)} Row</button>
                ${secs.length > 1 ? `<button type="button" class="btn ghost sm icon" data-s-del="${si}" title="Delete section">${icon('trash', 13)}</button>` : ''}
              </div>
              ${(sec.rows || [])
                .map(
                  (r, ri) => `<div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap" data-r-idx="${ri}">
                    <input class="input sm" data-r-prop="title" value="${esc(r.title)}" placeholder="Title" style="flex:1;min-width:110px">
                    <input class="input sm mono" data-r-prop="command" value="${esc(r.command)}" placeholder="Command / value" style="flex:1.4;min-width:140px">
                    <input class="input sm" data-r-prop="note" value="${esc(r.note || '')}" placeholder="Note (optional)" style="flex:1;min-width:100px">
                    ${sec.rows.length > 1 ? `<button type="button" class="btn ghost sm icon" data-r-del="${si}:${ri}" title="Remove row">${icon('x', 13)}</button>` : ''}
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
      const opOpts = Object.entries(PIPELINE_OPS)
        .map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`)
        .join('');
      return `<div class="tb-sec">
        <div class="tb-sec-head">
          <h4>Transform Steps</h4>
          <div class="spacer"></div>
          <select class="input sm" id="tb-new-op" style="width:175px">${opOpts}</select>
          <button type="button" class="btn sm" id="tb-add-step">${icon('plus', 13)} Add</button>
        </div>
        ${steps
          .map((st, i) => {
            const meta = PIPELINE_OPS[st.op] || { label: st.op };
            let paramHtml = '';
            if (st.op === 'prefix-suffix') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px"><input class="input sm mono" data-p-prop="prefix" value="${esc(st.prefix || '')}" placeholder="Prefix" style="flex:1"><input class="input sm mono" data-p-prop="suffix" value="${esc(st.suffix || '')}" placeholder="Suffix" style="flex:1"></div>`;
            } else if (st.op === 'replace') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="find" value="${esc(st.find || '')}" placeholder="Find" style="flex:1;min-width:90px"><input class="input sm mono" data-p-prop="replace" value="${esc(st.replace || '')}" placeholder="Replace" style="flex:1;min-width:90px"><label class="check" style="font-size:12px"><input type="checkbox" data-p-prop="regex" ${st.regex ? 'checked' : ''}> Regex</label><input class="input sm mono" data-p-prop="flags" value="${esc(st.flags || 'g')}" placeholder="Flags" style="width:55px"></div>`;
            } else if (st.op === 'filter-lines') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="pattern" value="${esc(st.pattern || '')}" placeholder="Contains / pattern" style="flex:1;min-width:120px"><label class="check" style="font-size:12px"><input type="checkbox" data-p-prop="regex" ${st.regex ? 'checked' : ''}> Regex</label><label class="check" style="font-size:12px"><input type="checkbox" data-p-prop="invert" ${st.invert ? 'checked' : ''}> Exclude</label></div>`;
            } else if (st.op === 'extract') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><input class="input sm mono" data-p-prop="pattern" value="${esc(st.pattern || '')}" placeholder="Regex pattern" style="flex:1.4;min-width:130px"><input class="input sm mono" data-p-prop="flags" value="${esc(st.flags || 'g')}" placeholder="Flags" style="width:55px"><input class="input sm mono" data-p-prop="join" value="${esc(st.join ?? '\\n')}" placeholder="Join" style="width:70px"></div>`;
            } else if (st.op === 'split-join') {
              paramHtml = `<div class="row" style="gap:6px;margin-top:6px"><input class="input sm mono" data-p-prop="sep" value="${esc(st.sep ?? ',')}" placeholder="Split separator" style="flex:1"><input class="input sm mono" data-p-prop="join" value="${esc(st.join ?? '\\n')}" placeholder="Join with" style="flex:1"></div>`;
            }
            return `<div class="tb-item-card" data-p-idx="${i}">
              <div class="row" style="gap:6px">
                <input type="checkbox" data-p-prop="enabled" ${st.enabled !== false ? 'checked' : ''} title="Enable step">
                <b style="font-size:12.5px;flex:1">${i + 1}. ${esc(meta.label)}</b>
                <button type="button" class="btn ghost sm icon" data-p-mv="-1" data-p-i="${i}" ${i === 0 ? 'disabled' : ''}>${icon('chevron-up', 13)}</button>
                <button type="button" class="btn ghost sm icon" data-p-mv="1" data-p-i="${i}" ${i === steps.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 13)}</button>
                ${steps.length > 1 ? `<button type="button" class="btn ghost sm icon" data-p-del="${i}">${icon('trash', 13)}</button>` : ''}
              </div>
              ${paramHtml}
            </div>`;
          })
          .join('')}
        <div style="margin-top:8px">
          <label class="tb-field-lbl">Sample input</label>
          <textarea class="input mono" id="tb-sample-in" rows="3" style="width:100%" spellcheck="false">${esc(draft.sampleInput || '')}</textarea>
        </div>
      </div>`;
    }

    return `${fieldsEditorHtml(draft.params || [], 'Parameters')}<div class="tb-sec">
      <div class="tb-sec-head"><h4>Sandboxed JS Transform</h4><span class="chip">Isolated blob worker</span></div>
      <label class="tb-field-lbl">Function body <code>(input, params, helpers) =&gt; result</code></label>
      <textarea class="input mono" id="tb-scr-code" rows="9" style="width:100%" spellcheck="false">${esc(draft.code || '')}</textarea>
      <div style="margin-top:8px">
        <label class="tb-field-lbl">Sample input</label>
        <textarea class="input mono" id="tb-sample-in" rows="2" style="width:100%" spellcheck="false">${esc(draft.sampleInput || '')}</textarea>
      </div>
    </div>`;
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

  function render() {
    stopPreview();
    m.box.classList.toggle('tb-pick-mode', step === 'pick');
    if (step === 'pick') {
      m.box.innerHTML = `<div class="dlg">
        <div class="dlg-head"><b>Create Custom Tool</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close">${icon('x')}</button></div>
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
        <button type="button" class="btn ghost sm icon" data-close title="Close">${icon('x')}</button>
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
              ${iconOpen ? `<div class="tb-icon-grid">${iconKeys.map(k => `<button type="button" class="tb-ic-btn${draft.icon === k ? ' on' : ''}" data-tb-ic="${esc(k)}" title="${esc(k)}">${icon(k, 15)}</button>`).join('')}</div>` : ''}
            </div>

            ${renderModeEditor()}

            <div class="tb-sec">
              <button type="button" class="btn ghost sm" id="tb-det-toggle" aria-expanded="${detectOpen}">${icon('wand', 13)} ${detectOpen ? 'Hide' : 'Configure'} paste auto-detect (optional)</button>
              ${
                detectOpen
                  ? `<div class="tb-form-grid" style="margin-top:8px">
                <div><label class="tb-field-lbl">Regex pattern</label><input class="input sm mono" id="tb-det-pat" value="${esc(det.pattern || '')}" placeholder="^MYAPP-[0-9]+" style="width:100%"></div>
                <div><label class="tb-field-lbl">Flags (imsu)</label><input class="input sm mono" id="tb-det-flags" value="${esc(det.flags || '')}" placeholder="i" style="width:100%"></div>
                <div><label class="tb-field-lbl">Detected as</label><input class="input sm" id="tb-det-what" value="${esc(det.what || '')}" placeholder="a ticket ID" style="width:100%"></div>
                <div><label class="tb-field-lbl">Action label</label><input class="input sm" id="tb-det-lbl" value="${esc(det.label || '')}" placeholder="Open in tool" style="width:100%"></div>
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
    $('#tb-back', m.box)?.addEventListener('click', () => {
      step = 'pick';
      render();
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
        m.close();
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
            m.close();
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

    body.onchange = e => {
      const t = e.target;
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
        return render();
      }
      const fDel = t.closest('[data-f-del]');
      if (fDel) {
        fieldList().splice(Number(fDel.dataset.fDel), 1);
        return render();
      }
      if (t.closest('#tb-add-out')) {
        draft.outputs.push({ label: `Output ${draft.outputs.length + 1}`, template: '' });
        return render();
      }
      const oDel = t.closest('[data-o-del]');
      if (oDel) {
        draft.outputs.splice(Number(oDel.dataset.oDel), 1);
        return render();
      }
      if (t.closest('#tb-add-sec')) {
        draft.sections.push({
          id: `sec-${draft.sections.length + 1}`,
          name: `Section ${draft.sections.length + 1}`,
          rows: [{ title: 'Item', command: 'echo hi', note: '' }],
        });
        return render();
      }
      const sAddRow = t.closest('[data-s-addrow]');
      if (sAddRow) {
        draft.sections[Number(sAddRow.dataset.sAddrow)].rows.push({ title: 'Item', command: 'echo hi', note: '' });
        return render();
      }
      const sDel = t.closest('[data-s-del]');
      if (sDel) {
        draft.sections.splice(Number(sDel.dataset.sDel), 1);
        return render();
      }
      const rDel = t.closest('[data-r-del]');
      if (rDel) {
        const [si, ri] = rDel.dataset.rDel.split(':').map(Number);
        draft.sections[si]?.rows.splice(ri, 1);
        return render();
      }
      if (t.closest('#tb-add-step')) {
        const op = $('#tb-new-op', body)?.value || 'trim';
        draft.steps.push({ op, enabled: true });
        return render();
      }
      const pMv = t.closest('[data-p-mv]');
      if (pMv) {
        const i = Number(pMv.dataset.pI);
        const dir = Number(pMv.dataset.pMv);
        const target = i + dir;
        if (target >= 0 && target < draft.steps.length) {
          const [item] = draft.steps.splice(i, 1);
          draft.steps.splice(target, 0, item);
          render();
        }
        return;
      }
      const pDel = t.closest('[data-p-del]');
      if (pDel) {
        draft.steps.splice(Number(pDel.dataset.pDel), 1);
        return render();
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
    <div class="dlg-head"><b>Review Sandboxed Scripts (${scriptTools.length})</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close>${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">These imported tools include JavaScript that runs inside an isolated Web Worker (no direct DOM, storage, or network). Review the code, and any hosts or secrets a tool asks for, before trusting it.</p>
    ${scriptTools.map(t => `<div style="margin-bottom:10px"><div style="font-size:12.5px;font-weight:600;margin-bottom:4px">${esc(t.name)} <span class="faint">(${esc(t.id)})</span></div>${permissionSummaryHtml(t)}<pre class="code" style="max-height:140px">${esc(t.code)}</pre></div>`).join('')}
    <div class="dlg-actions">
      <button type="button" class="btn sm primary" id="ct-imp-ask">Import (ask before running)</button>
      <button type="button" class="btn sm" id="ct-imp-trust">Trust &amp; enable scripts</button>
    </div>
  </div>`;
  $('#ct-imp-ask', confirmDlg.box).onclick = () => {
    confirmDlg.close();
    finishImport(false);
  };
  $('#ct-imp-trust', confirmDlg.box).onclick = () => {
    confirmDlg.close();
    finishImport(true);
  };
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
