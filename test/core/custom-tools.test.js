import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Hub from '../../src/core/hub.js';
import { data, store } from '../../src/core/storage.js';
import { mergeDocs } from '../../src/core/merge.js';
import { customTools, CUSTOM_TOOLS_DATA_KEY, parseBuiltinToolRef } from '../../src/core/custom-tools.js';
import { initCustomizeUI, openCustomizeDialog } from '../../src/core/customize-ui.js';
import { initCustomToolsFeature, openToolBuilder } from '../../src/core/tool-builder-ui.js';
import '../../src/core/home.js';

function mountShellDom() {
  document.body.innerHTML = `
    <div id="app">
      <aside id="sidebar">
        <div class="brand"><span>DevHub</span></div>
        <button id="sidebar-toggle"></button>
        <button id="jump"><span id="jump-kbd"></span></button>
        <nav id="nav"></nav>
        <button id="conn-badge"></button>
        <div id="storage-status"></div>
        <button id="customize"></button>
        <button id="theme"></button>
        <button id="version"></button>
      </aside>
      <main>
        <div id="tabbar"></div>
        <header class="topbar">
          <h1 id="tb-title"></h1>
          <button id="tb-pin" hidden></button>
          <div id="tb-sub"></div>
          <div id="tb-actions"></div>
          <button id="tb-split-btn"></button>
          <button id="tb-shell-btn"></button>
        </header>
        <div id="workbench">
          <section id="view"></section>
          <div id="split-resizer" hidden></div>
          <div id="split-pane" hidden><div id="split-head"></div><section id="view-split"></section></div>
        </div>
      </main>
    </div>
    <div id="toasts"></div>
  `;
}

