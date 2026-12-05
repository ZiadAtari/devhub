/* =============================================================================
   HUB: tool registry, router, sidebar, theme, command palette, keyboard.
   Every tool imports this and calls DevHub.register({...}).
   ============================================================================= */
import * as util from './util.js';
import { icon, ICONS } from './icons.js';
import { toast, copy, download, pickFile, modal, modalStack } from './ui.js';
import { store, idb, data, dataFile } from './storage.js';
import { VERSION } from './version.js';

const { $, $$, esc, isMac, isTyping } = util;

/* ---- registry + router ---- */
const Hub = {
  tools: [], byId: {}, keyHandler: null, version: VERSION,
  // A tool object: { id, name, group, icon, desc, keywords, order, render(el, ctx), onArg? }
  register(t) {
    if (!t || !t.id || typeof t.render !== 'function') throw new Error('A tool needs at least an id and a render(el, ctx) function');
    if (this.byId[t.id]) throw new Error('Duplicate tool id ' + t.id);
    if (t.icon && !ICONS[t.icon]) console.warn(`DevHub: tool "${t.id}" uses unknown icon "${t.icon}"`);
    this.tools.push(t); this.byId[t.id] = t;
  },
  go, toast, copy, store, idb, data, dataFile, modal, download, pickFile, icon, ...util,
  hooks: { navCounts: [] }
};
window.DevHub = Hub; // handy in the browser console


