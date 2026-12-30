import { describe, it, expect } from 'vitest';
import * as M from '../../src/lib/markup.js';

const editable = src => {
  const root = document.createElement('div');
  root.innerHTML = M.render(src, { editable: true });
  return root;
};
const typed = text => {
  const root = document.createElement('div');
  const p = document.createElement('p');
  p.textContent = text;
  root.appendChild(p);
  return M.domToMarkup(root);
};

describe('text typed in the editor stays literal', () => {
  it.each([
    '__init__.py',
    '~/dir and ~/other~',
    '2 ** 3 ** 4 and *not bold*',
    'a :100: score',
    'C:\\Users\\me\\_tmp_\\file',
    '1. not a list',
    '- removed line',
    '# not a heading',
    'snake_case_name = 2 * 3',
  ])('%s', text => {
    const saved = typed(text);
    expect(editable(saved).textContent).toBe(text);
    expect(M.domToMarkup(editable(saved))).toBe(saved);
  });
  it('leaves links and mentions as typed', () => {
    expect(typed('see https://x.test/a__b__ @john_doe')).toBe('see https://x.test/a__b__ @john_doe');
  });
  it('keeps escapes out of previews and Slack', () => {
    expect(M.toPlain(typed('__init__.py'))).toBe('__init__.py');
    expect(M.toSlack(typed('__init__.py'))).toBe('__init__.py');
  });
});