describe('custom tools runtime lifecycle, sync & Tool Builder UI', () => {
  beforeEach(() => {
    localStorage.clear();
    data.doc = { savedAt: 0, items: {} };
    history.replaceState(null, '', '#/home');
    mountShellDom();
    if (!Hub.byId['builtin-stub']) {
      Hub.register({
        id: 'builtin-stub',
        builtin: true,
        order: 10,
        name: 'Builtin Stub',
        group: 'Transform',
        icon: 'bolt',
        desc: 'Stub built-in tool',
        render(el) {
          el.textContent = 'builtin';
        },
      });
    }
    initCustomizeUI();
    initCustomToolsFeature();
    Hub.boot();
  });

  afterEach(() => {
    document.querySelectorAll('.modal-back,.modal').forEach(n => n.remove());
    for (const t of customTools.list()) {
      customTools.remove(t.id);
    }
    Hub.unregister('dyn-demo');
    customTools.destroy();
    localStorage.clear();
    Hub.readdBuiltinTool('builtin-stub');
    data.doc = { savedAt: 0, items: {} };
  });

  it('supports post-boot Hub.register({ replace: true }) and Hub.unregister(), while protecting built-ins', async () => {
    Hub.register({
      id: 'dyn-demo',
      name: 'Dynamic Demo',
      group: 'Custom',
      icon: 'bolt',
      detect: { priority: 10, test: ({ raw }) => raw.startsWith('dyn:') && { what: 'dyn', label: 'Open dyn' } },
      palette: q => (q ? [{ section: 'Dyn', label: 'Dyn Item', run: () => {} }] : []),
      render(el) {
        el.textContent = 'v1';
      },
    });

    expect(Hub.has('dyn-demo')).toBe(true);
    expect(document.querySelector('.nav-item[data-id="dyn-demo"]')).not.toBeNull();
    expect(Hub.detect('dyn:hello').some(d => d.tool === 'dyn-demo')).toBe(true);

    // Replace non-builtin custom tool cleanly
    Hub.register(
      {
        id: 'dyn-demo',
        name: 'Dynamic Demo v2',
        group: 'Custom',
        icon: 'bolt',
        render(el) {
          el.textContent = 'v2';
        },
      },
      { replace: true },
    );
    expect(Hub.byId['dyn-demo'].name).toBe('Dynamic Demo v2');
    expect(Hub.detect('dyn:hello').some(d => d.tool === 'dyn-demo')).toBe(false);

    // Cannot unregister built-ins or home
    expect(Hub.unregister('home')).toBe(false);
    expect(Hub.unregister('builtin-stub')).toBe(false);
    expect(Hub.has('builtin-stub')).toBe(true);

    // Can unregister custom tool
    Hub.go('dyn-demo');
    await new Promise(r => setTimeout(r, 15));
    expect(Hub.current()).toBe('dyn-demo');
    expect(Hub.unregister('dyn-demo')).toBe(true);
    expect(Hub.has('dyn-demo')).toBe(false);
    expect(document.querySelector('.nav-item[data-id="dyn-demo"]')).toBeNull();
    await new Promise(r => setTimeout(r, 15));
    expect(Hub.current()).toBe('home');
  });

  it('persists custom tools, excludes them from exportBuildConfig, and reconciles 3-way sync merges', () => {
    const saved = customTools.save({
      schemaVersion: 1,
      id: 'slug-pipe',
      name: 'Slug Pipe',
      mode: 'pipeline',
      steps: [
        { op: 'trim', enabled: true },
        { op: 'kebab', enabled: true },
      ],
      sampleInput: 'Hello World',
    });
    expect(saved.id).toBe('slug-pipe');
    expect(Hub.has('slug-pipe')).toBe(true);

    const cfg = JSON.parse(Hub.exportBuildConfig());
    expect(cfg.tools).toContain('builtin-stub');
    expect(cfg.tools).not.toContain('slug-pipe');

    // Simulate 3-way merge where another device added a second custom tool
    const base = { savedAt: 100, items: { [CUSTOM_TOOLS_DATA_KEY]: { items: [saved] } } };
    const ours = { savedAt: 200, items: { [CUSTOM_TOOLS_DATA_KEY]: { items: [saved] } } };
    const theirsTool = {
      schemaVersion: 1,
      id: 'remote-tpl',
      name: 'Remote Template',
      group: 'Custom',
      icon: 'bolt',
      mode: 'template',
      updated: 300,
      fields: [{ key: 'v', label: 'Value', type: 'text', default: 'ok' }],
      outputs: [{ label: 'Out', template: 'echo {{v}}' }],
    };
    const theirs = { savedAt: 300, items: { [CUSTOM_TOOLS_DATA_KEY]: { items: [saved, theirsTool] } } };
    const merged = mergeDocs(base, ours, theirs);
    data.replace(merged, false);

    expect(Hub.has('slug-pipe')).toBe(true);
    expect(Hub.has('remote-tpl')).toBe(true);

    // Export and import with built-in ID conflict resolution
    const exportedJson = customTools.exportTool('slug-pipe');
    const conflictPack = JSON.parse(exportedJson);
    conflictPack.id = 'builtin-stub';
    const imported = customTools.importPack(JSON.stringify(conflictPack), { onConflict: 'suffix' });
    expect(imported[0].id).toBe('builtin-stub-custom');
    expect(Hub.has('builtin-stub-custom')).toBe(true);
  });

  it('enforces local-only SHA-256 script trust gate on imported or synced script tools', async () => {
    const scriptPack = JSON.stringify({
      schemaVersion: 1,
      kind: 'devhub-tool',
      id: 'imported-script',
      name: 'Imported Script',
      mode: 'script',
      code: 'return input.trim();',
    });

    const imported = customTools.importPack(scriptPack, { trustScripts: false });
    expect(imported).toHaveLength(1);
    expect(customTools.isTrusted(imported[0])).toBe(false);

    // Rendering untrusted script shows review gate instead of executing
    Hub.go('imported-script');
    await new Promise(r => setTimeout(r, 15));
    const view = document.querySelector('#view');
    expect(view.textContent).toContain('Review Sandboxed Script');
    expect(view.querySelector('.ct-trust-run')).not.toBeNull();

    // Clicking trust enables the script locally (and never puts trust in DevHub.data)
    view.querySelector('.ct-trust-run').click();
    expect(customTools.isTrusted(imported[0])).toBe(true);
    expect(JSON.stringify(data.doc)).not.toContain('capability-trust');
    expect(store.get('capability-trust', {})['tool:imported-script']).toBeTruthy();

    // Changing code invalidates previous trust hash
    expect(customTools.isTrusted({ ...imported[0], code: 'return "changed";' })).toBe(false);
  });

  it('opens Customize -> Tools and Tool Builder to create, preview, and delete a custom tool', async () => {
    const dlg = openCustomizeDialog('tools');
    expect(dlg.box.querySelector('#cu-tool-new')).not.toBeNull();
    expect(dlg.box.querySelector('#cu-tool-imp')).not.toBeNull();

    dlg.box.querySelector('#cu-tool-new').click();
    const builderModal = document.querySelector('.modal.tb-dlg');
    expect(builderModal).not.toBeNull();

    // Pick Template starter
    builderModal.querySelector('[data-tb-pick="template"]').click();
    const nameInp = builderModal.querySelector('#tb-name');
    nameInp.value = 'Curl Helper';
    nameInp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(builderModal.querySelector('#tb-id').value).toBe('curl-helper');

    // Preview rendered live output
    const previewPre = builderModal.querySelector('#tb-preview-host .ct-out-pre');
    expect(previewPre).not.toBeNull();
    expect(previewPre.textContent).toContain('deploy app --env staging');

    // Save & open
    builderModal.querySelector('#tb-save-open').click();
    await new Promise(r => setTimeout(r, 15));
    expect(Hub.has('curl-helper')).toBe(true);
    expect(Hub.current()).toBe('curl-helper');

    // Re-open Customize -> Tools and verify Custom badge + Delete button
    const dlg2 = openCustomizeDialog('tools');
    const row = dlg2.box.querySelector('[data-tl-row="curl-helper"]');
    expect(row).not.toBeNull();
    expect(row.textContent).toContain('Custom');
    row.querySelector('[data-tl-del="curl-helper"]').click();
    expect(Hub.has('curl-helper')).toBe(true);
    [...document.querySelectorAll('.dh-confirm [data-confirm-ok]')].pop().click();
    expect(Hub.has('curl-helper')).toBe(false);
    dlg2.close();
  });

  it('opens Tool Builder directly in edit mode for an existing custom tool', () => {
    customTools.save({
      schemaVersion: 1,
      id: 'ref-sample',
      name: 'Ref Sample',
      mode: 'reference',
      sections: [{ name: 'Git', rows: [{ title: 'Status', command: 'git status -sb' }] }],
    });
    const m = openToolBuilder('ref-sample');
    expect(m.box.querySelector('#tb-id').readOnly).toBe(true);
    expect(m.box.querySelector('#tb-preview-host').textContent).toContain('git status -sb');
    m.close();
  });

  it('deletes tools for good after a confirmation (Customize -> Tools, topbar, Tool Builder, bulk) and re-adds them from tool JSON', async () => {
    const spec = {
      schemaVersion: 1,
      id: 'del-tool',
      name: 'Del Tool',
      mode: 'template',
      fields: [{ key: 'msg', label: 'Message', type: 'text', default: 'hi' }],
      outputs: [{ label: 'Out', template: 'echo {{msg}}' }],
    };
    customTools.save(spec);
    Hub.store.set('pins', ['del-tool']);
    const toolJson = customTools.exportTool('del-tool');
    const lastConfirm = () => [...document.querySelectorAll('.dh-confirm')].pop();
    const reimport = () => customTools.importPack(toolJson);

    // 1. Customize -> Tools: delete asks first; Cancel keeps it, Delete removes it with no Undo
    const dlg = openCustomizeDialog('tools');
    expect(dlg.box.querySelector('[data-tl-del="builtin-stub"]')).not.toBeNull();
    dlg.box.querySelector('[data-tl-del="del-tool"]').click();
    expect(lastConfirm()).toBeTruthy();
    expect(Hub.has('del-tool')).toBe(true);
    lastConfirm().querySelector('[data-confirm-cancel]').click();
    expect(Hub.has('del-tool')).toBe(true);

    dlg.box.querySelector('[data-tl-del="del-tool"]').click();
    lastConfirm().querySelector('[data-confirm-ok]').click();
    expect(Hub.has('del-tool')).toBe(false);
    expect(Hub.store.get('pins', [])).not.toContain('del-tool');
    expect(document.querySelector('#toasts .toast-btn')).toBeNull();
    expect(dlg.box.querySelector('#cu-tl-removed-toggle')).toBeNull();
    expect(dlg.box.textContent).not.toContain('Removed');
    dlg.close();

    reimport();
    expect(Hub.has('del-tool')).toBe(true);

    // 2. Tool topbar (#ct-act-del) confirms, then navigates home
    Hub.go('del-tool');
    await new Promise(r => setTimeout(r, 15));
    document.querySelector('#ct-act-del').click();
    expect(Hub.has('del-tool')).toBe(true);
    lastConfirm().querySelector('[data-confirm-ok]').click();
    await new Promise(r => setTimeout(r, 15));
    expect(Hub.has('del-tool')).toBe(false);
    expect(Hub.current()).toBe('home');

    reimport();

    // 3. Tool Builder edit modal (#tb-del) confirms, then closes the builder
    let savedArg = 'unset';
    const editModal = openToolBuilder('del-tool', { onSaved: v => (savedArg = v) });
    editModal.box.querySelector('#tb-del').click();
    expect(Hub.has('del-tool')).toBe(true);
    lastConfirm().querySelector('[data-confirm-ok]').click();
    expect(Hub.has('del-tool')).toBe(false);
    expect(savedArg).toBeNull();
    expect(document.querySelector('.modal.tb-dlg')).toBeNull();

    reimport();

    // 4. Built-in tool: 'home' is protected; deleting asks first, shows Restore bar, and its tool JSON or Restore button re-adds it
    expect(Hub.removeBuiltinTool('home')).toBe(false);
    const builtinJson = customTools.exportTool('builtin-stub');
    expect(parseBuiltinToolRef(builtinJson)?.id).toBe('builtin-stub');
    const dlg3 = openCustomizeDialog('tools');
    dlg3.box.querySelector('[data-tl-del="builtin-stub"]').click();
    lastConfirm().querySelector('[data-confirm-ok]').click();
    expect(Hub.has('builtin-stub')).toBe(false);
    expect(document.querySelector('.nav-item[data-id="builtin-stub"]')).toBeNull();
    expect(Hub.removedBuiltinTools().some(t => t.id === 'builtin-stub')).toBe(true);
    expect(dlg3.box.querySelector('#cu-tl-restore-bar')).not.toBeNull();
    dlg3.box.querySelector('[data-tl-restore-all]').click();
    expect(Hub.has('builtin-stub')).toBe(true);
    expect(dlg3.box.querySelector('#cu-tl-restore-bar')).toBeNull();
    dlg3.box.querySelector('[data-tl-del="builtin-stub"]').click();
    lastConfirm().querySelector('[data-confirm-ok]').click();
    expect(Hub.readdBuiltinTool(parseBuiltinToolRef(builtinJson).id)).toBe(true);
    expect(Hub.has('builtin-stub')).toBe(true);
    expect(document.querySelector('.nav-item[data-id="builtin-stub"]')).not.toBeNull();
    dlg3.close();

    // 5. Bulk delete (#cu-sel-del) of a built-in + custom tool asks once, then removes both
    const dlg4 = openCustomizeDialog('tools');
    for (const id of ['builtin-stub', 'del-tool']) {
      const chk = dlg4.box.querySelector(`[data-tl-sel="${id}"]`);
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    dlg4.box.querySelector('#cu-sel-del').click();
    expect(Hub.has('builtin-stub')).toBe(true);
    expect(lastConfirm().textContent).toContain('Delete 2 tools');
    lastConfirm().querySelector('[data-confirm-ok]').click();
    expect(Hub.has('builtin-stub')).toBe(false);
    expect(Hub.has('del-tool')).toBe(false);
    dlg4.close();
  });
});
