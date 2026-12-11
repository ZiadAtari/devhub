/* =============================================================================
   CUSTOMIZE UI: Themes, Tools & Kits visibility/presets/profiles, Connection & Sync.
   ============================================================================= */
import Hub from './hub.js';
import { $, $$, esc, todayStr } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile } from './ui.js';
import { themes } from './themes.js';
import { connection } from './connection.js';
import { statusHTML, exportBackup, importBackup } from './storage-ui.js';
import { dataFile } from './storage.js';

const PRESETS_KEY = 'custom-presets';

const VIEW_PRESETS = [
  {
    id: 'full',
    name: 'Full (all compiled)',
    resolve: tools => tools.map(t => t.id),
  },
  {
    id: 'minimal',
    name: 'Minimal (essentials)',
    resolve: tools => {
      const want = new Set(['json', 'encode', 'diff', 'regex', 'url', 'time']);
      return tools.filter(t => want.has(t.id)).map(t => t.id);
    },
  },
  {
    id: 'web',
    name: 'Web & API',
    resolve: tools => {
      const kits = new Set(['debug', 'web', 'inspect']);
      const extra = new Set(['json', 'encode', 'convert', 'time']);
      return tools.filter(t => kits.has(t.kit) || extra.has(t.id)).map(t => t.id);
    },
  },
  {
    id: 'node',
    name: 'Node & Backend',
    resolve: tools => {
      const kits = new Set(['node', 'debug', 'inspect']);
      const extra = new Set(['json', 'encode', 'time']);
      return tools.filter(t => kits.has(t.kit) || extra.has(t.id)).map(t => t.id);
    },
  },
  {
    id: 'work',
    name: 'Work & Notes',
    resolve: tools => {
      const kits = new Set(['work']);
      const extra = new Set(['json', 'diff', 'time']);
      return tools.filter(t => kits.has(t.kit) || extra.has(t.id)).map(t => t.id);
    },
  },
];

function readCustomPresets() {
  const arr = Hub.store.get(PRESETS_KEY, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tools))
    .map(p => ({ id: p.id, name: p.name, tools: p.tools.filter(id => typeof id === 'string') }));
}

function writeCustomPresets(list) {
  Hub.store.set(PRESETS_KEY, list);
}

const keyOfIds = ids => [...new Set(ids)].sort().join(',');

