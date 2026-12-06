/* =============================================================================
   MARKUP: rich text for tickets, notes and anything else that wants it.
   Markdown, plus the Slack and Jira syntax people type out of habit:

     *bold*  **bold**  _italic_  ~strike~  ~~strike~~  `code`  {{code}}  ==mark==  ||spoiler||
     # Heading   h2. Heading   > quote   bq. quote   > [!NOTE] callout   ---
     - list   1. list   - [ ] task   - [x] done   | table | rows |
     ```lang fenced code```   {code:lang} … {code}   {noformat} … {noformat}
     [label](https://…)  [label|https://…]  <https://…|label>  bare URLs
     T-12 / #T-12 / [[T-12]] ticket references, @mentions, :emoji:

   Safe by construction: all input text is escaped first, and only the tags
   built here reach the page. URLs are limited to http(s) and mailto.
   ============================================================================= */
import { esc } from './util.js';

const EMOJI = {
  smile: '😄', grin: '😁', joy: '😂', wink: '😉', thinking: '🤔', thinking_face: '🤔', eyes: '👀', tada: '🎉', rocket: '🚀', fire: '🔥', bug: '🐛',
  warning: '⚠️', x: '❌', white_check_mark: '✅', heavy_check_mark: '✔️', check: '✅', '+1': '👍', thumbsup: '👍', '-1': '👎', thumbsdown: '👎',
  pray: '🙏', clap: '👏', heart: '❤️', star: '⭐', bulb: '💡', memo: '📝', pushpin: '📌', link: '🔗', lock: '🔒', key: '🔑', wrench: '🔧',
  hammer: '🔨', gear: '⚙️', zap: '⚡', boom: '💥', construction: '🚧', rotating_light: '🚨', hourglass: '⏳', stopwatch: '⏱️', calendar: '📅',
  question: '❓', exclamation: '❗', sparkles: '✨', ship: '🚢', package: '📦', test_tube: '🧪', chart: '📈', skull: '💀', coffee: '☕',
  sweat_smile: '😅', sob: '😭', rage: '😡', ok_hand: '👌', muscle: '💪', point_right: '👉', wave: '👋', 100: '💯', green_circle: '🟢',
  red_circle: '🔴', yellow_circle: '🟡', no_entry: '⛔', recycle: '♻️', lipstick: '💄', art: '🎨', lock_with_ink_pen: '🔏', see_no_evil: '🙈',
};
export const EMOJI_NAMES = Object.keys(EMOJI);
export const emoji = name => EMOJI[name];

const CALLOUTS = { NOTE: 'info', INFO: 'info', TIP: 'ok', IMPORTANT: 'accent', WARNING: 'warn', CAUTION: 'err', DANGER: 'err' };

