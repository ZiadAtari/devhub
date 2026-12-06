/* =============================================================================
   EDITOR: a markup textarea with toolbar, Write/Preview, shortcuts and
   autocomplete for #tickets, @mentions and :emoji:. Also wires up rendered
   markup (task checkboxes, ticket links, copy buttons on code blocks).

     const ed = createEditor(host, { value, onChange, mode: 'view' | 'write', ... });
     ed.value, ed.set(text), ed.focus(), ed.mode(m)
   ============================================================================= */
import { esc, isMac } from './util.js';
import { icon } from './icons.js';
import { copy } from './ui.js';
import { render, toggleTask, htmlToMarkup, htmlHasFormatting, safeUrl, EMOJI_NAMES, emoji } from './markup.js';
import './editor.css';

const MOD = isMac ? '⌘' : 'Ctrl';
const HELP = [
  ['*bold* or **bold**', '<strong>bold</strong>'], ['_italic_', '<em>italic</em>'], ['~strike~ or ~~strike~~', '<del>strike</del>'],
  ['`code` or {{code}}', '<code>code</code>'], ['==highlight==', '<mark>highlight</mark>'], ['||spoiler||', '<span class="spoiler">spoiler</span>'],
  ['[label](https://…)<br>[label|https://…] <span class="faint">Jira</span><br>&lt;https://…|label&gt; <span class="faint">Slack</span>', '<a>label</a>'],
  ['T-12, #T-12 or [[T-12]]', '<a class="tref">T-12</a> <span class="faint">ticket link</span>'], ['@name', '<span class="mention">@name</span>'], [':tada: :bug: :rocket:', '🎉 🐛 🚀'],
  ['# Heading / h2. Heading', '<b>Heading</b>'], ['- item  /  1. item', '• item'], ['- [ ] to do  /  - [x] done', '☐ / ☑ <span class="faint">clickable</span>'],
  ['> quote / bq. quote', '<span class="faint">│</span> quote'], ['> [!WARNING] text', 'callout (NOTE, TIP, WARNING, CAUTION)'],
  ['```js … ```  or  {code:js} … {code}', 'code block with Copy'], ['| a | b |<br>|---|---|', 'table'], ['---', 'divider'],
];

/* ---- rendered markup: one delegated listener per container ---- */
export function wireMarkup(el, h) {
  el.addEventListener('click', e => {
    const cp = e.target.closest('.md-copy');
    if (cp) { e.preventDefault(); e.stopPropagation(); return copy(cp.closest('.md-code').querySelector('code').textContent, 'Code copied'); }
    const sp = e.target.closest('.spoiler'); if (sp) { e.stopPropagation(); sp.classList.toggle('shown'); return; }
    const r = e.target.closest('a.tref');
    if (r && h.onRef) { e.preventDefault(); e.stopPropagation(); return h.onRef(r.dataset.tref); }
    const mn = e.target.closest('.mention'); if (mn && h.onMention) { e.stopPropagation(); return h.onMention(mn.dataset.mention); }
    if (e.target.closest('a,input')) e.stopPropagation();
  });
  el.addEventListener('change', e => { const cb = e.target.closest('input[data-line]'); if (cb && h.onToggle) h.onToggle(+cb.dataset.line, cb.checked); });
}

/* caret position inside a textarea, relative to the textarea's box */
function caretXY(ta, pos) {
  const d = document.createElement('div'), cs = getComputedStyle(ta);
  ['boxSizing', 'width', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'borderRightWidth', 'tabSize', 'wordSpacing'].forEach(k => { d.style[k] = cs[k]; });
  d.style.cssText += ';position:absolute;visibility:hidden;white-space:pre-wrap;word-wrap:break-word;overflow:hidden;top:0;left:-9999px';
  d.textContent = ta.value.slice(0, pos);
  const s = document.createElement('span'); s.textContent = ta.value.slice(pos) || '.'; d.appendChild(s);
  document.body.appendChild(d);
  const r = { x: s.offsetLeft, y: s.offsetTop - ta.scrollTop, h: parseFloat(cs.lineHeight) || 20 };
  d.remove(); return r;
}

