#!/usr/bin/env node
/* =============================================================================
   DEVHUB CLI: list presets/kits/tools/themes/adapters, init/validate configs,
   emit catalog JSON, and compose custom single-file HTML builds.
   ============================================================================= */
import { writeFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, validateAndResolveConfig, buildCsp, listPresets, buildCatalogJson } from './config.mjs';
import { KITS, TOOLS, THEMES, ADAPTERS } from '../src/kits/catalog.js';
import { ICONS } from '../src/core/icons.js';

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        flags[a.slice(2)] = argv[++i];
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function printHelp() {
  console.log(`DevHub Modular CLI

Usage:
  npm run devhub -- <command> [options]

Commands:
  list                       List available presets, kits, tools, themes, and adapters
  init [--preset <name>] [--out devhub.config.json]
                             Write a starter devhub.config.json
  validate [path]            Validate a config file and print its resolved build + CSP
  build [options]            Build a single-file HTML bundle
  catalog [--out path]       Emit catalog.json for external / Web Builder tools
  icons                      List built-in icon keys available to tools

Build options:
  --preset <name>            Start from a preset (full, minimal, web, node, connected-gist)
  --config <path>            Load a devhub.config.json file
  --kits <a,b|none>          Comma-separated kit IDs (or "none")
  --tools <a,b|none>         Comma-separated extra tool IDs
  --custom-tools <paths>     Comma-separated relative paths to custom tool .js/.mjs files
  --exclude <a,b>            Comma-separated tool IDs to exclude
  --themes <a,b>             Comma-separated built-in theme IDs
  --default-theme <id>       Default theme ("system" or a built-in theme ID)
  --connection <mode>        offline | allowlist | online
  --adapters <a,b>           file | gist | rest
  --hosts <origins>          Comma-separated allowed origins (for allowlist mode)
  --tool-network <on|off>    Let tools request network access (default on; always off in offline builds)
  --name <title>             App title/brand name
  --out <filename.html>      Output filename inside dist/
  --keep-dist                Keep existing files in dist/ (do not emptyOutDir)`);
}

function cmdList() {
  console.log('Presets:');
  for (const p of listPresets()) {
    console.log(`  ${p.id.padEnd(16)} ${p.description || p.name}`);
  }
  console.log('\nKits:');
  for (const k of Object.values(KITS)) {
    console.log(`  ${k.id.padEnd(12)} (${k.tools.length} tools)  ${k.desc}`);
  }
  console.log('\nTools:');
  for (const t of Object.values(TOOLS)) {
    console.log(`  ${t.id.padEnd(14)} [${t.kit}]  ${t.name}`);
  }
  console.log('\nBuilt-in Themes:');
  for (const th of Object.values(THEMES)) {
    console.log(`  ${th.id.padEnd(18)} (${th.colorScheme})  ${th.name}`);
  }
  console.log('\nSync Adapters:');
  for (const a of Object.values(ADAPTERS)) {
    console.log(`  ${a.id.padEnd(10)} (${a.kind}${a.requiresNetwork ? ', network' : ', offline'})  ${a.name}`);
  }
}

function cmdInit(flags) {
  const preset = flags.preset || 'full';
  const out = resolve(flags.out || 'devhub.config.json');
  const loaded = loadConfig({ preset });
  const cfg = { ...loaded.raw };
  delete cfg.description;
  writeFileSync(out, JSON.stringify(cfg, null, 2) + '\n');
  console.log(`Wrote ${out} from preset "${preset}".`);
}

function cmdValidate(pos, flags) {
  const overrides = { configPath: pos[0] || flags.config, preset: flags.preset };
  const loaded = loadConfig(overrides);
  const resolved = validateAndResolveConfig(loaded.raw, loaded);
  const csp = buildCsp(resolved);
  console.log(`Valid config (${loaded.sourceLabel}):`);
  console.log(`  Name:       ${resolved.name}`);
  console.log(`  Kits:       ${resolved.kits.join(', ') || '(none)'}`);
  console.log(`  Tools (${resolved.tools.length}): ${resolved.tools.join(', ')}`);
  if (resolved.customTools && resolved.customTools.length) {
    console.log(`  Custom (${resolved.customTools.length}): ${resolved.customTools.join(', ')}`);
  }
  console.log(`  Themes:     ${resolved.themes.join(', ')} (default: ${resolved.defaultTheme})`);
  console.log(`  Connection: ${resolved.connection.mode} | adapters: ${resolved.connection.adapters.join(', ')}`);
  console.log(`  Tool network: ${resolved.toolNetwork ? 'on (tools may ask for hosts)' : 'off'}`);
  if (resolved.connection.allowedHosts.length) {
    console.log(`  Hosts:      ${resolved.connection.allowedHosts.join(', ')}`);
  }
  console.log(`  Output:     dist/${resolved.output.filename}`);
  console.log(`  CSP:        ${csp}`);
}