export function openCustomizeDialog(initialTab = 'themes') {
  if ($('.modal.cust-dlg')) return;
  const m = modal({ cls: 'cust-dlg', label: 'Customize DevHub' });
  let tab = initialTab,
    toolFilter = '',
    kitFilter = '',
    selectedTools = new Set(),
    selectedPreset = null,
    savingPreset = false,
    helpOpen = false,
    openAdapterCfg = null,
    advancedSyncOpen = false;

  function renderThemesTab(body) {
    const pref = themes.activePref(),
      activeId = themes.activeId(),
      resolved = themes.resolvedTheme(),
      pair = themes.pair(),
      list = themes.list(),
      darkThemes = list.filter(t => t.colorScheme === 'dark'),
      lightThemes = list.filter(t => t.colorScheme === 'light');

    const sysLabel = pref === 'system' ? `Following system (${resolved.name})` : 'Follow system';

    body.innerHTML = `<div class="row" style="margin-bottom:10px">
        <button class="btn sm${pref === 'system' ? ' primary' : ''}" id="cu-sys">${icon('sliders', 14)} ${esc(sysLabel)}</button>
        <div class="spacer"></div>
        <button class="btn sm" id="cu-th-imp">${icon('upload', 14)} Import theme…</button>
        <button class="btn sm" id="cu-th-exp">${icon('download', 14)} Export active</button>
      </div>
      <div class="cust-pair">
        <div class="cust-pair-row">
          <span class="faint" style="font-size:12px;font-weight:600">Quick toggle pair</span>
          <label class="cust-pair-pick">${icon('moon', 13)} <span>Dark</span> ${
            darkThemes.length
              ? `<select class="input sm" id="cu-pair-dark">${darkThemes
                  .map(
                    t =>
                      `<option value="${esc(t.id)}"${pair.dark && pair.dark.id === t.id ? ' selected' : ''}>${esc(t.name)}</option>`,
                  )
                  .join('')}</select>`
              : '<span class="muted">(none)</span>'
          }</label>
          <label class="cust-pair-pick">${icon('sun', 13)} <span>Light</span> ${
            lightThemes.length
              ? `<select class="input sm" id="cu-pair-light">${lightThemes
                  .map(
                    t =>
                      `<option value="${esc(t.id)}"${pair.light && pair.light.id === t.id ? ' selected' : ''}>${esc(t.name)}</option>`,
                  )
                  .join('')}</select>`
              : '<span class="muted">(none)</span>'
          }</label>
        </div>
        <div class="muted" style="font-size:12px;margin-top:6px">The sidebar sun/moon button and Follow system switch between these two themes. Clicking a card below also updates its side.</div>
      </div>
      <div class="cust-themes">${list
        .map(t => {
          const isSel = pref === t.id || (pref === 'system' && activeId === t.id);
          const isPairDark = pair.dark && pair.dark.id === t.id;
          const isPairLight = pair.light && pair.light.id === t.id;
          const pairBadge = isPairDark
            ? '<span class="cust-pair-tag">Dark toggle</span>'
            : isPairLight
              ? '<span class="cust-pair-tag">Light toggle</span>'
              : '';
          const tk = t.tokens || {};
          const dots = ['--bg', '--panel', '--accent', '--ok']
            .map(k => `<i style="background:${esc(tk[k] || '#888')}"></i>`)
            .join('');
          return `<div class="cust-theme${isSel ? ' on' : ''}" data-theme-pick="${esc(t.id)}">
          <div class="cust-dots">${dots}</div>
          <div class="cust-theme-meta"><b>${esc(t.name)}</b><span>${esc(t.colorScheme)}${t.builtin ? '' : ' · custom'}</span></div>
          ${pairBadge}
          ${t.builtin ? '' : `<button class="btn ghost sm icon cust-th-del" data-theme-del="${esc(t.id)}" title="Remove custom theme">${icon('trash', 13)}</button>`}
        </div>`;
        })
        .join('')}</div>`;

    $('#cu-sys', body).onclick = () => {
      themes.apply('system', true);
      render();
    };
    const bindPair = (selId, scheme) => {
      const sel = $(selId, body);
      if (!sel) return;
      sel.onchange = () => {
        const picked = themes.setPreferred(scheme, sel.value);
        if (!picked) return;
        const curScheme = themes.resolvedTheme().colorScheme;
        if (pref !== 'system' && curScheme === scheme) {
          themes.apply(sel.value, true);
        } else {
          toast(`${scheme === 'dark' ? 'Dark' : 'Light'} toggle theme set to ${picked.name}`);
        }
        render();
      };
    };
    bindPair('#cu-pair-dark', 'dark');
    bindPair('#cu-pair-light', 'light');
    $('#cu-th-exp', body).onclick = () => {
      const id = themes.activeId();
      download(`devhub-theme-${id}.json`, themes.exportTheme(id));
      toast('Theme exported');
    };
    $('#cu-th-imp', body).onclick = async () => {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        const t = themes.importTheme(f.text, true);
        toast('Imported & applied ' + t.name);
        render();
      } catch (e) {
        toast(e.message, 'error');
      }
    };
    $$('[data-theme-pick]', body).forEach(
      card =>
        (card.onclick = e => {
          if (e.target.closest('[data-theme-del]')) return;
          themes.apply(card.dataset.themePick, true);
          render();
        }),
    );
    $$('[data-theme-del]', body).forEach(
      btn =>
        (btn.onclick = e => {
          e.stopPropagation();
          themes.removeCustom(btn.dataset.themeDel);
          toast('Removed custom theme');
          render();
        }),
    );
  }

  function renderToolsTab(body) {
    const build = Hub.build || {};
    const tools = Hub.tools.filter(t => t.id !== 'home');
    const toolIds = new Set(tools.map(t => t.id));
    selectedTools = new Set([...selectedTools].filter(id => toolIds.has(id)));

    const kitsOrder = [];
    const seenKits = new Set();
    for (const k of build.kits || []) {
      if (!seenKits.has(k) && tools.some(t => t.kit === k)) {
        seenKits.add(k);
        kitsOrder.push(k);
      }
    }
    for (const t of tools) {
      if (t.kit && !seenKits.has(t.kit)) {
        seenKits.add(t.kit);
        kitsOrder.push(t.kit);
      }
    }
    if (kitFilter && !seenKits.has(kitFilter)) kitFilter = '';

    const visibleIds = tools.filter(t => !Hub.isHidden(t.id)).map(t => t.id);
    const visibleCount = visibleIds.length;
    const curVisKey = keyOfIds(visibleIds);
    const pins = Hub.store.get('pins', []);

    const builtinPresets = VIEW_PRESETS.map(p => ({
      id: 'builtin:' + p.id,
      rawId: p.id,
      name: p.name,
      builtin: true,
      tools: p.resolve(tools),
    })).filter(p => p.tools.length > 0);
    const customPresets = readCustomPresets().map(p => ({
      id: 'custom:' + p.id,
      rawId: p.id,
      name: p.name,
      builtin: false,
      tools: p.tools.filter(id => toolIds.has(id)),
    }));
    const allPresets = [...builtinPresets, ...customPresets];
    const matchedPreset = allPresets.find(p => keyOfIds(p.tools) === curVisKey) || null;
    if (selectedPreset && selectedPreset !== '__custom__' && !allPresets.some(p => p.id === selectedPreset)) {
      selectedPreset = null;
    }
    const curSelId = selectedPreset || (matchedPreset ? matchedPreset.id : '__custom__');
    const curSelObj = allPresets.find(p => p.id === curSelId) || null;

    const q = toolFilter.trim().toLowerCase();
    const filtered = tools.filter(t => {
      if (kitFilter && t.kit !== kitFilter) return false;
      if (!q) return true;
      return (t.name + ' ' + t.id + ' ' + (t.group || '') + ' ' + (t.kit || '') + ' ' + (t.desc || ''))
        .toLowerCase()
        .includes(q);
    });

    const filteredSelCount = filtered.filter(t => selectedTools.has(t.id)).length;
    const allFilteredSel = filtered.length > 0 && filteredSelCount === filtered.length;
    const someFilteredSel = filteredSelCount > 0 && !allFilteredSel;
    const selCount = selectedTools.size;

    const renderPresetOpt = p => {
      const activeTag = keyOfIds(p.tools) === curVisKey ? ' · active' : '';
      return `<option value="${esc(p.id)}"${curSelId === p.id ? ' selected' : ''}>${esc(p.name)} (${p.tools.length})${activeTag}</option>`;
    };

    body.innerHTML = `<div class="row" style="margin-bottom:10px">
        <span class="chip">Build: ${esc(build.preset || 'custom')} (${tools.length} compiled)</span>
        <span class="chip ok">${visibleCount} / ${tools.length} visible</span>
        <div class="spacer"></div>
        <button class="btn ghost sm" id="cu-help-toggle" aria-expanded="${helpOpen}">${icon('info', 13)} How presets &amp; builds work</button>
      </div>
      ${
        helpOpen
          ? `<div class="panel cust-help">
          <ul>
            <li><b>View presets &amp; Show/Hide (instant):</b> Changes which tools appear in the sidebar right away. Hidden tools stay inside this HTML file and can still be opened from <span class="kbd">Ctrl+K</span> or shown again later.</li>
            <li><b>Compile a smaller HTML file:</b> Click <b>Export devhub.config.json</b> below (saves your currently visible tools) and run:
              <div class="row" style="margin-top:5px;gap:6px"><code class="mono cust-cmd">npm run devhub -- build --config devhub.config.json</code><button class="btn ghost sm" id="cu-copy-cmd">${icon('copy', 12)} Copy</button></div>
            </li>
          </ul>
        </div>`
          : ''
      }
      <div class="cust-preset-bar">
        <label class="faint" for="cu-preset-sel" style="font-size:12px;font-weight:600">View preset</label>
        <select class="input sm" id="cu-preset-sel">
          ${!matchedPreset || curSelId === '__custom__' ? `<option value="__custom__"${curSelId === '__custom__' ? ' selected' : ''}>Custom (${visibleCount} tools)</option>` : ''}
          <optgroup label="Built-in presets">${builtinPresets.map(renderPresetOpt).join('')}</optgroup>
          ${customPresets.length ? `<optgroup label="Saved presets">${customPresets.map(renderPresetOpt).join('')}</optgroup>` : ''}
        </select>
        <button class="btn sm primary" id="cu-preset-apply" ${curSelId === '__custom__' ? 'disabled' : ''}>Apply</button>
        <button class="btn sm" id="cu-preset-save">${icon('plus', 13)} Save current…</button>
        ${curSelObj && !curSelObj.builtin ? `<button class="btn sm ghost danger icon" id="cu-preset-del" title="Delete saved preset">${icon('trash', 13)}</button>` : ''}
      </div>
      ${
        savingPreset
          ? `<div class="row" style="margin-bottom:10px;gap:8px">
          <input class="input sm" id="cu-preset-name" style="flex:1;min-width:180px" placeholder="Preset name (e.g. Backend daily)…">
          <button class="btn sm primary" id="cu-preset-save-ok">Save</button>
          <button class="btn sm ghost" id="cu-preset-save-cancel">Cancel</button>
        </div>`
          : ''
      }
      ${
        kitsOrder.length > 1
          ? `<div class="cust-kits" role="group" aria-label="Filter by kit">
          <button class="cust-kit${kitFilter === '' ? ' on' : ''}" data-kit-filter="">All (${tools.length})</button>
          ${kitsOrder
            .map(k => {
              const inKit = tools.filter(t => t.kit === k);
              const visKit = inKit.filter(t => !Hub.isHidden(t.id)).length;
              return `<button class="cust-kit${kitFilter === k ? ' on' : ''}" data-kit-filter="${esc(k)}">${esc(k)} <span>${visKit}/${inKit.length}</span></button>`;
            })
            .join('')}
        </div>`
          : ''
      }
      <div class="row" style="margin-bottom:8px">
        <input class="input sm" id="cu-tl-q" style="flex:1;min-width:180px" placeholder="Filter tools by name, group, kit or description…" value="${esc(toolFilter)}">
        <button class="btn sm" id="cu-tl-all">Show all</button>
      </div>
      <div class="cust-bulk">
        <label class="check"><input type="checkbox" id="cu-sel-all" ${allFilteredSel ? 'checked' : ''} ${filtered.length ? '' : 'disabled'}> <span>Select all (${filtered.length})</span></label>
        <div class="spacer"></div>
        <button class="btn sm" id="cu-sel-show" ${selCount ? '' : 'disabled'}>${icon('eye', 13)} Show selected${selCount ? ` (${selCount})` : ''}</button>
        <button class="btn sm" id="cu-sel-hide" ${selCount ? '' : 'disabled'}>${icon('eye-off', 13)} Hide selected${selCount ? ` (${selCount})` : ''}</button>
        ${selCount ? '<button class="btn ghost sm" id="cu-sel-clr">Clear</button>' : ''}
      </div>
      <div class="cust-tool-list">${
        filtered
          .map(t => {
            const hidden = Hub.isHidden(t.id),
              pinned = pins.includes(t.id),
              checked = selectedTools.has(t.id);
            return `<div class="cust-tool${hidden ? ' off' : ''}${checked ? ' sel' : ''}" data-tl-row="${esc(t.id)}">
          <input type="checkbox" class="cust-tl-chk" data-tl-sel="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${checked ? 'checked' : ''}>
          <div class="cust-tool-ic">${icon(t.icon, 15)}</div>
          <div class="cust-tool-info">
            <div class="row" style="gap:6px"><b>${esc(t.name)}</b><span class="faint" style="font-size:11.5px">${esc(t.group || '')}${t.kit ? ' · ' + esc(t.kit) : ''}</span></div>
            <div class="muted" style="font-size:12px">${esc(t.desc || '')}</div>
          </div>
          <button class="btn ghost sm icon${pinned ? ' on' : ''}" data-tl-pin="${esc(t.id)}" title="${pinned ? 'Unpin' : 'Pin'}">${icon(pinned ? 'star-fill' : 'star', 14)}</button>
          <button class="btn sm${hidden ? '' : ' primary'}" data-tl-vis="${esc(t.id)}">${icon(hidden ? 'eye-off' : 'eye', 13)} ${hidden ? 'Hidden' : 'Shown'}</button>
        </div>`;
          })
          .join('') || '<div class="muted" style="padding:14px;text-align:center">No tools match that filter.</div>'
      }</div>
      <div class="dlg-actions" style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px">
        <button class="btn sm" id="cu-pf-exp">${icon('download', 14)} Export profile</button>
        <button class="btn sm" id="cu-pf-imp">${icon('upload', 14)} Import profile…</button>
        <button class="btn sm" id="cu-cfg-exp">${icon('code', 14)} Export devhub.config.json</button>
      </div>`;

    const selAll = $('#cu-sel-all', body);
    if (selAll) selAll.indeterminate = someFilteredSel;

    $('#cu-help-toggle', body).onclick = () => {
      helpOpen = !helpOpen;
      render();
    };
    const copyCmd = $('#cu-copy-cmd', body);
    if (copyCmd) {
      copyCmd.onclick = () => Hub.copy('npm run devhub -- build --config devhub.config.json');
    }

    const presetSel = $('#cu-preset-sel', body);
    presetSel.onchange = () => {
      selectedPreset = presetSel.value;
      render();
    };
    $('#cu-preset-apply', body).onclick = () => {
      if (!curSelObj) return;
      Hub.setVisibleOnly(curSelObj.tools);
      selectedTools.clear();
      selectedPreset = null;
      toast(`Applied preset: ${curSelObj.name} (${curSelObj.tools.length} tools)`);
      render();
    };
    $('#cu-preset-save', body).onclick = () => {
      savingPreset = !savingPreset;
      render();
      if (savingPreset) {
        const nm = $('#cu-preset-name', m.box);
        if (nm) nm.focus();
      }
    };
    const presetDel = $('#cu-preset-del', body);
    if (presetDel && curSelObj && !curSelObj.builtin) {
      presetDel.onclick = () => {
        writeCustomPresets(readCustomPresets().filter(p => p.id !== curSelObj.rawId));
        selectedPreset = null;
        toast('Deleted preset ' + curSelObj.name);
        render();
      };
    }
    if (savingPreset) {
      const nmIn = $('#cu-preset-name', body);
      const commitSave = () => {
        const name = (nmIn.value || '').trim();
        if (!name) {
          toast('Enter a preset name', 'error');
          nmIn.focus();
          return;
        }
        const slug = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const list = readCustomPresets();
        const existing = list.find(p => p.name.toLowerCase() === name.toLowerCase());
        const id = existing
          ? existing.id
          : slug
            ? `${slug}-${Date.now().toString(36)}`
            : `p-${Date.now().toString(36)}`;
        const nextList = list.filter(p => p.id !== id);
        nextList.push({ id, name, tools: visibleIds });
        writeCustomPresets(nextList);
        savingPreset = false;
        selectedPreset = 'custom:' + id;
        toast(`Saved preset "${name}" (${visibleIds.length} tools)`);
        render();
      };
      $('#cu-preset-save-ok', body).onclick = commitSave;
      $('#cu-preset-save-cancel', body).onclick = () => {
        savingPreset = false;
        render();
      };
      nmIn.onkeydown = e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitSave();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          savingPreset = false;
          render();
        }
      };
    }

    $$('[data-kit-filter]', body).forEach(
      b =>
        (b.onclick = () => {
          kitFilter = b.dataset.kitFilter || '';
          render();
        }),
    );

    const qIn = $('#cu-tl-q', body);
    qIn.oninput = () => {
      toolFilter = qIn.value;
      const pos = qIn.selectionStart;
      render();
      const next = $('#cu-tl-q', m.box);
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    };
    $('#cu-tl-all', body).onclick = () => {
      Hub.store.set('hidden-tools', []);
      Hub.refreshNav();
      if (Hub.current() === 'home') Hub.reload();
      selectedPreset = null;
      toast('All tools shown');
      render();
    };
    if (selAll) {
      selAll.onchange = () => {
        if (allFilteredSel) {
          filtered.forEach(t => selectedTools.delete(t.id));
        } else {
          filtered.forEach(t => selectedTools.add(t.id));
        }
        render();
      };
    }
    $('#cu-sel-show', body).onclick = () => {
      const ids = [...selectedTools];
      if (!ids.length) return;
      Hub.setManyHidden(ids, false);
      selectedTools.clear();
      selectedPreset = null;
      toast(`Shown ${ids.length} tool${ids.length === 1 ? '' : 's'}`);
      render();
    };
    $('#cu-sel-hide', body).onclick = () => {
      const ids = [...selectedTools];
      if (!ids.length) return;
      Hub.setManyHidden(ids, true);
      selectedTools.clear();
      selectedPreset = null;
      toast(`Hid ${ids.length} tool${ids.length === 1 ? '' : 's'}`);
      render();
    };
    const clrBtn = $('#cu-sel-clr', body);
    if (clrBtn) {
      clrBtn.onclick = () => {
        selectedTools.clear();
        render();
      };
    }
    $$('[data-tl-sel]', body).forEach(
      chk =>
        (chk.onchange = () => {
          const id = chk.dataset.tlSel;
          if (chk.checked) selectedTools.add(id);
          else selectedTools.delete(id);
          render();
        }),
    );
    $$('[data-tl-row]', body).forEach(
      row =>
        (row.onclick = e => {
          if (e.target.closest('button, input, a, label')) return;
          const id = row.dataset.tlRow;
          if (selectedTools.has(id)) selectedTools.delete(id);
          else selectedTools.add(id);
          render();
        }),
    );
    $$('[data-tl-vis]', body).forEach(
      b =>
        (b.onclick = () => {
          const id = b.dataset.tlVis;
          selectedPreset = null;
          Hub.setHidden(id, !Hub.isHidden(id));
          render();
        }),
    );
    $$('[data-tl-pin]', body).forEach(
      b =>
        (b.onclick = () => {
          Hub.togglePin(b.dataset.tlPin);
          render();
        }),
    );
    $('#cu-pf-exp', body).onclick = () => {
      download(`devhub-profile-${todayStr()}.json`, Hub.exportProfile());
      toast('Profile exported');
    };
    $('#cu-pf-imp', body).onclick = async () => {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        Hub.importProfile(f.text);
        selectedPreset = null;
        selectedTools.clear();
        toast('Profile imported');
        render();
      } catch (e) {
        toast(e.message, 'error');
      }
    };
    $('#cu-cfg-exp', body).onclick = () => {
      download('devhub.config.json', Hub.exportBuildConfig());
      toast('Build config exported');
    };
  }

  function renderConnectionTab(body) {
    const isOff = connection.isOffline();
    const canToggle = connection.canToggleOnline();
    const buildMode = connection.buildMode();
    const hosts = connection.allowedHosts();
    const adapters = connection.listAdapters();
    const activeId = connection.activeAdapterId();
    const activeAdapter = connection.activeAdapter();

    const primaryAdapters = adapters.filter(a => a.id === 'file' || a.id === 'gist');
    const advancedAdapters = adapters.filter(a => a.id !== 'file' && a.id !== 'gist');

    const renderAdapterCard = a => {
      const isActive = a.id === activeId;
      const st = typeof a.statusLabel === 'function' ? a.statusLabel() : '';
      const desc =
        a.id === 'file'
          ? 'Save tasks, notes, and snippets to a devhub-data.json file on your PC — put it in OneDrive, iCloud, or Dropbox to sync without an account.'
          : a.desc || '';
      const cfgLabel = openAdapterCfg === a.id ? 'Close' : a.status() === 'connected' ? 'Configure' : 'Set up';
      const canUse =
        !isActive &&
        (a.id === 'file' ||
          a.status() === 'connected' ||
          (canToggle && typeof a.status === 'function' && a.status() === 'connected'));

      return `<div class="panel cust-adapter${isActive ? ' on' : ''}" style="padding:12px 14px;margin-bottom:10px">
        <div class="row">
          <b>${esc(a.name)}</b>
          ${isActive ? '<span class="chip ok">Active</span>' : ''}
          ${st ? `<span class="faint" style="font-size:12px">${esc(st)}</span>` : ''}
          <div class="spacer"></div>
          ${a.id === 'file' ? '' : `<button class="btn sm" data-ad-cfg="${esc(a.id)}">${cfgLabel}</button>`}
          ${canUse ? `<button class="btn sm" data-ad-use="${esc(a.id)}">Use</button>` : ''}
        </div>
        <div class="muted" style="font-size:12.5px;margin-top:4px">${esc(desc)}</div>
        ${
          a.id === 'file'
            ? `<div class="row" style="margin-top:10px">${statusHTML(false)}${
                dataFile.supported
                  ? dataFile.status === 'none'
                    ? `<button class="btn sm" data-storage="link">${icon('link', 13)} Create file…</button><button class="btn sm" data-storage="open">${icon('file', 13)} Open existing…</button>`
                    : `<button class="btn sm" data-storage="open">${icon('file', 13)} Switch…</button><button class="btn sm ghost" data-storage="unlink">Unlink</button>`
                  : ''
              }</div>`
            : ''
        }
        <div class="cust-ad-cfg" data-ad-host="${esc(a.id)}"></div>
      </div>`;
    };

    const heading = !canToggle ? 'Locked to Offline mode' : isOff ? 'Offline mode is on' : 'Online mode is on';
    const subtext = !canToggle
      ? 'This build locks network access off in the browser policy. Every tool works normally offline.'
      : isOff
        ? 'All outbound network requests are blocked. Every tool works normally on this device.'
        : 'Cloud sync is allowed. Your tool inputs still never leave this browser.';

    const buildLabel =
      buildMode === 'offline' ? 'Strict offline' : buildMode === 'allowlist' ? 'Allowlist' : 'Online-capable';

    body.innerHTML = `<div class="cust-net-card${isOff ? '' : ' online'}">
        <div class="cust-net-ic">${icon(isOff ? 'shield' : buildMode === 'allowlist' ? 'wifi' : 'cloud', 18)}</div>
        <div class="cust-net-meta">
          <b>${esc(heading)}</b>
          <div class="muted">${esc(subtext)}</div>
        </div>
        <div class="row" style="gap:8px;flex:none">
          ${
            !isOff && activeAdapter && activeAdapter.kind === 'remote' && activeAdapter.status() === 'connected'
              ? `<button class="btn sm" id="cu-sync-now">${icon('refresh', 13)} Sync now</button>`
              : ''
          }
          ${
            canToggle
              ? `<button type="button" role="switch" aria-checked="${!isOff}" class="cust-switch${!isOff ? ' on' : ''}" id="cu-net-toggle" title="${isOff ? 'Switch to Online mode' : 'Switch to Offline mode'}">
                  <span class="cust-switch-track"><span class="cust-switch-thumb"></span></span>
                  <span>${isOff ? 'Offline' : 'Online'}</span>
                </button>`
              : '<span class="chip">Locked</span>'
          }
        </div>
      </div>
      <div class="lbl" style="margin:0 0 8px">Where to sync your workspace</div>
      <div class="cust-adapters">${primaryAdapters.map(renderAdapterCard).join('')}</div>
      <button type="button" class="btn ghost sm cust-adv-btn" id="cu-adv-toggle" aria-expanded="${advancedSyncOpen}">
        ${icon('sliders', 13)} <span>${advancedSyncOpen ? 'Hide' : 'Show'} advanced sync &amp; technical details</span>
      </button>
      ${
        advancedSyncOpen
          ? `<div class="cust-adv-body">
              ${advancedAdapters.map(renderAdapterCard).join('')}
              <div class="panel cust-tech">
                <div class="kv" style="grid-template-columns:130px 1fr;gap:6px 12px">
                  <div class="k">Network guard</div><div class="v">${connection.isNetworkGuarded() ? 'Active (fetch, XHR, WebSocket, sendBeacon blocked)' : 'Off (Online mode)'}</div>
                  <div class="k">Build policy</div><div class="v">${esc(buildLabel)}</div>
                  ${buildMode === 'allowlist' ? `<div class="k">Allowed hosts</div><div class="v">${esc(hosts.join(', ') || 'none')}</div>` : ''}
                </div>
              </div>
            </div>`
          : ''
      }
      <div class="dlg-actions" style="margin-top:12px;border-top:1px solid var(--border);padding-top:12px">
        <button class="btn sm" id="cu-bk-exp">${icon('download', 14)} Export backup</button>
        <button class="btn sm" id="cu-bk-imp">${icon('upload', 14)} Import backup…</button>
      </div>`;

    const toggleBtn = $('#cu-net-toggle', body);
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        connection.toggleOffline(true);
        render();
      };
    }
    $('#cu-adv-toggle', body).onclick = () => {
      advancedSyncOpen = !advancedSyncOpen;
      render();
    };
    const syncBtn = $('#cu-sync-now', body);
    if (syncBtn) syncBtn.onclick = () => connection.syncNow(true);
    $('#cu-bk-exp', body).onclick = exportBackup;
    $('#cu-bk-imp', body).onclick = importBackup;

    $$('[data-ad-use]', body).forEach(
      b =>
        (b.onclick = () => {
          const id = b.dataset.adUse;
          const a = connection.getAdapter(id);
          if (a && a.kind === 'remote' && connection.isOffline() && connection.canToggleOnline()) {
            connection.setOffline(false, false);
          }
          connection.setActiveAdapter(id);
          toast('Active sync: ' + (a?.name || id));
          render();
        }),
    );
    $$('[data-ad-cfg]', body).forEach(
      b =>
        (b.onclick = () => {
          const id = b.dataset.adCfg;
          openAdapterCfg = openAdapterCfg === id ? null : id;
          if (openAdapterCfg && id !== 'file' && id !== 'gist') advancedSyncOpen = true;
          render();
        }),
    );
    if (openAdapterCfg) {
      const a = connection.getAdapter(openAdapterCfg);
      const host = $(`[data-ad-host="${CSS.escape(openAdapterCfg)}"]`, body);
      if (a && host && typeof a.configure === 'function') {
        a.configure(host, {
          onDone: () => {
            openAdapterCfg = null;
            render();
          },
        });
      }
    }
  }

  function render() {
    m.box.innerHTML = `<div class="dlg">
      <div class="dlg-head">
        <b>Customize DevHub</b>
        <div class="seg" id="cu-tabs" style="margin-left:14px">
          <button data-tab="themes" class="${tab === 'themes' ? 'on' : ''}">Themes</button>
          <button data-tab="tools" class="${tab === 'tools' ? 'on' : ''}">Tools &amp; Kits</button>
          <button data-tab="connection" class="${tab === 'connection' ? 'on' : ''}">Connection &amp; Sync</button>
        </div>
        <div class="spacer"></div>
        <button class="btn ghost sm icon" data-close title="Close (Esc)">${icon('x')}</button>
      </div>
      <div id="cu-body"></div>
    </div>`;
    $$('#cu-tabs button', m.box).forEach(
      b =>
        (b.onclick = () => {
          tab = b.dataset.tab;
          render();
        }),
    );
    const body = $('#cu-body', m.box);
    if (tab === 'themes') renderThemesTab(body);
    else if (tab === 'tools') renderToolsTab(body);
    else renderConnectionTab(body);
  }

  render();
  const offConn = connection.onChange(() => {
    if (tab === 'connection') render();
  });
  const prevClose = m.close;
  m.close = () => {
    offConn();
    prevClose();
    if (Hub.current() === 'home') Hub.reload();
  };
  return m;
}