/* ---- URLs ---- */
export function safeUrl(u) {
  u = String(u || '').replace(/[\u0000-\u001f\u007f\s]/g, '');
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
  if (/^www\.[^.]+\./i.test(u)) return 'https://' + u;
  return null;
}
const linkTag = (href, inner, title) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title ? ` title="${esc(title)}"` : ''}>${inner}</a>`;

/* ---- options ----
   refs(id)      -> { id, title, status, done } for a known ticket id, or null
   refPattern    -> RegExp source for ticket ids (default: PREFIX-123)          */
const DEFAULT_REF = '[A-Z][A-Z0-9]{0,9}-\\d+';

/* ---- inline ---- */
function inline(text, o, depth) {
  depth = depth || 0;
  const toks = [];
  const ph = html => '\u0000' + (toks.push(html) - 1) + '\u0001';
  let s = String(text).replace(/[\u0000\u0001]/g, '');

  // 1. code spans: `x`, ``x``, Jira {{x}}
  s = s.replace(/(`+)([^`\n]|[^\n]*?[^`\n])\1(?!`)/g, (m, f, c) => ph(`<code>${esc(c.length > 2 && c[0] === ' ' && c.slice(-1) === ' ' ? c.slice(1, -1) : c)}</code>`));
  s = s.replace(/\{\{([^{}\n]+)\}\}/g, (m, c) => ph(`<code>${esc(c)}</code>`));

  // 2. links
  const ref = id => {
    const t = o.refs && o.refs(id.toUpperCase());
    if (!t) return null;
    return ph(`<a class="tref${t.done ? ' done' : ''}" data-tref="${esc(t.id)}" href="#/tasks/${esc(encodeURIComponent(t.id))}" title="${esc(t.title || 'Untitled')}${t.statusName ? ' · ' + esc(t.statusName) : ''}">${esc(t.id)}</a>`);
  };
  const lbl = l => depth > 2 ? esc(l) : inline(l, Object.assign({}, o, { noLinks: true }), depth + 1);
  if (!o.noLinks) {
    // ![alt](data:image/...) shows inline (only data: images; the page cannot load remote ones), other images become links
    s = s.replace(/!\[([^\]\n]*)\]\(\s*([^\s)]+)\s*\)/g, (m, alt, u) => {
      if (/^data:image\/(png|gif|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(u)) return ph(`<img src="${esc(u)}" alt="${esc(alt)}">`);
      const h = safeUrl(u); return h ? ph(linkTag(h, '🖼 ' + esc(alt || h), h)) : m;
    });
    // [[T-12]] wiki-style ticket reference
    s = s.replace(/\[\[\s*([^\]\n]+?)\s*\]\]/g, (m, id) => ref(id) || m);
    // [label](url) and [label](T-12)
    s = s.replace(/\[([^\]\n]+)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (m, l, u, title) => {
      const t = o.refs && o.refs(u.replace(/^#/, '').toUpperCase());
      if (t) return ph(`<a class="tref lbl${t.done ? ' done' : ''}" data-tref="${esc(t.id)}" href="#/tasks/${esc(encodeURIComponent(t.id))}" title="${esc(t.id + ': ' + (t.title || 'Untitled'))}">${lbl(l)}</a>`);
      const h = safeUrl(u); return h ? ph(linkTag(h, lbl(l), title || h)) : m;
    });
    // Jira [label|url] and [url]
    s = s.replace(/\[([^\]|\n]+)\|\s*([^\]\s]+)\s*\]/g, (m, l, u) => { const h = safeUrl(u); return h ? ph(linkTag(h, lbl(l), h)) : m; });
    // Slack <url|label> and <url>
    s = s.replace(/<((?:https?:\/\/|mailto:)[^\s|>]+)(?:\|([^>\n]+))?>/gi, (m, u, l) => { const h = safeUrl(u); return h ? ph(linkTag(h, l ? lbl(l) : esc(u), h)) : m; });
    // bare URLs
    s = s.replace(/\b(?:https?:\/\/|www\.)[^\s<>"'`]*[^\s<>"'`.,:;!?)\]}*_~]/gi, u => { const h = safeUrl(u); return h ? ph(linkTag(h, esc(u), h)) : u; });
    // ticket ids: T-12, #T-12
    const re = new RegExp('(^|[^\\w/#-])#?(' + (o.refPattern || DEFAULT_REF) + ')(?![\\w-])', 'g');
    s = s.replace(re, (m, pre, id) => { const r = ref(id); return r ? pre + r : m; });
  }
  // @mentions (not emails, not inside words)
  s = s.replace(/(^|[^\w@.\/])@([a-zA-Z][\w.-]{0,38}[\w]|[a-zA-Z])/g, (m, pre, n) => pre + ph(`<span class="mention" data-mention="${esc(n.toLowerCase())}">@${esc(n)}</span>`));

  // 3. escape what's left, then emphasis
  s = esc(s);
  s = s.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w\\])__(?=\S)([^\n]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^\w*\\])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<strong>$2</strong>')
    .replace(/(^|[^\w\\])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, '<del>$1</del>')
    .replace(/(^|[^\w~])~(?=[^\s~])([^~\n]*?[^\s~])~(?![\w~])/g, '$1<del>$2</del>')
    .replace(/==(?=\S)([^\n]*?\S)==/g, '<mark>$1</mark>')
    .replace(/\|\|(?=\S)([^\n]*?\S)\|\|/g, '<span class="spoiler" title="Click to reveal">$1</span>')
    .replace(/:([a-z0-9_+-]{1,30}):/g, (m, n) => EMOJI[n] || m)
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>=@])/g, '$1');

  // 4. put protected pieces back (they can nest)
  for (let i = 0; i < 4 && s.indexOf('\u0000') >= 0; i++) s = s.replace(/\u0000(\d+)\u0001/g, (m, n) => toks[+n]);
  return s;
}

