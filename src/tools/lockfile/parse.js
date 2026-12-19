/* Lockfile parsers: package-lock.json (v1, v2, v3), yarn.lock (v1 and Berry), pnpm-lock.yaml (v5 to v9).
   Each returns a graph: { kind, nodes: Map(key → node), roots: [{ name, range, key, dev }], notes: [] }
   node: { key, name, version, deps: [{ name, range, key }], dev, optional, license, script, resolved } */
import { load, CORE_SCHEMA, mergeTag } from 'js-yaml';

const LOCK_SCHEMA = CORE_SCHEMA.withTags(mergeTag);

const nameFromNpmKey = k => {
  const i = k.lastIndexOf('node_modules/');
  return i < 0 ? k : k.slice(i + 13);
};

function npmLock(j) {
  const nodes = new Map(),
    notes = [],
    roots = [];
  let pk = j.packages;
  if (!pk && j.dependencies) {
    // v1: nested "dependencies" objects → flat path keys like v2
    pk = { '': { dependencies: {}, devDependencies: {} } };
    const walk = (deps, prefix) =>
      Object.entries(deps || {}).forEach(([name, d]) => {
        const key = (prefix ? prefix + '/' : '') + 'node_modules/' + name;
        pk[key] = {
          version: d.version,
          resolved: d.resolved,
          dev: d.dev,
          optional: d.optional,
          dependencies: d.requires || {},
        };
        if (!prefix) (d.dev ? pk[''].devDependencies : pk[''].dependencies)[name] = d.version;
        walk(d.dependencies, key);
      });
    walk(j.dependencies, '');
    notes.push('lockfileVersion 1 has no root ranges, so top-level packages are taken from the nested tree.');
  }
  if (!pk) throw new Error('No "packages" or "dependencies" in this package-lock.json');
  const links = {};
  for (const [key, e] of Object.entries(pk)) {
    if (!e || typeof e !== 'object') throw new Error(`"packages" entry "${key}" is not an object.`);
    if (e.link) {
      links[key] = e.resolved;
      continue;
    }
    nodes.set(key, {
      key,
      name: key === '' ? e.name || j.name || '(root)' : e.name || nameFromNpmKey(key),
      version: e.version || '',
      dev: !!(e.dev || e.devOptional),
      optional: !!e.optional,
      license: e.license || '',
      script: !!e.hasInstallScript,
      resolved: e.resolved || '',
      raw: e,
      deps: [],
      workspace: key !== '' && !key.includes('node_modules/'),
    });
  }
  const resolve = (from, name) => {
    let base = from;
    for (;;) {
      const k = (base ? base + '/' : '') + 'node_modules/' + name;
      if (nodes.has(k)) return k;
      if (links[k] != null) return links[k];
      if (!base) return null;
      const i = base.lastIndexOf('/node_modules/');
      base = i < 0 ? '' : base.slice(0, i);
    }
  };
  for (const n of nodes.values()) {
    const e = n.raw,
      all = {
        ...(e.dependencies || {}),
        ...(e.optionalDependencies || {}),
        ...(n.key === '' || n.workspace ? e.devDependencies || {} : {}),
      };
    for (const [name, range] of Object.entries(all)) n.deps.push({ name, range, key: resolve(n.key, name) });
    delete n.raw;
  }
  const root = nodes.get('');
  if (root) {
    const dev = new Set(Object.keys((pk[''] || {}).devDependencies || {}));
    root.deps.forEach(d => roots.push({ ...d, dev: dev.has(d.name) }));
    nodes.delete('');
  }
  for (const n of nodes.values())
    if (n.workspace) roots.push({ name: n.name, range: 'workspace', key: n.key, dev: false });
  return { kind: `package-lock.json v${j.lockfileVersion || 1}`, nodes, roots, notes };
}

// yarn.lock v1: a custom indented format
function yarnV1(text) {
  const nodes = new Map(),
    bySpec = {},
    notes = [
      'yarn.lock does not record which packages are top-level. Packages nothing else depends on are shown as roots; paste package.json into package.json doctor for the full picture.',
    ];
  let cur = null,
    section = null;
  const unq = s => s.trim().replace(/^"(.*)"$/, '$1');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (!/^\s/.test(line)) {
      const specs = line.replace(/:$/, '').split(/,\s*/).map(unq);
      const at = specs[0].indexOf('@', 1),
        name /* first @ after a scope: "x@npm:y@^1" is named x */ = at > 0 ? specs[0].slice(0, at) : specs[0];
      cur = { name, specs, version: '', deps: [], resolved: '', dev: false, optional: false };
      section = null;
      continue;
    }
    if (!cur) continue;
    const ind = line.match(/^\s*/)[0].length,
      body = line.trim();
    if (ind <= 2) {
      section = null;
      const m = /^"?([\w-]+)"?:?\s*(.*)$/.exec(body);
      if (!m) continue;
      if (m[1] === 'version') {
        cur.version = unq(m[2]);
        const key = cur.name + '@' + cur.version;
        if (!nodes.has(key))
          nodes.set(key, {
            key,
            name: cur.name,
            version: cur.version,
            deps: cur.deps,
            resolved: '',
            dev: false,
            optional: false,
            script: false,
            license: '',
          });
        cur.key = key;
        cur.specs.forEach(s => (bySpec[s] = key));
      } else if (m[1] === 'resolved' && cur.key) nodes.get(cur.key).resolved = unq(m[2]);
      else if (/^(dependencies|optionalDependencies)$/.test(m[1])) section = m[1];
    } else if (section) {
      const m = /^("[^"]+"|\S+)\s+(.+)$/.exec(body);
      if (m) cur.deps.push({ name: unq(m[1]), range: unq(m[2]) });
    }
  }
  for (const n of nodes.values())
    n.deps.forEach(d => {
      d.key = bySpec[d.name + '@' + d.range] || null;
    });
  return { kind: 'yarn.lock v1', nodes, roots: rootsByIndegree(nodes), notes };
}