let current = null, cleanup = null;
function openTool(id, arg) {
  const t = Hub.byId[id] || Hub.byId.home;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  Hub.keyHandler = null;
  current = t.id;
  $('#tb-title').textContent = t.name;
  $('#tb-sub').textContent = t.desc || '';
  const actions = $('#tb-actions'); actions.innerHTML = '';
  // Swap in a fresh #view so listeners a tool added to it don't pile up across visits.
  const old = $('#view'), view = old.cloneNode(false); old.replaceWith(view); view.dataset.tool = t.id;
  try {
    const r = t.render(view, { arg, actions, onKey: fn => { Hub.keyHandler = fn; } });
    if (typeof r === 'function') cleanup = r;
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="msg err">This tool failed to load: ${esc(e.message)}</div>`;
  }
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.id === t.id));
  document.title = (t.id === 'home' ? '' : t.name + ' · ') + 'DevHub';
  store.set('last', t.id);
}
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  return { id: parts[0] || 'home', arg: parts.slice(1).map(decodeURIComponent).join('/') };
}
function onHash() {
  const { id, arg } = parseHash();
  if (id === current && Hub.byId[id] && Hub.byId[id].onArg) { Hub.byId[id].onArg(arg); return; }
  openTool(id, arg);
}
function go(id, arg) {
  const h = '#/' + id + (arg ? '/' + encodeURIComponent(arg) : '');
  if (location.hash === h) onHash(); else location.hash = h;
}
Hub.current = () => current;
// Re-render the open tool (used when data changes underneath it, e.g. a newer data file was loaded).
Hub.reload = () => { if (current && !modalStack.length) openTool(current); };
Hub.clearArg = () => { try { history.replaceState(null, '', '#/' + current); } catch (e) {} };

function buildNav() {
  const groups = [];
  Hub.tools.forEach(t => { let g = groups.find(x => x.name === t.group); if (!g) groups.push(g = { name: t.group, tools: [] }); g.tools.push(t); });
  $('#nav').innerHTML = groups.map(g => `<div class="nav-group">${g.name ? `<div class="nav-label">${esc(g.name)}</div>` : ''}${g.tools.map(t =>
    `<a class="nav-item" href="#/${t.id}" data-id="${t.id}" title="${esc(t.name)}">${icon(t.icon)}<span>${esc(t.name)}</span><b class="nav-count" data-count="${t.id}" hidden></b></a>`).join('')}</div>`).join('');
}
Hub.setNavCount = (id, n) => { const el = $(`[data-count="${id}"]`); if (!el) return; el.hidden = !n; el.textContent = n; };

/* ---- theme ---- */
function applyTheme(t) { document.documentElement.dataset.theme = t; $('#theme').innerHTML = icon(t === 'dark' ? 'sun' : 'moon'); }
function toggleTheme() { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; store.set('theme', t); applyTheme(t); }
Hub.toggleTheme = toggleTheme;

/* ---- command palette ---- */
Hub.paletteSources = []; // tools can push fn(query) => [{label, hint, icon, run, section}]
function openPalette() {
  if ($('.modal.palette')) return;
  const m = modal({ cls: 'palette' });
  m.box.innerHTML = `<div class="pal-in">${icon('search', 18)}<input placeholder="Jump to a tool, run an action, or find a ticket…" spellcheck="false"></div><div class="pal-list"></div><div class="pal-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> move</span><span><span class="kbd">↵</span> open</span><span><span class="kbd">esc</span> close</span></div>`;
  const inp = $('input', m.box), list = $('.pal-list', m.box);
  let items = [], sel = 0;
  const base = () => [
    ...Hub.tools.map(t => ({ section: 'Tools', label: t.name, hint: t.group, icon: t.icon, kw: (t.keywords || '') + ' ' + (t.desc || ''), run: () => go(t.id) })),
    { section: 'Actions', label: 'Toggle light / dark theme', icon: 'sun', kw: 'theme dark light mode', run: toggleTheme },
  ];
  function render() {
    const q = inp.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    let all = base();
    Hub.paletteSources.forEach(src => { try { all = all.concat(src(q) || []); } catch (e) { console.error(e); } });
    items = all.filter(it => !words.length ? !it.searchOnly : words.every(w => (it.label + ' ' + (it.kw || '') + ' ' + (it.hint || '')).toLowerCase().includes(w))).slice(0, 60);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    if (!items.length) { list.innerHTML = `<div class="pal-empty">No matches</div>`; return; }
    let lastSec = null, html = '';
    items.forEach((it, i) => {
      if (it.section !== lastSec) { html += `<div class="pal-sec">${esc(it.section)}</div>`; lastSec = it.section; }
      html += `<div class="pal-item ${i === sel ? 'sel' : ''}" data-i="${i}">${icon(it.icon || 'arrow')}<span>${esc(it.label)}</span><span class="hint">${esc(it.hint || '')}</span></div>`;
    });
    list.innerHTML = html;
    const s = $('.pal-item.sel', list); if (s) s.scrollIntoView({ block: 'nearest' });
  }
  function run(i) { const it = items[i]; if (!it) return; m.close(); setTimeout(it.run, 0); }
  inp.addEventListener('input', () => { sel = 0; render(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  });
  list.addEventListener('mousemove', e => { const it = e.target.closest('.pal-item'); if (it && +it.dataset.i !== sel) { sel = +it.dataset.i; $$('.pal-item', list).forEach(x => x.classList.toggle('sel', +x.dataset.i === sel)); } });
  list.addEventListener('click', e => { const it = e.target.closest('.pal-item'); if (it) run(+it.dataset.i); });
  render(); inp.focus();
}
Hub.openPalette = openPalette;

/* ---- global keys ---- */
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape' && modalStack.length) { e.preventDefault(); modalStack[modalStack.length - 1].close(); return; }
  if (modalStack.length || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (Hub.keyHandler) Hub.keyHandler(e);
});

/* ---- boot (runs after all tool modules have registered) ---- */
Hub.boot = function () {
  // Sidebar and palette order: by `order`, then by name. Groups appear in the order of their first tool.
  Hub.tools.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
  applyTheme(store.get('theme', window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  $('#jump-kbd').textContent = isMac ? '⌘K' : 'Ctrl K';
  $('#jump').addEventListener('click', openPalette);
  $('#theme').addEventListener('click', toggleTheme);
  buildNav();
  Hub.hooks.navCounts.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  window.addEventListener('hashchange', onHash);
  if (!location.hash) { try { history.replaceState(null, '', '#/' + store.get('last', 'home')); } catch (e) {} }
  onHash();
};

export default Hub;