/* ---- blocks ---- */
const RE = {
  fence: /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/,
  jcode: /^\s*\{(code|noformat)(?::([^}]*))?\}\s*(.*)$/,
  head: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  jhead: /^\s*h([1-6])\.\s+(.*)$/,
  hr: /^\s{0,3}([-*_])(\s*\1){2,}\s*$/,
  quote: /^\s{0,3}>\s?(.*)$/,
  jquote: /^\s*bq\.\s+(.*)$/,
  list: /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/,
  tsep: /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/,
};
const isBlockStart = l => RE.fence.test(l) || RE.jcode.test(l) || RE.head.test(l) || RE.jhead.test(l) || RE.hr.test(l) || RE.quote.test(l) || RE.jquote.test(l) || RE.list.test(l);
const cells = l => l.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

function blocks(lines, off, o, depth) {
  let out = '', i = 0;
  while (i < lines.length) {
    const l = lines[i];
    let m;
    if (!l.trim()) { i++; continue; }
    // fenced code
    if ((m = l.match(RE.fence))) {
      const f = m[1], body = []; i++;
      while (i < lines.length && !(lines[i].trim().startsWith(f[0].repeat(f.length)) && !lines[i].trim().replace(/[`~]/g, ''))) body.push(lines[i++]);
      i++;
      out += codeBlock(body.join('\n'), m[2]); continue;
    }
    if ((m = l.match(RE.jcode))) {
      const end = new RegExp('\\{' + m[1] + '\\}'), body = [];
      let first = m[3];
      if (end.test(first)) { out += codeBlock(first.split(end)[0], m[2]); i++; continue; }
      if (first) body.push(first);
      i++;
      while (i < lines.length && !end.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) { const tail = lines[i].split(end)[0]; if (tail.trim()) body.push(tail); }
      i++;
      out += codeBlock(body.join('\n'), (m[2] || '').split('|')[0]); continue;
    }
    if ((m = l.match(RE.head)) || (m = l.match(RE.jhead))) {
      const n = Math.min(6, m[1][0] === '#' ? m[1].length : +m[1]);
      out += `<h${n}>${inline(m[2], o)}</h${n}>`; i++; continue;
    }
    if (RE.hr.test(l)) { out += '<hr>'; i++; continue; }
    if ((m = l.match(RE.jquote))) { out += `<blockquote>${inline(m[1], o)}</blockquote>`; i++; continue; }
    if (RE.quote.test(l)) {
      const start = i, body = [];
      while (i < lines.length && (m = lines[i].match(RE.quote))) { body.push(m[1]); i++; }
      const c = body[0].match(/^\s*\[!(\w+)\]\s*(.*)$/);
      if (c && CALLOUTS[c[1].toUpperCase()]) {
        const kind = c[1].toUpperCase(), rest = body.slice(1);
        out += `<div class="callout ${CALLOUTS[kind]}"><div class="callout-t">${esc(kind[0] + kind.slice(1).toLowerCase())}</div>${c[2] ? `<p>${inline(c[2], o)}</p>` : ''}${depth < 4 ? blocks(rest, off + start + 1, o, depth + 1) : esc(rest.join('\n'))}</div>`;
      } else out += `<blockquote>${depth < 4 ? blocks(body, off + start, o, depth + 1) : esc(body.join('\n'))}</blockquote>`;
      continue;
    }
    // table: header row, separator row, body rows
    if (l.includes('|') && i + 1 < lines.length && RE.tsep.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = cells(l), aligns = cells(lines[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : '');
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      const td = (tag, c, k) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ''}>${inline(c || '', o)}</${tag}>`;
      out += `<div class="md-table"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => td('td', r[k], k)).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    if (RE.list.test(l)) {
      const items = [];
      while (i < lines.length) {
        const x = lines[i];
        if ((m = x.match(RE.list))) { items.push({ ind: m[1].replace(/\t/g, '    ').length, ord: /\d/.test(m[2]), num: parseInt(m[2], 10), text: m[3], line: off + i }); i++; continue; }
        // continuation line straight after an item, or a blank line between items
        if (x.trim() && !isBlockStart(x) && (lines[i - 1] || '').trim()) { items[items.length - 1].text += '\n' + x.trim(); i++; continue; }
        if (!x.trim() && i + 1 < lines.length && RE.list.test(lines[i + 1])) { i++; continue; }
        break;
      }
      out += listHTML(items, o);
      continue;
    }
    // paragraph
    const para = [];
    while (i < lines.length && lines[i].trim()) {
      if (para.length && (isBlockStart(lines[i]) || (lines[i].includes('|') && i + 1 < lines.length && RE.tsep.test(lines[i + 1]) && lines[i + 1].includes('-')))) break;
      para.push(lines[i++]);
    }
    out += `<p>${para.map(p => inline(p.replace(/\s+$/, ''), o)).join('<br>')}</p>`;
  }
  return out;
}

function listHTML(items, o) {
  // nest by indentation
  let html = '', i = 0;
  function level(ind) {
    const first = items[i], ord = first.ord;
    let h = ord ? `<ol${first.num > 1 ? ` start="${first.num}"` : ''}>` : '<ul>';
    while (i < items.length && items[i].ind >= ind) {
      const it = items[i];
      if (it.ind > ind) { h = h.replace(/<\/li>$/, '') + level(it.ind) + '</li>'; continue; }
      if (it.ord !== ord) break;
      const task = it.text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
      const body = (task ? task[2] : it.text).split('\n').map(p => inline(p, o)).join('<br>');
      h += task ? `<li class="task${task[1] !== ' ' ? ' checked' : ''}"><input type="checkbox" data-line="${it.line}"${task[1] !== ' ' ? ' checked' : ''}${o.readOnly ? ' disabled' : ''}><span>${body}</span></li>` : `<li>${body}</li>`;
      i++;
    }
    return h + (ord ? '</ol>' : '</ul>');
  }
  while (i < items.length) html += level(items[i].ind);
  return html;
}

function codeBlock(code, lang) {
  const l = String(lang || '').toLowerCase();
  return `<div class="md-code"><div class="md-code-h"><span>${esc(l || 'code')}</span><button class="md-copy" type="button" title="Copy">Copy</button></div><pre><code>${esc(code)}</code></pre></div>`;
}

/** Markup source -> safe HTML. */
export function render(src, opts) {
  const o = opts || {};
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  return blocks(lines, 0, o, 0);
}
/** One line of inline markup (titles, chips). */
export const renderInline = (src, opts) => inline(String(src || ''), opts || {});

/* ---- helpers for callers ---- */
const stripCode = s => String(s || '').replace(/(^|\n)\s*(`{3,}|~{3,})[\s\S]*?(\n\s*\2|$)/g, '\n').replace(/\{(code|noformat)[^}]*\}[\s\S]*?\{\1\}/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/\{\{[^}\n]*\}\}/g, ' ');

/** Ticket ids mentioned in text (outside code). */
export function refsIn(src, pattern) {
  const re = new RegExp('(?:^|[^\\w/-])#?(' + (pattern || DEFAULT_REF) + ')(?![\\w-])', 'g'), out = new Set();
  for (const m of stripCode(src).matchAll(re)) out.add(m[1].toUpperCase());
  return out;
}
/** @mentions in text (outside code), lower-cased. */
export function mentionsIn(src) {
  const out = new Set();
  for (const m of stripCode(src).matchAll(/(^|[^\w@.\/])@([a-zA-Z][\w.-]{0,38}[\w]|[a-zA-Z])/g)) out.add(m[2].toLowerCase());
  return out;
}
/** Progress of "- [ ]" items in text. */
export function taskCount(src) {
  let total = 0, done = 0;
  for (const m of stripCode(src).matchAll(/^\s*(?:[-*+•]|\d+[.)])\s+\[([ xX])\]\s/gm)) { total++; if (m[1] !== ' ') done++; }
  return { total, done };
}
/** Flip the "[ ]" on one source line. */
export function toggleTask(src, line, on) {
  const lines = String(src).split('\n');
  if (lines[line] != null) lines[line] = lines[line].replace(/^(\s*(?:[-*+•]|\d+[.)])\s+)\[[ xX]\]/, `$1[${on ? 'x' : ' '}]`);
  return lines.join('\n');
}
/** Plain-text preview (for cards and search hints). */
export function toPlain(src) {
  return String(src || '').replace(/```[\s\S]*?```/g, ' [code] ').replace(/\{(code|noformat)[^}]*\}[\s\S]*?\{\1\}/g, ' [code] ')
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2').replace(/[*_~`#>|=]+/g, '').replace(/\s+/g, ' ').trim();
}

