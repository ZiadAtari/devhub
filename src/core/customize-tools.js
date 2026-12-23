/* Customize > Tools section renderer and view-preset helpers. */
import Hub from './hub.js';
import { $, esc, todayStr } from './util.js';
import { icon } from './icons.js';
import { toast, download, pickFile, confirmDialog } from './ui.js';

const PRESETS_KEY = 'custom-presets';
const KIT_LABELS = {
  work: 'Work',
  debug: 'Debug',
  transform: 'Transform',
  inspect: 'Inspect',
  web: 'Web & network',
  generate: 'Generate',
  reference: 'Reference',
  node: 'Node.js',
};
const VIEW_PRESETS = [
  ['full', 'Full (all compiled)', ts => ts.map(t => t.id)],
  [
    'minimal',
    'Minimal (essentials)',
    ts => ts.filter(t => ['json', 'encode', 'diff', 'regex', 'url', 'time'].includes(t.id)).map(t => t.id),
  ],
  [
    'web',
    'Web & API',
    ts =>
      ts
        .filter(
          t => ['debug', 'web', 'inspect'].includes(t.kit) || ['json', 'encode', 'convert', 'time'].includes(t.id),
        )
        .map(t => t.id),
  ],
  [
    'node',
    'Node & Backend',
    ts =>
      ts
        .filter(t => ['node', 'debug', 'inspect'].includes(t.kit) || ['json', 'encode', 'time'].includes(t.id))
        .map(t => t.id),
  ],
  [
    'work',
    'Work & Notes',
    ts => ts.filter(t => t.kit === 'work' || ['json', 'diff', 'time'].includes(t.id)).map(t => t.id),
  ],
].map(([id, name, resolve]) => ({ id, name, resolve }));

const readCustomPresets = () => {
  const arr = Hub.store.get(PRESETS_KEY, []);
  return Array.isArray(arr)
    ? arr
        .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tools))
        .map(p => ({ id: p.id, name: p.name, tools: p.tools.filter(id => typeof id === 'string') }))
    : [];
};
const writeCustomPresets = list => Hub.store.set(PRESETS_KEY, list);
const keyOfIds = ids => [...new Set(ids)].sort().join(',');

