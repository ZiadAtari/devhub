/* =============================================================================
   GIT HELPERS (pure): branch names, Conventional Commit messages, and a commit
   message linter. No DOM.
   ============================================================================= */

export const TYPES = {
  feat: 'A new feature',
  fix: 'A bug fix',
  docs: 'Documentation only',
  style: 'Formatting, no code change',
  refactor: 'Neither a fix nor a feature',
  perf: 'Faster or lighter',
  test: 'Tests only',
  build: 'Build system or dependencies',
  ci: 'CI configuration',
  chore: 'Other changes that touch no src or tests',
  revert: 'Reverts a previous commit',
};
// branch prefixes people use for each commit type
export const BRANCH_PREFIX = {
  feat: 'feature',
  fix: 'fix',
  docs: 'docs',
  refactor: 'refactor',
  perf: 'perf',
  test: 'test',
  build: 'build',
  ci: 'ci',
  chore: 'chore',
  style: 'chore',
  revert: 'revert',
};

/** "Fix the login redirect loop!" → "fix-the-login-redirect-loop" (ASCII, lower case, max length on a word boundary). */
export function slug(s, max = 50) {
  let out = String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (out.length > max) {
    out = out.slice(0, max + 1);
    const cut = out.lastIndexOf('-');
    out = (cut > max / 2 ? out.slice(0, cut) : out.slice(0, max)).replace(/-+$/, '');
  }
  return out;
}

/** A branch name like feature/T-12-fix-login-redirect. style: 'prefix' | 'plain'. */
export function branchName({ type = 'feat', id = '', title = '', style = 'prefix', max = 60 } = {}) {
  const pre = style === 'prefix' ? (BRANCH_PREFIX[type] || type) + '/' : '';
  const idPart = id ? String(id).replace(/[^A-Za-z0-9-]/g, '') : '';
  const rest = slug(title, Math.max(10, max - pre.length - idPart.length - 1));
  return pre + [idPart, rest].filter(Boolean).join('-');
}

/** A Conventional Commit message. */
export function commitMessage({ type = 'feat', scope = '', subject = '', body = '', breaking = '', refs = '' } = {}) {
  const head = `${type}${scope.trim() ? `(${scope.trim()})` : ''}${breaking.trim() ? '!' : ''}: ${subject.trim()}`;
  const parts = [head];
  if (body.trim()) parts.push(wrap(body.trim(), 72));
  const foot = [];
  if (breaking.trim()) foot.push('BREAKING CHANGE: ' + breaking.trim());
  if (refs.trim()) foot.push('Refs: ' + refs.trim());
  if (foot.length) parts.push(foot.join('\n'));
  return parts.join('\n\n');
}

