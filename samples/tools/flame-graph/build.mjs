// Builds devhub-tool-flame-graph.json from flame-graph.js, with a sample profile of a busy Node API.
// Run: node samples/tools/flame-graph/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'flame-graph.js'), 'utf8');

// The sample: collapsed stacks from an imaginary Express + Postgres service under load.
// Each entry is [stack, samples]; frames are "function [file:line]".
const F = (name, file) => (file ? `${name} [${file}]` : name);
const base = [F('(root)'), F('processTicksAndRejections', 'node:internal/process/task_queues:95')];
const http = [
  F('(root)'),
  F('emit', 'node:events:517'),
  F('parserOnIncoming', 'node:_http_server:1107'),
  F('handle', 'express/lib/router/index.js:280'),
  F('next', 'express/lib/router/index.js:286'),
];
const mw = name => [...http, F(name, `src/middleware/${name}.js:12`)];
const route = (name, file) => [...mw('auth'), F('handle', 'express/lib/router/layer.js:95'), F(name, file)];
const stacks = [
  [
    [...mw('requestLogger'), F('format', 'pino/lib/tools.js:62'), F('stringify', 'fast-json-stringify/index.js:210')],
    38,
  ],
  [[...mw('cors'), F('vary', 'vary/index.js:22')], 6],
  [
    [
      ...mw('auth'),
      F('verifyToken', 'src/auth/jwt.js:41'),
      F('verify', 'jsonwebtoken/verify.js:118'),
      F('createVerify', 'node:crypto:182'),
      F('verify', 'node:internal/crypto/sig:181'),
    ],
    96,
  ],
  [
    [
      ...mw('auth'),
      F('verifyToken', 'src/auth/jwt.js:41'),
      F('loadKeys', 'src/auth/jwks.js:18'),
      F('readFileSync', 'node:fs:448'),
    ],
    31,
  ],
  [
    [
      ...mw('auth'),
      F('loadSession', 'src/auth/session.js:27'),
      F('get', 'ioredis/built/Redis.js:211'),
      F('sendCommand', 'ioredis/built/Redis.js:388'),
    ],
    22,
  ],
  [[...mw('bodyParser'), F('parse', 'body-parser/lib/types/json.js:88'), F('JSON.parse')], 54],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('findOrders', 'src/db/orders.js:58'),
      F('query', 'pg/lib/client.js:512'),
      F('submit', 'pg/lib/query.js:142'),
      F('write', 'node:net:897'),
    ],
    44,
  ],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('findOrders', 'src/db/orders.js:58'),
      F('mapRows', 'src/db/orders.js:91'),
      F('toCamel', 'src/util/case.js:7'),
      F('replace'),
    ],
    141,
  ],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('findOrders', 'src/db/orders.js:58'),
      F('mapRows', 'src/db/orders.js:91'),
      F('parseDate', 'src/util/date.js:15'),
      F('Date'),
    ],
    63,
  ],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('enrichOrders', 'src/routes/orders.js:71'),
      F('priceWithTax', 'src/pricing/tax.js:22'),
      F('lookupRate', 'src/pricing/tax.js:48'),
      F('find'),
    ],
    212,
  ],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('enrichOrders', 'src/routes/orders.js:71'),
      F('formatMoney', 'src/pricing/money.js:9'),
      F('Intl.NumberFormat'),
    ],
    88,
  ],
  [
    [
      ...route('listOrders', 'src/routes/orders.js:33'),
      F('json', 'express/lib/response.js:250'),
      F('stringify', 'express/lib/response.js:1157'),
      F('JSON.stringify'),
    ],
    119,
  ],
  [
    [
      ...route('getProduct', 'src/routes/products.js:19'),
      F('cached', 'src/cache.js:30'),
      F('get', 'lru-cache/dist/index.js:1310'),
    ],
    12,
  ],
  [
    [
      ...route('getProduct', 'src/routes/products.js:19'),
      F('renderMarkdown', 'src/render/md.js:14'),
      F('parse', 'marked/lib/marked.cjs:2210'),
      F('lex', 'marked/lib/marked.cjs:1170'),
      F('exec'),
    ],
    77,
  ],
  [
    [
      ...route('getProduct', 'src/routes/products.js:19'),
      F('renderMarkdown', 'src/render/md.js:14'),
      F('sanitize', 'sanitize-html/index.js:280'),
      F('write', 'htmlparser2/lib/Parser.js:401'),
    ],
    58,
  ],
  [
    [
      ...route('login', 'src/routes/auth.js:40'),
      F('checkPassword', 'src/auth/password.js:11'),
      F('compareSync', 'bcryptjs/dist/bcrypt.js:220'),
      F('_hash', 'bcryptjs/dist/bcrypt.js:1093'),
      F('_crypt', 'bcryptjs/dist/bcrypt.js:1003'),
      F('_encipher', 'bcryptjs/dist/bcrypt.js:880'),
    ],
    402,
  ],
  [
    [
      ...route('login', 'src/routes/auth.js:40'),
      F('signToken', 'src/auth/jwt.js:66'),
      F('sign', 'jsonwebtoken/sign.js:204'),
      F('sign', 'node:internal/crypto/sig:128'),
    ],
    47,
  ],
  [
    [
      ...route('search', 'src/routes/search.js:25'),
      F('buildQuery', 'src/search/query.js:9'),
      F('compileFilters', 'src/search/query.js:40'),
      F('RegExp'),
    ],
    36,
  ],
  [
    [
      ...route('search', 'src/routes/search.js:25'),
      F('rank', 'src/search/rank.js:12'),
      F('score', 'src/search/rank.js:30'),
      F('levenshtein', 'src/search/rank.js:71'),
    ],
    168,
  ],
  [[...route('search', 'src/routes/search.js:25'), F('rank', 'src/search/rank.js:12'), F('sort')], 41],
  [
    [
      ...base,
      F('onReadable', 'pg/lib/connection.js:116'),
      F('parse', 'pg-protocol/dist/parser.js:39'),
      F('handlePacket', 'pg-protocol/dist/parser.js:85'),
      F('parseDataRowMessage', 'pg-protocol/dist/parser.js:274'),
    ],
    133,
  ],
  [
    [
      ...base,
      F('onReadable', 'pg/lib/connection.js:116'),
      F('parse', 'pg-protocol/dist/parser.js:39'),
      F('handlePacket', 'pg-protocol/dist/parser.js:85'),
      F('parseRowDescriptionMessage', 'pg-protocol/dist/parser.js:240'),
    ],
    18,
  ],
  [
    [
      ...base,
      F('flushCompressQueue', 'compression/index.js:220'),
      F('deflate', 'node:zlib:640'),
      F('processChunkSync', 'node:zlib:780'),
    ],
    94,
  ],
  [[...base, F('emitMetrics', 'src/metrics.js:52'), F('observe', 'prom-client/lib/histogram.js:96')], 21],
  [[F('(root)'), F('(garbage collector)')], 165],
  [[F('(root)'), F('(program)')], 52],
  [
    [
      F('(root)'),
      F('listOnTimeout', 'node:internal/timers:569'),
      F('refreshFeatureFlags', 'src/flags.js:20'),
      F('JSON.parse'),
    ],
    26,
  ],
];
const sampleInput =
  '# Collapsed stacks: one stack per line, frames separated by ";", then a sample count.\n# This is a busy Express API. Paste your own: collapsed stacks, a .cpuprofile, or a Chrome trace JSON.\n' +
  stacks.map(([s, n]) => `${s.join(';')} ${n}`).join('\n');