export function initCustomizeUI() {
  Hub.openCustomize = openCustomizeDialog;
  const btn = $('#customize');
  if (btn) btn.addEventListener('click', () => openCustomizeDialog('themes'));
  Hub.paletteSources.push(() => [
    {
      section: 'Actions',
      label: 'Customize DevHub (themes, tools, sync)',
      icon: 'sliders',
      kw: 'theme kit tool hide customize config profile sync',
      run: () => openCustomizeDialog('themes'),
    },
    {
      section: 'Actions',
      label: 'Switch color theme',
      icon: 'palette',
      kw: 'theme nord catppuccin solarized high contrast dark light',
      run: () => openCustomizeDialog('themes'),
    },
    {
      section: 'Actions',
      label: 'Connection & sync settings',
      icon: 'wifi',
      kw: 'connection sync gist webdav rest offline online',
      run: () => openCustomizeDialog('connection'),
    },
    ...(connection.canToggleOnline()
      ? [
          {
            section: 'Actions',
            label: connection.isOffline() ? 'Switch to Online mode' : 'Switch to Offline mode',
            icon: connection.isOffline() ? 'cloud' : 'shield',
            kw: 'offline online network toggle privacy sync',
            run: () => connection.toggleOffline(true),
          },
        ]
      : []),
  ]);
}
