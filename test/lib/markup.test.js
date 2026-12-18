import { describe, it, expect } from 'vitest';
import * as M from '../../src/lib/markup.js';

describe('markup renderer', () => {
  it('escapes HTML before formatting', () => {
    const html = M.render('<img src=x onerror=alert(1)> *bold*');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toMatch(/<(b|strong)>bold<\/(b|strong)>/);
  });
  it.each(['javascript:alert(1)', 'data:text/html,x', 'vbscript:x'])('refuses %s links', u => {
    expect(M.safeUrl(u)).toBeFalsy();
    expect(M.render(`[click](${u})`)).not.toMatch(/href="(javascript|data|vbscript):/i);
  });
  it('allows http(s) and mailto links', () => {
    expect(M.safeUrl('https://example.com')).toBeTruthy();
    expect(M.safeUrl('mailto:a@b.c')).toBeTruthy();
  });
  it('single *x* is bold and _x_ italic (Slack/Jira style)', () => {
    expect(M.render('*a* _b_')).toMatch(/<(b|strong)>a<\/(b|strong)>.*<(i|em)>b<\/(i|em)>/s);
  });
  it('counts and toggles checklist items', () => {
    const src = '- [ ] one\n- [x] two\n- [ ] three';
    expect(M.taskCount(src)).toMatchObject({ done: 1, total: 3 });
    expect(M.toggleTask(src, 0, true)).toBe('- [x] one\n- [x] two\n- [ ] three');
  });
  it('finds ticket references and mentions', () => {
    expect([...M.refsIn('see T-12 and [[T-3]], not T-12x or `T-9`', 'T-\\d+')].sort()).toEqual(['T-12', 'T-3']);
    expect([...M.mentionsIn('ping @dana and a@b.com')]).toEqual(['dana']);
  });
  it('converts to Slack and Jira syntax', () => {
    expect(M.toSlack('**bold** [a](https://x.io)')).toContain('<https://x.io|a>');
    expect(M.toJira('**bold** [a](https://x.io)')).toContain('[a|https://x.io]');
  });
  it('plain text drops the markup', () => {
    expect(M.toPlain('# Title\n*bold* `code`')).not.toMatch(/[#*`]/);
  });
  it('turns pasted HTML back into markup', () => {
    expect(M.htmlToMarkup('<p><b>hi</b> <a href="https://x.io">there</a></p>')).toMatch(/\*hi\*|\*\*hi\*\*/);
  });
});
