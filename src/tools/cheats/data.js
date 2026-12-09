/* Cheat sheet content: { id: [title, [[task, command, note?], …]] }. Commands use <placeholders>. */
export const SHEETS = {
  git: [
    'Git rescue',
    [
      ['Undo the last commit, keep the changes staged', 'git reset --soft HEAD~1'],
      ['Undo the last commit and unstage, keep the files', 'git reset HEAD~1'],
      [
        'Throw away the last commit completely',
        'git reset --hard HEAD~1',
        'Destructive. The commit is still in `git reflog` for a while.',
      ],
      [
        'Fix the last commit message',
        'git commit --amend -m "<new message>"',
        'Only if not pushed yet (or force-push your own branch).',
      ],
      ['Add a forgotten file to the last commit', 'git add <file>\ngit commit --amend --no-edit'],
      ['Unstage a file', 'git restore --staged <file>'],
      ['Discard local changes to a file', 'git restore <file>'],
      [
        'Discard ALL local changes and untracked files',
        'git reset --hard && git clean -fd',
        'Destructive. `git clean -nd` first to preview.',
      ],
      [
        'I committed to the wrong branch (main)',
        'git branch <new-branch>\ngit reset --hard origin/main\ngit switch <new-branch>',
      ],
      [
        'Move the last commit to another existing branch',
        'git switch <other-branch>\ngit cherry-pick main\ngit switch main\ngit reset --hard HEAD~1',
      ],
      ['Find "lost" commits (after a reset, rebase, deleted branch)', 'git reflog\ngit switch -c rescued <sha>'],
      [
        'Undo a commit that is already pushed (safe)',
        'git revert <sha>',
        'Creates a new commit that reverses it. History stays intact.',
      ],
      [
        'Abort a merge / rebase / cherry-pick in progress',
        'git merge --abort\ngit rebase --abort\ngit cherry-pick --abort',
      ],
      [
        'Resolve a conflict with one side',
        'git checkout --ours <file>    # keep your version\ngit checkout --theirs <file>  # keep the incoming version\ngit add <file>',
        'During a rebase, "ours" and "theirs" are swapped.',
      ],
      ['Continue after fixing conflicts', 'git add <files>\ngit rebase --continue   # or: git merge --continue'],
      [
        'Pull without a merge commit',
        'git pull --rebase',
        'Make it the default: `git config --global pull.rebase true`',
      ],
      [
        'Force-push your own branch safely',
        'git push --force-with-lease',
        'Refuses if someone else pushed in the meantime.',
      ],
      ['Stash work, switch, come back', 'git stash push -u -m "<note>"\ngit stash list\ngit stash pop'],
      [
        'Squash the last N commits',
        'git rebase -i HEAD~<N>',
        'Change "pick" to "squash" (or "s") on all but the first.',
      ],
      [
        'Which commit broke it?',
        'git bisect start\ngit bisect bad\ngit bisect good <known-good-sha>\n# test, then: git bisect good / git bisect bad\ngit bisect reset',
      ],
      ['Who changed this line and when', 'git blame -L <start>,<end> <file>\ngit log -L <start>,<end>:<file>'],
      ['Search all commits for a string', 'git log -S "<text>" --oneline\ngit grep "<text>" $(git rev-list --all)'],
      [
        'Rename the current branch (also on the remote)',
        'git branch -m <new-name>\ngit push origin -u <new-name>\ngit push origin --delete <old-name>',
      ],
      ['Delete merged local branches', 'git branch --merged main | grep -v "main" | xargs git branch -d'],
      ['Stop tracking a file but keep it locally', 'git rm --cached <file>\necho "<file>" >> .gitignore'],
      [
        'Remove a secret from history',
        'git filter-repo --path <file> --invert-paths',
        'Then rotate the secret anyway: it was exposed. Needs `pip install git-filter-repo`.',
      ],
      [
        'Fix line-ending noise (CRLF/LF)',
        'git config --global core.autocrlf input   # macOS/Linux\ngit config --global core.autocrlf true    # Windows\ngit add --renormalize .',
      ],
      ['Sync a fork with upstream', 'git remote add upstream <url>\ngit fetch upstream\ngit rebase upstream/main'],
      ['Pretty log graph', 'git log --oneline --graph --decorate --all'],
      ['What will I push?', 'git log @{u}..HEAD --oneline\ngit diff @{u} --stat'],
    ],
  ],
  docker: [
    'Docker',
    [
      ['Running containers / all containers', 'docker ps\ndocker ps -a'],
      ["Follow a container's logs", 'docker logs -f --tail 200 <container>'],
      ['Shell into a running container', 'docker exec -it <container> sh   # or bash'],
      ['Debug a container that exits immediately', 'docker run -it --entrypoint sh <image>'],
      [
        'Why did it exit?',
        "docker inspect <container> --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.State.Error}}'",
        'Exit 137 + OOMKilled=true → memory limit.',
      ],
      ['Build and tag', 'docker build -t <name>:<tag> .'],
      ['Build for another CPU (Apple Silicon → amd64)', 'docker buildx build --platform linux/amd64 -t <name>:<tag> .'],
      [
        'Reach the host machine from a container',
        'host.docker.internal',
        'On Linux add `--add-host=host.docker.internal:host-gateway`.',
      ],
      ['Copy files in/out', 'docker cp <container>:/path/file ./file\ndocker cp ./file <container>:/path/'],
      [
        'Disk usage and cleanup',
        'docker system df\ndocker system prune            # stopped containers, dangling images\ndocker system prune -a --volumes  # everything unused (careful)',
      ],
      ['Compose: rebuild and start one service', 'docker compose up -d --build <service>'],
      ['Compose: logs for everything', 'docker compose logs -f --tail 100'],
      ['Compose: run a one-off command', 'docker compose run --rm <service> <command>'],
      ['Inspect the layers / why the image is big', 'docker history --no-trunc <image>'],
    ],
  ],
  k8s: [
    'Kubernetes',
    [
      [
        'What is failing?',
        'kubectl get pods -A | grep -v Running\nkubectl get events -A --sort-by=.lastTimestamp | tail -30',
      ],
      [
        'Why is a pod not starting?',
        'kubectl describe pod <pod> -n <ns>',
        'Read Events at the bottom: image pull, scheduling, probes, OOMKilled.',
      ],
      [
        'Logs (also of the previous crash)',
        'kubectl logs <pod> -n <ns> -c <container> --tail=200 -f\nkubectl logs <pod> -n <ns> --previous',
      ],
      ['Shell into a pod', 'kubectl exec -it <pod> -n <ns> -- sh'],
      ['Debug a pod without a shell', 'kubectl debug -it <pod> -n <ns> --image=busybox --target=<container>'],
      ['Port-forward to a service', 'kubectl port-forward svc/<service> 8080:80 -n <ns>'],
      [
        'Restart a deployment',
        'kubectl rollout restart deploy/<name> -n <ns>\nkubectl rollout status deploy/<name> -n <ns>',
      ],
      ['Roll back', 'kubectl rollout undo deploy/<name> -n <ns>'],
      ['Decode a secret', "kubectl get secret <name> -n <ns> -o jsonpath='{.data.<key>}' | base64 -d"],
      ['Resource usage', 'kubectl top pods -n <ns> --sort-by=memory\nkubectl top nodes'],
      [
        'Switch context / namespace',
        'kubectl config get-contexts\nkubectl config use-context <ctx>\nkubectl config set-context --current --namespace=<ns>',
      ],
      [
        'Test DNS / connectivity from inside the cluster',
        'kubectl run tmp --rm -it --image=busybox --restart=Never -- sh\n# then: nslookup <svc>.<ns>.svc.cluster.local ; wget -qO- http://<svc>:<port>',
      ],
    ],
  ],
  shell: [
    'Linux / macOS shell',
    [
      ['What is using port N?', 'lsof -i :<port>\nss -ltnp | grep <port>'],
      ['Kill it', 'kill <pid>       # polite\nkill -9 <pid>    # force'],
      ['Disk space: where did it go?', 'df -h\ndu -sh * | sort -h\ndu -ah . | sort -rh | head -20'],
      ['Find files', 'find . -name "*.log" -mtime -1\nfind . -type f -size +100M'],
      ['Search in files', 'grep -rn "<text>" --include="*.js" .\nrg "<text>"   # ripgrep, faster'],
      ['Follow a log, filtered', 'tail -f app.log | grep --line-buffered -i error'],
      ['Count lines matching per value', 'cut -d" " -f9 access.log | sort | uniq -c | sort -rn | head'],
      ['Pretty-print JSON from an API', "curl -s <url> | jq .\ncurl -s <url> | jq '.items[] | {id, name}'"],
      ['Check a TCP port is reachable', 'nc -vz <host> <port>'],
      [
        'Check TLS certificate of a server',
        'openssl s_client -connect <host>:443 -servername <host> </dev/null | openssl x509 -noout -dates -subject -issuer',
      ],
      [
        'SSH tunnel to a remote database',
        'ssh -N -L 5433:localhost:5432 <user>@<host>\n# then connect to localhost:5433',
      ],
      ['Run something in the background, survive logout', 'nohup <command> > out.log 2>&1 &'],
      ['Environment variables for one command', 'FOO=bar BAZ=1 <command>'],
      ['Repeat a command every 2 s', 'watch -n 2 <command>'],
      ['Make a script executable and fix CRLF', "chmod +x script.sh\nsed -i 's/\\r$//' script.sh"],
    ],
  ],
  powershell: [
    'Windows / PowerShell',
    [
      [
        'What is using port N?',
        'Get-NetTCPConnection -LocalPort <port> | Select-Object OwningProcess\nnetstat -ano | findstr :<port>',
      ],
      ['Kill a process', 'Stop-Process -Id <pid> -Force\ntaskkill /PID <pid> /F'],
      ['Find a process by name', 'Get-Process *<name>*'],
      ['Follow a log file', 'Get-Content app.log -Wait -Tail 50'],
      [
        'Search in files (grep)',
        'Select-String -Path *.log -Pattern "<text>"\nGet-ChildItem -Recurse -Include *.cs | Select-String "<text>"',
      ],
      [
        'Find large files',
        'Get-ChildItem -Recurse -File | Sort-Object Length -Descending | Select-Object -First 20 FullName, Length',
      ],
      ['Check a TCP port is reachable', 'Test-NetConnection <host> -Port <port>'],
      ['DNS lookup', 'Resolve-DnsName <host>'],
      [
        'Set an env var for this session / permanently',
        '$env:NAME = "value"\n[Environment]::SetEnvironmentVariable("NAME", "value", "User")',
      ],
      ['Show PATH one per line', '$env:Path -split ";"'],
      ['Which executable runs?', 'Get-Command <name> | Select-Object Source\nwhere.exe <name>'],
      ['Call an API and see JSON', 'Invoke-RestMethod <url> | ConvertTo-Json -Depth 10'],
      ['Allow local scripts to run', 'Set-ExecutionPolicy -Scope CurrentUser RemoteSigned'],
      ['Hash a file', 'Get-FileHash <file> -Algorithm SHA256'],
      ['Flush DNS cache', 'ipconfig /flushdns'],
      ['Enable long paths (git)', 'git config --system core.longpaths true'],
    ],
  ],
  postgres: [
    'PostgreSQL',
    [
      ['Connect', 'psql "postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require"'],
      [
        'psql: list / describe',
        '\\l    databases\n\\dt   tables\n\\d <table>   columns and indexes\n\\dn   schemas\n\\x    toggle expanded output',
      ],
      [
        'Running queries',
        "SELECT pid, now() - query_start AS duration, state, left(query, 80)\nFROM pg_stat_activity\nWHERE state <> 'idle'\nORDER BY duration DESC;",
      ],
      ['Cancel / kill a query', 'SELECT pg_cancel_backend(<pid>);\nSELECT pg_terminate_backend(<pid>);'],
      [
        'Who is blocking whom',
        'SELECT pid, pg_blocking_pids(pid) AS blocked_by, left(query, 60)\nFROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;',
      ],
      [
        'Biggest tables',
        'SELECT relname, pg_size_pretty(pg_total_relation_size(relid))\nFROM pg_catalog.pg_statio_user_tables\nORDER BY pg_total_relation_size(relid) DESC LIMIT 10;',
      ],
      [
        'Why is this query slow?',
        'EXPLAIN (ANALYZE, BUFFERS) <query>;',
        'Look for Seq Scan on big tables and big row-estimate mistakes.',
      ],
      [
        'Fix a sequence after importing rows',
        "SELECT setval(pg_get_serial_sequence('<table>', 'id'), (SELECT max(id) FROM <table>));",
      ],
      ['Dump and restore', 'pg_dump -Fc -d <db> -f db.dump\npg_restore -d <db> --clean db.dump'],
      ['Upsert', "INSERT INTO t (id, name) VALUES (1, 'a')\nON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;"],
    ],
  ],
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
  python: [
    'Python',
    [
      [
        'Virtual environment',
        'python -m venv .venv\nsource .venv/bin/activate        # macOS/Linux\n.venv\\Scripts\\Activate.ps1       # Windows',
      ],
      ['Install / freeze', 'python -m pip install -r requirements.txt\npython -m pip freeze > requirements.txt'],
      ['Which python / pip am I using?', 'python -c "import sys; print(sys.executable)"\npython -m pip --version'],
      ['Debug: drop into a debugger', 'breakpoint()   # in code\npython -m pdb script.py'],
      ['Quick HTTP server for a folder', 'python -m http.server 8000'],
      ['Pretty-print JSON', 'python -m json.tool file.json'],
      ['Profile a script', 'python -m cProfile -s cumtime script.py | head -30'],
      ['UTF-8 on Windows', 'set PYTHONUTF8=1'],
    ],
  ],
  http: [
    'HTTP headers',
    [
      ['Never cache (API responses with user data)', 'Cache-Control: no-store'],
      ['Cache, but check with the server each time', 'Cache-Control: no-cache\nETag: "<hash>"'],
      ['Cache static assets with hashed names forever', 'Cache-Control: public, max-age=31536000, immutable'],
      [
        'CORS: allow one origin with cookies',
        'Access-Control-Allow-Origin: https://app.example.com\nAccess-Control-Allow-Credentials: true\nVary: Origin',
      ],
      [
        'CORS: preflight response',
        'Access-Control-Allow-Methods: GET, POST, PUT, DELETE\nAccess-Control-Allow-Headers: Authorization, Content-Type\nAccess-Control-Max-Age: 600',
      ],
      [
        'Secure cookie',
        'Set-Cookie: session=<id>; Path=/; HttpOnly; Secure; SameSite=Lax',
        'Cross-site cookies need SameSite=None; Secure.',
      ],
      [
        'Security headers baseline',
        "Strict-Transport-Security: max-age=63072000; includeSubDomains\nX-Content-Type-Options: nosniff\nContent-Security-Policy: default-src 'self'\nReferrer-Policy: strict-origin-when-cross-origin",
      ],
      ['Force a download', 'Content-Disposition: attachment; filename="report.csv"'],
      [
        'Behind a proxy: original client info',
        'X-Forwarded-For: <client>, <proxy1>\nX-Forwarded-Proto: https\nX-Forwarded-Host: <host>',
      ],
      ['Rate limit info', 'Retry-After: 30\nRateLimit-Limit: 100\nRateLimit-Remaining: 0'],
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
