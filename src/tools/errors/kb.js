/* Known errors: what they usually mean and what to check first.
   Each entry: re (tested against the whole pasted text), title, why, fix[] (things to check), lang (optional hint).
   Order matters a little: the first few matches are shown first. Keep entries short and practical. */
export const KB = [
  // ---------- Node.js runtime and npm (specific entries first; generic ones follow) ----------
  {
    re: /ERR_REQUIRE_ASYNC_MODULE|require\(\) cannot be used on an ESM graph with top-level await/i,
    title: 'require() of an ES module that uses top-level await',
    why: 'Node 22.12+ can `require()` ES modules, but only synchronous ones. This module (or something it imports) uses top-level `await`.',
    fix: [
      "Load it with `await import('pkg')` from an async function instead.",
      'Or move your file to ESM (`.mjs` or `"type": "module"`) and use `import`.',
      'Run with `--trace-require-module` to see which module is involved.',
    ],
  },
  {
    re: /ERR_REQUIRE_ESM|require\(\) of ES Module .* not supported/i,
    title: 'require() of an ES module (ERR_REQUIRE_ESM)',
    why: 'CommonJS code called `require()` on a package that is ESM-only (common after a major upgrade: chalk 5, node-fetch 3, got, nanoid, execa…). Node before 22.12 cannot do that.',
    fix: [
      'Upgrade Node to 22.12+ / 24: `require()` of synchronous ES modules works there.',
      "Or load it with `const { default: x } = await import('pkg')`.",
      'Or move your project to ESM: `"type": "module"` and `import` syntax.',
      'Or pin the last CommonJS major of the dependency (check its changelog).',
      'TypeScript compiling `import` into `require`? Use `module: "nodenext"` so it keeps `import` for ESM packages.',
    ],
  },
  {
    re: /Cannot use import statement outside a module|To load an ES module, set "type": "module"/i,
    title: 'import used in a CommonJS file',
    why: 'Node treats this file as CommonJS (a `.js` file without `"type": "module"` in the nearest package.json, or a `.cjs` file), so `import` is a syntax error.',
    fix: [
      'Add `"type": "module"` to package.json, or rename the file to `.mjs`.',
      'In Jest, ESM needs `--experimental-vm-modules` or a transform (babel-jest / ts-jest with `useESM`). Vitest handles it natively.',
      'A dependency shipped untranspiled ESM to a CommonJS test runner: add it to `transformIgnorePatterns` exceptions.',
      'Running TypeScript? Use `tsx` or Node 22.18+ type stripping, not plain `node file.ts` on old versions.',
    ],
  },
  {
    re: /(require|module|exports|__dirname|__filename) is not defined in ES module scope/i,
    title: 'CommonJS globals in an ES module',
    why: 'ES modules have no `require`, `module`, `exports`, `__dirname` or `__filename`.',
    fix: [
      '`__dirname` → `import.meta.dirname` (Node 20.11+), `__filename` → `import.meta.filename`.',
      '`require` → `import`, or `const require = createRequire(import.meta.url)` from `node:module`.',
      '`module.exports = x` → `export default x`.',
      'If the file is meant to be CommonJS, rename it to `.cjs`.',
    ],
  },
  {
    re: /ERR_UNSUPPORTED_DIR_IMPORT|Directory import .* is not supported/i,
    title: 'Importing a folder in an ES module',
    why: 'ES modules in Node do not look for `index.js` inside a folder.',
    fix: [
      'Import the file: `./utils/index.js` instead of `./utils`.',
      'TypeScript: use `module: "nodenext"` so tsc reports missing extensions at compile time.',
      'For a package, add an `exports` entry for that subpath.',
    ],
  },
  {
    re: /ERR_MODULE_NOT_FOUND|Cannot find module '.*' imported from|Cannot find package '.*' imported from/i,
    title: 'ES module import not found (ERR_MODULE_NOT_FOUND)',
    why: 'ES modules in Node need the exact file path, including the extension, and do not use `paths` aliases from tsconfig.',
    fix: [
      'Add the extension: `import "./db.js"` (also in .ts source with `nodenext`, it is the output name).',
      '"Cannot find package": install it, or check it is in `dependencies` (not only dev) for production.',
      'tsconfig `paths` aliases (`@/x`) are not rewritten by tsc: use package.json `imports` (`#src/*`) or a bundler.',
      'Case mismatch in the file name: fine on Windows/macOS, fails on Linux.',
    ],
  },
  {
    re: /ERR_PACKAGE_PATH_NOT_EXPORTED|Package subpath '.*' is not defined by "exports"|No "exports" main defined/i,
    title: 'Package subpath not exported',
    why: 'The package has an `exports` map in its package.json and the path you imported is not listed there (or it has no entry for `require`/`import`).',
    fix: [
      'Import the public entry point instead of a deep path (`pkg` rather than `pkg/lib/x.js`).',
      'Check the package docs for the new subpath name after an upgrade.',
      '"No exports main defined": the package only supports `import` (ESM) and you used `require`, or the reverse.',
      'Paste its package.json into package.json doctor to see the exports map.',
    ],
  },
  {
    re: /ERR_UNKNOWN_FILE_EXTENSION.*\.tsx?|Unknown file extension "\.tsx?"/i,
    title: 'Node cannot run .ts files this way',
    why: 'Node was asked to load a `.ts` file without a TypeScript loader, or ts-node is running in ESM mode without its loader.',
    fix: [
      'Node 22.18+ / 24: `node file.ts` works for erasable TypeScript (no enums/namespaces); add `erasableSyntaxOnly` in tsconfig.',
      'Use `tsx file.ts` (simplest, handles ESM and CJS).',
      'ts-node with ESM: `node --loader ts-node/esm file.ts` (or switch to tsx).',
      'Or compile first with `tsc` and run the `.js` output.',
    ],
  },
  {
    re: /ERR_IMPORT_(ATTRIBUTE|ASSERTION)_(MISSING|TYPE_MISSING)|needs an import (attribute|assertion) of type "json"/i,
    title: 'JSON import needs an import attribute',
    why: 'ES modules in Node only import JSON with an explicit type.',
    fix: [
      '`import data from "./data.json" with { type: "json" }` (Node 22+; `assert` is the old spelling).',
      'Or read it: `JSON.parse(await readFile(new URL("./data.json", import.meta.url)))`.',
      'Or `createRequire(import.meta.url)("./data.json")`.',
    ],
  },
  {
    re: /listen EADDRINUSE/i,
    title: 'Node server port already in use',
    why: 'Your server called `listen()` on a port something else (often a previous run of the same app) still holds.',
    fix: [
      'Find and stop it: `npx kill-port 3000`, or `lsof -i :3000` (macOS/Linux) / `netstat -ano | findstr :3000` (Windows).',
      'nodemon / `node --watch` restarted before the old process exited: handle SIGTERM and call `server.close()`.',
      '`listen()` called twice (for example in app.js and again in a test). Export the app, listen only in the entry file.',
      'Tests in parallel each starting a server: listen on port `0` to get a free port.',
    ],
  },
  {
    re: /ECONNREFUSED (::1|\[::1\]):\d+/,
    title: 'Connection refused on ::1 (localhost resolved to IPv6)',
    why: 'Since Node 17, `localhost` can resolve to the IPv6 address `::1` first, but the server only listens on IPv4 `127.0.0.1`.',
    fix: [
      'Connect to `127.0.0.1` instead of `localhost`.',
      'Or make the server listen on `::` (both) or `::1`.',
      'Or prefer IPv4 globally: `node --dns-result-order=ipv4first` / `dns.setDefaultResultOrder("ipv4first")`.',
    ],
  },
  {
    re: /fetch failed|UND_ERR_(CONNECT_TIMEOUT|SOCKET|HEADERS_TIMEOUT|BODY_TIMEOUT)/,
    title: 'Node fetch() failed (undici)',
    why: '`fetch failed` hides the real reason in `error.cause`: DNS, refused connection, TLS, proxy or a timeout.',
    fix: [
      'Log `err.cause` (it has the code, e.g. ECONNREFUSED, ENOTFOUND, UND_ERR_CONNECT_TIMEOUT).',
      'Behind a corporate proxy: Node fetch ignores `HTTP_PROXY` unless you set `NODE_USE_ENV_PROXY=1` (recent Node 22/24) or use an undici `ProxyAgent`.',
      'Connect timeout (10 s default) to a slow or IPv6-only host: see the ::1 / `ipv4first` tip.',
      'Custom CA: `NODE_EXTRA_CA_CERTS=/path/ca.pem`.',
    ],
  },
  {
    re: /FATAL ERROR: (Reached heap limit|Ineffective mark-compacts|CALL_AND_RETRY_LAST)|JavaScript heap out of memory/i,
    title: 'Node heap out of memory',
    why: 'V8 hit its heap size limit (by default about a quarter of system memory, capped around 2 to 4 GB) and could not free enough.',
    fix: [
      'Big build (webpack, tsc, Next.js)? Raise the limit: `NODE_OPTIONS=--max-old-space-size=6144`.',
      'In a container, make the limit smaller than the container memory, or Node gets OOM-killed instead.',
      'If it grows until it dies, it is a leak: take two heap snapshots (`--heapsnapshot-near-heap-limit=2`) and open them in Profile viewer / DevTools.',
      'Usual leaks: caches without limits, arrays that only grow, listeners never removed, holding whole files or query results in memory (use streams).',
    ],
  },
  {
    re: /triggerUncaughtException|--unhandled-rejections|This error originated either by throwing inside of an async function without a catch block/i,
    title: 'Unhandled rejection crashed the process',
    why: 'Since Node 15 a rejected promise nobody catches ends the process. The real error is printed just above.',
    fix: [
      'Find the `await`-less call: async functions called without `await` or `.catch()` (event handlers, `forEach(async …)`, timers).',
      'Express 4 does not catch async handler errors: wrap them or upgrade to Express 5.',
      'Add `process.on("unhandledRejection", e => { log(e); process.exit(1) })` to log context before exiting.',
    ],
  },
  {
    re: /ERR_HTTP_HEADERS_SENT|Cannot set headers after they are sent/i,
    title: 'Response sent twice',
    why: 'Code tried to set headers or send a response after the response was already sent.',
    fix: [
      'Missing `return` after `res.send()` / `res.json()` / `next(err)`, so the code below also responds.',
      'A callback and a promise both respond (for example in a `catch` and later code).',
      'Calling `next()` after sending, so another middleware responds too.',
      'Look at the first app frame in the stack: that is the second response.',
    ],
  },
  {
    re: /ERR_STREAM_WRITE_AFTER_END|write after end|ERR_STREAM_DESTROYED|EPIPE|ERR_STREAM_PREMATURE_CLOSE/i,
    title: 'Writing to a closed stream',
    why: 'Data was written after the stream ended or after the other side closed it (EPIPE: the reader went away, like a closed HTTP client or `| head`).',
    fix: [
      'Use `stream.pipeline()` (from `node:stream/promises`) instead of `.pipe()`: it handles errors and closing.',
      'Do not write after calling `end()`; check `writable.writableEnded`.',
      'HTTP: the client disconnected; listen for `close` on the request and stop work.',
      'EPIPE in CLI output piped to `head`: ignore EPIPE on stdout.',
    ],
  },
  {
    re: /MaxListenersExceededWarning|Possible EventEmitter memory leak detected/i,
    title: 'Too many event listeners (possible leak)',
    why: 'More than 10 listeners were added for one event on one emitter, usually because a listener is added on every request or loop and never removed.',
    fix: [
      'Add the listener once, outside the loop/handler, or remove it (`off`) when done; use `once` where possible.',
      'Run with `--trace-warnings` to see where they are added.',
      'Only if many listeners are expected: `emitter.setMaxListeners(n)`.',
    ],
  },
  {
    re: /ERR_OSSL_EVP_UNSUPPORTED|digital envelope routines::unsupported/i,
    title: 'Old webpack on new Node (OpenSSL 3)',
    why: 'webpack 4 (and old react-scripts / Vue CLI) hash with MD4, which OpenSSL 3 in Node 17+ disables.',
    fix: [
      'Upgrade webpack to 5 / react-scripts to 5 (or migrate to Vite).',
      'Short-term: `NODE_OPTIONS=--openssl-legacy-provider`.',
      'Do not downgrade Node to an end-of-life version for this.',
    ],
  },
  {
    re: /System limit for number of file watchers reached|ENOSPC.*watch/i,
    title: 'Out of file watchers (Linux)',
    why: 'Dev servers watch every file; the Linux inotify limit is too low.',
    fix: [
      'Raise it: `echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p`.',
      'Exclude node_modules and build output from watching.',
    ],
  },
  {
    re: /NODE_MODULE_VERSION \d+|was compiled against a different Node\.js version|ERR_DLOPEN_FAILED|invalid ELF header|is not a valid Win32 application/i,
    title: 'Native module built for another Node version or OS',
    why: 'A compiled addon (`.node` file: bcrypt, sharp, better-sqlite3, canvas…) was built for a different Node ABI, CPU or OS.',
    fix: [
      'Rebuild it: `npm rebuild` (or delete node_modules and reinstall) after switching Node versions.',
      'Copied node_modules from Windows/macOS into a Linux Docker image? Install inside the image instead and add node_modules to `.dockerignore`.',
      'Electron needs `electron-rebuild`.',
      'Check `node -p process.versions.modules` matches what the error expects.',
    ],
  },
  {
    re: /ERR_INVALID_ARG_TYPE/,
    title: 'Wrong argument type to a Node API (ERR_INVALID_ARG_TYPE)',
    why: 'A Node core function got something it cannot use, most often `undefined` where a string, Buffer or number was expected.',
    fix: [
      '"The \\"path\\" argument must be of type string. Received undefined": an env var or config value is missing.',
      'Passing an object or number where a string is needed (e.g. `fs.writeFile(path, obj)`: use `JSON.stringify(obj)`).',
      'The message says what was received: work back from the first app frame.',
    ],
  },
  {
    re: /ERR_INVALID_URL|Invalid URL/,
    title: 'Invalid URL',
    why: '`new URL()` or fetch got something that is not an absolute URL.',
    fix: [
      'Relative paths need a base: `new URL("/api", "http://localhost:3000")`.',
      'An env var such as `API_URL` is empty or missing the `http://`.',
      'Spaces or unencoded characters: build query strings with `URLSearchParams`.',
    ],
  },
  {
    re: /npm (ERR!|error) code EBADENGINE|Unsupported engine/i,
    title: 'Unsupported Node version for a package (EBADENGINE)',
    why: "A package's `engines.node` range does not include your Node version.",
    fix: [
      'Use a supported Node version (Node 22, 24 or 26 as of late 2026): `nvm use 24`.',
      'Pin the version in `.nvmrc` and `engines` so the team and CI match.',
      'Only a warning unless `engine-strict=true` is set.',
    ],
  },
  {
    re: /npm (ERR!|error) code (ETARGET|E404)|No matching version found for|404 Not Found - GET https:\/\/registry/i,
    title: 'Package or version not found on the registry',
    why: 'The name or version does not exist on the registry npm is using, or it is a private package and you are not logged in to that scope.',
    fix: [
      'Typo in the name, or a version that was never published: `npm view <pkg> versions`.',
      'Scoped private package: check `.npmrc` for `@scope:registry=` and your auth token.',
      'Just published? Registry caches can take a minute.',
      'A version was unpublished or deprecated: pick another.',
    ],
  },
  {
    re: /npm (ERR!|error) `?npm ci`? can only install packages when your package\.json and package-lock\.json|are not in sync|ERR_PNPM_OUTDATED_LOCKFILE|lockfile needs to be updated|YN0028/i,
    title: 'Lockfile out of date with package.json',
    why: 'CI installs strictly from the lockfile, and package.json was changed without updating it.',
    fix: [
      'Run `npm install` (or `pnpm install` / `yarn`) locally and commit the updated lockfile.',
      'Make sure everyone uses the same package manager and major version (`packageManager` field + Corepack).',
      'Merge conflict in the lockfile? Resolve package.json, then regenerate the lockfile instead of hand-merging.',
    ],
  },
  {
    re: /npm (ERR!|error) code EACCES|EACCES: permission denied, (mkdir|access|open|rename) '.*(\/usr\/local\/lib\/node_modules|\.npm)/i,
    title: 'npm permission denied',
    why: 'npm cannot write to the global folder or its cache, usually because something was installed with sudo before.',
    fix: [
      'Use a Node version manager (nvm, fnm, Volta) so global installs go to your home folder.',
      'Fix the cache owner: `sudo chown -R $(whoami) ~/.npm`.',
      'Do not use `sudo npm install`.',
    ],
  },
  {
    re: /\[DEP0005\]|Buffer\(\) is deprecated|\[DEP0040\]|punycode.* is deprecated/i,
    title: 'Node deprecation warning',
    why: 'Code (often a dependency) uses an API that Node plans to remove. It still works.',
    fix: [
      'Run with `--trace-deprecation` to see which package triggers it.',
      'Update that dependency; DEP0040 (punycode) usually comes from an old `whatwg-url`/`tr46` via node-fetch 2 or similar.',
      'Your own code: `new Buffer(x)` → `Buffer.from(x)` / `Buffer.alloc(n)`.',
    ],
  },
  {
    re: /ERR_PNPM_PEER_DEP_ISSUES|ERR_PNPM_\w+/,
    title: 'pnpm error',
    why: 'pnpm is stricter than npm (peer dependencies, lockfile, hoisting).',
    fix: [
      'Peer issues: add the missing peer to your dependencies, or set `strict-peer-dependencies=false`.',
      "A package that relies on hoisting can't find a dependency: add it explicitly, or `public-hoist-pattern[]=<pkg>` in .npmrc.",
      'Install scripts blocked (pnpm 10): approve with `pnpm approve-builds`.',
    ],
  },
  // ---------- JavaScript / TypeScript / Node ----------
  {
    re: /Cannot read propert(y|ies) of (undefined|null)|undefined is not an object|null is not an object|Cannot set propert(y|ies) of (undefined|null)/i,
    title: 'Reading a property of undefined / null',
    why: 'Something you expected to be an object was undefined or null at that moment. The property name in the message is the one you tried to read, not the thing that was missing.',
    fix: [
      'Look at the expression just left of the property in the top app frame: that value is the one that is undefined.',
      'Data not loaded yet? Guard async data (`if (!data) return`, loading state) or use optional chaining `a?.b`.',
      'Check the API response shape: a renamed or nested field (`res.data.items` vs `res.items`) is the usual cause.',
      'Array index out of range returns undefined: `arr[0].x` on an empty array.',
      'Destructuring a missing argument: `function f({ a })` called as `f()`.',
    ],
  },
  {
    re: /(\w[\w.$\[\]'"]*) is not a function|is not a constructor/,
    title: 'Calling something that is not a function',
    why: 'The value you called exists, but it is not a function (often undefined, an object, or a module namespace).',
    fix: [
      'Default vs named import mix-up: `import x from` vs `import { x } from`, or CommonJS `require(...).default`.',
      'A typo in the method name, or the method exists only in a newer version of the library.',
      'Calling `.map`/`.forEach` on something that is not an array (an object, a string, a Promise).',
      'Circular imports can leave a module half-initialised, so its exports are undefined at call time.',
      'Forgot `await`: you are calling a method on a Promise.',
    ],
  },
  {
    re: /(\w+) is not defined|Cannot find name '/,
    title: 'Variable is not defined',
    why: 'The name is not in scope where it is used.',
    fix: [
      'Missing import or a typo in the name (names are case-sensitive).',
      "Browser vs Node globals: `window`, `document` don't exist in Node/SSR; `require`, `process`, `__dirname` don't exist in browsers or ES modules.",
      'In ES modules use `import.meta.url` instead of `__dirname`.',
      'A script loaded in the wrong order, or a `let`/`const` used before its declaration (temporal dead zone).',
    ],
  },
  {
    re: /Cannot access '(.+)' before initialization/,
    title: 'Used before initialization (TDZ)',
    why: 'A `let`, `const` or `class` was read before the line that declares it ran.',
    fix: [
      'Move the declaration above its first use.',
      "Circular import: two modules import each other and one reads the other's export during load. Break the cycle or read it lazily inside a function.",
    ],
  },
  {
    re: /Maximum call stack size exceeded|too much recursion|StackOverflowError|stack overflow|RecursionError/i,
    title: 'Infinite recursion / stack overflow',
    why: 'A function keeps calling itself (directly or through others) without reaching a stop condition.',
    fix: [
      'Look for the frames that repeat in the trace: that loop is the culprit.',
      'Missing or wrong base case in a recursive function.',
      'A setter or getter that assigns to itself (`set x(v) { this.x = v }`).',
      'React/Vue: state update during render, or an effect that updates its own dependency.',
      'JSON.stringify / deep clone of an object with a circular reference.',
      'Very deep but finite recursion: convert to a loop or an explicit stack.',
    ],
  },
  {
    re: /Unexpected token '?<'?.*JSON|Unexpected token < in JSON|is not valid JSON|JSON\.parse: unexpected character|SyntaxError: Unexpected end of JSON input|JSONDecodeError|Expecting value: line 1 column 1/i,
    title: 'JSON parse failed (often HTML or an empty body)',
    why: 'The text being parsed is not JSON. A `<` at position 0 means you received an HTML page (an error page, a login redirect, or index.html from a SPA fallback). "Unexpected end" means the body was empty.',
    fix: [
      'Log the raw response text and status before parsing.',
      'Wrong URL or base path: the dev server returned index.html for an unknown route.',
      'The request was redirected to a login/SSO page (session expired, missing auth header).',
      'Server error page (500/502/504) returned as HTML from a proxy or gateway.',
      "204 No Content or an empty body: don't call `.json()` on it.",
      'Check `Content-Type` before parsing.',
    ],
  },
  {
    re: /Unexpected token|SyntaxError: (missing|Unexpected|Invalid)|Unterminated string|ParseError|SyntaxError: invalid syntax/i,
    title: 'Syntax error',
    why: 'The parser hit something it did not expect. The real mistake is often a line or two above the reported position.',
    fix: [
      'Check for a missing bracket, brace, parenthesis, comma or quote just before the reported spot.',
      '`import`/`export` in a file loaded as CommonJS (set `"type": "module"` or use `.mjs`), or the reverse.',
      'Newer syntax (optional chaining, `??`, top-level await) on an older runtime or without a transpiler.',
      "A file served with the wrong content (HTML instead of JS) reports `Unexpected token '<'`.",
    ],
  },
  {
    re: /UnhandledPromiseRejection|Unhandled promise rejection|Uncaught \(in promise\)/i,
    title: 'Unhandled promise rejection',
    why: 'A Promise failed and nothing awaited it or attached a `.catch()`. The real error is the reason printed with it.',
    fix: [
      'Find the async call that is not awaited (fire-and-forget calls inside loops and event handlers are common).',
      'Wrap awaited calls in try/catch where you can handle the failure.',
      'Add a top-level `process.on("unhandledRejection")` logger in Node to see where it came from.',
      'In `forEach(async …)` the promises are never awaited: use `for…of` or `Promise.all(arr.map(…))`.',
    ],
  },
  {
    re: /ECONNREFUSED/,
    title: 'Connection refused (ECONNREFUSED)',
    why: 'Nothing is listening on that host and port, or a firewall actively rejected the connection.',
    fix: [
      'Is the service actually running? Check its logs and that it started without error.',
      'Right port? Compare the port in the error with the one the server prints at startup.',
      '`localhost` inside a Docker container is the container itself: use the service name (Compose) or `host.docker.internal`.',
      'IPv4 vs IPv6: Node 17+ resolves `localhost` to `::1` first. Use `127.0.0.1` or make the server listen on both.',
      'The service binds to 127.0.0.1 only but you connect from another machine/container: bind to 0.0.0.0.',
    ],
  },
  {
    re: /EADDRINUSE|address already in use|Only one usage of each socket address|port is already allocated/i,
    title: 'Port already in use',
    why: 'Another process (often an old instance of the same app) is already listening on that port.',
    fix: [
      'Find it: `lsof -i :PORT` (macOS/Linux) or `netstat -ano | findstr :PORT` then `taskkill /PID <pid> /F` (Windows).',
      "A previous dev server or a crashed process that didn't exit; a Docker container publishing the same port (`docker ps`).",
      'Change the port with an env variable, e.g. `PORT=3001`.',
    ],
  },
  {
    re: /ETIMEDOUT|ESOCKETTIMEDOUT|timed? ?out|TimeoutError|SocketTimeoutException|context deadline exceeded|Read timed out|ConnectTimeout/i,
    title: 'Timeout',
    why: 'The other side did not answer in time: it is slow, overloaded, or packets are being dropped (firewall, VPN, wrong network).',
    fix: [
      'Can you reach the host at all? `curl -v`, `nc -vz host port`, `Test-NetConnection host -Port N`.',
      'Corporate proxy or VPN: does this tool honour HTTP(S)_PROXY / NO_PROXY?',
      'Firewall / security group silently dropping traffic (timeouts, not refusals, are the sign of a DROP rule).',
      'Slow query or upstream: check server-side timings; raise the client timeout only after that.',
      'Connection pool exhausted: requests wait for a free connection, then time out.',
    ],
  },
  {
    re: /ENOTFOUND|getaddrinfo|Name or service not known|nodename nor servname|No such host is known|UnknownHostException|Temporary failure in name resolution|EAI_AGAIN/i,
    title: 'DNS lookup failed',
    why: 'The hostname could not be resolved to an IP address.',
    fix: [
      'Typo in the hostname, or a protocol/path accidentally included in a host-only setting (`https://` in DB_HOST).',
      "VPN needed for an internal hostname, or the corporate DNS isn't reachable.",
      'Inside Docker: service names only resolve on the same Compose network.',
      'Check with `nslookup host` / `Resolve-DnsName host`.',
    ],
  },
  {
    re: /ECONNRESET|socket hang up|Connection reset by peer|forcibly closed by the remote host|EPIPE|Broken pipe/i,
    title: 'Connection reset',
    why: 'The other side (or something in between) closed the connection abruptly.',
    fix: [
      'The server crashed or restarted mid-request: check its logs at that time.',
      "Keep-alive mismatch: the server closed an idle pooled connection that the client reused. Lower the client's idle timeout below the server's.",
      'A proxy or load balancer cut a long request (check its timeout).',
      'Speaking HTTP to an HTTPS port or the reverse.',
      'Request body larger than the server allows.',
    ],
  },
  {
    re: /ENOENT|No such file or directory|FileNotFoundError|FileNotFoundException|Could not find file|cannot find the (file|path) specified/i,
    title: 'File or directory not found',
    why: 'The path does not exist from where the process is running.',
    fix: [
      'Relative paths resolve against the current working directory, not the source file. Print `process.cwd()` / `os.getcwd()`.',
      'Build the path from the script location: `path.join(__dirname, …)` / `Path(__file__).parent`.',
      'Case sensitivity: works on Windows/macOS, fails on Linux/CI/Docker.',
      'File not copied into the Docker image or the build output.',
      'If the missing "file" is a command (spawn ENOENT), the program isn\'t installed or not on PATH.',
    ],
  },
  {
    re: /EACCES|EPERM|Permission denied|PermissionError|Access to the path .* is denied|UnauthorizedAccessException|Operation not permitted/i,
    title: 'Permission denied',
    why: "The process's user is not allowed to read, write or execute that file, or to bind that port.",
    fix: [
      'Check ownership and mode: `ls -l` (see the chmod tool).',
      'Ports below 1024 need root on Linux: use a higher port.',
      'Files created by a root container are not writable by your user: fix with `chown` or run the container as your UID.',
      'Windows: the file is open in another program, or blocked by antivirus.',
      'Missing execute bit on a script: `chmod +x script.sh`.',
      'npm global installs: use a version manager (nvm) instead of sudo.',
    ],
  },
  {
    re: /EMFILE|Too many open files/i,
    title: 'Too many open files',
    why: 'The process hit its limit on open file handles or sockets.',
    fix: [
      'Something opens files/sockets without closing them (streams, HTTP responses whose body is never read).',
      'Raise the limit: `ulimit -n 65536`.',
      'File watchers on large folders: exclude node_modules / build output.',
    ],
  },
  {
    re: /ENOSPC|No space left on device/i,
    title: 'No space left on device',
    why: 'The disk is full, or (for file watchers) the inotify watch limit was reached.',
    fix: [
      "`df -h` and `du -sh * | sort -h` to find what's big.",
      'Docker: `docker system df`, then `docker system prune`.',
      'For watchers: `sudo sysctl fs.inotify.max_user_watches=524288`.',
    ],
  },
  {
    re: /Cannot find module|Module not found|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|No module named|ImportError: cannot import name|Could not resolve/i,
    title: 'Module not found',
    why: 'The import could not be resolved.',
    fix: [
      'Installed? Run the install (`npm ci`, `pip install -r requirements.txt`) in the same environment you run from.',
      'Python: is the right virtualenv active? `which python` / `python -m pip …`.',
      'Relative import path wrong, or file extension needed (ES modules in Node require `./file.js`).',
      'Case mismatch in the file name (works locally on Windows/macOS, fails on Linux).',
      'Path alias (`@/…`) configured for TypeScript but not for the bundler/test runner, or the reverse.',
      'Python "cannot import name": circular import, or the name moved in a newer version.',
    ],
  },
  {
    re: /ERR_REQUIRE_ESM|require\(\) of ES Module|Cannot use import statement outside a module|exports is not defined in ES module scope/i,
    title: 'CommonJS / ES module mismatch',
    why: 'An ES module was loaded with `require`, or `import` was used in a file Node treats as CommonJS.',
    fix: [
      'Add `"type": "module"` to package.json, or rename files to `.mjs`/`.cjs`.',
      "Use dynamic `await import('pkg')` from CommonJS.",
      'Pin the previous major version of the dependency if it went ESM-only.',
      'Check the TypeScript `module` / `moduleResolution` settings match how you run the code.',
    ],
  },
  {
    re: /Hydration failed|did not match.*server|Text content does not match server-rendered HTML|hydration mismatch/i,
    title: 'Hydration mismatch (SSR)',
    why: 'The HTML rendered on the server differs from the first client render.',
    fix: [
      'Values that differ per render: `Date.now()`, `Math.random()`, locale-formatted dates, `window` checks.',
      'Move browser-only logic into `useEffect` / `onMounted`.',
      'Invalid HTML nesting (a `<div>` inside a `<p>`, nested `<a>`) gets fixed by the browser and no longer matches.',
      'Browser extensions that inject attributes can also trigger it.',
    ],
  },
  {
    re: /Too many re-renders|Maximum update depth exceeded/i,
    title: 'Render loop (React)',
    why: 'A state update keeps triggering another render.',
    fix: [
      'Calling a setter during render: `onClick={setX(1)}` instead of `onClick={() => setX(1)}`.',
      'An effect that sets state that is in its own dependency array.',
      'Objects/arrays/functions created inline in the dependency list change every render: memoize them.',
    ],
  },
  {
    re: /Invalid hook call|Rendered (more|fewer) hooks than/i,
    title: 'Invalid hook call (React)',
    why: 'Hooks were called conditionally, outside a component, or two copies of React are loaded.',
    fix: [
      'Call hooks only at the top level of components/custom hooks, never inside if/loops/after an early return.',
      '`npm ls react` to find duplicate React copies (common with linked packages).',
    ],
  },
  {
    re: /CORS|Access-Control-Allow-Origin|blocked by CORS policy|preflight/i,
    title: 'Blocked by CORS',
    why: 'The browser refused to give your page the response because the server did not allow your origin. The request often did reach the server.',
    fix: [
      'CORS is fixed on the server (or a proxy), not in the client code.',
      'The server must answer the OPTIONS preflight with Access-Control-Allow-Origin/-Methods/-Headers.',
      'With credentials (cookies), Allow-Origin cannot be `*` and Allow-Credentials must be true.',
      'A 401/404/500 from the server often shows up as a CORS error because the error response lacks the headers: check the Network tab.',
      "In development, use the dev server's proxy so the call is same-origin.",
    ],
  },
  {
    re: /Mixed Content/i,
    title: 'Mixed content',
    why: 'An HTTPS page tried to load something over plain HTTP.',
    fix: [
      'Use https:// URLs (or protocol-relative / relative URLs).',
      'Behind a TLS-terminating proxy, make the app trust X-Forwarded-Proto so it builds https links.',
    ],
  },
  {
    re: /heap out of memory|JavaScript heap|OutOfMemoryError|MemoryError|out of memory|OOMKilled|Killed\s*$|exit code 137|Cannot allocate memory/im,
    title: 'Out of memory',
    why: 'The process used more memory than it (or its container) is allowed to.',
    fix: [
      'Exit code 137 / OOMKilled: the container limit was hit. Raise the limit or reduce usage.',
      'Node: `NODE_OPTIONS=--max-old-space-size=4096` for big builds.',
      'Java: check `-Xmx`, and "GC overhead limit exceeded" means it is nearly out.',
      'Loading a whole file or query result into memory: stream or paginate.',
      'Leaks: caches without limits, listeners never removed, growing global arrays. Take a heap snapshot.',
    ],
  },
  {
    re: /self[- ]signed certificate|unable to verify the first certificate|UNABLE_TO_GET_ISSUER_CERT|CERT_HAS_EXPIRED|certificate verify failed|SSLHandshakeException|PKIX path building failed|x509: certificate|SSL routines|ERR_CERT|The remote certificate is invalid/i,
    title: 'TLS / certificate problem',
    why: "The client does not trust the server's certificate (self-signed, corporate proxy, missing intermediate, expired, or wrong hostname).",
    fix: [
      'Corporate TLS-inspecting proxy: add your company root CA. Node: `NODE_EXTRA_CA_CERTS=/path/ca.pem`. Python: `REQUESTS_CA_BUNDLE`/`SSL_CERT_FILE`. Java: import into the truststore with keytool. Git: `http.sslCAInfo`.',
      'Missing intermediate on the server: it must send the full chain.',
      'Expired or not yet valid: check dates (and the machine clock). Paste the cert into the Certificate tool.',
      "Hostname mismatch: the name you connect to must be in the certificate's SAN list.",
      'Avoid turning verification off (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `verify=False`) except as a one-off test.',
    ],
  },
  // ---------- Python ----------
  {
    re: /KeyError/,
    title: 'KeyError (Python)',
    why: "A dict was indexed with a key it doesn't have.",
    fix: [
      'Use `d.get(key, default)` when the key is optional.',
      'Print `d.keys()`: watch for case, whitespace, int vs str keys ("1" vs 1).',
      'pandas: the column name has stray spaces or different case: `df.columns.str.strip()`.',
    ],
  },
  {
    re: /AttributeError: '?NoneType'? object has no attribute/,
    title: "'NoneType' has no attribute",
    why: 'A variable is None where you expected an object, usually because a function returned nothing.',
    fix: [
      'Functions without a `return` return None. In-place methods like `list.sort()` return None.',
      'A regex `re.match` / `dict.get` / ORM `.first()` found nothing.',
      'Check the line in the last frame: the object on the left of the dot is None.',
    ],
  },
  {
    re: /AttributeError/,
    title: 'AttributeError (Python)',
    why: "The object doesn't have that attribute or method.",
    fix: [
      'Check the type: `print(type(x))`.',
      'A local file named like a library (`json.py`, `requests.py`) shadows the real module.',
      'API changed between library versions.',
    ],
  },
  {
    re: /TypeError: .*(NoneType|not subscriptable|unsupported operand|takes \d+ positional|missing \d+ required|can only concatenate|must be str|not iterable)/,
    title: 'TypeError (Python)',
    why: 'An operation got a value of the wrong type.',
    fix: [
      '"not subscriptable": you indexed None or a function (`f[0]` instead of `f()[0]`).',
      '"takes N positional arguments": forgot `self`, or calling an instance method on the class.',
      '"can only concatenate str": use an f-string or `str(x)`.',
      '"not iterable": looping over None or an int.',
    ],
  },
  {
    re: /IndentationError|TabError/,
    title: 'Indentation error (Python)',
    why: 'Inconsistent indentation, often tabs mixed with spaces.',
    fix: ['Convert tabs to spaces in your editor.', 'Paste the code into the Text inspector to see tabs vs spaces.'],
  },
  {
    re: /UnicodeDecodeError|UnicodeEncodeError|codec can't (de|en)code|charmap/i,
    title: 'Text encoding error',
    why: 'Bytes were decoded with the wrong encoding (often Windows cp1252 vs UTF-8).',
    fix: [
      'Pass `encoding="utf-8"` to `open()`.',
      'Windows consoles: `set PYTHONUTF8=1`.',
      'A UTF-8 BOM at the start of a file: use `utf-8-sig`. The Text inspector shows BOMs.',
    ],
  },
  {
    re: /IndexError|ArrayIndexOutOfBoundsException|IndexOutOfRangeException|index out of range|StringIndexOutOfBounds|IndexOutOfBoundsException/i,
    title: 'Index out of range',
    why: 'An index past the end of a list/array/string (or negative where not allowed).',
    fix: [
      'Empty collections: check length before `[0]`.',
      'Off-by-one: `<=` instead of `<` in a loop bound.',
      'Modifying a list while iterating over it.',
    ],
  },
  {
    re: /RuntimeError: dictionary changed size during iteration|ConcurrentModificationException|Collection was modified/i,
    title: 'Collection modified while iterating',
    why: 'Items were added or removed from a collection while looping over it.',
    fix: [
      'Iterate over a copy: `for k in list(d)` / `new ArrayList<>(list)`.',
      'Java: use `Iterator.remove()` or `removeIf`.',
      'Collect changes and apply them after the loop.',
    ],
  },
  {
    re: /django\.db\.utils|OperationalError: no such table|relation ".+" does not exist|Table '.+' doesn't exist|Invalid object name/i,
    title: 'Table does not exist',
    why: 'The database schema is behind the code, or you are connected to a different database than you think.',
    fix: [
      'Run migrations (`migrate`, `prisma migrate`, `flyway migrate`…).',
      'Print the connection string the app actually uses (env var overrides!).',
      'PostgreSQL: unquoted names fold to lower case; check the schema/search_path.',
    ],
  },
  // ---------- Java / Kotlin / JVM ----------
  {
    re: /NullPointerException|NullReferenceException|Object reference not set to an instance/,
    title: 'Null reference',
    why: 'A method or field was used on a null reference.',
    fix: [
      'Newer JVMs print "because X is null" in the message: that names the culprit.',
      'The top frame in your code is where it happened; the null value usually came from a method call or an injected/autowired field.',
      'Spring: a bean created with `new` instead of being injected has null dependencies.',
      '.NET: enable nullable reference types to catch these at compile time.',
    ],
  },
  {
    re: /ClassNotFoundException|NoClassDefFoundError|NoSuchMethodError|NoSuchFieldError|AbstractMethodError|IncompatibleClassChangeError/,
    title: 'Classpath / dependency version conflict',
    why: 'A class or method present at compile time is missing or different at runtime, usually because two versions of a library are on the classpath.',
    fix: [
      '`mvn dependency:tree` or `gradle dependencies` to find duplicates.',
      'Exclude the older transitive version or align versions with a BOM.',
      'Clean build: stale classes in target/ or build/.',
    ],
  },
  {
    re: /UnsupportedClassVersionError|class file version|has been compiled by a more recent version/,
    title: 'Compiled for a newer Java version',
    why: 'The class was built with a newer JDK than the one running it.',
    fix: [
      'Class file 61 = Java 17, 65 = Java 21, 55 = Java 11, 52 = Java 8.',
      'Check `java -version` and JAVA_HOME, or set the compiler target (`--release`).',
    ],
  },
  {
    re: /ClassCastException|InvalidCastException|cannot be cast to/,
    title: 'Invalid cast',
    why: "An object was cast to a type it isn't.",
    fix: [
      'Deserialised JSON gives maps/lists, not your class, without type info.',
      'Two class loaders loading the same class (common in app servers / dev reloaders).',
    ],
  },
  {
    re: /NumberFormatException|FormatException|ValueError: invalid literal for int|could not convert string to float|NaN/i,
    title: 'Could not parse a number',
    why: 'A string that is not a valid number was parsed as one.',
    fix: [
      'Trim whitespace and check for empty strings.',
      'Locale decimal separators ("1,5" vs "1.5") and thousands separators.',
      'Hidden characters (non-breaking space, BOM): paste the value into the Text inspector.',
    ],
  },
  {
    re: /BeanCreationException|UnsatisfiedDependencyException|NoSuchBeanDefinitionException|No qualifying bean/,
    title: 'Spring could not create a bean',
    why: 'Dependency injection failed at startup. The useful message is in the last "Caused by".',
    fix: [
      'Read the deepest "Caused by" line (shown as root cause here).',
      'Class not annotated (`@Service`, `@Component`) or outside the component-scan package.',
      'Two beans of the same type: add `@Primary` or `@Qualifier`.',
      'A missing property: check application.yml and active profiles.',
    ],
  },
  {
    re: /LazyInitializationException|could not initialize proxy - no Session/,
    title: 'Hibernate lazy loading outside a session',
    why: 'A lazy relation was accessed after the transaction/session closed.',
    fix: [
      'Fetch what you need in the query (`JOIN FETCH`, entity graph).',
      'Map to a DTO inside the transactional method.',
    ],
  },
  {
    re: /Deadlock|deadlock detected|lock wait timeout|could not obtain lock/i,
    title: 'Deadlock / lock timeout',
    why: "Two transactions waited on each other's locks, or one waited too long.",
    fix: [
      'Access tables/rows in the same order in every transaction.',
      'Keep transactions short: no network calls inside them.',
      'Add indexes so updates lock fewer rows.',
      "Retry deadlock victims (they're safe to retry).",
    ],
  },
  // ---------- .NET ----------
  {
    re: /InvalidOperationException: Sequence contains no (matching )?element/,
    title: 'Sequence contains no elements (.NET)',
    why: '`First()` / `Single()` found nothing.',
    fix: ['Use `FirstOrDefault()` and handle null.', '`Single()` also throws if there is more than one match.'],
  },
  {
    re: /Unable to resolve service for type|Cannot consume scoped service/,
    title: '.NET dependency injection',
    why: 'A service was not registered, or a scoped service was injected into a singleton.',
    fix: [
      'Register it in Program.cs: `builder.Services.AddScoped<IFoo, Foo>()`.',
      'A singleton cannot depend on a scoped service: create a scope or change lifetimes.',
    ],
  },
  {
    re: /DbUpdateException|DbUpdateConcurrencyException/,
    title: 'EF Core save failed',
    why: 'SaveChanges failed; the inner exception has the database error.',
    fix: [
      'Read the inner exception (constraint name, column).',
      'Concurrency: the row changed since it was loaded. Reload and retry.',
    ],
  },
  // ---------- Go / Rust ----------
  {
    re: /invalid memory address or nil pointer dereference/,
    title: 'Nil pointer dereference (Go)',
    why: 'A nil pointer, map or interface was used.',
    fix: [
      'Check the error returned alongside the value: `if err != nil { return }` before using the value.',
      'Maps must be created with `make` before writing.',
      'Struct fields that are pointers default to nil.',
    ],
  },
  {
    re: /all goroutines are asleep - deadlock/,
    title: 'Goroutine deadlock (Go)',
    why: 'Every goroutine is blocked, usually on a channel nobody sends to or reads from.',
    fix: [
      'Unbuffered channel send with no receiver running.',
      '`wg.Wait()` with a missing `wg.Done()`.',
      'Ranging over a channel that is never closed.',
    ],
  },
  {
    re: /concurrent map (read and map write|writes)/,
    title: 'Concurrent map access (Go)',
    why: 'A map was written from several goroutines without a lock.',
    fix: ['Guard it with `sync.Mutex`/`RWMutex` or use `sync.Map`.', 'Run tests with `-race`.'],
  },
  {
    re: /called `(Option|Result)::unwrap\(\)` on a `(None|Err)/,
    title: 'unwrap() on None / Err (Rust)',
    why: 'An Option was None or a Result was Err and the code unwrapped it.',
    fix: ['Use `?`, `match`, `if let`, or `.unwrap_or(…)`.', '`RUST_BACKTRACE=1` for the full trace.'],
  },
  {
    re: /borrow of moved value|cannot borrow .* as mutable|does not live long enough/,
    title: 'Rust borrow checker',
    why: 'The code uses a value after moving it, or breaks borrowing rules.',
    fix: [
      'Clone if a copy is fine, or borrow (`&x`) instead of moving.',
      'Limit the scope of a mutable borrow before borrowing again.',
    ],
  },
  // ---------- databases ----------
  {
    re: /duplicate key value violates unique constraint|Duplicate entry|UNIQUE constraint failed|23505|Violation of (UNIQUE KEY|PRIMARY KEY) constraint|ORA-00001/i,
    title: 'Unique constraint violation',
    why: 'An insert/update would create a duplicate value in a unique column or primary key.',
    fix: [
      'Use an upsert (`ON CONFLICT … DO UPDATE`, `ON DUPLICATE KEY UPDATE`, `MERGE`).',
      'Retries of the same request: make the operation idempotent.',
      'PostgreSQL sequence out of sync after a manual import: `SELECT setval(…, max(id))`.',
    ],
  },
  {
    re: /violates foreign key constraint|FOREIGN KEY constraint failed|a foreign key constraint fails|23503|ORA-02291|ORA-02292/i,
    title: 'Foreign key violation',
    why: "The row references a parent that doesn't exist, or you are deleting a parent that still has children.",
    fix: [
      'Insert the parent first (check insert order in seed scripts).',
      'Delete children first or use ON DELETE CASCADE where it makes sense.',
    ],
  },
  {
    re: /violates not-null constraint|cannot be null|NOT NULL constraint failed|23502|ORA-01400/i,
    title: 'NOT NULL violation',
    why: 'A required column got no value.',
    fix: [
      'Check the mapping/DTO sets that field.',
      'New NOT NULL column without a default on a table with rows: add a default or backfill first.',
    ],
  },
  {
    re: /password authentication failed|Access denied for user|Login failed for user|ORA-01017|authentication failed/i,
    title: 'Database login failed',
    why: 'Wrong user/password, or the user may not connect from this host.',
    fix: [
      'Print (masked) which credentials the app actually loaded: env vars, .env files and config profiles override each other.',
      'Special characters in the password need URL-encoding inside a connection string.',
      "PostgreSQL: check pg_hba.conf; MySQL: the user's allowed host (`user@'%'`).",
    ],
  },
  {
    re: /too many (connections|clients)|remaining connection slots are reserved|connection pool|Timeout expired.*pool|HikariPool.*Connection is not available/i,
    title: 'Connection pool / connection limit exhausted',
    why: 'All database connections are in use.',
    fix: [
      'Connections not released: close/dispose them (use try-with-resources / `using` / context managers).',
      "Pool size × number of app instances is larger than the database's max_connections.",
      'Long transactions holding connections: find them with `pg_stat_activity`.',
      'Serverless functions: use a pooler (PgBouncer, RDS Proxy).',
    ],
  },
  {
    re: /syntax error at or near|You have an error in your SQL syntax|Incorrect syntax near|ORA-00933|ORA-00936|42601/i,
    title: 'SQL syntax error',
    why: 'The database could not parse the query.',
    fix: [
      'Paste it into the SQL tool to format it and spot unbalanced quotes/parentheses.',
      'A reserved word used as a column name (user, order, group): quote it.',
      'String concatenation built an invalid query: use parameters (also prevents SQL injection).',
    ],
  },
  // ---------- HTTP / auth ----------
  {
    re: /\b401\b|Unauthorized|invalid_token|jwt expired|TokenExpiredError|token (is )?expired/i,
    title: '401 Unauthorized',
    why: 'No valid credentials were sent, or the token is expired or signed with a different key.',
    fix: [
      'Paste the token into the JWT tool: check `exp`, `aud`, `iss`.',
      'Header format: `Authorization: Bearer <token>` (one space, no quotes).',
      'Clock skew between servers can make fresh tokens look expired or not yet valid.',
    ],
  },
  {
    re: /\b403\b|Forbidden|AccessDenied|insufficient_scope/i,
    title: '403 Forbidden',
    why: 'You are authenticated but not allowed to do this.',
    fix: [
      'Missing role/scope/permission for this user or token.',
      'CSRF token missing on a form POST.',
      'Cloud storage: bucket policy / IAM role, or a WAF rule blocking the request.',
    ],
  },
  {
    re: /\b413\b|Payload Too Large|Request Entity Too Large|client_max_body_size|maxRequestLength/i,
    title: '413 Payload too large',
    why: 'The request body is larger than a server or proxy allows.',
    fix: ['nginx: `client_max_body_size`; Express: `express.json({ limit })`; IIS: `maxAllowedContentLength`.'],
  },
  {
    re: /\b502\b|Bad Gateway/i,
    title: '502 Bad Gateway',
    why: 'A proxy/load balancer could not get a valid response from the app behind it.',
    fix: [
      "The app crashed or isn't listening on the port the proxy points to.",
      'The app listens on 127.0.0.1 inside a container: bind to 0.0.0.0.',
      "Check the proxy's error log, then the app's.",
    ],
  },
  {
    re: /\b504\b|Gateway Time-?out/i,
    title: '504 Gateway Timeout',
    why: "The app behind the proxy took longer than the proxy's timeout.",
    fix: [
      'Find the slow part (query, upstream call).',
      'Move long work to a background job and poll for the result.',
      'Raise proxy timeouts only as a stopgap.',
    ],
  },
  {
    re: /\b429\b|Too Many Requests|rate limit/i,
    title: '429 Rate limited',
    why: 'Too many requests in a time window.',
    fix: ['Honour the `Retry-After` header; back off exponentially with jitter.', 'Cache responses; batch requests.'],
  },
  // ---------- tooling / infra ----------
  {
    re: /npm ERR! code ERESOLVE|unable to resolve dependency tree|peer dep/i,
    title: 'npm peer dependency conflict',
    why: 'Two packages want incompatible versions of a shared dependency.',
    fix: [
      'Read which package wants which version in the message.',
      'Upgrade the package that is behind, or use `overrides` in package.json.',
      '`--legacy-peer-deps` installs anyway (the conflict is still there).',
    ],
  },
  {
    re: /EINTEGRITY|integrity checksum failed|sha512-.* integrity/i,
    title: 'npm integrity check failed',
    why: "A cached or locked package doesn't match its checksum.",
    fix: [
      '`npm cache verify`, then delete node_modules and reinstall.',
      'Lock file edited by hand or merged badly: regenerate it.',
    ],
  },
  {
    re: /node-gyp|gyp ERR|MSBuild.*not found|Python is not set from command line/i,
    title: 'Native module build failed (node-gyp)',
    why: 'A dependency compiles native code and the build toolchain is missing or the Node version is too new for it.',
    fix: [
      'Windows: install "Desktop development with C++" (Visual Studio Build Tools) and Python.',
      'Prefer a package version with prebuilt binaries for your Node version.',
      'Use the Node LTS version the package supports.',
    ],
  },
  {
    re: /CRLF|\\r: command not found|\$'\\r'|bad interpreter: .*\^M|\/bin\/(ba)?sh\^M/i,
    title: 'Windows line endings in a script',
    why: 'A shell script has CRLF line endings, so Linux sees a stray \\r.',
    fix: [
      'Convert to LF: `dos2unix file.sh` or change line endings in your editor.',
      'Add `*.sh text eol=lf` to .gitattributes.',
      'The Text inspector shows CR characters.',
    ],
  },
  {
    re: /exec format error/i,
    title: 'Exec format error',
    why: 'A binary or image was built for another CPU architecture (arm64 vs amd64), or a script lacks a shebang.',
    fix: [
      'Docker on Apple Silicon: build with `--platform linux/amd64` or publish multi-arch images.',
      'Add `#!/bin/sh` (or bash) at the top of the script.',
    ],
  },
  {
    re: /CrashLoopBackOff|Back-off restarting failed container/i,
    title: 'Kubernetes CrashLoopBackOff',
    why: 'The container keeps exiting and Kubernetes keeps restarting it.',
    fix: [
      "`kubectl logs <pod> --previous` shows the crashed run's output.",
      '`kubectl describe pod` shows the exit code: 137 = OOMKilled / killed, 1 = app error, 127 = command not found.',
      'Failing liveness probe restarts a healthy-but-slow app: raise initialDelaySeconds.',
    ],
  },
  {
    re: /ImagePullBackOff|ErrImagePull|pull access denied|manifest unknown|repository does not exist/i,
    title: 'Image pull failed',
    why: 'The image name/tag is wrong or the registry needs credentials.',
    fix: [
      'Check the exact image:tag exists in the registry.',
      'Private registry: `imagePullSecrets` (k8s) or `docker login`.',
      'Architecture: the tag may lack your platform.',
    ],
  },
  {
    re: /CONFLICT \(content\)|Automatic merge failed|<<<<<<< |merge conflict/i,
    title: 'Git merge conflict',
    why: 'Both branches changed the same lines.',
    fix: [
      'Edit each `<<<<<<<`/`=======`/`>>>>>>>` block to the final content, `git add` the file, then `git commit` (or `git rebase --continue`).',
      'Abort and start over: `git merge --abort` / `git rebase --abort`.',
      'Take one side entirely: `git checkout --ours file` or `--theirs file`.',
      'See Cheat sheets → Git rescue.',
    ],
  },
  {
    re: /rejected.*non-fast-forward|Updates were rejected because the (tip|remote)|failed to push some refs/i,
    title: 'Git push rejected',
    why: "The remote branch has commits you don't have.",
    fix: ['`git pull --rebase` then push again.', 'Only force-push your own branch, and prefer `--force-with-lease`.'],
  },
  {
    re: /detached HEAD/i,
    title: 'Git detached HEAD',
    why: "You checked out a commit/tag, not a branch. New commits won't belong to a branch.",
    fix: ['Keep work: `git switch -c new-branch`.', 'Lost commits are in `git reflog`.'],
  },
  {
    re: /Permission denied \(publickey\)|Host key verification failed/i,
    title: 'SSH authentication failed',
    why: "The server did not accept your SSH key, or its host key isn't trusted yet.",
    fix: [
      '`ssh -T git@github.com` / `ssh -v host` to see which key is offered.',
      'Add the key to the agent: `ssh-add ~/.ssh/id_ed25519`.',
      'Behind a firewall that blocks port 22: use HTTPS or ssh.github.com port 443.',
    ],
  },
  {
    re: /Segmentation fault|SIGSEGV|exit code 139|core dumped|Access violation|0xC0000005/i,
    title: 'Segmentation fault / access violation',
    why: "Native code read or wrote memory it doesn't own.",
    fix: [
      'Native modules built for a different runtime version: rebuild them.',
      'Run under a debugger (gdb, lldb, WinDbg) or with sanitizers to see where.',
      'Stack overflow in native code can also show up as a segfault.',
    ],
  },
  {
    re: /exit code 143|SIGTERM/i,
    title: 'Terminated (SIGTERM / 143)',
    why: 'The process was asked to stop, usually by an orchestrator during a deploy/scale-down or a failing health check.',
    fix: [
      'Handle SIGTERM: stop accepting work and finish in-flight requests.',
      'Check liveness probes and deploy events at that time.',
    ],
  },
  {
    re: /exit code 127|command not found|is not recognized as an internal or external command/i,
    title: 'Command not found (127)',
    why: "The program isn't installed or isn't on PATH in that environment.",
    fix: [
      'Install it in the image/runner, or use its full path.',
      'npm scripts: run local bins via `npx`.',
      'Windows: reopen the terminal after installing so PATH reloads.',
    ],
  },
  {
    re: /exit code 126/i,
    title: 'Not executable (126)',
    why: "The file was found but can't be executed.",
    fix: ['`chmod +x file`; check the shebang and line endings.'],
  },
  {
    re: /Cannot connect to the Docker daemon|docker daemon (is not )?running|error during connect/i,
    title: 'Docker daemon not reachable',
    why: "The Docker engine isn't running or you lack permission to its socket.",
    fix: [
      'Start Docker Desktop / `sudo systemctl start docker`.',
      'Linux: add yourself to the `docker` group, then log out and in.',
    ],
  },
];