// Yarn Berry (2+): YAML with "name@npm:range" keys
function yarnBerry(doc) {
  const nodes = new Map(),
    bySpec = {},
    roots = [],
    notes = [];
  for (const [k, e] of Object.entries(doc)) {
    if (k === '__metadata' || !e || typeof e !== 'object') continue;
    const res = e.resolution || k.split(/,\s*/)[0];
    const at = res.indexOf('@', 1),
      name = res.slice(0, at);
    const key = res;
    nodes.set(key, {
      key,
      name,
      version: String(e.version || ''),
      deps: Object.entries({ ...(e.dependencies || {}), ...(e.optionalDependencies || {}) }).map(([n, r]) => ({
        name: n,
        range: String(r),
      })),
      resolved: '',
      dev: false,
      optional: false,
      script: false,
      license: '',
      workspace: /@workspace:/.test(res),
    });
    k.split(/,\s*/).forEach(s => (bySpec[s.trim()] = key));
  }
  for (const n of nodes.values())
    n.deps.forEach(d => {
      d.key = bySpec[d.name + '@' + d.range] || bySpec[d.name + '@npm:' + d.range] || null;
    });
  const ws = [...nodes.values()].filter(n => n.workspace);
  ws.forEach(w => {
    roots.push({ name: w.name, range: 'workspace', key: w.key, dev: false });
  });
  if (!ws.length) roots.push(...rootsByIndegree(nodes));
  return { kind: `yarn.lock (Berry, v${(doc.__metadata && doc.__metadata.version) || '?'})`, nodes, roots, notes };
}

