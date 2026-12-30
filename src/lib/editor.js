/* =============================================================================
   EDITOR: rich text that formats as you type, like Slack and Jira.
   The text is stored as markup (see markup.js); the editor shows it formatted.

     *bold*  _italic_  ~strike~  `code`  ==mark==        format when you close them
     - or *  1.  [ ]  >  #  ##  ###  at the start of a line, then Space
     ```  then Enter for a code block,  ---  then Enter for a divider
     #  ticket picker,  @  people,  :  emoji

     const ed = createEditor(host, { value, onChange, onSubmit, submitLabel, ... });
     ed.value, ed.set(text), ed.focus()
   ============================================================================= */
import { esc, isMac } from '../core/util.js';
import { icon } from '../core/icons.js';
import { copy } from '../core/ui.js';
import { render, domToMarkup, htmlToMarkup, htmlHasFormatting, safeUrl, EMOJI_NAMES, emoji } from './markup.js';
import './editor.css';

const MOD = isMac ? '⌘' : 'Ctrl';
const ZW = '​';

/* ---- read-only markup: one delegated listener per container ---- */
export function wireMarkup(el, h) {
  el.addEventListener('click', e => {
    const cp = e.target.closest('.md-copy');
    if (cp) {
      e.preventDefault();
      e.stopPropagation();
      return copy(cp.closest('.md-code').querySelector('code').textContent, 'Code copied');
    }
    const sp = e.target.closest('.spoiler');
    if (sp) {
      e.stopPropagation();
      sp.classList.toggle('shown');
      return;
    }
    const r = e.target.closest('a.tref');
    if (r && h.onRef) {
      e.preventDefault();
      e.stopPropagation();
      return h.onRef(r.dataset.tref);
    }
    const mn = e.target.closest('.mention');
    if (mn && h.onMention) {
      e.stopPropagation();
      return h.onMention(mn.dataset.mention);
    }
    if (e.target.closest('a,input')) e.stopPropagation();
  });
  el.addEventListener('change', e => {
    const cb = e.target.closest('input[data-line]');
    if (cb && h.onToggle) h.onToggle(+cb.dataset.line, cb.checked);
  });
}

const TOOLS = [
  ['bold', '<b>B</b>', `Bold  ${MOD}+B  or *text*`],
  ['italic', '<i>I</i>', `Italic  ${MOD}+I  or _text_`],
  ['strike', '<s>S</s>', `Strikethrough  ${MOD}+Shift+X  or ~text~`],
  ['code', icon('code', 15), `Code  ${MOD}+E  or \`text\``],
  ['link', icon('link', 15), `Link  ${MOD}+K`],
  null,
  ['ul', icon('list', 15), 'Bulleted list  ( - then Space )'],
  ['ol', '<span class="rx-t">1.</span>', 'Numbered list  ( 1. then Space )'],
  ['task', icon('checklist', 15), 'Checklist  ( [ ] then Space )'],
  ['quote', '<span class="rx-t">❝</span>', 'Quote  ( > then Space )'],
  ['block', icon('braces', 15), 'Code block  ( ``` )'],
  null,
  ['ref', '<span class="rx-t">#</span>', 'Link a ticket'],
  ['mention', '<span class="rx-t">@</span>', 'Mention someone'],
];

// execCommand() flushes style and layout for the whole page before it runs, so this document-wide
// setting is applied once, and only when an editor first gets focus: by then focus() has already laid
// the page out, so the flush is free. Running it while a dialog is being built cost ~50 ms at 6x CPU.
let paragraphSeparatorSet = false;
function setParagraphSeparator() {
  if (paragraphSeparatorSet) return;
  paragraphSeparatorSet = true;
  try {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  } catch (e) {}
}

const FENCE_LANGS = new Set(
  (
    'bash c clojure cpp c++ cs csharp c# css dart diff dockerfile elixir erlang go golang graphql groovy haskell ' +
    'html http ini java javascript js json jsonc jsx kotlin less lua makefile markdown md nginx objc perl php ' +
    'plaintext powershell ps1 proto py python r rb ruby rust rs sass scala scss sh shell sql swift terraform text ' +
    'toml ts tsx typescript txt vue xml yaml yml zig zsh'
  ).split(' '),
);