function cmdBuild(flags) {
  const overrides = {
    configPath: flags.config,
    preset: flags.preset,
    kits: flags.kits,
    tools: flags.tools,
    customTools: flags['custom-tools'],
    exclude: flags.exclude,
    themes: flags.themes,
    defaultTheme: flags['default-theme'],
    connectionMode: flags.connection,
    adapters: flags.adapters,
    hosts: flags.hosts,
    name: flags.name,
    out: flags.out,
    toolNetwork: flags['tool-network'],
  };
  const loaded = loadConfig(overrides);
  const resolved = validateAndResolveConfig(loaded.raw, loaded);

  const env = { ...process.env };
  if (flags.config) env.DEVHUB_CONFIG = String(flags.config);
  if (flags.preset) env.DEVHUB_PRESET = String(flags.preset);
  if (flags.kits !== undefined) env.DEVHUB_KITS = flags.kits === true ? '' : String(flags.kits);
  if (flags.tools !== undefined) env.DEVHUB_TOOLS = flags.tools === true ? '' : String(flags.tools);
  if (flags['custom-tools'] !== undefined)
    env.DEVHUB_CUSTOM_TOOLS = flags['custom-tools'] === true ? '' : String(flags['custom-tools']);
  if (flags.exclude !== undefined) env.DEVHUB_EXCLUDE = flags.exclude === true ? '' : String(flags.exclude);
  if (flags.themes !== undefined) env.DEVHUB_THEMES = String(flags.themes);
  if (flags['default-theme'] !== undefined) env.DEVHUB_DEFAULT_THEME = String(flags['default-theme']);
  if (flags.connection !== undefined) env.DEVHUB_CONNECTION = String(flags.connection);
  if (flags.adapters !== undefined) env.DEVHUB_ADAPTERS = String(flags.adapters);
  if (flags.hosts !== undefined) env.DEVHUB_HOSTS = String(flags.hosts);
  if (flags['tool-network'] !== undefined) env.DEVHUB_TOOL_NETWORK = String(flags['tool-network']);
  if (flags.name !== undefined) env.DEVHUB_NAME = String(flags.name);
  if (flags.out !== undefined) env.DEVHUB_OUT = String(flags.out);
  if (flags['keep-dist']) env.DEVHUB_EMPTY_OUT = '0';

  const viteBin = resolve('node_modules/vite/bin/vite.js');
  const res = spawnSync(process.execPath, [viteBin, 'build'], { stdio: 'inherit', env });
  if (res.status !== 0) process.exit(res.status || 1);

  const outFile = resolve('dist', resolved.output.filename);
  if (existsSync(outFile)) {
    const kb = (statSync(outFile).size / 1024).toFixed(1);
    console.log(`[DevHub] Built dist/${resolved.output.filename} (${kb} KB)`);
  }
}

function cmdCatalog(flags) {
  const json = JSON.stringify(buildCatalogJson(), null, 2) + '\n';
  if (flags.out) {
    const p = resolve(String(flags.out));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, json);
    console.log(`Wrote catalog to ${p}`);
  } else {
    process.stdout.write(json);
  }
}

function cmdIcons() {
  const keys = Object.keys(ICONS).sort();
  console.log(`Built-in icon keys (${keys.length}):`);
  console.log(keys.join(', '));
}

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos.shift();

try {
  if (!cmd || cmd === 'help' || flags.help) printHelp();
  else if (cmd === 'list') cmdList();
  else if (cmd === 'icons') cmdIcons();
  else if (cmd === 'init') cmdInit(flags);
  else if (cmd === 'validate') cmdValidate(pos, flags);
  else if (cmd === 'build') cmdBuild(flags);
  else if (cmd === 'catalog') cmdCatalog(flags);
  else {
    console.error(`Unknown command "${cmd}". Run \`npm run devhub -- help\` for usage.`);
    process.exit(1);
  }
} catch (e) {
  console.error('Error:', e.message);
  process.exit(1);
}
