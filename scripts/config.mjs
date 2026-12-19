/* =============================================================================
   BUILD CONFIG RESOLVER, VALIDATOR, CSP GENERATOR & VIRTUAL ENTRY COMPOSER
   ============================================================================= */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_VERSION, KITS, TOOLS, THEMES, ADAPTERS } from '../src/kits/catalog.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST_RE = /^https?:\/\/(\*\.)?[a-zA-Z0-9.-]+(:\d+)?$/;
const FILENAME_RE = /^[a-zA-Z0-9._-]+\.html$/;
const CONNECTION_MODES = new Set(['offline', 'allowlist', 'online']);

export function listPresets(rootDir = ROOT) {
  const dir = resolve(rootDir, 'presets');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .sort()
    .map(f => {
      const id = f.slice(0, -5);
      const data = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
      return { id, path: resolve(dir, f), ...data };
    });
}

function splitCsv(v) {
  if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean);
  if (typeof v !== 'string') return [];
  if (v.trim().toLowerCase() === 'none') return [];
  return v
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

export function loadConfig(overrides = {}, env = process.env, rootDir = ROOT) {
  let raw;
  let sourceLabel = 'presets/full.json';
  let presetName = 'full';

  const cfgPath = overrides.configPath || env.DEVHUB_CONFIG;
  const presetArg = overrides.preset || env.DEVHUB_PRESET;

  if (cfgPath) {
    const abs = resolve(rootDir, cfgPath);
    if (!existsSync(abs)) throw new Error(`Config file not found: ${cfgPath}`);
    raw = JSON.parse(readFileSync(abs, 'utf8'));
    sourceLabel = cfgPath;
    presetName = raw.preset || 'custom';
  } else if (presetArg) {
    const abs = resolve(rootDir, 'presets', `${presetArg}.json`);
    if (!existsSync(abs))
      throw new Error(
        `Unknown preset "${presetArg}". Available: ${listPresets(rootDir)
          .map(p => p.id)
          .join(', ')}`,
      );
    raw = JSON.parse(readFileSync(abs, 'utf8'));
    sourceLabel = `presets/${presetArg}.json`;
    presetName = presetArg;
  } else if (existsSync(resolve(rootDir, 'devhub.config.json'))) {
    raw = JSON.parse(readFileSync(resolve(rootDir, 'devhub.config.json'), 'utf8'));
    sourceLabel = 'devhub.config.json';
    presetName = raw.preset || 'custom';
  } else {
    raw = JSON.parse(readFileSync(resolve(rootDir, 'presets/full.json'), 'utf8'));
  }

  const next = {
    schemaVersion: 1,
    name: raw.name || 'DevHub',
    description: raw.description || '',
    kits: Array.isArray(raw.kits) ? raw.kits.slice() : [],
    tools: Array.isArray(raw.tools) ? raw.tools.slice() : [],
    customTools: Array.isArray(raw.customTools) ? raw.customTools.slice() : [],
    exclude: Array.isArray(raw.exclude) ? raw.exclude.slice() : [],
    themes: Array.isArray(raw.themes) ? raw.themes.slice() : ['dark', 'light'],
    defaultTheme: raw.defaultTheme || 'system',
    runtimeCustomTools: raw.runtimeCustomTools !== false,
    styleStudio: raw.styleStudio !== false,
    liquidGlass: raw.liquidGlass !== false,
    toolNetwork: raw.toolNetwork !== false,
    connection: {
      mode: raw.connection?.mode || 'offline',
      adapters: Array.isArray(raw.connection?.adapters) ? raw.connection.adapters.slice() : ['file'],
      allowedHosts: Array.isArray(raw.connection?.allowedHosts) ? raw.connection.allowedHosts.slice() : [],
    },
    output: {
      filename: raw.output?.filename || 'DevHub.html',
    },
  };

  if (overrides.name ?? env.DEVHUB_NAME) next.name = String(overrides.name ?? env.DEVHUB_NAME);
  if (overrides.kits !== undefined || env.DEVHUB_KITS !== undefined)
    next.kits = splitCsv(overrides.kits ?? env.DEVHUB_KITS);
  if (overrides.tools !== undefined || env.DEVHUB_TOOLS !== undefined)
    next.tools = splitCsv(overrides.tools ?? env.DEVHUB_TOOLS);
  if (overrides.customTools !== undefined || env.DEVHUB_CUSTOM_TOOLS !== undefined)
    next.customTools = splitCsv(overrides.customTools ?? env.DEVHUB_CUSTOM_TOOLS);
  if (overrides.exclude !== undefined || env.DEVHUB_EXCLUDE !== undefined)
    next.exclude = splitCsv(overrides.exclude ?? env.DEVHUB_EXCLUDE);
  if (overrides.themes !== undefined || env.DEVHUB_THEMES !== undefined)
    next.themes = splitCsv(overrides.themes ?? env.DEVHUB_THEMES);
  if (overrides.defaultTheme ?? env.DEVHUB_DEFAULT_THEME)
    next.defaultTheme = String(overrides.defaultTheme ?? env.DEVHUB_DEFAULT_THEME);
  if (overrides.connectionMode ?? env.DEVHUB_CONNECTION)
    next.connection.mode = String(overrides.connectionMode ?? env.DEVHUB_CONNECTION);
  if (overrides.adapters !== undefined || env.DEVHUB_ADAPTERS !== undefined)
    next.connection.adapters = splitCsv(overrides.adapters ?? env.DEVHUB_ADAPTERS);
  if (overrides.hosts !== undefined || env.DEVHUB_HOSTS !== undefined)
    next.connection.allowedHosts = splitCsv(overrides.hosts ?? env.DEVHUB_HOSTS);
  const toolNet = overrides.toolNetwork ?? env.DEVHUB_TOOL_NETWORK;
  if (toolNet !== undefined && toolNet !== '') next.toolNetwork = parseOnOff(toolNet, 'tool-network');
  if (overrides.out ?? env.DEVHUB_OUT) next.output.filename = String(overrides.out ?? env.DEVHUB_OUT);

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    next.schemaVersion = raw.schemaVersion;
  }

  return { raw: next, sourceLabel, presetName };
}