/** Wrap prose at `width`, keeping list items, code blocks and blank lines as they are. */
export function wrap(text, width = 72) {
  let inCode = false;
  return text
    .split('\n')
    .map(line => {
      if (/^\s*```/.test(line)) inCode = !inCode;
      if (inCode || line.length <= width || /^\s{4}|^\s*[-*]\s|^\s*\d+\.\s|https?:\/\//.test(line)) return line;
      const out = [];
      let cur = '';
      for (const w of line.split(/\s+/)) {
        if (cur && (cur + ' ' + w).length > width) {
          out.push(cur);
          cur = w;
        } else cur = cur ? cur + ' ' + w : w;
      }
      if (cur) out.push(cur);
      return out.join('\n');
    })
    .join('\n');
}

/** git commit -m '…' -m '…' for a POSIX shell (each paragraph its own -m, single-quoted). */
export function commitCommand(msg) {
  const q = s => "'" + s.replace(/'/g, `'\\''`) + "'";
  return (
    'git commit ' +
    msg
      .split(/\n{2,}/)
      .map(p => '-m ' + q(p))
      .join(' ')
  );
}

// Past tense, third person and -ing first words, with their imperative form
const IMPERATIVE = {};
'add fix update remove change create implement refactor improve move rename delete bump make merge use handle support allow prevent replace drop clean'
  .split(' ')
  .forEach(w => {
    const e = w.endsWith('e') ? w.slice(0, -1) : w,
      dbl = w === 'drop' ? 'dropp' : w === 'bump' ? 'bump' : e;
    const forms = [w + 's', dbl + 'ing', w === 'make' ? 'made' : w.endsWith('e') ? w + 'd' : dbl + 'ed'];
    if (w === 'fix') forms[0] = 'fixes';
    forms.forEach(f => (IMPERATIVE[f] = w));
  });
const toImperative = w => IMPERATIVE[w.toLowerCase()];

/**
 * Lint a commit message. Returns [{ level: 'error'|'warn'|'ok', text, line? }].
 * opts.conventional: require type(scope): subject.
 */
export function lintCommit(msg, opts = {}) {
  const out = [];
  const add = (level, text, line) => out.push({ level, text, line });
  const lines = String(msg || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter(l => !l.startsWith('#'));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const subject = (lines[0] || '').trimEnd();
  if (!subject.trim()) {
    add('error', 'The subject line is empty.', 1);
    return out;
  }
  if (/^(fixup|squash|amend)! /.test(subject)) add('warn', 'A fixup/squash commit: squash it before merging.', 1);
  if (/^(wip|tmp|temp)\b/i.test(subject) || /\bwip\b/i.test(subject))
    add('warn', 'Looks like a work-in-progress commit.', 1);
  const cc = /^(\w+)(\(([^)]*)\))?(!)?: (.*)$/.exec(subject);
  let text = subject;
  if (cc) {
    text = cc[5];
    if (!TYPES[cc[1]])
      add('warn', `"${cc[1]}" isn't a standard Conventional Commits type (${Object.keys(TYPES).join(', ')}).`, 1);
    if (cc[1] !== cc[1].toLowerCase()) add('warn', 'Commit types are lower case.', 1);
    if (cc[2] && !cc[3].trim()) add('error', 'The scope in parentheses is empty.', 1);
  } else if (opts.conventional)
    add(
      'error',
      'Not a Conventional Commit: start with type(scope): subject, e.g. "fix(auth): handle expired tokens".',
      1,
    );
  else if (/^\w+(\([^)]*\))?!?:\S/.test(subject)) add('error', 'Put a space after the colon.', 1);
  if (subject.length > 72)
    add('error', `The subject is ${subject.length} characters. Keep it under 72 (50 is better).`, 1);
  else if (subject.length > 50)
    add('warn', `The subject is ${subject.length} characters. 50 or fewer reads best in git log.`, 1);
  if (/[.。]$/.test(subject)) add('warn', "Don't end the subject with a period.", 1);
  const first = (text.match(/^[A-Za-z]+/) || [''])[0];
  if (toImperative(first))
    add('warn', `Use the imperative mood: "${cap(toImperative(first), first)} …" rather than "${first} …".`, 1);
  if (!cc && /^[a-z]/.test(text))
    add('warn', 'Start the subject with a capital letter (or use a Conventional Commit type).', 1);
  if (cc && /^[A-Z][a-z]/.test(text) && opts.conventional)
    add('warn', 'Conventional Commits usually start the description in lower case.', 1);
  if (lines.length > 1 && lines[1].trim()) add('error', 'Leave a blank line between the subject and the body.', 2);
  let inCode = false;
  lines.slice(2).forEach((l, i) => {
    if (/^\s*```/.test(l)) inCode = !inCode;
    if (!inCode && l.length > 72 && !/https?:\/\/\S{30,}/.test(l))
      add('warn', `Line ${i + 3} is ${l.length} characters. Wrap the body at 72.`, i + 3);
  });
  const body = lines.slice(2).join('\n');
  if (/BREAKING[ -]CHANGE/.test(body) && !/^BREAKING[ -]CHANGE: /m.test(body))
    add('warn', 'Write the footer as "BREAKING CHANGE: what changed" on its own line.');
  if (!out.some(o => o.level !== 'ok')) add('ok', 'Looks good.');
  return out;
}
const cap = (w, like) => (/^[A-Z]/.test(like) ? w[0].toUpperCase() + w.slice(1) : w);