const icon =
  '<rect x="3" y="17" width="18" height="4" rx="1"/><rect x="3" y="12" width="11" height="4" rx="1"/><rect x="15" y="12" width="6" height="4" rx="1"/><rect x="4" y="7" width="6" height="4" rx="1"/><rect x="11" y="7" width="3" height="4" rx="1"/><rect x="5" y="2" width="4" height="4" rx="1"/>';
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'flame-graph',
  name: 'Flame Graph',
  group: 'Showcase',
  icon,
  desc: 'Explore CPU profiles as an interactive flame graph: collapsed stacks, .cpuprofile, or Chrome traces',
  keywords:
    'flame graph flamegraph icicle cpu profile profiler cpuprofile performance trace hot path perf py-spy async-profiler node --cpu-prof chrome devtools',
  mode: 'script',
  detect: {
    pattern: '^[^\\n;]+(;[^\\n;]+)+ \\d+$|"timeDeltas"\\s*:|"ProfileChunk"',
    flags: 'm',
    what: 'CPU profile',
    label: 'Open it as a flame graph',
    priority: 35,
  },
  params: [
    {
      key: 'layout',
      label: 'Layout',
      type: 'select',
      options: ['Icicle (root on top)', 'Flame (root at bottom)'],
      default: 'Icicle (root on top)',
    },
    {
      key: 'colour',
      label: 'Colour by',
      type: 'select',
      options: ['Warm', 'Package', 'Self time'],
      default: 'Package',
    },
    { key: 'hideIdle', label: 'Hide (idle) and (program) samples', type: 'checkbox', default: true },
  ],
  code,
  sampleInput,
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-flame-graph.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script, ${sampleInput.length} chars of sample)`);