function parseOnOff(v, label) {
  if (v === true || v === false) return v;
  const s = String(v).trim().toLowerCase();
  if (['on', 'true', '1', 'yes'].includes(s)) return true;
  if (['off', 'false', '0', 'no'].includes(s)) return false;
  throw new Error(`--${label} must be on or off`);
}

export function validateAndResolveConfig(rawConfig, meta = {}) {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    throw new Error('Config must be a JSON object');
  }
  if (rawConfig.schemaVersion !== 1) {
    throw new Error(`Unsupported config schemaVersion "${rawConfig.schemaVersion}" (expected 1)`);
  }

  const rootDir = meta.rootDir || ROOT;
  const kits = rawConfig.kits || [];
  const explicitTools = rawConfig.tools || [];
  const rawCustomTools = rawConfig.customTools || [];
  const exclude = rawConfig.exclude || [];
  const themes = rawConfig.themes || ['dark', 'light'];
  const defaultTheme = rawConfig.defaultTheme || 'system';
  const conn = rawConfig.connection || {};
  const mode = conn.mode || 'offline';
  const adapters = conn.adapters || ['file'];
  const rawHosts = conn.allowedHosts || [];
  const filename = rawConfig.output?.filename || 'DevHub.html';

  for (const k of kits) {
    if (!KITS[k]) throw new Error(`Unknown kit "${k}". Available: ${Object.keys(KITS).join(', ')}`);
  }
  for (const t of explicitTools) {
    if (!TOOLS[t]) throw new Error(`Unknown tool "${t}" in tools[]`);
  }
  for (const t of exclude) {
    if (!TOOLS[t]) throw new Error(`Unknown tool "${t}" in exclude[]`);
  }

  if (!Array.isArray(rawCustomTools)) {
    throw new Error('customTools must be an array of relative .js or .mjs file paths');
  }
  const customToolSet = new Set();
  for (const rawPath of rawCustomTools) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new Error('Each customTools entry must be a non-empty file path string');
    }
    const trimmed = rawPath.trim();
    if (/[;"'\r\n]/.test(trimmed) || !/\.(mjs|js)$/.test(trimmed)) {
      throw new Error(`Invalid customTools entry "${trimmed}": must be a .js or .mjs file path`);
    }
    const abs = resolve(rootDir, trimmed);
    const rel = relative(rootDir, abs);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error(`Invalid customTools entry "${trimmed}": path must stay inside the workspace root`);
    }
    if (!existsSync(abs)) {
      throw new Error(`Custom tool entry not found: "${trimmed}"`);
    }
    customToolSet.add('/' + rel.replace(/\\/g, '/'));
  }
  const excludeSet = new Set(exclude);
  const toolSet = new Set();
  for (const k of kits) {
    for (const t of KITS[k].tools) {
      if (!excludeSet.has(t)) toolSet.add(t);
    }
  }
  for (const t of explicitTools) {
    if (!excludeSet.has(t)) toolSet.add(t);
  }

  if (!Array.isArray(themes) || !themes.length) {
    throw new Error('Config must include at least one theme in themes[]');
  }
  const themeSet = new Set();
  for (const th of themes) {
    if (!THEMES[th]) throw new Error(`Unknown theme "${th}". Available: ${Object.keys(THEMES).join(', ')}`);
    themeSet.add(th);
  }
  if (defaultTheme !== 'system' && !themeSet.has(defaultTheme)) {
    throw new Error(
      `defaultTheme "${defaultTheme}" must be "system" or one of the selected themes (${[...themeSet].join(', ')})`,
    );
  }

  if (!CONNECTION_MODES.has(mode)) {
    throw new Error(`Invalid connection.mode "${mode}" (expected offline, allowlist, or online)`);
  }

  const adapterSet = new Set();
  for (const a of adapters) {
    if (!ADAPTERS[a]) throw new Error(`Unknown sync adapter "${a}". Available: ${Object.keys(ADAPTERS).join(', ')}`);
    if (ADAPTERS[a].requiresNetwork && mode === 'offline') {
      throw new Error(
        `Sync adapter "${a}" requires network access, which is forbidden when connection.mode is "offline"`,
      );
    }
    adapterSet.add(a);
  }

  for (const h of rawHosts) {
    if (typeof h !== 'string' || !HOST_RE.test(h)) {
      throw new Error(
        `Invalid allowedHosts entry "${h}". Must be an origin like "https://api.github.com" or "https://*.example.com" with no path, whitespace, or semicolons.`,
      );
    }
  }
  if (mode === 'offline' && rawHosts.length > 0) {
    throw new Error('connection.allowedHosts must be empty when connection.mode is "offline"');
  }

  const hostSet = new Set(mode === 'allowlist' ? rawHosts : []);
  if (mode === 'allowlist') {
    for (const a of adapterSet) {
      for (const h of ADAPTERS[a].defaultHosts || []) hostSet.add(h);
    }
  }

  if (rawConfig.runtimeCustomTools !== undefined && typeof rawConfig.runtimeCustomTools !== 'boolean') {
    throw new Error('runtimeCustomTools must be a boolean');
  }
  const runtimeCustomTools = rawConfig.runtimeCustomTools !== false;
  if (rawConfig.styleStudio !== undefined && typeof rawConfig.styleStudio !== 'boolean') {
    throw new Error('styleStudio must be a boolean');
  }
  const styleStudio = rawConfig.styleStudio !== false;
  if (rawConfig.liquidGlass !== undefined && typeof rawConfig.liquidGlass !== 'boolean') {
    throw new Error('liquidGlass must be a boolean');
  }
  const liquidGlass = rawConfig.liquidGlass !== false;
  if (rawConfig.toolNetwork !== undefined && typeof rawConfig.toolNetwork !== 'boolean') {
    throw new Error('toolNetwork must be a boolean');
  }
  // Tools can only use the network in builds whose CSP lets anything out at all.
  const toolNetwork = rawConfig.toolNetwork !== false && mode !== 'offline';

  if (!FILENAME_RE.test(filename)) {
    throw new Error(`Invalid output.filename "${filename}". Must be a safe .html filename without directories.`);
  }

  return {
    schemaVersion: 1,
    preset: meta.presetName || 'custom',
    sourceLabel: meta.sourceLabel || 'config',
    name: String(rawConfig.name || 'DevHub').trim() || 'DevHub',
    kits: [...new Set(kits)],
    tools: [...toolSet],
    customTools: [...customToolSet],
    themes: [...themeSet],
    defaultTheme,
    runtimeCustomTools,
    styleStudio,
    liquidGlass,
    toolNetwork,
    connection: {
      mode,
      adapters: [...adapterSet],
      allowedHosts: [...hostSet],
    },
    output: { filename },
  };
}

