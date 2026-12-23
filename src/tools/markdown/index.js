/* =============================================================================
   MARKDOWN PREVIEW: write Markdown (or the Slack/Jira syntax Tasks understands)
   and see it rendered, with an outline and copy as HTML, Slack, Jira or plain text.
   Rendering is markup.js: text is escaped first and only http(s)/mailto links are kept.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { replaceText } from '../../lib/textarea.js';
import './markdown.css';
import { render, toSlack, toJira, toPlain, toMarkdown, htmlToMarkup, htmlHasFormatting } from '../../lib/markup.js';

const { $, esc, icon, store, copy, debounce } = DevHub;
const SAMPLE = `# Release notes

Paste Markdown here, or write it. **Bold**, _italic_, \`code\`, [links](https://example.com) and:

- [x] checklists
- [ ] tables, quotes and code blocks

| Option | Default |
| --- | --- |
| retries | 3 |

> [!NOTE]
> Slack (*bold*, <https://x.io|links>) and Jira (h2., {code}) syntax work too.

\`\`\`js
console.log('hello');
\`\`\`
`;

DevHub.register({
  id: 'markdown',
  order: 38,
  name: 'Markdown preview',
  group: 'Transform',
  icon: 'text',
  kit: 'transform',
  desc: 'Preview Markdown, and copy it as HTML, Slack, Jira or plain text',
  detect: {
    priority: 32,
    test({ one, lines, raw }) {
      // YAML has "key: value" lines; a Markdown note has headings, links, bold or checkboxes.
      if (one || lines.some(l => /^[\w"'.-]+:(\s|$)/.test(l))) return null;
      // A "#" line alone is also a comment in scripts and config files, so ask for more than that.
      if (raw.startsWith('/*') || lines.some(l => /^\s*(export\s+)?[A-Z_][A-Z0-9_]*=/.test(l))) return null;
      const marked = /^```|\[[^\]\n]+\]\([^)\s]+\)|(^|\s)\*\*[^*\s][^*\n]*\*\*(?=[\s.,:;!?]|$)|^\s*- \[[ x]\] /im.test(
        raw,
      );
      const heading = /^#{1,6} .+\r?\n/m.test(raw);
      const body = /^(- |\* |\d+\. |#{2,6} )|^[A-Z][^\n=;{}]* [^\n=;{}]*[.!?]$/m.test(raw);
      return (marked || (heading && body)) && { what: 'Markdown', label: 'Preview this Markdown' };
    },
  },
  keywords: 'markdown md preview render readme gfm html slack jira confluence convert',
  render(el, ctx) {
    el.innerHTML = `<div class="mdp">
      <div class="row" style="margin-bottom:10px">
        <div class="seg" id="md-view"><button data-v="split">Split</button><button data-v="edit">Write</button><button data-v="preview">Preview</button></div>
        <span class="faint" id="md-stats"></span>
        <div class="spacer"></div>
        <button class="btn sm" data-out="html">${icon('copy', 13)} HTML</button><button class="btn sm" data-out="md">Markdown</button><button class="btn sm" data-out="slack">Slack</button><button class="btn sm" data-out="jira">Jira</button><button class="btn sm" data-out="plain">Plain text</button>
        <button class="btn sm ghost" id="md-dl" title="Download as .md">${icon('download', 13)}</button><button class="btn sm ghost" id="md-clear">Clear</button>
      </div>
      <div class="mdp-main">
        <textarea class="input mono mdp-ed" id="md-ed" spellcheck="true" placeholder="Write or paste Markdown…"></textarea>
        <div class="mdp-side">
          <div class="mdp-prev md" id="md-prev"></div>
          <nav class="mdp-toc" id="md-toc" hidden></nav>
        </div>
      </div>
    </div>`;
    const ed = $('#md-ed', el),
      prev = $('#md-prev', el);
    let view = store.get('md-view', 'split');
    ed.value = ctx.input != null ? ctx.input : store.get('md-draft', SAMPLE);
    function setView(v) {
      view = v;
      store.set('md-view', v);
      el.querySelector('.mdp-main').dataset.view = v;
      [...$('#md-view', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === v));
    }
    function update() {
      const src = ed.value;
      prev.innerHTML = src.trim() ? render(src) : '<p class="faint">Nothing to preview yet.</p>';
      // outline from the rendered headings, with ids to jump to
      const hs = [...prev.querySelectorAll('h1,h2,h3,h4')];
      hs.forEach((h, i) => (h.id = 'md-h-' + i));
      const toc = $('#md-toc', el);
      toc.hidden = hs.length < 3;
      toc.innerHTML =
        '<div class="lbl">Outline</div>' +
        hs.map((h, i) => `<a href="#" data-h="${i}" class="lv${h.tagName[1]}">${esc(h.textContent)}</a>`).join('');
      const words = (toPlain(src).match(/\S+/g) || []).length;
      $('#md-stats', el).textContent =
        `${words} word${words === 1 ? '' : 's'} · ${Math.max(1, Math.round(words / 230))} min read`;
    }
    const persist = debounce(() => store.set('md-draft', ed.value), 400);
    ed.addEventListener('input', () => {
      update();
      persist();
    });
    // Pasting a formatted web page (or Confluence, Google Docs) turns it into Markdown
    ed.addEventListener('paste', e => {
      const html = e.clipboardData && e.clipboardData.getData('text/html');
      if (!html || !htmlHasFormatting(html)) return;
      e.preventDefault();
      const md = htmlToMarkup(html);
      // insertText keeps Ctrl+Z working; setRangeText is the fallback
      if (!document.execCommand?.('insertText', false, md))
        ed.setRangeText(md, ed.selectionStart, ed.selectionEnd, 'end');
      update();
      persist();
    });
    $('#md-toc', el).addEventListener('click', e => {
      const a = e.target.closest('[data-h]');
      if (!a) return;
      e.preventDefault();
      if (view === 'edit') setView('split');
      $('#md-h-' + a.dataset.h, el).scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    $('#md-view', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) setView(b.dataset.v);
    });
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-out]');
      if (!b) return;
      const src = ed.value,
        f = b.dataset.out;
      const out =
        f === 'html'
          ? cleanHTML(src)
          : f === 'md'
            ? toMarkdown(src)
            : f === 'slack'
              ? toSlack(src)
              : f === 'jira'
                ? toJira(src)
                : plainText(cleanHTML(src));
      copy(out, b.textContent.trim());
    });
    $('#md-dl', el).onclick = () => {
      const h = (ed.value.match(/^#\s+(.+)$/m) || [])[1];
      const name = (h || 'notes')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      DevHub.download((name || 'notes') + '.md', ed.value, 'text/markdown');
    };
    $('#md-clear', el).onclick = () => {
      replaceText(ed, '');
      update();
      persist();
      ed.focus();
    };
    setView(view);
    update();
    if (view !== 'preview') ed.focus();
  },
});

// The "Plain text" copy: the text of the rendered page, so code, snake_case, * and <tags> stay as written
export function plainText(html) {
  const box = document.createElement('template');
  box.innerHTML = html;
  let out = '';
  const line = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  const walk = (node, pre, depth) => {
    if (node.nodeType === 3) {
      let t = pre ? node.nodeValue : node.nodeValue.replace(/\s+/g, ' ');
      if (!pre && (!out || out.endsWith('\n'))) t = t.replace(/^ /, '');
      out += t;
      return;
    }
    const tag = node.nodeName;
    if (tag === 'BR') return void (out += '\n');
    if (tag === 'IMG') return void (out += node.getAttribute('alt') || '');
    if (tag === 'INPUT') return void (out += node.hasAttribute('checked') ? '[x] ' : '[ ] ');
    const block = /^(P|DIV|H[1-6]|UL|OL|LI|PRE|BLOCKQUOTE|TABLE|TR|HR)$/.test(tag);
    if (block) line();
    if (tag === 'LI') {
      const i = [...node.parentNode.children].indexOf(node);
      out += '  '.repeat(Math.max(0, depth - 1)) + (node.parentNode.nodeName === 'OL' ? i + 1 + '. ' : '- ');
    }
    if ((tag === 'TD' || tag === 'TH') && node.previousElementSibling) out += '\t';
    const list = tag === 'UL' || tag === 'OL';
    node.childNodes.forEach(c => walk(c, pre || tag === 'PRE', depth + (list ? 1 : 0)));
    if (block) line();
    // a blank line after paragraphs, headings, code and whole lists
    if (/^(P|H[1-6]|PRE|BLOCKQUOTE|TABLE)$/.test(tag) || (list && !depth)) out += '\n';
  };
  box.content.childNodes.forEach(n => walk(n, false, 0));
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// HTML to paste elsewhere: the rendered output without DevHub's own classes and buttons
function cleanHTML(src) {
  const box = document.createElement('div');
  box.innerHTML = render(src);
  box.querySelectorAll('button, .code-copy, .md-code-h').forEach(b => b.remove()); // the code block's title bar is not text
  box.querySelectorAll('[class], [data-tref], [contenteditable]').forEach(n => {
    n.removeAttribute('class');
    n.removeAttribute('data-tref');
    n.removeAttribute('contenteditable');
  });
  return box.innerHTML.trim();
}
