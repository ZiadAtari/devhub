/* =============================================================================
   TOOL BUILDER STARTERS: mode picker definitions and default tool specs.
   ============================================================================= */
import { TOOL_SCHEMA_VERSION } from './tool-schema.js';

export const MODE_CARDS = [
  {
    mode: 'template',
    title: 'Template Form',
    icon: 'snippet',
    badge: 'Zero JS',
    desc: 'Build a structured form with {{field}} placeholders and filters to generate CLI commands, configs, or URLs.',
  },
  {
    mode: 'reference',
    title: 'Cheat Sheet / Lookup',
    icon: 'book',
    badge: 'Ctrl+K indexed',
    desc: 'Create searchable tables of internal commands, error codes, or runbooks with fillable <placeholders>.',
  },
  {
    mode: 'pipeline',
    title: 'Text Pipeline',
    icon: 'repeat',
    badge: 'Zero JS',
    desc: 'Chain trim, regex replace, line filtering, sort, dedupe, Base64/URL encoding, and JSON transforms.',
  },
  {
    mode: 'script',
    title: 'Sandboxed JS Script',
    icon: 'code',
    badge: 'Advanced · Worker',
    desc: 'Isolated Web Worker with optional brokered network, saved secrets, schedule, and Home slot.',
  },
];

export function makeStarter(mode) {
  const base = {
    schemaVersion: TOOL_SCHEMA_VERSION,
    id: '',
    name: '',
    group: 'Custom',
    icon: mode === 'reference' ? 'book' : mode === 'pipeline' ? 'repeat' : mode === 'script' ? 'code' : 'snippet',
    desc: '',
    keywords: '',
    mode,
    detect: null,
  };
  if (mode === 'template') {
    return {
      ...base,
      name: 'Command Builder',
      id: 'command-builder',
      desc: 'Generate a formatted command from inputs',
      fields: [
        { key: 'target', label: 'Target', type: 'text', default: 'app', placeholder: 'Service or file' },
        { key: 'env', label: 'Environment', type: 'select', default: 'staging', options: ['dev', 'staging', 'prod'] },
        { key: 'dry', label: 'Dry run flag', type: 'text', default: '--dry-run', placeholder: 'Optional flag' },
      ],
      outputs: [{ label: 'Command', template: 'deploy {{target | kebab}} --env {{env}} {{dry}}' }],
    };
  }
  if (mode === 'reference') {
    return {
      ...base,
      name: 'Team Runbook',
      id: 'team-runbook',
      desc: 'Searchable team commands and checks',
      sections: [
        {
          id: 'common',
          name: 'Common',
          rows: [
            {
              title: 'Check service logs',
              command: 'kubectl logs -f deploy/<service> -n <namespace>',
              note: 'Replace placeholders above',
            },
            { title: 'Test local port', command: 'curl -i http://localhost:<port>/health', note: 'e.g. port 3000' },
          ],
        },
      ],
    };
  }
  if (mode === 'pipeline') {
    return {
      ...base,
      name: 'List Cleaner',
      id: 'list-cleaner',
      desc: 'Clean, sort, and deduplicate lines',
      sampleInput: 'banana\napple\n\nbanana\ncherry',
      steps: [
        { op: 'strip-blank', enabled: true },
        { op: 'sort', enabled: true },
        { op: 'dedupe', enabled: true },
      ],
    };
  }
  return {
    ...base,
    name: 'Custom Transform',
    id: 'custom-transform',
    desc: 'Pure JS transform in an isolated worker',
    params: [{ key: 'prefix', label: 'Prefix', type: 'text', default: '> ' }],
    sampleInput: 'alpha\nbeta\ngamma',
    code: [
      '// Available: input (string), params (object),',
      '// helpers: { lines, parseJson, prettyJson, urlEncode, urlDecode, b64Encode, b64Decode, canvas }',
      '// Return a string, { output }, { kv: [[k,v]] }, { table: { cols, rows } }, or { findings }.',
      '// Draw: return helpers.canvas(w, h) after painting it. Animate: return { live: { width, height,',
      '//   frame(ctx, { t, dt, frame, width, height, mouse, wheel, keys, events, params, input, theme }) { ... } } }',
      'const rows = helpers.lines(input).filter(Boolean);',
      'return rows.map(line => (params.prefix || "") + line.toUpperCase()).join("\\n");',
    ].join('\n'),
  };
}