export function buildCsp(resolved) {
  const mode = resolved.connection.mode;
  let connectSrc = "'none'";
  if (mode === 'allowlist') {
    connectSrc = resolved.connection.allowedHosts.length ? resolved.connection.allowedHosts.join(' ') : "'none'";
  } else if (mode === 'online') {
    connectSrc = 'https: http://localhost:* http://127.0.0.1:*';
  }
  return `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src ${connectSrc}; form-action 'none'; base-uri 'none'`;
}

export function generateVirtualEntry(resolved) {
  const lines = [
    "import { themes } from '/src/core/themes.js';",
    "import { connection } from '/src/core/connection.js';",
  ];

  resolved.themes.forEach((id, i) => {
    lines.push(`import theme_${i} from '${THEMES[id].entry}';`);
    lines.push(`themes.register(theme_${i});`);
  });

  resolved.connection.adapters.forEach(id => {
    const a = ADAPTERS[id];
    lines.push(`import { ${a.exportName} } from '${a.entry}';`);
    lines.push(`connection.registerAdapter(${a.exportName});`);
  });

  resolved.tools.forEach(id => {
    lines.push(`import '${TOOLS[id].entry}';`);
  });

  (resolved.customTools || []).forEach(entryPath => {
    lines.push(`import '${entryPath}';`);
  });

  if (resolved.runtimeCustomTools !== false) {
    lines.push("import { initCustomToolsFeature } from '/src/core/tool-builder-ui.js';");
    lines.push('initCustomToolsFeature();');
  }

  if (resolved.styleStudio !== false) {
    lines.push("import { initSelects } from '/src/core/select.js';");
    lines.push('initSelects();');
    lines.push("import { initStyleStudioFeature } from '/src/core/style-studio.js';");
    lines.push('initStyleStudioFeature();');
  }

  if (resolved.liquidGlass !== false) {
    lines.push("import { initLiquidGlassFeature } from '/src/core/liquid-glass.js';");
    lines.push('initLiquidGlassFeature();');
  }

  if (resolved.toolNetwork) {
    lines.push("import { initToolNetwork } from '/src/core/net-ui.js';");
    lines.push('initToolNetwork();');
  }

  lines.push("import { initPointerLightFeature } from '/src/core/pointer-light.js';");
  lines.push('initPointerLightFeature();');

  return lines.join('\n') + '\n';
}

export function buildCatalogJson(rootDir = ROOT) {
  return {
    catalogVersion: CATALOG_VERSION,
    presets: listPresets(rootDir).map(({ path, ...rest }) => rest),
    kits: KITS,
    tools: TOOLS,
    themes: THEMES,
    adapters: ADAPTERS,
  };
}
