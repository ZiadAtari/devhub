import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createEditor } from '../../src/lib/editor.js';

let host;
let prevExec;

function setSelection(startNode, startOffset, endNode = startNode, endOffset = startOffset) {
  const r = document.createRange();
  r.setStart(startNode, startOffset);
  r.setEnd(endNode, endOffset);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

beforeEach(() => {
  prevExec = document.execCommand;
  document.execCommand = () => false;
  document.body.innerHTML = '<div id="host"></div>';
  host = document.querySelector('#host');
});

afterEach(() => {
  getSelection()?.removeAllRanges();
  document.execCommand = prevExec;
  document.body.innerHTML = '';
});

describe('editor code block and inline formatting', () => {
  it('converts only the selected multi-line paragraphs into a code block in place', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<h3>Heading</h3><p>line 1</p><p>line 2</p><p>line 3</p><p>After</p>';
    const [, p1, , p3] = surface.children;

    setSelection(p1.firstChild, 0, p3.firstChild, p3.firstChild.length);
    document.dispatchEvent(new Event('selectionchange'));

    const btn = host.querySelector('button[data-cmd="block"]');
    expect(btn).toBeTruthy();
    btn.click();

    expect(surface.children).toHaveLength(3);
    expect(surface.children[0].tagName).toBe('H3');
    expect(surface.children[0].textContent).toBe('Heading');
    expect(surface.children[1].tagName).toBe('PRE');
    expect(surface.children[1].className).toBe('md-pre');
    expect(surface.children[1].dataset.lang).toBe('');
    expect(surface.children[1].textContent).toBe('line 1\nline 2\nline 3\n');
    expect(surface.children[2].tagName).toBe('P');
    expect(surface.children[2].textContent).toBe('After');
  });

  it('spawns an untyped code block on input when typing ``` or ```ASD', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;

    // Bare ``` inside a <p>
    surface.innerHTML = '<p>```</p>';
    let text = surface.firstChild.firstChild;
    setSelection(text, text.length);
    surface.dispatchEvent(new Event('input', { bubbles: true }));

    let pre = surface.querySelector('pre');
    expect(pre).toBeTruthy();
    expect(pre.className).toBe('md-pre');
    expect(pre.dataset.lang).toBe('');
    expect(pre.textContent).toBe('\n');

    // ```ASD inside a <div>
    surface.innerHTML = '<div>```ASD</div>';
    text = surface.firstChild.firstChild;
    setSelection(text, text.length);
    surface.dispatchEvent(new Event('input', { bubbles: true }));

    pre = surface.querySelector('pre');
    expect(pre).toBeTruthy();
    expect(pre.className).toBe('md-pre');
    expect(pre.dataset.lang).toBe('');
    expect(pre.textContent).toBe('ASD\n');
  });

  it('formats Slack-style *bold* inline emphasis as strong', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<p>*bold*</p>';
    const text = surface.firstChild.firstChild;
    setSelection(text, text.length);

    surface.dispatchEvent(new KeyboardEvent('keyup', { key: '*', bubbles: true }));

    const strong = surface.querySelector('strong');
    expect(strong).toBeTruthy();
    expect(strong.textContent).toBe('bold');
  });

  it('spawns a code block on a second paragraph when selection is anchored on the editor root', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<p>Above</p><p>```</p>';

    setSelection(surface, 1);
    surface.dispatchEvent(new Event('input', { bubbles: true }));

    expect(surface.children).toHaveLength(2);
    expect(surface.children[0].tagName).toBe('P');
    expect(surface.children[0].textContent).toBe('Above');
    expect(surface.children[1].tagName).toBe('PRE');
    expect(surface.children[1].textContent).toBe('\n');
  });

  it('spawns a code block when ``` has leading spaces or NBSP', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<p> \u00a0```</p>';
    const text = surface.firstChild.firstChild;
    setSelection(text, text.length);

    surface.dispatchEvent(new Event('input', { bubbles: true }));

    const pre = surface.querySelector('pre');
    expect(pre).toBeTruthy();
    expect(pre.dataset.lang).toBe('');
    expect(pre.textContent).toBe('\n');
  });

  it('spawns a code block after a <br> (Shift+Enter) and preserves text above', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<p>Above<br>```</p>';
    const fenceText = surface.firstChild.lastChild;
    setSelection(fenceText, fenceText.length);

    surface.dispatchEvent(new Event('input', { bubbles: true }));

    expect(surface.children).toHaveLength(2);
    expect(surface.children[0].tagName).toBe('P');
    expect(surface.children[0].textContent).toBe('Above');
    expect(surface.children[1].tagName).toBe('PRE');
    expect(surface.children[1].textContent).toBe('\n');
  });

  it('spawns a code block for ```ASD inside a <div> on line 2', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<div>Intro</div><div>```ASD</div>';
    const fenceText = surface.children[1].firstChild;
    setSelection(fenceText, fenceText.length);

    surface.dispatchEvent(new Event('input', { bubbles: true }));

    expect(surface.children).toHaveLength(2);
    expect(surface.children[0].textContent).toBe('Intro');
    expect(surface.children[1].tagName).toBe('PRE');
    expect(surface.children[1].dataset.lang).toBe('');
    expect(surface.children[1].textContent).toBe('ASD\n');
  });

  it('undoes and redoes multi-line code block conversion with Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<h3>Heading</h3><p>line 1</p><p>line 2</p><p>After</p>';
    const [, p1, p2] = surface.children;

    setSelection(p1.firstChild, 0, p2.firstChild, p2.firstChild.length);
    document.dispatchEvent(new Event('selectionchange'));
    host.querySelector('button[data-cmd="block"]').click();

    expect(surface.querySelector('pre')).toBeTruthy();

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.querySelector('pre')).toBeNull();
    expect(surface.children).toHaveLength(4);
    expect(surface.children[1].textContent).toBe('line 1');
    expect(surface.children[2].textContent).toBe('line 2');

    surface.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(surface.querySelector('pre')).toBeTruthy();
    expect(surface.querySelector('pre').textContent).toBe('line 1\nline 2\n');

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.querySelector('pre')).toBeNull();

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.querySelector('pre')).toBeTruthy();
  });

  it('undoes and redoes typing edits in notes', () => {
    const ed = createEditor(host, { value: 'Initial note' });
    const surface = ed.input;
    expect(surface.textContent).toBe('Initial note');

    surface.innerHTML = '<p>Initial note updated</p>';
    surface.dispatchEvent(new Event('input', { bubbles: true }));

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.textContent).toBe('Initial note');

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.textContent).toBe('Initial note updated');
  });

  it('undoes an untyped ``` code block spawn', () => {
    const ed = createEditor(host, { value: '' });
    const surface = ed.input;
    surface.innerHTML = '<p>```ASD</p>';
    const text = surface.firstChild.firstChild;
    setSelection(text, text.length);
    surface.dispatchEvent(new Event('input', { bubbles: true }));

    expect(surface.querySelector('pre')).toBeTruthy();

    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.querySelector('pre')).toBeNull();
    expect(surface.textContent).toBe('```ASD');
  });

  it('sets spellcheck="false" on code blocks created from typing, toolbar, and loaded markdown', () => {
    const ed = createEditor(host, { value: '```\nconst x = 1;\n```' });
    const loadedPre = ed.input.querySelector('pre.md-pre');
    expect(loadedPre).toBeTruthy();
    expect(loadedPre.getAttribute('spellcheck')).toBe('false');

    ed.input.innerHTML = '<p>```</p>';
    const text = ed.input.firstChild.firstChild;
    setSelection(text, text.length);
    ed.input.dispatchEvent(new Event('input', { bubbles: true }));

    const spawnedPre = ed.input.querySelector('pre.md-pre');
    expect(spawnedPre).toBeTruthy();
    expect(spawnedPre.getAttribute('spellcheck')).toBe('false');
  });
});