// pnpm-lock.yaml v5–v9
function pnpm(doc) {
  const nodes = new Map(),
    notes = [],
    roots = [];
  const v = parseFloat(doc.lockfileVersion) || 0;
  const snaps = doc.snapshots || doc.packages || {};
  const meta = doc.packages || {};
  const parseKey = k => {
    let s = k.replace(/^\//, '');
    // v5: /name/1.0.0, /@scope/name/1.0.0, with an optional peer suffix (_react@17.0.2) that may itself hold "@<digit>"
    const m5 = v < 6 && /^((?:@[^/]+\/)?[^/@]+)\/(\d[^_/]*)(?:_.*)?$/.exec(s);
    if (m5) return { name: m5[1], version: m5[2] };
    if (v < 6 && !/@\d/.test(s.replace(/^@/, ''))) {
      const i = s.lastIndexOf('/');
      return { name: s.slice(0, i), version: s.slice(i + 1).split('_')[0] };
    }
    const base = s.split('(')[0],
      at = base.lastIndexOf('@');
    return { name: base.slice(0, at), version: base.slice(at + 1) };
  };
  const keyFor = (name, ver) => {
    ver = String(ver);
    if (/^link:/.test(ver)) return null;
    if (ver.startsWith('/')) ver = ver.slice(1); // aliases in v6 point at "/real@1.0.0"
    const cands =
      v >= 9
        ? [name + '@' + ver, ver]
        : v >= 6
          ? ['/' + name + '@' + ver, '/' + ver, ver]
          : ['/' + name + '/' + ver, '/' + ver];
    return cands.find(c => snaps[c]) || null;
  };
  for (const [k, e0] of Object.entries(snaps)) {
    const e = e0 || {},
      { name, version } = parseKey(k),
      m = meta[k] || meta[k.split('(')[0]] || {};
    nodes.set(k, {
      key: k,
      name,
      version,
      deps: [],
      dev: !!(e.dev ?? m.dev),
      optional: !!(e.optional || m.optional),
      resolved: (m.resolution && m.resolution.tarball) || '',
      script: !!(m.requiresBuild || e.requiresBuild),
      license: '',
      raw: e,
    });
  }
  for (const n of nodes.values()) {
    const e = n.raw;
    for (const [name, ver] of Object.entries({ ...(e.dependencies || {}), ...(e.optionalDependencies || {}) }))
      n.deps.push({ name, range: String(ver).split(v < 6 ? /[(_]/ : '(')[0], key: keyFor(name, ver) });
    delete n.raw;
  }
  const importers = doc.importers || {
    '.': {
      dependencies: doc.dependencies,
      devDependencies: doc.devDependencies,
      optionalDependencies: doc.optionalDependencies,
      specifiers: doc.specifiers,
    },
  };
  for (const [path, imp] of Object.entries(importers)) {
    for (const field of ['dependencies', 'optionalDependencies', 'devDependencies']) {
      for (const [name, val] of Object.entries(imp[field] || {})) {
        const ver = typeof val === 'object' ? val.version : val,
          spec = typeof val === 'object' ? val.specifier : (imp.specifiers || {})[name];
        roots.push({
          name: Object.keys(importers).length > 1 ? `${name}` : name,
          range: spec || String(ver),
          key: keyFor(name, ver),
          dev: field === 'devDependencies',
          importer: path,
        });
      }
    }
  }
  if (Object.keys(importers).length > 1)
    notes.push(`${Object.keys(importers).length} workspace projects; their dependencies are all shown as top-level.`);
  return { kind: `pnpm-lock.yaml v${doc.lockfileVersion}`, nodes, roots, notes };
}

function rootsByIndegree(nodes) {
  const has = new Set();
  for (const n of nodes.values()) n.deps.forEach(d => d.key && has.add(d.key));
  return [...nodes.values()]
    .filter(n => !has.has(n.key))
    .map(n => ({ name: n.name, range: n.version, key: n.key, dev: false }));
}

export function parseLockfile(text) {
  const t = text.replace(/^﻿/, '').trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    // a package.json also has "dependencies", but its values are range strings, not objects
    if (
      j.lockfileVersion != null ||
      j.packages ||
      (j.dependencies && Object.values(j.dependencies).some(d => d && typeof d === 'object'))
    )
      return npmLock(j);
    throw new Error('This JSON is not a package-lock.json (no lockfileVersion).');
  }
  if (/^# yarn lockfile v1/m.test(t) || (/^"?[@\w][^\n]*@[^\n]*:\s*$/m.test(t) && /^\s{2}version "/m.test(t)))
    return yarnV1(t);
  const doc = load(t, { schema: LOCK_SCHEMA });
  if (doc && doc.__metadata) return yarnBerry(doc);
  if (doc && doc.lockfileVersion != null) return pnpm(doc);
  throw new Error('Not a recognised lockfile. Paste package-lock.json, yarn.lock or pnpm-lock.yaml.');
}

/* ---- analysis ---- */
export function analyse(g) {
  const nodes = g.nodes,
    parents = new Map();
  for (const n of nodes.values())
    for (const d of n.deps)
      if (d.key && nodes.has(d.key)) {
        if (!parents.has(d.key)) parents.set(d.key, []);
        parents.get(d.key).push({ key: n.key, range: d.range });
      }
  const byName = new Map();
  for (const n of nodes.values()) {
    if (!byName.has(n.name)) byName.set(n.name, []);
    byName.get(n.name).push(n);
  }
  const dupes = [...byName.entries()]
    .map(([name, list]) => ({ name, versions: [...new Set(list.map(n => n.version))], count: list.length }))
    .filter(d => d.versions.length > 1)
    .sort((a, b) => b.versions.length - a.versions.length || b.count - a.count || a.name.localeCompare(b.name));
  // BFS from the roots: shortest chain to every node
  const via = new Map(),
    queue = [];
  for (const r of g.roots)
    if (r.key && nodes.has(r.key) && !via.has(r.key)) {
      via.set(r.key, null);
      queue.push(r.key);
    }
  while (queue.length) {
    const k = queue.shift();
    for (const d of nodes.get(k).deps)
      if (d.key && nodes.has(d.key) && !via.has(d.key)) {
        via.set(d.key, k);
        queue.push(d.key);
      }
  }
  const chain = key => {
    const out = [];
    let k = key;
    const seen = new Set();
    while (k != null && !seen.has(k)) {
      seen.add(k);
      out.unshift(k);
      k = via.get(k);
    }
    return via.has(key) ? out : null;
  };
  const unresolved = [...nodes.values()].reduce((a, n) => a + n.deps.filter(d => !d.key).length, 0);
  const hosts = {};
  for (const n of nodes.values())
    if (n.resolved) {
      const h =
        (/^(?:git\+)?(\w+):\/\/(?:[^@/]*@)?([^/]+)/.exec(n.resolved) || [])[2] ||
        (/^\w+:/.test(n.resolved) ? n.resolved.split(':')[0] : 'local');
      hosts[h] = (hosts[h] || 0) + 1;
    }
  return {
    parents,
    byName,
    dupes,
    chain,
    unresolved,
    hosts,
    scripts: [...nodes.values()].filter(n => n.script),
    dev: [...nodes.values()].filter(n => n.dev).length,
  };
}