/* ---- what a plain-text paste is ---- */
function looksLikeCode(text) {
  if (!/\n/.test(text) || /^\s{0,3}(```|~~~|\{code)/m.test(text)) return false;
  if (/^(diff --git |@@ -\d|--- a\/|\+\+\+ b\/|Traceback \(most recent call last\))/m.test(text)) return true;
  const lines = text.split('\n').filter(l => l.trim());
  const code = lines.filter(
    l =>
      /[{};]\s*$/.test(l) ||
      /^\s*(def |class |function |import |from \S+ import |const |let |var |return\b|if\s*\(|for\s*\(|#include|public |private )/.test(
        l,
      ) ||
      (/^( {4}|\t)\s*\S/.test(l) && !/^\s*([-*+]|\d+[.)])\s/.test(l)),
  );
  return code.length >= 2 && code.length >= lines.length / 3;
}
const looksLikeMarkup = text =>
  /(\*\*(?=\S)[^\n]*\S\*\*|`[^`\n]+`|^\s{0,3}(#{1,6}|[-*+>]|\d{1,9}[.)]) |^\s*(```|~~~|\{code)|\[[^\]\n]+\]\(|<https?:|^\s*\|.*\|\s*$)/m.test(
    text,
  );
const codeHtml = text =>
  `<pre class="md-pre" data-lang="">${esc(text.replace(/\r\n?/g, '\n').replace(/\n+$/, ''))}\n</pre><p><br></p>`;
const plainHtml = text =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => `<p>${l ? esc(l) : '<br>'}</p>`)
    .join('');

// Editors with text not yet handed on. Capture phase, so it lands before storage is flushed.
const pending = new Set();
window.addEventListener('pagehide', () => [...pending].forEach(sync => sync()), true);

export function createEditor(host, opts) {
  const o = Object.assign({ value: '', placeholder: '', minHeight: 0, bar: 'focus' }, opts);
  host.innerHTML = `<div class="rx rx-bar-${o.bar}">
    <div class="rx-ed md" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true"></div>
    <div class="rx-bar">${TOOLS.map(t => (t ? `<button type="button" data-cmd="${t[0]}" title="${esc(t[2])}" tabindex="-1">${t[1]}</button>` : '<span class="rx-sep"></span>')).join('')}
      <span class="spacer"></span>${o.submitLabel ? `<span class="rx-hint">${MOD}+Enter</span><button type="button" class="btn sm primary rx-send">${esc(o.submitLabel)}</button>` : ''}</div>
    <div class="rx-pop" hidden></div>
  </div>`;
  const root = host.firstElementChild,
    ed = root.querySelector('.rx-ed'),
    pop = root.querySelector('.rx-pop');
  ed.dataset.placeholder = o.placeholder;
  if (o.minHeight) ed.style.minHeight = o.minHeight + 'px';
  const rOpts = () => ({ refs: o.refs, refPattern: o.refPattern && o.refPattern(), editable: true });
  let value = '';
  const empty = () => {
    root.classList.toggle(
      'is-empty',
      !ed.textContent.replace(/​/g, '').trim() && !ed.querySelector('li,pre,hr,table,img,.tref,.mention'),
    );
  };
  const MAX_HIST = 100;
  let undoStack = [];
  let redoStack = [];
  let restoring = false;
  const caretPath = () => {
    const r = range();
    if (!r) return null;
    const path = [];
    let cur = r.startContainer;
    while (cur && cur !== ed) {
      const parent = cur.parentNode;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, cur));
      cur = parent;
    }
    return cur === ed ? { path, offset: r.startOffset } : null;
  };
  const restorePath = snap => {
    let cur = ed;
    if (snap && Array.isArray(snap.path)) {
      for (const idx of snap.path) {
        if (!cur || !cur.childNodes || idx < 0 || idx >= cur.childNodes.length) {
          cur = null;
          break;
        }
        cur = cur.childNodes[idx];
      }
    } else cur = null;
    const rr = document.createRange();
    if (cur) {
      const max = cur.nodeType === 3 ? cur.length : cur.childNodes.length;
      rr.setStart(cur, Math.min(snap.offset || 0, max));
    } else {
      rr.selectNodeContents(ed);
    }
    rr.collapse(true);
    const s = sel();
    s.removeAllRanges();
    s.addRange(rr);
  };
  const pushHist = () => {
    if (restoring) return;
    const snap = ed.innerHTML;
    const top = undoStack[undoStack.length - 1];
    if (top && top.html === snap) return;
    undoStack.push({ html: snap, path: caretPath() });
    if (undoStack.length > MAX_HIST) undoStack.shift();
    redoStack = [];
  };
  const undo = () => {
    if (ed.innerHTML !== (undoStack[undoStack.length - 1] || {}).html) pushHist();
    if (undoStack.length <= 1) return;
    restoring = true;
    try {
      redoStack.push(undoStack.pop());
      const prev = undoStack[undoStack.length - 1];
      ed.innerHTML = prev.html;
      restorePath(prev.path);
      savedRange = null;
      sync();
    } finally {
      restoring = false;
    }
  };
  const redo = () => {
    if (!redoStack.length) return;
    restoring = true;
    try {
      const next = redoStack.pop();
      undoStack.push(next);
      ed.innerHTML = next.html;
      restorePath(next.path);
      savedRange = null;
      sync();
    } finally {
      restoring = false;
    }
  };
  function disablePreSpellcheck() {
    ed.querySelectorAll('pre.md-pre').forEach(p => {
      p.spellcheck = false;
      p.setAttribute('spellcheck', 'false');
    });
  }
  function load(md) {
    value = md || '';
    ed.innerHTML = value.trim() ? render(value, rOpts()) : '<p><br></p>';
    disablePreSpellcheck();
    undoStack = [{ html: ed.innerHTML, path: null }];
    redoStack = [];
    empty();
  }
  let timer = null;
  function sync() {
    clearTimeout(timer);
    timer = null;
    pending.delete(sync);
    const v = domToMarkup(ed);
    empty();
    if (!restoring) pushHist();
    if (v !== value) {
      value = v;
      if (o.onChange) o.onChange(v);
    }
  }
  const changed = () => {
    empty();
    clearTimeout(timer);
    timer = setTimeout(sync, 200);
    pending.add(sync);
  };

  /* ---- selection helpers ---- */
  const sel = () => getSelection();
  const range = () => {
    const s = sel();
    return s.rangeCount && ed.contains(s.anchorNode) ? s.getRangeAt(0) : null;
  };
  const blockOf = node => {
    while (node && node !== ed) {
      if (node.nodeType === 1 && /^(P|DIV|LI|H[1-6]|PRE|BLOCKQUOTE|TD|TH)$/.test(node.tagName)) return node;
      node = node.parentNode;
    }
    return null;
  };
  const inTag = (node, tag) => {
    while (node && node !== ed) {
      if (node.nodeType === 1 && node.tagName === tag) return node;
      node = node.parentNode;
    }
    return null;
  };
  function caretAfter(node) {
    const r = document.createRange();
    r.setStartAfter(node);
    r.collapse(true);
    const s = sel();
    s.removeAllRanges();
    s.addRange(r);
  }
  function insertNode(node, trailing) {
    const r = range();
    if (!r) return;
    r.deleteContents();
    r.insertNode(node);
    const t = document.createTextNode(trailing == null ? ZW : trailing);
    node.after(t);
    const s = sel();
    const rr = document.createRange();
    rr.setStart(t, t.length);
    rr.collapse(true);
    s.removeAllRanges();
    s.addRange(rr);
  }
  const html = h => {
    document.execCommand('insertHTML', false, h);
  };

  // execCommand's cost grows with the square of what it inserts, so a large paste goes straight into the DOM.
  // The editor keeps its own undo history, so Ctrl+Z still takes it out.
  const isBig = s => s.length > 10000 || s.split('\n').length > 150;
  function insertBig(content) {
    const r = range();
    pushHist();
    let after = r ? r.startContainer : null;
    if (r) r.deleteContents();
    const last = content.nodeType === 3 ? content : content.lastChild;
    if (content.nodeType === 3) r ? r.insertNode(content) : ed.appendChild(content);
    else {
      while (after && after !== ed && after.parentNode !== ed) after = after.parentNode;
      if (!after || after === ed) ed.appendChild(content);
      else {
        const empty = !after.textContent.replace(/\u200b/g, '').trim();
        after.after(content);
        if (empty) after.remove();
      }
    }
    const end = document.createRange();
    end.selectNodeContents(last?.parentNode ? last : ed);
    end.collapse(false);
    sel().removeAllRanges();
    sel().addRange(end);
    pushHist();
  }

  /* ---- commands ---- */
  function wrapInline(tag, cls) {
    const r = range();
    if (!r) return;
    pushHist();
    const existing = inTag(r.commonAncestorContainer, tag.toUpperCase());
    if (existing) {
      existing.replaceWith(...existing.childNodes);
      pushHist();
      return changed();
    }
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (r.collapsed) {
      el.textContent = ZW;
      insertNode(el, '');
      const t = el.firstChild;
      const rr = document.createRange();
      rr.setStart(t, 1);
      rr.collapse(true);
      sel().removeAllRanges();
      sel().addRange(rr);
    } else {
      el.appendChild(r.extractContents());
      r.insertNode(el);
      caretAfter(el);
    }
    pushHist();
    changed();
  }
  function setTask(on) {
    const r = range();
    if (!r) return;
    pushHist();
    let li = inTag(r.startContainer, 'LI');
    if (!li) {
      document.execCommand('insertUnorderedList');
      li = inTag(range().startContainer, 'LI');
    }
    if (!li) return;
    if (on === false || (on !== true && li.classList.contains('task'))) {
      li.classList.remove('task');
      delete li.dataset.checked;
    } else {
      li.classList.add('task');
      li.dataset.checked = '0';
    }
    pushHist();
    changed();
  }
  let savedRange = null;
  const saveSelection = () => {
    const s = sel();
    if (s && s.rangeCount && ed.contains(s.anchorNode)) {
      savedRange = s.getRangeAt(0).cloneRange();
    }
  };
  const restoreRange = () => {
    const cur = range();
    if (cur) return cur;
    if (!savedRange || !ed.contains(savedRange.startContainer) || !ed.contains(savedRange.endContainer)) return null;
    const s = sel();
    s.removeAllRanges();
    s.addRange(savedRange);
    return savedRange;
  };
  const topBlockOf = (node, offset = 0) => {
    if (!node) return null;
    if (node === ed) {
      if (!ed.childNodes.length) return null;
      const idx = offset >= ed.childNodes.length ? ed.childNodes.length - 1 : Math.max(0, offset);
      return ed.childNodes[idx];
    }
    let cur = node;
    while (cur && cur !== ed) {
      if (cur.parentNode === ed) return cur;
      cur = cur.parentNode;
    }
    return null;
  };
  const blockText = node => {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue.replace(/\u200b/g, '');
    if (node.nodeName === 'BR') return '';
    const clone = node.cloneNode(true);
    clone.querySelectorAll?.('br').forEach(br => br.replaceWith('\n'));
    return (clone.textContent || '').replace(/\u200b/g, '').replace(/\n$/, '');
  };
  function codeBlock() {
    const r = restoreRange();
    if (!r) return;
    if (inTag(r.startContainer, 'PRE')) return;
    let startBlock = topBlockOf(r.startContainer, r.startOffset);
    let endBlock = topBlockOf(r.endContainer, r.endOffset);
    if (!startBlock) {
      pushHist();
      const pre = document.createElement('pre');
      pre.className = 'md-pre';
      pre.dataset.lang = '';
      pre.spellcheck = false;
      pre.setAttribute('spellcheck', 'false');
      pre.textContent = '\n';
      ed.appendChild(pre);
      const rr = document.createRange();
      rr.setStart(pre.firstChild, 0);
      rr.collapse(true);
      sel().removeAllRanges();
      sel().addRange(rr);
      savedRange = null;
      pushHist();
      return changed();
    }
    if (
      endBlock &&
      startBlock !== endBlock &&
      r.endOffset === 0 &&
      (r.endContainer === endBlock || (r.endContainer.nodeType === 3 && r.endContainer === endBlock.firstChild)) &&
      endBlock.previousSibling
    ) {
      endBlock = endBlock.previousSibling;
    }
    if (!endBlock) endBlock = startBlock;
    const blocks = [];
    let cur = startBlock;
    while (cur) {
      blocks.push(cur);
      if (cur === endBlock) break;
      cur = cur.nextSibling;
    }
    pushHist();
    const text = blocks.map(blockText).join('\n');
    const pre = document.createElement('pre');
    pre.className = 'md-pre';
    pre.dataset.lang = '';
    pre.spellcheck = false;
    pre.setAttribute('spellcheck', 'false');
    pre.textContent = text + '\n';
    startBlock.before(pre);
    blocks.forEach(b => b.remove());
    const rr = document.createRange();
    rr.setStart(pre.firstChild, text.length);
    rr.collapse(true);
    sel().removeAllRanges();
    sel().addRange(rr);
    savedRange = null;
    pushHist();
    changed();
  }
  // ```js then Enter: the block opens on the third backtick, so the language arrives as its first line.
  // Only known names count, so a first line of code is not taken for one.
  function takeLanguage(pre) {
    if (!pre.dataset.fence) return false;
    delete pre.dataset.fence;
    const word = pre.textContent
      .replace(/\u200b/g, '')
      .trim()
      .toLowerCase();
    if (!FENCE_LANGS.has(word)) return false;
    pre.dataset.lang = word;
    pre.textContent = '\n';
    const rr = document.createRange();
    rr.setStart(pre.firstChild, 0);
    rr.collapse(true);
    sel().removeAllRanges();
    sel().addRange(rr);
    return true;
  }
  function spawnFenceIfNeeded() {
    const r = range();
    if (!r || inTag(r.startContainer, 'PRE')) return false;
    const block = blockOf(r.startContainer) || topBlockOf(r.startContainer, r.startOffset);
    if (!block) return false;
    const cleanLead = s =>
      String(s || '')
        .replace(/\u200b/g, '')
        .replace(/^[\s\u00a0]+/, '');
    const focusPre = (pre, pos) => {
      const rr = document.createRange();
      rr.setStart(pre.firstChild, pos);
      rr.collapse(true);
      sel().removeAllRanges();
      sel().addRange(rr);
      savedRange = null;
      pushHist();
      changed();
    };
    const makePre = body => {
      const pre = document.createElement('pre');
      pre.className = 'md-pre';
      pre.dataset.lang = '';
      pre.spellcheck = false;
      pre.setAttribute('spellcheck', 'false');
      pre.textContent = body + '\n';
      if (!body) pre.dataset.fence = '1'; // the next line can still name the language
      return pre;
    };

    const fullTrim = cleanLead(block.textContent);
    if (fullTrim.startsWith('```')) {
      pushHist();
      const body = fullTrim.slice(3);
      const pre = makePre(body);
      if (block.parentNode === ed) {
        block.replaceWith(pre);
      } else if (block.tagName === 'LI') {
        const list = topBlockOf(block);
        block.remove();
        if (list && list !== block) {
          list.after(pre);
          if (!list.querySelector('li')) list.remove();
        } else {
          ed.appendChild(pre);
        }
      } else {
        const top = topBlockOf(block);
        if (top && top.parentNode === ed) {
          if (!cleanLead(top.textContent).replace(/`/g, '').trim()) top.replaceWith(pre);
          else top.after(pre);
        } else {
          ed.appendChild(pre);
        }
      }
      focusPre(pre, body.length);
      return true;
    }

    // <br>-split line inside a block (e.g. Shift+Enter leaving <p>Above<br>```</p>)
    if (r.startContainer.nodeType === 3) {
      const node = r.startContainer;
      const val = (node.nodeValue || '').replace(/\u200b/g, '');
      const nlIdx = val.lastIndexOf('\n');
      const tail = nlIdx >= 0 ? val.slice(nlIdx + 1) : val;
      const tailTrim = cleanLead(tail);
      const prev = node.previousSibling;
      const afterBr = !prev || prev.nodeName === 'BR';
      if (tailTrim.startsWith('```') && (afterBr || nlIdx >= 0)) {
        pushHist();
        const body = tailTrim.slice(3);
        const pre = makePre(body);
        const top = topBlockOf(block) || block;
        if (nlIdx >= 0) {
          node.nodeValue = val.slice(0, nlIdx);
        } else {
          node.remove();
          if (prev && prev.nodeName === 'BR') prev.remove();
        }
        if (top.parentNode === ed) {
          top.after(pre);
          if (!(top.textContent || '').replace(/\u200b/g, '').trim() && !top.querySelector?.('img,hr,table,pre'))
            top.remove();
        } else {
          ed.appendChild(pre);
        }
        focusPre(pre, body.length);
        return true;
      }
    }
    return false;
  }
  function linkPrompt() {
    const r = range();
    if (!r) return;
    const saved = r.cloneRange(),
      text = r.toString(),
      cur = inTag(r.commonAncestorContainer, 'A');
    const box = caretBox();
    pop.innerHTML = `<form class="rx-link"><input class="input sm" placeholder="https://…" value="${esc(cur ? cur.getAttribute('href') : safeUrl(text) || '')}"><button class="btn sm primary">${cur ? 'Update' : 'Link'}</button>${cur ? `<button type="button" class="btn sm ghost" data-unlink>Remove</button>` : ''}</form>`;
    place(box);
    pop.hidden = false;
    mode = 'link';
    const inp = pop.querySelector('input');
    inp.focus();
    inp.select();
    const restore = () => {
      ed.focus();
      sel().removeAllRanges();
      sel().addRange(saved);
    };
    pop.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const h = safeUrl(inp.value.trim());
      closePop();
      restore();
      if (!h) return;
      if (cur) cur.setAttribute('href', h);
      else if (text) document.execCommand('createLink', false, h);
      else html(`<a href="${esc(h)}">${esc(h)}</a>&nbsp;`);
      changed();
    };
    const un = pop.querySelector('[data-unlink]');
    if (un)
      un.onclick = () => {
        closePop();
        restore();
        cur.replaceWith(...cur.childNodes);
        changed();
      };
    inp.onkeydown = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePop();
        restore();
      }
    };
  }
  function trigger(ch) {
    ed.focus();
    const r = range();
    const before = r && r.startContainer.nodeType === 3 ? r.startContainer.nodeValue.slice(0, r.startOffset) : '';
    document.execCommand('insertText', false, (before && !/\s$/.test(before) ? ' ' : '') + ch);
    suggest();
  }
  const cmds = {
    bold: () => document.execCommand('bold'),
    italic: () => document.execCommand('italic'),
    strike: () => document.execCommand('strikeThrough'),
    code: () => wrapInline('code'),
    link: linkPrompt,
    ul: () => document.execCommand('insertUnorderedList'),
    ol: () => document.execCommand('insertOrderedList'),
    task: () => setTask(),
    quote: () => {
      const b = blockOf(range() && range().startContainer);
      document.execCommand('formatBlock', false, b && inTag(b, 'BLOCKQUOTE') ? 'p' : 'blockquote');
    },
    block: codeBlock,
    ref: () => trigger('#'),
    mention: () => trigger('@'),
  };

  /* ---- markdown shortcuts while typing ---- */
  const INLINE = [
    [/(^|[^\w*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 'strong'],
    [/(^|[^\w*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 'strong'],
    [/(^|[^\w])_([^_\s](?:[^_]*[^_\s])?)_$/, 'em'],
    [/(^|[^\w~])(?:~~|~(?!\/))([^~\s](?:[^~]*[^~\s])?)~~?$/, 'del'], // ~/ is a home folder, not a strike
    [/(^|[^\w`])`([^`]+)`$/, 'code'],
    [/(^|[^=])==([^=\s](?:[^=]*[^=\s])?)==$/, 'mark'],
  ];
  function inlineRules() {
    const r = range();
    if (
      !r ||
      !r.collapsed ||
      r.startContainer.nodeType !== 3 ||
      inTag(r.startContainer, 'PRE') ||
      inTag(r.startContainer, 'CODE')
    )
      return false;
    const node = r.startContainer,
      before = node.nodeValue.slice(0, r.startOffset);
    for (const [re, tag] of INLINE) {
      const m = before.match(re);
      if (!m) continue;
      pushHist();
      const start = m.index + m[1].length;
      const rr = document.createRange();
      rr.setStart(node, start);
      rr.setEnd(node, r.startOffset);
      sel().removeAllRanges();
      sel().addRange(rr);
      const el = document.createElement(tag);
      el.textContent = m[2];
      insertNode(el);
      pushHist();
      changed();
      return true;
    }
    return false;
  }
  function blockRules(key) {
    // on Space (or Enter for ``` and ---) at the start of a line
    const r = range();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return false;
    const b = blockOf(r.startContainer);
    if (!b || inTag(b, 'PRE')) return false;
    const before = r.startContainer.nodeValue.slice(0, r.startOffset).replace(/​/g, '');
    const pre0 = document.createRange();
    pre0.selectNodeContents(b);
    pre0.setEnd(r.startContainer, r.startOffset);
    if (pre0.toString().replace(/\u200b/g, '') !== before) return false; // marker must be at the very start of the line
    const clear = () => {
      const rr = document.createRange();
      rr.setStart(r.startContainer, 0);
      rr.setEnd(r.startContainer, r.startOffset);
      sel().removeAllRanges();
      sel().addRange(rr);
      document.execCommand('delete');
    };
    if (key === ' ') {
      if (spawnFenceIfNeeded()) return true;
      if (/^[-*+•]$/.test(before) && b.tagName !== 'LI') {
        clear();
        document.execCommand('insertUnorderedList');
        return true;
      }
      if (/^1[.)]$/.test(before) && b.tagName !== 'LI') {
        clear();
        document.execCommand('insertOrderedList');
        return true;
      }
      if (/^(-\s?)?\[[ xX]?\]$/.test(before)) {
        const done = /x/i.test(before);
        clear();
        setTask(true);
        const li = inTag(range().startContainer, 'LI');
        if (li && done) li.dataset.checked = '1';
        return true;
      }
      if (before === '>' && b.tagName !== 'LI') {
        clear();
        document.execCommand('formatBlock', false, 'blockquote');
        return true;
      }
      const h = before.match(/^(#{1,3})$/);
      if (h && b.tagName !== 'LI') {
        clear();
        document.execCommand('formatBlock', false, 'h' + h[1].length);
        return true;
      }
    }
    if (key === 'Enter') {
      if (before.startsWith('```')) {
        return spawnFenceIfNeeded();
      }
      if (/^(---|\*\*\*|___)$/.test(before)) {
        clear();
        html('<hr><p><br></p>');
        return true;
      }
    }
    return false;
  }
  function wordRules() {
    // on Space: a typed ticket id or URL becomes a link
    const r = range();
    if (
      !r ||
      !r.collapsed ||
      r.startContainer.nodeType !== 3 ||
      inTag(r.startContainer, 'PRE') ||
      inTag(r.startContainer, 'CODE') ||
      inTag(r.startContainer, 'A')
    )
      return false;
    const node = r.startContainer,
      before = node.nodeValue.slice(0, r.startOffset);
    const m = before.match(/(^|[\s(])(#?([A-Za-z][A-Za-z0-9]{0,9}-\d+)|(?:https?:\/\/|www\.)\S+)$/);
    if (!m) return false;
    const start = m.index + m[1].length;
    let el;
    if (m[3]) {
      const t = o.refs && o.refs(m[3].toUpperCase());
      if (!t) return false;
      el = refEl(t);
    } else {
      const h = safeUrl(m[2]);
      if (!h) return false;
      el = document.createElement('a');
      el.href = h;
      el.textContent = m[2];
    }
    const rr = document.createRange();
    rr.setStart(node, start);
    rr.setEnd(node, r.startOffset);
    sel().removeAllRanges();
    sel().addRange(rr);
    insertNode(el, '');
    changed();
    return true;
  }
  function refEl(t) {
    const a = document.createElement('a');
    a.className = 'tref' + (t.done ? ' done' : '');
    a.dataset.tref = t.id;
    a.href = '#/tasks/' + encodeURIComponent(t.id);
    a.contentEditable = 'false';
    a.title = (t.title || 'Untitled') + (t.statusName ? ' · ' + t.statusName : '');
    a.textContent = t.id;
    return a;
  }

  /* ---- autocomplete: #ticket  @person  :emoji ---- */
  let items = [],
    selI = 0,
    trig = null,
    mode = null;
  function closePop() {
    pop.hidden = true;
    items = [];
    trig = null;
    mode = null;
  }
  function caretBox() {
    const r = range();
    if (!r) return { left: 0, top: 0 };
    let rect = r.getBoundingClientRect();
    if (!rect.height) {
      const b = blockOf(r.startContainer) || ed;
      rect = b.getBoundingClientRect();
    }
    const base = root.getBoundingClientRect();
    return { left: rect.left - base.left, top: rect.bottom - base.top };
  }
  function place(box) {
    pop.style.left = Math.max(0, Math.min(box.left, root.clientWidth - 260)) + 'px';
    pop.style.top = box.top + 6 + 'px';
  }
  function suggest() {
    if (mode === 'link') return;
    const r = range();
    if (
      !r ||
      !r.collapsed ||
      r.startContainer.nodeType !== 3 ||
      inTag(r.startContainer, 'PRE') ||
      inTag(r.startContainer, 'CODE')
    )
      return closePop();
    const node = r.startContainer,
      before = node.nodeValue.slice(0, r.startOffset).replace(/​/g, '');
    let m,
      list = [],
      len = 0;
    if ((m = before.match(/(?:^|[\s(])(#|\[\[)([\w-]{0,20})$/)) && o.tickets) {
      len = m[1].length + m[2].length;
      list = o
        .tickets(m[2])
        .slice(0, 8)
        .map(t => ({
          html: `<span class="tid">${esc(t.id)}</span><span class="rx-opt-t">${esc(t.title || 'Untitled')}</span><span class="rx-opt-s">${esc(t.statusName || '')}</span>`,
          el: () => refEl(t),
          cls: t.done ? 'done' : '',
        }));
    } else if ((m = before.match(/(?:^|[\s(])@([\w.-]{0,30})$/)) && o.mentions) {
      len = m[1].length + 1;
      const q = m[1].toLowerCase();
      list = o
        .mentions()
        .filter(n => n.startsWith(q) && n !== q)
        .slice(0, 8)
        .map(n => ({
          html: `<span class="mention">@${esc(n)}</span>`,
          el: () => {
            const s = document.createElement('span');
            s.className = 'mention';
            s.contentEditable = 'false';
            s.dataset.mention = n;
            s.textContent = '@' + n;
            return s;
          },
        }));
    } else if ((m = before.match(/(?:^|\s):([a-z0-9_+-]{2,20})$/))) {
      len = m[1].length + 1;
      list = EMOJI_NAMES.filter(n => n.includes(m[1]))
        .sort((a, b) => a.indexOf(m[1]) - b.indexOf(m[1]))
        .slice(0, 8)
        .map(n => ({
          html: `<span class="rx-emo">${emoji(n)}</span><span class="rx-opt-t">:${esc(n)}:</span>`,
          text: emoji(n),
        }));
    }
    if (!list.length) return closePop();
    items = list;
    selI = 0;
    mode = 'suggest';
    // the trigger text sits right before the caret in this text node (ZW chars aside)
    const full = node.nodeValue.slice(0, r.startOffset);
    let start = full.length,
      n = 0;
    while (start > 0 && n < len) {
      start--;
      if (full[start] !== ZW) n++;
    }
    trig = { node, start, end: r.startOffset };
    pop.innerHTML = `<div class="rx-opts">${items.map((x, i) => `<div class="rx-opt${i === selI ? ' on' : ''} ${x.cls || ''}" data-i="${i}">${x.html}</div>`).join('')}</div>`;
    place(caretBox());
    pop.hidden = false;
  }
  function pick(i) {
    const x = items[i],
      t = trig;
    if (!x || !t) return;
    closePop();
    const rr = document.createRange();
    rr.setStart(t.node, t.start);
    rr.setEnd(t.node, Math.min(t.end, t.node.length));
    sel().removeAllRanges();
    sel().addRange(rr);
    if (x.el) insertNode(x.el(), ' ');
    else document.execCommand('insertText', false, x.text);
    changed();
  }
  pop.addEventListener('mousedown', e => {
    const r = e.target.closest('.rx-opt');
    if (r) {
      e.preventDefault();
      pick(+r.dataset.i);
    }
  });

  /* ---- events ---- */
  ed.addEventListener('input', () => {
    if (!ed.firstChild || (ed.childNodes.length === 1 && ed.firstChild.nodeName === 'BR')) ed.innerHTML = '<p><br></p>';
    // browsers sometimes put a list or heading inside a paragraph; lift it out
    ed.querySelectorAll('p > ul, p > ol, p > pre, p > blockquote, p > h1, p > h2, p > h3, p > table').forEach(b => {
      const p = b.parentNode;
      if (p.parentNode !== ed) return;
      const r = range(),
        keep = r ? { n: r.startContainer, o: r.startOffset } : null;
      const parts = [];
      let cur = null;
      Array.from(p.childNodes).forEach(c => {
        if (c.nodeType === 1 && /^(UL|OL|PRE|BLOCKQUOTE|H1|H2|H3|TABLE)$/.test(c.tagName)) {
          parts.push(c);
          cur = null;
        } else if (!(c.nodeType === 3 && !c.nodeValue.trim() && !cur)) {
          if (!cur) {
            cur = document.createElement('p');
            parts.push(cur);
          }
          cur.appendChild(c);
        }
      });
      p.replaceWith(...parts);
      if (keep && ed.contains(keep.n)) {
        const rr = document.createRange();
        rr.setStart(keep.n, Math.min(keep.o, keep.n.nodeType === 3 ? keep.n.length : keep.n.childNodes.length));
        rr.collapse(true);
        sel().removeAllRanges();
        sel().addRange(rr);
      }
    });
    // a stray line of text at the top level gets its own paragraph
    Array.from(ed.childNodes).forEach(n => {
      if (n.nodeType === 3 && n.nodeValue.replace(/\u200b/g, '').trim()) {
        const r = range(),
          had = r && r.startContainer === n,
          off = had ? r.startOffset : 0;
        const p = document.createElement('p');
        n.replaceWith(p);
        p.appendChild(n);
        if (had) {
          const rr = document.createRange();
          rr.setStart(n, off);
          rr.collapse(true);
          sel().removeAllRanges();
          sel().addRange(rr);
        }
      }
    });
    if (spawnFenceIfNeeded()) return;
    changed();
    suggest();
  });
  ed.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mode === 'suggest' && items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        selI = (selI + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        pop.querySelectorAll('.rx-opt').forEach((r, i) => r.classList.toggle('on', i === selI));
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !mod) {
        e.preventDefault();
        return pick(selI);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return closePop();
      }
    }
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      sync();
      if (o.onSubmit) o.onSubmit(value);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      sync();
      ed.blur();
      return;
    }
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        return undo();
      }
      if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        return redo();
      }
      if (k === 'b' && !e.shiftKey) {
        e.preventDefault();
        return cmds.bold();
      }
      if (k === 'i' && !e.shiftKey) {
        e.preventDefault();
        return cmds.italic();
      }
      if (k === 'u' && !e.shiftKey) {
        e.preventDefault();
        return;
      } // no underline in markup
      if (k === 'e' && !e.shiftKey) {
        e.preventDefault();
        return cmds.code();
      }
      if (k === 'x' && e.shiftKey) {
        e.preventDefault();
        return cmds.strike();
      }
      if (k === 'k') {
        e.preventDefault();
        e.stopPropagation();
        return cmds.link();
      }
    }
    if (e.key === ' ' && !mod) {
      if (blockRules(' ')) {
        e.preventDefault();
        return changed();
      }
      if (wordRules()) return;
    }
    if (e.key === 'Enter' && !mod && !e.shiftKey) {
      if (blockRules('Enter')) {
        e.preventDefault();
        return changed();
      }
      const r = range(),
        pre = r && inTag(r.startContainer, 'PRE');
      if (pre) {
        // newline inside code; Enter on an empty last line leaves the block
        e.preventDefault();
        pushHist();
        if (takeLanguage(pre)) {
          pushHist();
          return changed();
        }
        const rb = document.createRange();
        rb.selectNodeContents(pre);
        rb.setEnd(r.startContainer, r.startOffset);
        const ra = document.createRange();
        ra.selectNodeContents(pre);
        ra.setStart(r.endContainer, r.endOffset);
        const before = rb.toString().replace(/\u200b/g, ''),
          after = ra.toString().replace(/\u200b/g, '');
        if (!after.replace(/\n$/, '') && (before.endsWith('\n') || !before)) {
          pre.textContent = before.replace(/\n+$/, '') + '\n';
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          pre.after(p);
          if (!before.trim()) pre.remove();
          const rr = document.createRange();
          rr.setStart(p, 0);
          rr.collapse(true);
          sel().removeAllRanges();
          sel().addRange(rr);
        } else {
          let next = before + '\n' + after;
          if (!after) next += '\n'; // a trailing newline keeps the caret on the new line
          pre.textContent = next;
          const rr = document.createRange();
          rr.setStart(pre.firstChild, before.length + 1);
          rr.collapse(true);
          sel().removeAllRanges();
          sel().addRange(rr);
        }
        return changed();
      }
      const li = r && inTag(r.startContainer, 'LI');
      if (li && li.classList.contains('task') && !li.textContent.replace(/​/g, '').trim()) {
        e.preventDefault();
        setTask(false);
        document.execCommand('insertUnorderedList');
        return changed();
      }
      if (li && li.classList.contains('task')) {
        // new item is an unchecked task too
        setTimeout(() => {
          const n = inTag(range() && range().startContainer, 'LI');
          if (n && n !== li) {
            n.classList.add('task');
            n.dataset.checked = '0';
            changed();
          }
        });
      }
    }
    if (e.key === 'Tab' && !mod) {
      const r = range();
      if (r && inTag(r.startContainer, 'LI')) {
        e.preventDefault();
        document.execCommand(e.shiftKey ? 'outdent' : 'indent');
        return changed();
      }
      if (r && inTag(r.startContainer, 'PRE')) {
        e.preventDefault();
        document.execCommand('insertText', false, '  ');
        return;
      }
    }
    if (e.key === 'Backspace') {
      // Backspace at the start of a heading, quote or task turns it back into text
      const r = range();
      if (!r || !r.collapsed) return;
      const b = blockOf(r.startContainer);
      const atStart =
        b &&
        (() => {
          const rr = document.createRange();
          rr.selectNodeContents(b);
          rr.setEnd(r.startContainer, r.startOffset);
          return !rr.toString().replace(/​/g, '');
        })();
      if (!atStart) return;
      if (/^H[1-6]$/.test(b.tagName) || inTag(b, 'BLOCKQUOTE')) {
        e.preventDefault();
        document.execCommand('formatBlock', false, 'p');
        return changed();
      }
      if (b.tagName === 'LI' && b.classList.contains('task')) {
        e.preventDefault();
        setTask(false);
        return;
      }
    }
  });
  ed.addEventListener('keyup', e => {
    if ((e.key === '`' || e.code === 'Backquote') && spawnFenceIfNeeded()) return;
    const r = range();
    const blk = r && topBlockOf(r.startContainer, r.startOffset);
    const inFence =
      blk &&
      (blk.textContent || '')
        .replace(/\u200b/g, '')
        .replace(/^[\s\u00a0]+/, '')
        .startsWith('```');
    if (
      !inFence &&
      (e.key === '*' || e.key === '_' || e.key === '~' || e.key === '`' || e.key === '=') &&
      inlineRules()
    )
      suggest();
    if (/^Arrow/.test(e.key)) suggest();
  });
  ed.addEventListener('mousedown', e => {
    // the checkbox is the first 20px of a task item
    const li = e.target.closest('li.task');
    if (li && e.target === li && e.clientX - li.getBoundingClientRect().left < 20) {
      e.preventDefault();
      li.dataset.checked = li.dataset.checked === '1' ? '0' : '1';
      sync();
    }
  });
  ed.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.tref && o.onRef) {
      sync();
      return o.onRef(a.dataset.tref);
    }
    if (e.ctrlKey || e.metaKey || !ed.matches(':focus')) {
      const h = safeUrl(a.getAttribute('href'));
      if (h) window.open(h, '_blank', 'noopener,noreferrer');
    }
  });
  ed.addEventListener('paste', e => {
    const cd = e.clipboardData;
    if (!cd) return;
    const text = cd.getData('text/plain'),
      htmlIn = cd.getData('text/html');
    const r = range();
    if (r && inTag(r.startContainer, 'PRE')) {
      e.preventDefault();
      // insertText would turn the line breaks into <br>, which a code block doesn't keep
      if (/\n/.test(text)) insertBig(document.createTextNode(text.replace(/\r\n?/g, '\n')));
      else document.execCommand('insertText', false, text);
      return changed();
    }
    if (r && !r.collapsed && safeUrl(text.trim()) && !/\s/.test(text.trim())) {
      e.preventDefault();
      document.execCommand('createLink', false, safeUrl(text.trim()));
      return changed();
    }
    if (text && !/\n/.test(text) && text.startsWith('```')) {
      e.preventDefault();
      const body = text.slice(3);
      const pre = document.createElement('pre');
      pre.className = 'md-pre';
      pre.dataset.lang = '';
      pre.spellcheck = false;
      pre.setAttribute('spellcheck', 'false');
      pre.textContent = body + '\n';
      const blk = r && topBlockOf(r.startContainer, r.startOffset);
      if (blk && (blk.nodeType === 3 || /^(P|DIV)$/.test(blk.tagName))) {
        if (!(blk.textContent || '').replace(/\u200b/g, '').trim()) blk.replaceWith(pre);
        else blk.after(pre);
      } else ed.appendChild(pre);
      const rr = document.createRange();
      rr.setStart(pre.firstChild, body.length);
      rr.collapse(true);
      sel().removeAllRanges();
      sel().addRange(rr);
      return changed();
    }
    let md = null,
      literal = null;
    if (htmlIn && htmlHasFormatting(htmlIn)) md = htmlToMarkup(htmlIn);
    else if (looksLikeCode(text)) literal = codeHtml(text);
    else if (looksLikeMarkup(text)) md = text;
    else if (/\n/.test(text)) literal = plainHtml(text);
    if (md == null && literal == null) return; // plain one-liner: let the browser paste it
    e.preventDefault();
    const out = literal ?? (render(md, rOpts()) || esc(md));
    if (isBig(md ?? text)) {
      const t = document.createElement('template');
      t.innerHTML = out;
      insertBig(t.content);
    } else html(out);
    disablePreSpellcheck();
    changed();
  });
  ed.addEventListener('focus', () => root.classList.add('is-focused'));
  ed.addEventListener('blur', () => {
    setTimeout(() => {
      if (!root.contains(document.activeElement)) {
        root.classList.remove('is-focused');
        if (mode !== 'link') closePop();
      }
    }, 120);
    if (timer) sync();
  });
  const bar = root.querySelector('.rx-bar');
  const onSelectionChange = () => {
    if (!ed.isConnected) return document.removeEventListener('selectionchange', onSelectionChange);
    saveSelection();
  };
  document.addEventListener('selectionchange', onSelectionChange);
  bar.addEventListener('mousedown', e => {
    if (e.target.closest('button[data-cmd]')) {
      saveSelection();
      e.preventDefault();
    }
  });
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('rx-send')) {
      sync();
      if (o.onSubmit) o.onSubmit(value);
      return;
    }
    if (!restoreRange()) {
      ed.focus();
      const rr = document.createRange();
      rr.selectNodeContents(ed);
      rr.collapse(false);
      sel().removeAllRanges();
      sel().addRange(rr);
    }
    pushHist();
    cmds[b.dataset.cmd]();
    pushHist();
    changed();
  });
  if (!paragraphSeparatorSet) ed.addEventListener('focus', setParagraphSeparator, { once: true });

  load(o.value);
  return {
    el: root,
    input: ed,
    get value() {
      if (timer) sync();
      return value;
    },
    set(v) {
      load(v);
    },
    focus() {
      ed.focus();
      const rr = document.createRange();
      rr.selectNodeContents(ed);
      rr.collapse(false);
      sel().removeAllRanges();
      sel().addRange(rr);
    },
    redraw() {
      if (!ed.matches(':focus')) load(value);
    },
  };
}