export function renderToolsSection(body, { rerender, getState, modal: m }) {
  const st = getState();
  const build = Hub.build || {};
  const tools = Hub.tools.filter(t => t.id !== 'home');
  const toolIds = new Set(tools.map(t => t.id));
  for (const id of [...st.selectedTools]) if (!toolIds.has(id)) st.selectedTools.delete(id);

  const kitsOrder = [
    ...new Set([...(build.kits || []), ...tools.map(t => t.kit)].filter(k => k && tools.some(t => t.kit === k))),
  ];
  if (st.kitFilter && !kitsOrder.includes(st.kitFilter)) st.kitFilter = '';

  const visibleIds = tools.filter(t => !Hub.isHidden(t.id)).map(t => t.id);
  const curVisKey = keyOfIds(visibleIds);
  const pins = Hub.store.get('pins', []);

  const bPresets = VIEW_PRESETS.map(p => ({
    id: 'builtin:' + p.id,
    rawId: p.id,
    name: p.name,
    builtin: true,
    tools: p.resolve(tools),
  })).filter(p => p.tools.length);
  const cPresets = readCustomPresets().map(p => ({
    id: 'custom:' + p.id,
    rawId: p.id,
    name: p.name,
    builtin: false,
    tools: p.tools.filter(id => toolIds.has(id)),
  }));
  const allPresets = [...bPresets, ...cPresets];
  const matched = allPresets.find(p => keyOfIds(p.tools) === curVisKey) || null;
  if (st.selectedPreset && st.selectedPreset !== '__custom__' && !allPresets.some(p => p.id === st.selectedPreset))
    st.selectedPreset = null;
  const curSelId = st.selectedPreset || (matched ? matched.id : '__custom__');
  const curSelObj = allPresets.find(p => p.id === curSelId) || null;

  const q = st.toolFilter.trim().toLowerCase();
  const filtered = tools.filter(
    t =>
      (!st.kitFilter || t.kit === st.kitFilter) &&
      (!q || `${t.name} ${t.id} ${t.group || ''} ${t.kit || ''} ${t.desc || ''}`.toLowerCase().includes(q)),
  );
  const fSelCount = filtered.filter(t => st.selectedTools.has(t.id)).length;
  const allFSel = filtered.length > 0 && fSelCount === filtered.length;
  const selCount = fSelCount; // bulk buttons act only on the tools the filter shows
  st.shownSelected = filtered.filter(t => st.selectedTools.has(t.id)).map(t => t.id);
  const hasBuilder = Boolean(Hub.openToolBuilder && Hub.customTools);
  const opt = p =>
    `<option value="${esc(p.id)}"${curSelId === p.id ? ' selected' : ''}>${esc(p.name)} (${p.tools.length})${keyOfIds(p.tools) === curVisKey ? ' · active' : ''}</option>`;
  const kitLabel = k => KIT_LABELS[k] || tools.find(t => t.kit === k)?.group || k;
  const removedBuiltins = Hub.removedBuiltinTools();

  const kitSelectHtml =
    kitsOrder.length > 1
      ? `<select class="input sm" id="cu-kit-sel" aria-label="Filter by kit"><option value=""${st.kitFilter === '' ? ' selected' : ''}>All kits (${tools.length})</option>${kitsOrder
          .map(k => {
            const inK = tools.filter(t => t.kit === k);
            return `<option value="${esc(k)}"${st.kitFilter === k ? ' selected' : ''}>${esc(kitLabel(k))} (${inK.filter(t => !Hub.isHidden(t.id)).length}/${inK.length})</option>`;
          })
          .join('')}</select>`
      : '';
  body.innerHTML = `<div class="cust-tools-top"><div class="input-ic cust-tl-search">${icon('search', 14)}<input class="input sm" id="cu-tl-q" placeholder="Filter tools…" aria-label="Filter tools" value="${esc(st.toolFilter)}"></div>${kitSelectHtml}${hasBuilder ? `<button type="button" class="btn sm ghost" id="cu-tool-imp" title="Add a single custom or exported tool (.json)">${icon('upload', 13)} Import tool</button><button type="button" class="btn sm primary" id="cu-tool-new">${icon('plus', 13)} New tool</button>` : ''}</div><div class="cust-tools-presets"><span class="cust-presets-lbl">Preset</span><select class="input sm" id="cu-preset-sel" aria-label="Tool visibility preset">${!matched || curSelId === '__custom__' ? `<option value="__custom__"${curSelId === '__custom__' ? ' selected' : ''}>Custom (${visibleIds.length})</option>` : ''}<optgroup label="Built-in">${bPresets.map(opt).join('')}</optgroup>${cPresets.length ? `<optgroup label="Saved">${cPresets.map(opt).join('')}</optgroup>` : ''}</select><button class="btn sm" id="cu-preset-apply" ${curSelId === '__custom__' ? 'disabled' : ''}>Apply</button><button class="btn sm" id="cu-preset-save">${icon('plus', 13)} Save</button>${curSelObj && !curSelObj.builtin ? `<button class="btn sm ghost danger icon" id="cu-preset-del" title="Delete preset" aria-label="Delete preset ${esc(curSelObj.name)}">${icon('trash', 13)}</button>` : ''}</div>${st.savingPreset ? `<div class="row" style="margin-bottom:8px;gap:6px"><input class="input sm" id="cu-preset-name" style="flex:1;min-width:160px" placeholder="Preset name…" aria-label="Preset name"><button class="btn sm primary" id="cu-preset-save-ok">Save</button><button class="btn sm ghost" id="cu-preset-save-cancel">Cancel</button></div>` : ''}${
    removedBuiltins.length
      ? `<div class="cust-restore-bar" id="cu-tl-restore-bar"><span class="muted">${removedBuiltins.length} built-in tool${removedBuiltins.length === 1 ? '' : 's'} deleted</span><button type="button" class="btn sm" id="cu-tl-restore-all" data-tl-restore-all>Restore built-ins</button></div>`
      : ''
  }<div class="cust-bulk"><label class="check"><input type="checkbox" id="cu-sel-all" ${allFSel ? 'checked' : ''} ${filtered.length ? '' : 'disabled'}> <span>Select all (${filtered.length})</span></label><div class="spacer"></div>${
    selCount
      ? `<button class="btn sm" id="cu-sel-show">${icon('eye', 13)} Show (${selCount})</button><button class="btn sm" id="cu-sel-hide">${icon('eye-off', 13)} Hide (${selCount})</button><button class="btn sm danger" id="cu-sel-del">${icon('trash', 13)} Delete (${selCount})</button><button class="btn ghost sm" id="cu-sel-clr">Clear</button>`
      : `<span class="muted" id="cu-tl-count">${visibleIds.length} / ${tools.length} shown</span>`
  }</div><div class="cust-tool-list">${
    filtered
      .map(t => {
        const hidden = Hub.isHidden(t.id),
          pinned = pins.includes(t.id),
          checked = st.selectedTools.has(t.id);
        return `<div class="cust-tool${hidden ? ' off' : ''}${checked ? ' sel' : ''}" data-tl-row="${esc(t.id)}"><input type="checkbox" class="cust-tl-chk" data-tl-sel="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${checked ? 'checked' : ''}><div class="cust-tool-ic">${icon(t.icon, 14)}</div><div class="cust-tool-info"><b>${esc(t.name)}</b><span>${esc(t.group || '')}</span>${t.custom ? '<span class="cust-pair-tag">Custom</span>' : ''}</div><div class="cust-row-acts"><button type="button" class="btn ghost sm icon${pinned ? ' on' : ''}" data-tl-pin="${esc(t.id)}" title="${pinned ? 'Unpin' : 'Pin'}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${esc(t.name)}" aria-pressed="${pinned}">${icon(pinned ? 'star-fill' : 'star', 13)}</button><details class="cust-more"><summary class="btn ghost sm icon" title="More actions" aria-label="More actions for ${esc(t.name)}">${icon('more', 13)}</summary><div class="cust-more-pop">${t.custom && hasBuilder ? `<button type="button" class="cust-more-item" data-tl-edit="${esc(t.id)}" aria-label="Edit ${esc(t.name)}">${icon('sliders', 13)}<span>Edit tool</span></button>` : ''}${hasBuilder ? `<button type="button" class="cust-more-item" data-tl-exp="${esc(t.id)}" aria-label="Export ${esc(t.name)} JSON">${icon('download', 13)}<span>Export JSON</span></button>` : ''}<button type="button" class="cust-more-item danger" data-tl-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">${icon('trash', 13)}<span>Delete tool</span></button></div></details></div><button type="button" class="cust-vis${hidden ? '' : ' on'}" data-tl-vis="${esc(t.id)}" aria-pressed="${!hidden}"><span class="cust-vis-dot"></span>${hidden ? 'Hidden' : 'Shown'}</button></div>`;
      })
      .join('') || '<div class="muted" style="padding:14px;text-align:center">No tools match.</div>'
  }</div><div class="settings-foot"><button class="btn sm" id="cu-pf-exp" title="Save theme, pins, layout & visible tools to restore in another browser">${icon('download', 13)} Export setup</button><button class="btn sm" id="cu-pf-imp" title="Restore a saved DevHub setup profile (.json) in this browser">${icon('upload', 13)} Restore setup…</button><div class="spacer"></div><span class="faint" style="font-size:11.5px">Setup profile: theme, pins &amp; visible tools</span></div><details class="cust-adv-build" id="cu-adv-build"${st.advBuildOpen ? ' open' : ''}><summary>Advanced: Custom HTML build (CLI)</summary><div class="cust-adv-build-body"><p class="muted"><b>Export setup</b> transfers your preferences between browsers. <b>Build config</b> (<code>devhub.config.json</code>) is for compiling a smaller standalone <code>DevHub.html</code> from source with only your chosen tools.</p><div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" id="cu-cfg-exp">${icon('code', 13)} Download devhub.config.json</button><code class="mono cust-cmd">npm run devhub -- build --config devhub.config.json</code><button type="button" class="btn ghost sm icon" id="cu-copy-cmd" title="Copy command" aria-label="Copy build command">${icon('copy', 12)}</button></div></div></details>`;

  const kitSel = $('#cu-kit-sel', body);
  if (kitSel) {
    kitSel.value = st.kitFilter || '';
    kitSel.onchange = () => {
      st.kitFilter = kitSel.value || '';
      rerender();
    };
  }
  const pSel = $('#cu-preset-sel', body);
  if (pSel) pSel.value = curSelId;
  const selAll = $('#cu-sel-all', body);
  if (selAll) selAll.indeterminate = fSelCount > 0 && !allFSel;
  const advBuild = $('#cu-adv-build', body);
  if (advBuild)
    advBuild.addEventListener('toggle', () => {
      st.advBuildOpen = advBuild.open;
      if (advBuild.open) advBuild.scrollIntoView({ block: 'nearest' });
    });

  const commitPreset = () => {
    const nmIn = $('#cu-preset-name', body);
    const name = (nmIn?.value || '').trim();
    if (!name) {
      toast('Enter a preset name', 'error');
      return nmIn?.focus();
    }
    const list = readCustomPresets();
    const ex = list.find(p => p.name.toLowerCase() === name.toLowerCase());
    const id = ex
      ? ex.id
      : `${
          name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'p'
        }-${Date.now().toString(36)}`;
    writeCustomPresets([...list.filter(p => p.id !== id), { id, name, tools: visibleIds }]);
    st.savingPreset = false;
    st.selectedPreset = 'custom:' + id;
    toast(`Saved preset "${name}"`);
    rerender();
  };
  if (st.savingPreset) {
    $('#cu-preset-name', body).onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitPreset();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        st.savingPreset = false;
        rerender();
      }
    };
  }
  body.oninput = e => {
    if (e.target.id !== 'cu-tl-q') return;
    st.toolFilter = e.target.value;
    const pos = e.target.selectionStart;
    rerender();
    const next = $('#cu-tl-q', m.box);
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  };
  body.onchange = e => {
    const t = e.target;
    if (t.id === 'cu-preset-sel') {
      st.selectedPreset = t.value;
      return rerender();
    }
    if (t.id === 'cu-sel-all') {
      filtered.forEach(x => (allFSel ? st.selectedTools.delete(x.id) : st.selectedTools.add(x.id)));
      return rerender();
    }
    if (t.dataset.tlSel) {
      if (t.checked) st.selectedTools.add(t.dataset.tlSel);
      else st.selectedTools.delete(t.dataset.tlSel);
      rerender();
    }
  };
  body.onclick = async e => {
    const t = e.target;
    if (t.closest('#cu-tool-new') && Hub.openToolBuilder) {
      Hub.openToolBuilder(null, { onSaved: () => rerender() });
      return;
    }
    if (t.closest('#cu-tool-imp') && Hub.openToolImportFlow) {
      await Hub.openToolImportFlow({ onImported: () => rerender() });
      return;
    }
    const ed = t.closest('[data-tl-edit]');
    if (ed && Hub.openToolBuilder) {
      Hub.openToolBuilder(ed.dataset.tlEdit, { onSaved: () => rerender() });
      return;
    }
    const expTool = t.closest('[data-tl-exp]');
    if (expTool && Hub.customTools) {
      const id = expTool.dataset.tlExp;
      download(`devhub-tool-${id}.json`, Hub.customTools.exportTool(id));
      return toast('Tool exported');
    }
    // Delete tools for good after a confirmation. Built-in tools can be restored via "Restore built-ins".
    const confirmDeleteTools = ids => {
      const entries = ids.map(id => Hub.byId[id]).filter(x => x && x.id !== 'home' && (x.builtin || x.custom));
      if (!entries.length) return;
      const one = entries.length === 1;
      const hasBuiltin = entries.some(x => x.builtin);
      const hasCustom = entries.some(x => x.custom);
      const what = one ? entries[0].name || entries[0].id : `${entries.length} tools`;
      const hint =
        hasBuiltin && !hasCustom
          ? `You can bring ${one ? 'it' : 'them'} back anytime with "Restore built-ins" at the top of Customize → Tools.`
          : hasCustom && !hasBuiltin
            ? `To keep a copy first, use ⋯ → Export tool JSON before deleting.`
            : `Built-in tools can be brought back with "Restore built-ins"; for custom tools, use ⋯ → Export tool JSON first.`;
      confirmDialog({
        title: `Delete ${what}?`,
        message: `${one ? 'This tool' : 'These tools'} will be removed from DevHub. ${hint}`,
        confirmLabel: one ? 'Delete tool' : `Delete ${entries.length} tools`,
        onConfirm: () => {
          let total = 0;
          for (const x of entries) {
            const ok = x.custom ? Hub.customTools?.remove(x.id) : Hub.removeBuiltinTool(x.id);
            if (ok) {
              st.selectedTools.delete(x.id);
              total++;
            }
          }
          st.selectedPreset = null;
          if (total) toast(one ? `Deleted ${what}` : `Deleted ${total} tool${total === 1 ? '' : 's'}`);
          rerender();
        },
      });
    };
    if (t.closest('#cu-tl-restore-all') || t.closest('[data-tl-restore-all]')) {
      const rest = Hub.removedBuiltinTools();
      rest.forEach(x => Hub.readdBuiltinTool(x.id));
      Hub.syncBuiltinTools();
      toast(`Restored ${rest.length} built-in tool${rest.length === 1 ? '' : 's'}`);
      return rerender();
    }
    const delTool = t.closest('[data-tl-del]');
    if (delTool) return confirmDeleteTools([delTool.dataset.tlDel]);
    if (t.closest('#cu-copy-cmd')) return Hub.copy('npm run devhub -- build --config devhub.config.json');
    if (t.closest('#cu-preset-apply') && curSelObj) {
      Hub.setVisibleOnly(curSelObj.tools);
      st.selectedTools.clear();
      st.selectedPreset = null;
      toast(`Applied: ${curSelObj.name}`);
      return rerender();
    }
    if (t.closest('#cu-preset-save')) {
      st.savingPreset = !st.savingPreset;
      rerender();
      if (st.savingPreset) $('#cu-preset-name', m.box)?.focus();
      return;
    }
    if (t.closest('#cu-preset-del') && curSelObj && !curSelObj.builtin) {
      const removed = readCustomPresets().find(p => p.id === curSelObj.rawId);
      writeCustomPresets(readCustomPresets().filter(p => p.id !== curSelObj.rawId));
      st.selectedPreset = null;
      toast('Deleted ' + curSelObj.name, null, {
        action: {
          label: 'Undo',
          run: () => {
            if (!removed) return;
            const list = readCustomPresets().filter(p => p.id !== removed.id);
            list.push(removed);
            writeCustomPresets(list);
            rerender();
          },
        },
      });
      return rerender();
    }
    if (t.closest('#cu-preset-save-ok')) return commitPreset();
    if (t.closest('#cu-preset-save-cancel')) {
      st.savingPreset = false;
      return rerender();
    }
    const kit = t.closest('[data-kit-filter]');
    if (kit) {
      st.kitFilter = kit.dataset.kitFilter || '';
      return rerender();
    }
    if (t.closest('#cu-sel-del')) return confirmDeleteTools([...(st.shownSelected || [])]);
    if (t.closest('#cu-sel-show') || t.closest('#cu-sel-hide')) {
      const hide = !!t.closest('#cu-sel-hide'),
        ids = [...(st.shownSelected || [])];
      if (!ids.length) return;
      Hub.setManyHidden(ids, hide);
      ids.forEach(id => st.selectedTools.delete(id));
      st.selectedPreset = null;
      toast(`${hide ? 'Hid' : 'Shown'} ${ids.length}`);
      return rerender();
    }
    if (t.closest('#cu-sel-clr')) {
      st.selectedTools.clear();
      return rerender();
    }
    const vis = t.closest('[data-tl-vis]');
    if (vis) {
      st.selectedPreset = null;
      Hub.setHidden(vis.dataset.tlVis, !Hub.isHidden(vis.dataset.tlVis));
      return rerender();
    }
    const pin = t.closest('[data-tl-pin]');
    if (pin) {
      Hub.togglePin(pin.dataset.tlPin);
      return rerender();
    }
    if (t.closest('#cu-pf-exp')) {
      download(`devhub-profile-${todayStr()}.json`, Hub.exportProfile());
      return toast('Setup exported');
    }
    if (t.closest('#cu-pf-imp')) {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      confirmDialog({
        title: 'Restore setup?',
        message: `Replace your theme, pins, layout, and visible tools with ${f.name}? You can Undo right after restoring.`,
        confirmLabel: 'Restore',
        onConfirm: () => {
          const prevProfile = Hub.exportProfile();
          try {
            Hub.importProfile(f.text);
            st.selectedPreset = null;
            st.selectedTools.clear();
            toast('Setup restored', null, {
              action: {
                label: 'Undo',
                run: () => {
                  try {
                    Hub.importProfile(prevProfile);
                    toast('Setup restore undone');
                    rerender();
                  } catch (e) {}
                },
              },
            });
            rerender();
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      });
      return;
    }
    if (t.closest('#cu-cfg-exp')) {
      download('devhub.config.json', Hub.exportBuildConfig());
      return toast('Build config exported');
    }
    const row = t.closest('[data-tl-row]');
    if (row && !t.closest('button,input,a,label,details,summary')) {
      const id = row.dataset.tlRow;
      if (st.selectedTools.has(id)) st.selectedTools.delete(id);
      else st.selectedTools.add(id);
      rerender();
    }
  };
}
