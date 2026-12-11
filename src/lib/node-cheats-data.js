/* Node.js & semver cheat sheet content. Shared by node-cheats and cheats without bundling general sheets into Node-only builds. */
export const NODE_SHEETS = {
  node: [
    'Node / npm',
    [
      [
        'Clean reinstall',
        'rm -rf node_modules package-lock.json\nnpm cache verify\nnpm install',
        'Windows: `rd /s /q node_modules`',
      ],
      ['Why is this package installed?', 'npm why <pkg>\nnpm ls <pkg>'],
      ['What is outdated?', 'npm outdated'],
      ['Force a transitive version', '"overrides": { "<pkg>": "<version>" }   // in package.json'],
      ['Run a local binary', 'npx <bin>'],
      [
        'Switch Node versions',
        'nvm install --lts && nvm use --lts      # nvm\nfnm use 22                              # fnm',
      ],
      ['More memory for a build', 'NODE_OPTIONS=--max-old-space-size=4096 npm run build'],
      ['Debug Node with Chrome DevTools', 'node --inspect-brk app.js\n# open chrome://inspect'],
      [
        'Trust a corporate proxy CA',
        'NODE_EXTRA_CA_CERTS=/path/to/corp-ca.pem\nnpm config set cafile /path/to/corp-ca.pem',
      ],
      ['Use a proxy', 'npm config set proxy http://<proxy>:<port>\nnpm config set https-proxy http://<proxy>:<port>'],
    ],
  ],
  nodeapi: [
    'Node fs / path / stream',
    [
      [
        'Read a file (async)',
        "import { readFile } from 'node:fs/promises';\nconst text = await readFile('<file>', 'utf8');",
      ],
      [
        'Write a file, creating folders',
        "import { mkdir, writeFile } from 'node:fs/promises';\nimport { dirname } from 'node:path';\nawait mkdir(dirname('<file>'), { recursive: true });\nawait writeFile('<file>', data);",
      ],
      [
        'Read / write JSON',
        "const cfg = JSON.parse(await readFile('<file>', 'utf8'));\nawait writeFile('<file>', JSON.stringify(cfg, null, 2) + '\\n');",
      ],
      [
        'Does a file exist?',
        "import { access } from 'node:fs/promises';\nconst exists = await access('<file>').then(() => true, () => false);",
        'Prefer just opening it and handling ENOENT (avoids a race).',
      ],
      [
        'Delete a folder (rm -rf)',
        "import { rm } from 'node:fs/promises';\nawait rm('<dir>', { recursive: true, force: true });",
      ],
      ['Copy a folder', "import { cp } from 'node:fs/promises';\nawait cp('<src>', '<dest>', { recursive: true });"],
      [
        'List files recursively',
        "import { readdir } from 'node:fs/promises';\nconst files = await readdir('<dir>', { recursive: true });",
      ],
      [
        'Glob (Node 22+)',
        "import { glob } from 'node:fs/promises';\nfor await (const f of glob('src/**/*.ts')) console.log(f);",
      ],
      [
        'Watch files',
        "import { watch } from 'node:fs/promises';\nfor await (const e of watch('<dir>', { recursive: true })) console.log(e.eventType, e.filename);",
      ],
      [
        'Folder of this file (ESM)',
        "const here = import.meta.dirname;     // Node 20.11+\nconst file = import.meta.filename;\nconst p = new URL('./data.json', import.meta.url);",
      ],
      [
        'Join / resolve paths',
        "import path from 'node:path';\npath.join('a', '..', 'b', 'c.txt');   // 'b/c.txt'\npath.resolve('src');                  // absolute, from process.cwd()\npath.relative('/a/b', '/a/c/d');      // '../c/d'",
      ],
      [
        'Split a path',
        "path.parse('/home/u/app.test.js')\n// { root: '/', dir: '/home/u', base: 'app.test.js', ext: '.js', name: 'app.test' }",
      ],
      [
        'POSIX paths on Windows',
        "path.posix.join('a', 'b');     // always /\npath.win32.normalize(p);\np.split(path.sep);",
        'For URLs and globs use `/`; for file system calls `path.join` is fine.',
      ],
      [
        'Stream a big file line by line',
        "import { createReadStream } from 'node:fs';\nimport readline from 'node:readline';\nconst rl = readline.createInterface({ input: createReadStream('<file>'), crlfDelay: Infinity });\nfor await (const line of rl) { /* … */ }",
      ],
      [
        'Pipe streams safely',
        "import { pipeline } from 'node:stream/promises';\nimport { createGzip } from 'node:zlib';\nawait pipeline(createReadStream('<in>'), createGzip(), createWriteStream('<in>.gz'));",
        '`pipeline` forwards errors and closes every stream; `.pipe()` does not.',
      ],
      [
        'Transform stream',
        "import { Transform } from 'node:stream';\nconst upper = new Transform({ transform(chunk, enc, cb) { cb(null, chunk.toString().toUpperCase()); } });",
      ],
      [
        'Web stream ⇄ Node stream',
        "import { Readable } from 'node:stream';\nconst nodeStream = Readable.fromWeb(response.body);\nconst webStream = Readable.toWeb(nodeStream);",
      ],
      [
        'Run a command',
        "import { execFile } from 'node:child_process';\nimport { promisify } from 'node:util';\nconst { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD']);",
        'execFile does not use a shell: safer with user input than exec.',
      ],
      ['Sleep', "import { setTimeout as sleep } from 'node:timers/promises';\nawait sleep(1000);"],
      [
        'Parse CLI arguments',
        "import { parseArgs } from 'node:util';\nconst { values, positionals } = parseArgs({ options: { port: { type: 'string', short: 'p' } }, allowPositionals: true });",
      ],
      [
        'Load .env without dotenv',
        "node --env-file=.env app.js          # Node 20.6+\nprocess.loadEnvFile('.env');        // Node 21.7+",
      ],
      [
        'Graceful shutdown',
        "for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => server.close(() => process.exit(0)));",
      ],
    ],
  ],
  nodecli: [
    'Node CLI flags & debugging',
    [
      [
        'Debug with Chrome DevTools',
        'node --inspect-brk <file>\n# open chrome://inspect → "Open dedicated DevTools for Node"',
        '`--inspect` starts immediately; `--inspect-brk` pauses on the first line. Default port 9229.',
      ],
      [
        'Debug a running process',
        'kill -USR1 <pid>      # macOS/Linux: enables the inspector',
        'Then attach from chrome://inspect.',
      ],
      [
        'Debug tests',
        'node --inspect-brk node_modules/.bin/vitest run --no-file-parallelism\nnode --inspect-brk node_modules/.bin/jest --runInBand',
      ],
      [
        'Inspect in a container',
        'node --inspect=0.0.0.0:9229 app.js   # and publish -p 9229:9229',
        'Only on trusted networks: the inspector allows running any code.',
      ],
      ['Watch mode (restart on change)', 'node --watch app.js\nnode --watch-path=src app.js'],
      ['Load env file', 'node --env-file=.env --env-file-if-exists=.env.local app.js'],
      [
        'Run TypeScript directly',
        'node app.ts                         # Node 22.18+ / 24: type stripping\nnpx tsx app.ts                      # also handles enums, paths…',
      ],
      [
        'CPU profile',
        'node --cpu-prof app.js               # writes CPU.*.cpuprofile on exit\nnode --cpu-prof --cpu-prof-dir=prof app.js',
        "Open the file in DevHub's Profile viewer.",
      ],
      [
        'Heap profile / snapshot',
        'node --heap-prof app.js\nnode --heapsnapshot-signal=SIGUSR2 app.js   # kill -USR2 <pid>\nnode --heapsnapshot-near-heap-limit=2 app.js',
      ],
      [
        'More heap memory',
        'node --max-old-space-size=4096 app.js\nNODE_OPTIONS=--max-old-space-size=4096 npm run build',
      ],
      ['Source maps in stack traces', 'node --enable-source-maps dist/index.js'],
      ['Trace warnings / deprecations', 'node --trace-warnings --trace-deprecation app.js'],
      [
        'Why did it exit? (open handles)',
        'node --trace-exit app.js\n# or: process._getActiveHandles() / why-is-node-running',
      ],
      ['Built-in test runner', 'node --test\nnode --test --watch --experimental-test-coverage'],
      ['Run a package.json script', 'node --run build          # Node 22+: faster than npm run, no pre/post hooks'],
      ['Check syntax only', 'node --check <file>'],
      ['Evaluate / print', 'node -p "process.versions"\nnode -e "console.log(require(\'os\').cpus().length)"'],
      ['Prefer IPv4 for localhost', 'node --dns-result-order=ipv4first app.js'],
      [
        'Permission model',
        'node --permission --allow-fs-read=./data app.js',
        'Restricts file system, child processes and workers.',
      ],
      [
        'Useful env vars',
        'NODE_OPTIONS="--enable-source-maps"\nNODE_EXTRA_CA_CERTS=/path/ca.pem\nNODE_DEBUG=http,net\nUV_THREADPOOL_SIZE=16',
      ],
    ],
  ],
  eventloop: [
    'Node event loop',
    [
      [
        '1. timers',
        'setTimeout / setInterval callbacks whose time has passed',
        'A timeout of 0 means "at least 1 ms", in the next timers phase.',
      ],
      ['2. pending callbacks', 'Some deferred system callbacks (e.g. TCP errors)'],
      ['3. idle, prepare', 'Internal only'],
      [
        '4. poll',
        'Wait for and run I/O callbacks (fs, network). Blocks here when nothing else is scheduled.',
        'If setImmediate is queued, poll does not wait.',
      ],
      ['5. check', 'setImmediate callbacks', 'After I/O, setImmediate always runs before setTimeout 0.'],
      ['6. close callbacks', "socket.on('close'), server close…"],
      [
        'Between every callback',
        'process.nextTick queue, then the promise microtask queue',
        'nextTick runs before promise callbacks. Recursive nextTick starves the loop.',
      ],
      [
        'Output order',
        "setTimeout(() => log('timeout'));\nsetImmediate(() => log('immediate'));\nPromise.resolve().then(() => log('promise'));\nprocess.nextTick(() => log('nextTick'));\nlog('sync');\n// sync, nextTick, promise, then timeout/immediate (order not guaranteed in the main module)",
      ],
      [
        'Thread pool (libuv)',
        'fs, dns.lookup, crypto (pbkdf2, scrypt), zlib run on 4 threads',
        'Raise with UV_THREADPOOL_SIZE when they queue up. Network I/O does not use it.',
      ],
      [
        'Blocking the loop',
        'JSON.parse of huge strings, sync fs, heavy loops, catastrophic regex',
        'Move CPU work to worker_threads; measure with monitorEventLoopDelay().',
      ],
      [
        'Measure event loop lag',
        "import { monitorEventLoopDelay } from 'node:perf_hooks';\nconst h = monitorEventLoopDelay(); h.enable();\nsetInterval(() => console.log(h.percentile(99) / 1e6, 'ms'), 5000);",
      ],
      ['Yield to the loop in a long loop', 'await new Promise(r => setImmediate(r));'],
    ],
  ],
  semver: [
    'Semver ranges',
    [
      ['^1.2.3 (npm default)', '>=1.2.3 <2.0.0', 'Minor and patch updates. For 0.x: ^0.2.3 means >=0.2.3 <0.3.0.'],
      ['~1.2.3', '>=1.2.3 <1.3.0', 'Patch updates only.'],
      ['1.2.x / 1.2', '>=1.2.0 <1.3.0'],
      ['>=1.2.3 <2', 'Explicit range'],
      ['1.2.3 - 2.3.4', '>=1.2.3 <=2.3.4'],
      ['* / latest', 'Any version (avoid in libraries)'],
      ['Pre-release', '1.2.3-beta.1 < 1.2.3', 'Ranges only match pre-releases of the same major.minor.patch.'],
      ['Bump rules', 'MAJOR: breaking change · MINOR: new feature, compatible · PATCH: bug fix'],
      ['Check what a range resolves to', 'npm view <pkg>@"^1.2.0" version'],
    ],
  ],
};
