/* =============================================================================
   DETECT: look at a piece of text and guess what it is, so DevHub can offer
   the right tool. Used by the Ctrl+K palette, "paste anywhere" and Home.
   Returns [{ tool, what, label }] best match first. Pure: no DOM.
   ============================================================================= */

const lines = s => s.split(/\r?\n/);
const CRON_FIELD = /^(\*|\?|[0-9A-Za-z]+(?:[-\/,#LW][0-9A-Za-z]*)*|\*\/\d+)$/;

function looksLikeStack(s) {
  return (
    /^\s+at .+(\(.+:\d+(:\d+)?\)|:\d+:\d+)\s*$/m.test(s) || // JS / Java / C#
    /Traceback \(most recent call last\)/.test(s) || // Python
    /^\s*File ".+", line \d+/m.test(s) ||
    /^\s+at [\w$.<>]+\(([\w$]+\.(java|kt|scala)|Native Method|Unknown Source)/m.test(s) ||
    /Exception in thread "/.test(s) ||
    /^Caused by: /m.test(s) ||
    /^goroutine \d+ \[/m.test(s) ||
    /^panic: /m.test(s) ||
    /^\s+at .+ in .+:line \d+/m.test(s) || // .NET
    /^\s*\d+: .+\n\s+at .+\.rs:\d+/m.test(s) ||
    /thread '.+' panicked at/.test(s) || // Rust
    /^\s*from .+\.rb:\d+:in /m.test(s) ||
    /\.rb:\d+:in `/.test(s) || // Ruby
    /PHP (Fatal|Warning|Notice|Parse) error/.test(s) ||
    /^#\d+ .+\.php\(\d+\)/m.test(s) ||
    (/^(Uncaught )?(\w+Error|\w+Exception)(: | \[)/m.test(s) && lines(s).length > 1)
  );
}
function looksLikeLog(s) {
  const L = lines(s).filter(l => l.trim());
  if (L.length < 3) return false;
  const hits = L.filter(
    l =>
      /\b(TRACE|DEBUG|INFO|WARN(ING)?|ERROR|ERR|FATAL|CRITICAL|SEVERE|NOTICE)\b/i.test(l) ||
      /^\s*\{.*"(level|severity|msg|message)"/.test(l) ||
      /^\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(l) ||
      /^\w{3} [ \d]\d \d\d:\d\d:\d\d/.test(l),
  ).length;
  return hits / L.length > 0.5;
}

export function detect(input) {
  const s = String(input || '').trim(),
    out = [];
  if (!s) return out;
  const add = (tool, what, label) => {
    if (!out.some(o => o.tool === tool)) out.push({ tool, what, label });
  };
  const one = !/\n/.test(s);

  if (/^(Bearer\s+)?eyJ[\w-]*\.eyJ[\w-]*\.[\w-]*$/.test(s)) add('jwt', 'a JWT', 'Decode this token');
  if (
    /-----BEGIN (CERTIFICATE|X509 CRL|CERTIFICATE REQUEST|NEW CERTIFICATE REQUEST|PUBLIC KEY|RSA PUBLIC KEY)-----/.test(
      s,
    )
  )
    add('cert', 'a PEM certificate', 'Decode this certificate');
  if (/^curl\s/i.test(s)) add('curl', 'a curl command', 'Turn this curl into code');
  if (looksLikeStack(s)) add('errors', 'a stack trace', 'Analyze this error');
  if (looksLikeLog(s)) add('logs', 'a log', 'Analyze this log');
  if (/^(<<<<<<<|=======|>>>>>>>) /m.test(s) && /^>>>>>>> /m.test(s))
    add('cheats', 'a merge conflict', 'Git conflict help');
  if (/^(diff --git|--- a\/|\+\+\+ b\/|@@ -\d)/m.test(s)) add('diff', 'a patch', 'Open in Diff');

  // Node.js files (before the generic JSON / YAML checks, so the specific tool comes first)
  let obj = null;
  if (/^[\[{]/.test(s)) {
    try {
      obj = JSON.parse(s);
    } catch (e) {}
  }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    if (obj.lockfileVersion != null && (obj.packages || obj.dependencies))
      add('lockfile', 'a package-lock.json', 'Inspect this lockfile');
    else if (Array.isArray(obj.nodes) && obj.nodes[0] && obj.nodes[0].callFrame)
      add('profile', 'a CPU profile', 'Show the flame graph');
    else if (obj.head && obj.head.callFrame) add('profile', 'a heap profile', 'Show the flame graph');
    else if (obj.snapshot && obj.snapshot.meta) add('profile', 'a heap snapshot', 'Summarise this heap snapshot');
    else if (obj.compilerOptions && typeof obj.compilerOptions === 'object')
      add('tsconfig', 'a tsconfig.json', 'Explain this tsconfig');
    else if (
      (obj.name || obj.version) &&
      (obj.dependencies || obj.devDependencies || obj.scripts || obj.main || obj.exports || obj.engines || obj.type)
    ) {
      add('pkg', 'a package.json', 'Check this package.json');
      if (obj.scripts) add('npm-scripts', 'a package.json', 'Explain its npm scripts');
    } else if (obj.scripts && typeof obj.scripts === 'object' && Object.keys(obj).length <= 2)
      add('npm-scripts', 'npm scripts', 'Explain these npm scripts');
  }
  if (!obj && /^\s*\{/.test(s) && /"compilerOptions"\s*:/.test(s))
    add('tsconfig', 'a tsconfig.json', 'Explain this tsconfig');
  if (!obj && /^\s*"scripts"\s*:\s*\{/.test(s)) add('npm-scripts', 'npm scripts', 'Explain these npm scripts');
  if (
    /^# yarn lockfile v1/m.test(s) ||
    (/^__metadata:\s*$/m.test(s) && /^\s+resolution: "/m.test(s)) ||
    (/^lockfileVersion: ['"]?\d/m.test(s) && /^(importers|packages|dependencies):/m.test(s))
  )
    add('lockfile', /^lockfileVersion/m.test(s) ? 'a pnpm-lock.yaml' : 'a yarn.lock', 'Inspect this lockfile');
  if (
    (!one &&
      /\b[\w$]+\s*\.\s*(get|post|put|patch|delete|all|route)\s*\(\s*(['"`])[/*][^'"`\n]*\2\s*[,)]/.test(s) &&
      /\b(express|Router|fastify|koa|hono|app|router|server)\b/i.test(s)) ||
    (/@(Get|Post|Put|Patch|Delete)\s*\(/.test(s) && /@Controller\s*\(/.test(s))
  )
    add('routes', 'router code', 'Map these routes');
  if (
    !/^(UND_)?ERR_[A-Z_]+$/.test(s) &&
    /\bERR_[A-Z][A-Z_]{3,}\b|\bnpm (ERR!|error) |FATAL ERROR: (Reached heap limit|Ineffective mark-compacts)|MaxListenersExceededWarning|\[DEP0\d{3}\]|\bUND_ERR_[A-Z_]+/.test(
      s,
    )
  )
    add('errors', 'a Node.js error', 'Explain this error');

  // structured data
  if (/^[\[{]/.test(s)) {
    try {
      JSON.parse(s);
      add('json', 'JSON', 'Format this JSON');
      add('types', 'JSON', 'Generate types from this JSON');
      add('convert', 'JSON', 'Convert to YAML / CSV / …');
    } catch (e) {
      if (/[\]}]\s*$/.test(s) && !/^\{[0-9a-f-]{32,36}\}$/i.test(s)) add('json', 'broken JSON', 'Find the JSON error');
    }
  }
  if (/^\s*</.test(s) && /<\/?[A-Za-z][\w:.-]*[\s>/]/.test(s) && />\s*$/.test(s))
    add('convert', 'XML / HTML', 'Format or convert this XML');
  if (
    !one &&
    !/^[\[{<]/.test(s) &&
    /^[\w"'.-]+:\s/m.test(s) &&
    lines(s).filter(l => /^\s*(- |[\w"'.-]+:(\s|$)|#)/.test(l) || !l.trim()).length / lines(s).length > 0.8 &&
    (/^(\s+\S|- |---)/m.test(s) ||
      lines(s)
        .filter(l => /^[\w"'.-]+:/.test(l))
        .every(l => !/^[A-Z][a-z]+:\s+\S+\s+\S/.test(l)))
  )
    add('convert', 'YAML', 'Convert or validate this YAML');
  if (
    !one &&
    lines(s).filter(l => /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.test(l) || /^\s*(#|$)/.test(l)).length ===
      lines(s).length
  ) {
    add('dotenv', 'a .env file', 'Check this .env file');
    add('convert', 'a .env file', 'Convert this .env');
  }
  if (
    !one &&
    /,/.test(lines(s)[0]) &&
    lines(s).length > 1 &&
    lines(s)
      .slice(0, 5)
      .every(l => (l.match(/,/g) || []).length === (lines(s)[0].match(/,/g) || []).length) &&
    ((lines(s)[0].match(/,/g) || []).length > 1 ||
      !/, [a-z]/.test(s) ||
      lines(s).some(l => l.split(',').some(c => /^\s*-?\d+(\.\d+)?\s*$/.test(c))))
  )
    add('convert', 'CSV', 'Convert this CSV to JSON');
  // The first word alone is not enough ("update the docs", "Select the best option"): look for the rest of the statement too.
  if (
    /^\s*(SELECT\b[\s\S]*\bFROM\b|SELECT\s+([\d'*@(]|\w+\s*\()|INSERT\s+INTO\b|UPDATE\s+[\w."`\[\]]+\s+SET\b|DELETE\s+FROM\b|WITH\s+(RECURSIVE\s+)?\w+(\s*\([^)]*\))?\s+AS\s*\(|CREATE\s+(TABLE|INDEX|VIEW|OR\s+REPLACE|UNIQUE\s+INDEX)\b|ALTER\s+TABLE\b|MERGE\s+INTO\b)/i.test(
      s,
    )
  )
    add('sql', 'SQL', 'Format this SQL');

  if (one) {
    const parts = s.split(/\s+/);
    if (
      (parts.length === 5 || parts.length === 6 || parts.length === 7) &&
      parts.every(p => CRON_FIELD.test(p)) &&
      parts.some(p => /[*\/]/.test(p))
    )
      add('cron', 'a cron expression', 'Explain this schedule');
    if (/^@(yearly|annually|monthly|weekly|daily|midnight|hourly|reboot)$/.test(s))
      add('cron', 'a cron macro', 'Explain this schedule');
    if (/^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(s))
      add('ids', 'a UUID', 'Inspect this UUID');
    if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(s) && /[A-Z]/i.test(s)) add('ids', 'a ULID', 'Inspect this ULID');
    if (/^[0-9a-f]{24}$/i.test(s)) add('ids', 'a MongoDB ObjectId', 'Inspect this ObjectId');
    if (/^[0-9A-Za-z]{27}$/.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s)) add('ids', 'a KSUID', 'Inspect this KSUID');
    // seconds or ms up to the year 2100: a 10-digit phone number such as 5551234567 is not a timestamp
    if (
      (/^-?\d{9,11}(\.\d+)?$/.test(s) && Math.abs(+s) <= 4102444800) ||
      (/^\d{12,13}$/.test(s) && +s <= 4102444800000) ||
      (/^\d{16}$|^\d{19}$/.test(s) && +s.slice(0, 10) > 9e8 && +s.slice(0, 10) < 3e9)
    )
      add('time', 'a Unix timestamp', 'Convert this timestamp');
    if (/^\d{15,20}$/.test(s)) add('ids', 'a Snowflake ID', 'Decode this Snowflake ID');
    if (/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.test(s))
      add('time', 'a date', 'Convert this date');
    if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(s)) add('url', 'a URL', 'Break down this URL');
    if (
      /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(s) &&
      s
        .split('/')[0]
        .split('.')
        .every(o => +o <= 255) &&
      !(+s.split('/')[1] > 32)
    )
      add('cidr', 'an IPv4 address', 'Calculate this subnet');
    if (
      (/^(#?[0-9a-f]{3,4}|#?[0-9a-f]{6}|#?[0-9a-f]{8})$/i.test(s) &&
        (s[0] === '#' || (/[a-f]/i.test(s) && !/^0[bx]/i.test(s)))) ||
      /^(rgba?|hsla?|oklch)\(/i.test(s)
    )
      add('color', 'a colour', 'Convert this colour');
    if (/^[1-5]\d\d$/.test(s)) add('codes', 'an HTTP status', 'Look up this status code');
    if ((/^[0-7]{3,4}$/.test(s) && !/^(19|20)\d\d$/.test(s)) || /^[-dlbcps]?([r-][w-][xsS-]){2}[r-][w-][xtT-]$/.test(s))
      add('chmod', 'file permissions', 'Explain these permissions');
    if (
      (/^(E[A-Z0-9]{3,}|SIG[A-Z]+|(?=[A-Z]*\d)[0-9A-Z]{5}|ORA-\d{5})$/.test(s) ||
        /^(exit (code )?\d+|0x[0-9a-f]{8})$/i.test(s)) &&
      !/^\d+$/.test(s)
    )
      add('codes', 'an error code', 'Look up this code');
    if (/^(0x[0-9a-f]+|0b[01]+|0o[0-7]+)$/i.test(s) || (/^\d+$/.test(s) && !out.length))
      add('numbers', 'a number', 'Convert between bases');
    if (
      /^(\^|~|[<>]=?|=)?\s*v?\d+(\.(\d+|[xX*]))?(\.(\d+|[xX*]))?(-[\w.]+)?(\s*(\|\||-|\s)\s*(\^|~|[<>]=?|=)?\s*v?\d+(\.(\d+|[xX*])){0,2}(-[\w.]+)?)*$/.test(
        s,
      ) &&
      /\d\.(\d|[xX*])|[\^~]\s*v?\d|[<>]=?\s*v?\d+\.\d/.test(s) &&
      !/^\d+\.\d+$/.test(s) &&
      !/^(\d{1,3}\.){3}\d{1,3}/.test(s)
    )
      add('semver', /^[\^~<>=]|\s/.test(s) ? 'a version range' : 'a version', 'Test this version range');
    if (/^ERR_[A-Z][A-Z_]{3,}$|^UND_ERR_[A-Z_]+$/.test(s)) add('codes', 'a Node.js error code', 'Look up this code');
    if (/%[0-9a-f]{2}/i.test(s)) add('encode', 'URL-encoded text', 'Decode this text');
    if (
      s.length >= 12 &&
      s.length % 4 !== 1 &&
      /^[A-Za-z0-9+/_-]+={0,2}$/.test(s) &&
      /[A-Z]/.test(s) &&
      /[a-z0-9]/.test(s) &&
      (/[0-9+/=_-]/.test(s) || s.length >= 24) &&
      !out.length
    )
      add('encode', 'Base64', 'Decode this Base64');
    if (/^(0x)?([0-9a-f]{2}[\s:]?){8,}$/i.test(s) && !out.length) add('encode', 'hex bytes', 'Decode this hex');
  }
  if (/[\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\uFEFF\u00A0\u00AD]|[\u2018\u2019\u201C\u201D]/.test(s))
    add('chars', 'text with hidden characters', 'Reveal hidden characters');
  if (!one && !out.length) {
    add('diff', 'some text', 'Compare it with something');
    add('text', 'some text', 'Sort, dedupe, change case…');
  }
  add('chars', 'text', 'Inspect characters and encoding');
  return out;
}