/* ---- convert to the syntax another app expects ---- */
function eachOutsideCode(src, fnLine, fnCode) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(RE.fence) || lines[i].match(RE.jcode);
    if (m) {
      const isJ = !!lines[i].match(RE.jcode), body = [];
      const endRe = isJ ? new RegExp('\\{' + m[1] + '\\}') : null;
      i++;
      while (i < lines.length && !(isJ ? endRe.test(lines[i]) : lines[i].trim().startsWith(m[1]))) body.push(lines[i++]);
      out.push(fnCode(body.join('\n'), isJ ? (m[2] || '') : m[2]));
      continue;
    }
    out.push(fnLine(lines[i]));
  }
  return out.join('\n');
}
// emphasis is swapped through placeholders so **x** -> *x* doesn't get turned into italics again
function swapInline(l, map) {
  const keep = []; const k = s => '\u0000' + (keep.push(s) - 1) + '\u0001';
  l = l.replace(/`[^`\n]+`/g, m => k(map.code ? map.code(m.slice(1, -1)) : m));
  l = l.replace(/\[([^\]\n]+)\]\(\s*([^\s)]+)\s*\)/g, (m, t, u) => k(map.link(t, u)));
  l = l.replace(/\*\*(?=\S)(.*?\S)\*\*/g, (m, x) => k(map.bold(x)))
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, (m, p, x) => p + k(map.bold(x)))
    .replace(/~~(?=\S)(.*?\S)~~/g, (m, x) => k(map.strike(x)))
    .replace(/(^|[^\w~])~(?=[^\s~])([^~\n]*?[^\s~])~(?![\w~])/g, (m, p, x) => p + k(map.strike(x)));
  return l.replace(/\u0000(\d+)\u0001/g, (m, n) => keep[+n]);
}
export function toSlack(src) {
  return eachOutsideCode(src, l => {
    let m;
    if ((m = l.match(RE.head)) || (m = l.match(RE.jhead))) return '*' + m[2] + '*';
    l = l.replace(/^(\s*)[-*+]\s+\[[xX]\]\s+/, '$1✅ ').replace(/^(\s*)[-*+]\s+\[ \]\s+/, '$1☐ ').replace(/^(\s*)[-*+]\s+/, '$1• ');
    return swapInline(l, { bold: x => `*${x}*`, strike: x => `~${x}~`, link: (t, u) => `<${u}|${t}>` });
  }, (code) => '```\n' + code + '\n```');
}
export function toJira(src) {
  return eachOutsideCode(src, l => {
    let m;
    if ((m = l.match(RE.head))) return `h${m[1].length}. ${m[2]}`;
    if ((m = l.match(RE.quote))) return 'bq. ' + m[1];
    if ((m = l.match(RE.list))) {
      const depth = Math.floor(m[1].replace(/\t/g, '    ').length / 2) + 1, ch = /\d/.test(m[2]) ? '#' : '*';
      const t = m[3].replace(/^\[[xX]\]\s+/, '(/) ').replace(/^\[ \]\s+/, '☐ ');
      l = ch.repeat(depth) + ' ' + t;
    }
    if (RE.hr.test(l)) return '----';
    return swapInline(l, { bold: x => `*${x}*`, strike: x => `-${x}-`, link: (t, u) => `[${t}|${u}]`, code: c => `{{${c}}}` });
  }, (code, lang) => `{code${lang ? ':' + lang : ''}}\n${code}\n{code}`);
}
export function toMarkdown(src) { // normalise Slack/Jira habits to plain Markdown
  return eachOutsideCode(src, l => {
    let m;
    if ((m = l.match(RE.jhead))) return '#'.repeat(+m[1]) + ' ' + m[2];
    if ((m = l.match(RE.jquote))) return '> ' + m[1];
    return swapInline(l, { bold: x => `**${x}**`, strike: x => `~~${x}~~`, link: (t, u) => `[${t}](${u})` })
      .replace(/\{\{([^{}\n]+)\}\}/g, '`$1`').replace(/\[([^\]|\n]+)\|\s*([^\]\s]+)\s*\]/g, '[$1]($2)').replace(/<((?:https?:\/\/|mailto:)[^\s|>]+)\|([^>\n]+)>/g, '[$2]($1)');
  }, (code, lang) => '```' + (lang || '') + '\n' + code + '\n```');
}

/* ---- paste rich text (Jira, Confluence, Slack, web pages) as markup ---- */
export function htmlToMarkup(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'); // inert: no scripts run, nothing loads
  const walk = (n, ctx) => {
    if (n.nodeType === 3) return ctx.pre ? n.nodeValue : n.nodeValue.replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    const tag = n.tagName.toLowerCase();
    if (/^(script|style|head|meta|title|noscript|template|svg)$/.test(tag)) return '';
    const kids = (c) => Array.from(n.childNodes).map(x => walk(x, c || ctx)).join('');
    const st = (n.getAttribute('style') || '').toLowerCase();
    switch (tag) {
      case 'br': return '\n';
      case 'b': case 'strong': { const t = kids(); return t.trim() ? `**${t.trim()}**` : t; }
      case 'i': case 'em': { const t = kids(); return t.trim() ? `_${t.trim()}_` : t; }
      case 's': case 'del': case 'strike': { const t = kids(); return t.trim() ? `~~${t.trim()}~~` : t; }
      case 'code': case 'kbd': case 'samp': return ctx.pre ? kids() : '`' + kids().replace(/`/g, '') + '`';
      case 'pre': return '\n```\n' + kids({ ...ctx, pre: true }).replace(/\n+$/, '') + '\n```\n';
      case 'a': { const h = safeUrl(n.getAttribute('href')); const t = kids().trim(); return h ? (t && t !== h ? `[${t}](${h})` : h) : t; }
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return '\n' + '#'.repeat(+tag[1]) + ' ' + kids().trim() + '\n';
      case 'blockquote': return '\n' + kids().trim().split('\n').map(x => '> ' + x).join('\n') + '\n';
      case 'hr': return '\n---\n';
      case 'ul': case 'ol': {
        const d = (ctx.depth || 0); let k = 0;
        return '\n' + Array.from(n.children).filter(c => c.tagName === 'LI').map(li => {
          const box = li.querySelector(':scope > input[type=checkbox]');
          const mark = tag === 'ol' ? (++k) + '. ' : '- ';
          const t = Array.from(li.childNodes).map(x => walk(x, { ...ctx, depth: d + 1 })).join('').trim().replace(/\n{2,}/g, '\n');
          return '  '.repeat(d) + mark + (box ? (box.checked ? '[x] ' : '[ ] ') : '') + t;
        }).join('\n') + '\n';
      }
      case 'input': return '';
      case 'img': { const h = safeUrl(n.getAttribute('src')); return h ? `![${n.getAttribute('alt') || ''}](${h})` : ''; }
      case 'table': {
        const rows = Array.from(n.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(c => walk(c, ctx).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()));
        if (!rows.length) return '';
        const w = Math.max(...rows.map(r => r.length));
        const line = r => '| ' + Array.from({ length: w }, (_, k) => r[k] || '').join(' | ') + ' |';
        return '\n' + [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n') + '\n';
      }
      case 'p': case 'div': case 'section': case 'article': case 'li': case 'tr': return '\n' + kids() + '\n';
      case 'span': {
        let t = kids();
        if (/font-weight:\s*(bold|[6-9]00)/.test(st) && t.trim()) t = `**${t.trim()}**`;
        if (/font-style:\s*italic/.test(st) && t.trim()) t = `_${t.trim()}_`;
        if (/line-through/.test(st) && t.trim()) t = `~~${t.trim()}~~`;
        return t;
      }
      default: return kids();
    }
  };
  return walk(doc.body, {}).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Does pasted HTML carry formatting worth keeping? */
export const htmlHasFormatting = html => /<(b|strong|i|em|s|del|code|pre|a\s|h[1-6]|ul|ol|li|blockquote|table)\b/i.test(html || '');