describe('editor code block language', () => {
  const fenceThen = word => {
    const ed = createEditor(host, { value: '' });
    ed.input.innerHTML = '<p>```</p>';
    setSelection(ed.input.firstChild.firstChild, 3);
    ed.input.dispatchEvent(new Event('input', { bubbles: true }));
    const pre = ed.input.querySelector('pre');
    pre.textContent = word + '\n';
    setSelection(pre.firstChild, word.length);
    ed.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return ed.input.querySelector('pre');
  };
  it('takes a known language typed right after the fence', () => {
    const pre = fenceThen('js');
    expect(pre.dataset.lang).toBe('js');
    expect(pre.textContent).toBe('\n');
  });
  it('keeps any other first line as code', () => {
    const pre = fenceThen('const');
    expect(pre.dataset.lang).toBe('');
    expect(pre.textContent).toContain('const');
  });
});

describe('pasted text is never read as active HTML', () => {
  const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  it.each([
    ['plain lines', hostile + '\nsecond line'],
    ['code', 'const a = 1;\nconst b = "' + hostile + '";\n'],
    ['markdown', '# title\n\n- ' + hostile],
  ])('escapes %s', (_, text) => {
    createEditor(host, {});
    const ed = host.querySelector('.rx-ed');
    setSelection(ed, 0);
    let inserted = '';
    document.execCommand = (cmd, ui, value) => {
      if (cmd === 'insertHTML') inserted += value;
      return false;
    };
    const e = new Event('paste', { bubbles: true, cancelable: true });
    e.clipboardData = { getData: type => (type === 'text/plain' ? text : '') };
    ed.dispatchEvent(e);
    const box = document.createElement('template');
    box.innerHTML = inserted + ed.innerHTML;
    expect(box.content.querySelector('script, img, [onerror]')).toBeNull();
    expect(box.content.textContent).toContain('alert(1)');
  });
});