export function createEditor(host, opts) {
  const o = Object.assign({ value: '', placeholder: '', mode: 'write', minHeight: 96, maxHeight: 520, emptyText: 'Click to add…' }, opts);
  let mode = o.mode, value = o.value || '';
  host.innerHTML = `<div class="mx">
    <div class="mx-bar">
      <div class="mx-tools">
        <button type="button" data-cmd="bold" title="Bold (${MOD}+B)"><b>B</b></button>
        <button type="button" data-cmd="italic" title="Italic (${MOD}+I)"><i>I</i></button>
        <button type="button" data-cmd="strike" title="Strikethrough (${MOD}+Shift+X)"><s>S</s></button>
        <button type="button" data-cmd="code" title="Inline code (${MOD}+E)">${icon('code', 15)}</button>
        <button type="button" data-cmd="link" title="Link (${MOD}+K with text selected, or paste a URL over it)">${icon('link', 15)}</button>
        <span class="mx-sep"></span>
        <button type="button" data-cmd="ul" title="Bulleted list">${icon('list', 15)}</button>
        <button type="button" data-cmd="ol" title="Numbered list"><span class="mx-t">1.</span></button>
        <button type="button" data-cmd="task" title="Checklist item">${icon('checklist', 15)}</button>
        <button type="button" data-cmd="quote" title="Quote"><span class="mx-t">❝</span></button>
        <button type="button" data-cmd="block" title="Code block">${icon('braces', 15)}</button>
        <span class="mx-sep"></span>
        <button type="button" data-cmd="ref" title="Link a ticket (type #)"><span class="mx-t">#</span></button>
        <button type="button" data-cmd="mention" title="Mention someone (type @)"><span class="mx-t">@</span></button>
      </div>
      <div class="spacer"></div>
      <div class="seg mx-tabs"><button type="button" data-tab="write">Write</button><button type="button" data-tab="preview">Preview</button></div>
      <button type="button" class="mx-help-btn" data-cmd="help" title="Formatting help">?</button>
    </div>
    <div class="mx-help" hidden><table>${HELP.map(([a, b]) => `<tr><td class="mono">${a}</td><td>${b}</td></tr>`).join('')}</table>
      <div class="faint" style="margin-top:6px">Pasting from Jira, Confluence, Slack or a web page keeps bold, links, lists, tables and code. ${MOD}+Shift+V pastes plain text.</div></div>
    <textarea class="input mx-ta" spellcheck="true"></textarea>
    <div class="mx-out md"></div>
    <div class="mx-pop" hidden></div>
  </div>`;
  const root = host.firstElementChild, ta = root.querySelector('.mx-ta'), out = root.querySelector('.mx-out'), pop = root.querySelector('.mx-pop'), help = root.querySelector('.mx-help');
  ta.placeholder = o.placeholder; ta.value = value;

  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(o.maxHeight, Math.max(o.minHeight, ta.scrollHeight + 2)) + 'px'; };
  const draw = () => {
    out.innerHTML = value.trim() ? render(value, { refs: o.refs, refPattern: o.refPattern && o.refPattern() }) : `<div class="mx-empty">${esc(mode === 'view' ? o.emptyText : 'Nothing to preview')}</div>`;
  };
  function setMode(m) {
    mode = m;
    root.classList.toggle('is-view', m === 'view'); root.classList.toggle('is-preview', m === 'preview'); root.classList.toggle('is-write', m === 'write');
    root.querySelectorAll('.mx-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === (m === 'write' ? 'write' : 'preview')));
    if (m !== 'write') { closePop(); draw(); } else requestAnimationFrame(grow);
  }
  const changed = () => { value = ta.value; grow(); if (o.onChange) o.onChange(value); };

  /* ---- editing helpers (execCommand keeps the browser's undo history) ---- */
  function replace(start, end, text, selFrom, selTo) {
    ta.focus(); ta.setSelectionRange(start, end);
    if (!document.execCommand('insertText', false, text)) { ta.setRangeText(text, start, end, 'end'); }
    if (selFrom != null) ta.setSelectionRange(start + selFrom, start + (selTo == null ? selFrom : selTo));
    changed();
  }
  function wrap(before, after, ph) {
    const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
    if (sel && ta.value.slice(s - before.length, s) === before && ta.value.slice(e, e + after.length) === after) // toggle off
      return replace(s - before.length, e + after.length, sel, 0, sel.length);
    const t = sel || ph || '';
    replace(s, e, before + t + after, before.length, before.length + t.length);
  }
  function linePrefix(fn) {
    const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let e = v.indexOf('\n', ta.selectionEnd - (ta.selectionEnd > ta.selectionStart && v[ta.selectionEnd - 1] === '\n' ? 1 : 0)); if (e < 0) e = v.length;
    const lines = v.slice(s, e).split('\n'), next = lines.map(fn).join('\n');
    replace(s, e, next, next.length);
  }
  const LIST = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/;
  const cmds = {
    bold: () => wrap('**', '**', 'bold'), italic: () => wrap('_', '_', 'italic'), strike: () => wrap('~~', '~~', 'text'), code: () => wrap('`', '`', 'code'),
    link() {
      const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
      if (safeUrl(sel)) return replace(s, e, `[link](${sel})`, 1, 5);
      replace(s, e, `[${sel || 'label'}](https://)`, sel ? sel.length + 3 : 1, sel ? sel.length + 11 : 6);
    },
    ul: () => linePrefix(l => LIST.test(l) ? l.replace(LIST, '$1') : '- ' + l),
    ol: () => { let n = 0; linePrefix(l => LIST.test(l) ? l.replace(LIST, '$1') : (++n) + '. ' + l); },
    task: () => linePrefix(l => /^\s*[-*+]\s+\[[ xX]\]\s/.test(l) ? l.replace(/^(\s*)[-*+]\s+\[[ xX]\]\s+/, '$1') : l.replace(LIST, '$1') .replace(/^(\s*)/, '$1- [ ] ')),
    quote: () => linePrefix(l => /^\s*>\s?/.test(l) ? l.replace(/^\s*>\s?/, '') : '> ' + l),
    block() {
      const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e), pre = s && ta.value[s - 1] !== '\n' ? '\n' : '';
      replace(s, e, pre + '```\n' + (sel || '') + '\n```\n', pre.length + 3, pre.length + 3);
    },
    ref: () => { const s = ta.selectionStart, pre = s && !/\s/.test(ta.value[s - 1]) ? ' ' : ''; replace(s, ta.selectionEnd, pre + '#', pre.length + 1); suggest(); },
    mention: () => { const s = ta.selectionStart, pre = s && !/\s/.test(ta.value[s - 1]) ? ' ' : ''; replace(s, ta.selectionEnd, pre + '@', pre.length + 1); suggest(); },
    help: () => { help.hidden = !help.hidden; },
  };

  /* ---- autocomplete ---- */
  let items = [], selI = 0, trig = null;
  function closePop() { pop.hidden = true; items = []; trig = null; }
  function suggest() {
    const pos = ta.selectionStart, before = ta.value.slice(Math.max(0, pos - 60), pos);
    let m, list = [], start;
    if ((m = before.match(/(?:^|[\s(])(#|\[\[)([\w-]{0,20})$/)) && o.tickets) {
      start = pos - m[2].length - m[1].length;
      list = o.tickets(m[2]).slice(0, 8).map(t => ({ html: `<span class="mono tid">${esc(t.id)}</span> ${esc(t.title || 'Untitled')}${t.statusName ? ` <span class="faint">· ${esc(t.statusName)}</span>` : ''}`, text: m[1] === '[[' ? `[[${t.id}]] ` : t.id + ' ', cls: t.done ? 'done' : '' }));
    } else if ((m = before.match(/(?:^|[\s(])@([\w.-]{0,30})$/)) && o.mentions) {
      start = pos - m[1].length - 1;
      const q = m[1].toLowerCase();
      list = o.mentions().filter(n => n.startsWith(q) && n !== q).slice(0, 8).map(n => ({ html: `@${esc(n)}`, text: '@' + n + ' ' }));
    } else if ((m = before.match(/(?:^|\s):([a-z0-9_+-]{2,20})$/))) {
      start = pos - m[1].length - 1;
      list = EMOJI_NAMES.filter(n => n.includes(m[1])).sort((a, b) => a.indexOf(m[1]) - b.indexOf(m[1])).slice(0, 8).map(n => ({ html: `${emoji(n)} <span class="mono">:${esc(n)}:</span>`, text: emoji(n) }));
    }
    if (!list.length) return closePop();
    items = list; selI = 0; trig = { start, end: pos };
    pop.innerHTML = items.map((x, i) => `<div class="mx-opt${i === selI ? ' on' : ''} ${x.cls || ''}" data-i="${i}">${x.html}</div>`).join('');
    const c = caretXY(ta, pos);
    pop.style.left = Math.min(c.x, ta.clientWidth - 240) + ta.offsetLeft + 'px';
    pop.style.top = ta.offsetTop + c.y + c.h + 4 + 'px';
    pop.hidden = false;
  }
  function pick(i) { const x = items[i]; if (!x || !trig) return; const t = trig; closePop(); replace(t.start, ta.selectionStart, x.text, x.text.length); }
  pop.addEventListener('mousedown', e => { e.preventDefault(); const r = e.target.closest('.mx-opt'); if (r) pick(+r.dataset.i); });

  /* ---- events ---- */
  ta.addEventListener('input', () => { changed(); suggest(); });
  ta.addEventListener('click', () => { if (!pop.hidden) suggest(); });
  ta.addEventListener('blur', () => setTimeout(closePop, 120));
  ta.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (!pop.hidden && items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); selI = (selI + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        pop.querySelectorAll('.mx-opt').forEach((r, i) => r.classList.toggle('on', i === selI)); return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !mod) { e.preventDefault(); return pick(selI); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closePop(); }
    }
    if (mod && e.key === 'Enter' && o.onSubmit) { e.preventDefault(); return o.onSubmit(value); }
    if (e.key === 'Escape' && o.mode === 'view' && value.trim()) { e.preventDefault(); e.stopPropagation(); setMode('view'); ta.blur(); return; }
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' && !e.shiftKey) { e.preventDefault(); return cmds.bold(); }
      if (k === 'i' && !e.shiftKey) { e.preventDefault(); return cmds.italic(); }
      if (k === 'e' && !e.shiftKey) { e.preventDefault(); return cmds.code(); }
      if (k === 'x' && e.shiftKey) { e.preventDefault(); return cmds.strike(); }
      if (k === 'k' && ta.selectionStart !== ta.selectionEnd) { e.preventDefault(); e.stopPropagation(); return cmds.link(); }
    }
    // lists: continue on Enter, end on an empty item, indent with Tab
    if (e.key === 'Enter' && !mod && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {
      const v = ta.value, p = ta.selectionStart, ls = v.lastIndexOf('\n', p - 1) + 1, line = v.slice(ls, p), m = line.match(LIST);
      if (m) {
        e.preventDefault();
        if (line.slice(m[0].length).trim() === '' && v.slice(p, v.indexOf('\n', p) < 0 ? v.length : v.indexOf('\n', p)).trim() === '') return replace(ls, p, '', 0);
        const num = /\d/.test(m[2]) ? (parseInt(m[2], 10) + 1) + m[2].slice(-1) : m[2];
        const next = '\n' + m[1] + num + m[3] + (m[4] ? '[ ] ' : '');
        return replace(p, p, next, next.length);
      }
    }
    if (e.key === 'Tab' && !mod) {
      const v = ta.value, ls = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
      if (LIST.test(v.slice(ls, v.indexOf('\n', ls) < 0 ? v.length : v.indexOf('\n', ls)))) {
        e.preventDefault();
        return linePrefix(l => e.shiftKey ? l.replace(/^ {1,2}/, '') : '  ' + l);
      }
    }
  });
  ta.addEventListener('paste', e => {
    const cd = e.clipboardData; if (!cd) return;
    const text = cd.getData('text/plain'), html = cd.getData('text/html');
    const s = ta.selectionStart, en = ta.selectionEnd;
    if (s !== en && safeUrl(text.trim()) && !/\s/.test(text.trim())) { // paste a URL over selected text -> link
      e.preventDefault(); const sel = ta.value.slice(s, en); return replace(s, en, `[${sel}](${text.trim()})`, sel.length + text.trim().length + 4);
    }
    if (html && htmlHasFormatting(html)) {
      const md = htmlToMarkup(html);
      if (md) { e.preventDefault(); replace(s, en, md, md.length); }
    }
  });
  root.querySelector('.mx-bar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // keep focus in the textarea
  root.querySelector('.mx-bar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { setMode(b.dataset.tab); if (b.dataset.tab === 'write') ta.focus(); return; }
    if (b.dataset.cmd) { if (mode !== 'write' && b.dataset.cmd !== 'help') setMode('write'); cmds[b.dataset.cmd](); }
  });
  // view mode: click to edit (links, checkboxes and code copy buttons keep working)
  out.addEventListener('click', e => {
    if (mode === 'view' && !e.target.closest('a,input,button,.spoiler,.mention') && !getSelection().toString()) { setMode('write'); ta.focus(); }
  });
  wireMarkup(out, {
    onRef: o.onRef, onMention: o.onMention,
    onToggle(line, on) { value = toggleTask(value, line, on); ta.value = value; if (o.onChange) o.onChange(value); draw(); },
  });
  // leaving the editor (focus moves outside it) returns to view mode
  root.addEventListener('focusout', e => {
    if (o.mode !== 'view' || mode !== 'write') return;
    setTimeout(() => { if (!root.contains(document.activeElement) && value.trim()) setMode('view'); }, 150);
  });

  setMode(mode === 'view' && !value.trim() ? (o.startEditingWhenEmpty ? 'write' : 'view') : mode);
  return {
    el: root, textarea: ta,
    get value() { return value; },
    set(v) { value = v || ''; ta.value = value; if (mode === 'write') grow(); else draw(); },
    focus() { if (mode !== 'write') setMode('write'); ta.focus(); },
    mode: setMode, redraw: () => { if (mode !== 'write') draw(); },
  };
}
