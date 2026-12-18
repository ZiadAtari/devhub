// ╔══════════════════════════════════════════════════════════════════════╗
// ║  NPM LATEST: which dependencies in a package.json are behind?        ║
// ║  A DevHub script tool that uses the network through DevHub.          ║
// ║                                                                      ║
// ║  Paste a package.json and press Run. For each dependency the tool    ║
// ║  asks the npm registry for the latest version (helpers.net.get) and  ║
// ║  compares it with the range you have.                                ║
// ╚══════════════════════════════════════════════════════════════════════╝
const REGISTRY = 'https://registry.npmjs.org';
const MAX_PACKAGES = 50; // DevHub allows a tool 60 requests a minute
const PARALLEL = 4; // and 4 at once

const pkg = (() => {
  try {
    return helpers.parseJson(input);
  } catch (e) {
    return null;
  }
})();
if (!pkg || typeof pkg !== 'object') return { error: 'Paste a package.json' };

const groups = [
  ['dependencies', 'dep'],
  ['devDependencies', 'dev'],
  ['peerDependencies', 'peer'],
  ['optionalDependencies', 'optional'],
];
if (params.include !== 'all') groups.splice(2);
const deps = [];
for (const [field, kind] of groups) {
  for (const [name, range] of Object.entries(pkg[field] || {})) deps.push({ name, range: String(range), kind });
}
if (!deps.length) return { error: 'No dependencies found' };

// The lowest version a range allows, as [major, minor, patch] ("^1.2.3" -> [1, 2, 3]). null for tags, URLs, git...
const floor = range => {
  const m = /(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/.exec(range);
  if (!m || /:|\//.test(range)) return null;
  return [m[1], m[2], m[3]].map(v => (v == null || v === 'x' || v === '*' ? 0 : Number(v)));
};
const status = (range, latest) => {
  const have = floor(range);
  const want = floor(latest);
  if (!have || !want) return 'not a version range';
  if (have[0] < want[0]) return `major behind (${want[0] - have[0]})`;
  if (have[0] > want[0]) return 'ahead of latest';
  if (have[1] < want[1]) return 'minor behind';
  if (have[1] === want[1] && have[2] < want[2]) return 'patch behind';
  return 'up to date';
};
const url = name =>
  `${REGISTRY}/${name.startsWith('@') ? '@' + encodeURIComponent(name.slice(1)) : encodeURIComponent(name)}/latest`;

const list = deps.slice(0, MAX_PACKAGES);
const rows = new Array(list.length);
let next = 0;
async function worker() {
  while (next < list.length) {
    const i = next++;
    const d = list[i];
    try {
      const r = await helpers.net.get(url(d.name), { responseType: 'json' });
      const latest = r.ok && r.body && r.body.version ? r.body.version : '';
      rows[i] = [d.name, d.kind, d.range, latest || `HTTP ${r.status}`, latest ? status(d.range, latest) : 'not found'];
    } catch (e) {
      rows[i] = [d.name, d.kind, d.range, '', e.message];
      if (/Offline|not allowed|didn't allow/.test(e.message)) throw e;
    }
  }
}
// The script body isn't async, so the awaiting part lives in a function whose Promise is the result.
async function run() {
  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL, list.length) }, worker));
  } catch (e) {
    return { error: e.message };
  }

  const order = s => (s.startsWith('major') ? 0 : s.startsWith('minor') ? 1 : s.startsWith('patch') ? 2 : 3);
  if (params.sort === 'status') rows.sort((a, b) => order(a[4]) - order(b[4]) || a[0].localeCompare(b[0]));
  const behind = rows.filter(r => / behind/.test(r[4])).length;
  const note =
    deps.length > MAX_PACKAGES
      ? ` Checked the first ${MAX_PACKAGES} of ${deps.length} (DevHub's per-minute limit).`
      : '';
  return {
    table: { cols: ['Package', 'Type', 'Range', 'Latest', 'Status'], rows },
    caption: `${behind} of ${rows.length} behind the latest release.${note}`,
  };
}
return run();
