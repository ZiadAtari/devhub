import { describe, it, expect } from 'vitest';
import { slug, branchName, commitMessage, commitCommand, lintCommit, wrap } from '../../src/tools/git/commit.js';

const levels = msg => lintCommit(msg).map(r => r.level);
const texts = (msg, o) =>
  lintCommit(msg, o)
    .map(r => r.text)
    .join(' | ');

describe('branch names', () => {
  it('slugs titles', () => {
    expect(slug("Fix the login redirect loop! (Safari's fault)")).toBe('fix-the-login-redirect-loop-safaris-fault');
    expect(slug('Café über naïve')).toBe('cafe-uber-naive');
  });
  it('cuts long titles on a word boundary', () => {
    expect(slug('one two three four five six seven', 20)).toBe('one-two-three-four');
  });
  it('builds prefix/ID-title', () => {
    expect(branchName({ type: 'fix', id: 'T-12', title: 'Login redirect loop' })).toBe('fix/T-12-login-redirect-loop');
    expect(branchName({ type: 'feat', id: 'T-3', title: 'Dark mode', style: 'plain' })).toBe('T-3-dark-mode');
    expect(branchName({ type: 'feat', title: 'Dark mode' })).toBe('feature/dark-mode');
  });
});

describe('commit messages', () => {
  it('writes Conventional Commits with body and footers', () => {
    expect(
      commitMessage({
        type: 'fix',
        scope: 'auth',
        subject: 'handle expired tokens',
        body: 'Refresh once before failing.',
        breaking: 'tokens are refreshed',
        refs: 'T-12',
      }),
    ).toBe(
      'fix(auth)!: handle expired tokens\n\nRefresh once before failing.\n\nBREAKING CHANGE: tokens are refreshed\nRefs: T-12',
    );
  });
  it('wraps the body at 72 but leaves lists alone', () => {
    const long = 'word '.repeat(30).trim();
    expect(
      wrap(long)
        .split('\n')
        .every(l => l.length <= 72),
    ).toBe(true);
    expect(wrap('- ' + long)).toBe('- ' + long);
  });
  it('quotes the command for a shell', () => {
    expect(commitCommand("fix: don't crash\n\nBody")).toBe("git commit -m 'fix: don'\\''t crash' -m 'Body'");
  });
});

describe('commit linter', () => {
  it('passes a good message', () => {
    expect(levels('fix(auth): handle expired tokens\n\nRefresh once.')).toEqual(['ok']);
    expect(levels('Handle expired tokens')).toEqual(['ok']);
  });
  it.each([
    ['Added the login page', /"Add …"/],
    ['fix: fixed the crash', /"fix …"/],
    ['Updating docs', /"Update …"/],
    ['Fix the crash.', /period/],
    ['Fix crash\nbody right away', /blank line/],
    ['fix:missing space', /space after the colon/],
    ['wip', /work-in-progress/],
    ['fixup! Fix crash', /squash/],
    ['feature: add x', /standard Conventional Commits type/],
    ['x'.repeat(80), /under 72/],
    ['Fix ' + 'x'.repeat(55), /50 or fewer/],
  ])('%j', (msg, re) => {
    expect(texts(msg)).toMatch(re);
  });
  it('can require Conventional Commits', () => {
    expect(texts('Fix the crash', { conventional: true })).toMatch(/Not a Conventional Commit/);
  });
  it('flags long body lines but not URLs or code', () => {
    const msg = `Fix crash\n\n${'a '.repeat(40)}\nhttps://example.com/${'x'.repeat(80)}\n\`\`\`\n${'y'.repeat(90)}\n\`\`\``;
    expect(lintCommit(msg).filter(r => /Wrap the body/.test(r.text))).toHaveLength(1);
  });
  it('ignores comment lines from the editor template', () => {
    expect(levels('Fix crash\n\n# Please enter the commit message')).toEqual(['ok']);
  });
});
