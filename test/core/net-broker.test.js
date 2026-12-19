import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { connection } from '../../src/core/connection.js';
import { BUILD } from '../../src/core/version.js';
import { netBroker, request, toolNetHost, LOG_KEY } from '../../src/core/net-broker.js';
import { trustStore } from '../../src/core/capabilities.js';
import { vault } from '../../src/core/vault.js';
import { normalizePermissions } from '../../src/core/permissions.js';
import { store } from '../../src/core/storage.js';

const perms = raw => normalizePermissions(raw, { allowNetwork: true }).permissions;
const tool = (raw, extra = {}) => ({
  schemaVersion: 1,
  id: 'net-tool',
  name: 'Net tool',
  mode: 'script',
  code: 'return 1;',
  permissions: perms(raw),
  ...extra,
});

// A fetch stand-in that records what was sent and answers from a table.
function fakeFetch(answers = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const a = typeof answers === 'function' ? answers(url, init) : answers[url] || { status: 200, body: '{"ok":true}' };
    if (a instanceof Error) throw a;
    const res = new Response(a.body ?? '', {
      status: a.status ?? 200,
      headers: { 'content-type': a.type || 'application/json', ...(a.headers || {}) },
    });
    if (a.redirectedTo) {
      Object.defineProperty(res, 'redirected', { value: true });
      Object.defineProperty(res, 'url', { value: a.redirectedTo });
    } else Object.defineProperty(res, 'url', { value: url });
    return res;
  };
  fn.calls = calls;
  return fn;
}

const mem = () => {
  let v;
  return { get: async () => v, set: async x => void (v = x) };
};

const prevMode = BUILD.connection.mode;
beforeEach(() => {
  localStorage.clear();
  BUILD.connection.mode = 'online';
  connection.setOffline(false, false);
  vault._useBackend(mem(), { pbkdf2Iterations: 1000 });
  netBroker._reset();
  netBroker.setApprovalPrompt(null);
});
afterEach(() => {
  BUILD.connection.mode = prevMode;
  connection.setOffline(true, false);
  vault._useBackend(null);
  netBroker._reset();
});

describe('network broker checks', () => {
  it('refuses while DevHub is Offline', async () => {
    const t = tool({ network: { hosts: ['https://api.example.com'] } });
    trustStore.grant('tool', t);
    connection.setOffline(true, false);
    await expect(request(t, 'https://api.example.com/x')).rejects.toMatchObject({ code: 'blocked' });
  });

  it('refuses offline-only tools and tools that asked for nothing', async () => {
    await expect(request(tool({ network: 'never' }), 'https://a.example.com')).rejects.toMatchObject({
      code: 'offline-only',
    });
    await expect(request(tool(null), 'https://a.example.com')).rejects.toMatchObject({ code: 'host-not-granted' });
  });

  it('only reaches granted hosts, with no cookies', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    const t = tool({ network: { hosts: ['https://api.example.com', 'https://other.example.com'] } });
    trustStore.grant('tool', t, { hosts: ['https://api.example.com'] });
    const r = await request(t, { url: 'https://api.example.com/v1/items', query: { q: 'a b' } });
    expect(r).toMatchObject({ ok: true, status: 200, body: { ok: true } });
    expect(f.calls[0].url).toBe('https://api.example.com/v1/items?q=a+b');
    expect(f.calls[0].init).toMatchObject({ credentials: 'omit', method: 'GET', redirect: 'follow' });
    await expect(request(t, 'https://other.example.com/')).rejects.toMatchObject({ code: 'host-not-granted' });
    expect(f.calls).toHaveLength(1);
  });

  it('asks once for hosts the user types, and remembers the answer', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    const t = tool({ network: { userHosts: true } });
    trustStore.grant('tool', t);
    let asked = 0;
    netBroker.setApprovalPrompt(async ({ origin }) => {
      asked++;
      return origin === 'https://ok.example.com';
    });
    await request(t, 'https://ok.example.com/a');
    await request(t, 'https://ok.example.com/b');
    expect(asked).toBe(1);
    expect(trustStore.get('tool', t.id).userHosts).toEqual(['https://ok.example.com']);
    await expect(request(t, 'https://no.example.com/')).rejects.toMatchObject({ code: 'denied' });
    await expect(request(t, 'https://no.example.com/')).rejects.toMatchObject({ code: 'denied' });
    expect(asked).toBe(2);
  });

  it('records built-in tool approvals as a built-in grant', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    netBroker.setApprovalPrompt(async () => true);
    const t = { id: 'jwt', name: 'JWT', permissions: perms({ network: { userHosts: true } }), builtin: true };
    await request(t, 'https://issuer.example.com/.well-known/jwks.json');
    expect(trustStore.get('tool', 'jwt')).toMatchObject({ builtin: true, userHosts: ['https://issuer.example.com'] });
  });

  it('refuses a redirect to a host the tool cannot reach', async () => {
    netBroker._reset({ fetch: fakeFetch(() => ({ redirectedTo: 'https://evil.example.net/x' })) });
    const t = tool({ network: { hosts: ['https://api.example.com'] } });
    trustStore.grant('tool', t);
    await expect(request(t, 'https://api.example.com/')).rejects.toMatchObject({ code: 'redirect' });
  });

  it('rejects bad requests before sending', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    const t = tool({ network: { hosts: ['https://api.example.com'] } });
    trustStore.grant('tool', t);
    await expect(request(t, 'ftp://api.example.com')).rejects.toMatchObject({ code: 'bad-request' });
    await expect(request(t, { url: 'https://api.example.com', method: 'TRACE' })).rejects.toMatchObject({
      code: 'bad-request',
    });
    await expect(request(t, { url: 'https://api.example.com', headers: { Cookie: 'a=b' } })).rejects.toMatchObject({
      code: 'bad-request',
    });
    await expect(request(t, 'https://user:pw@api.example.com')).rejects.toMatchObject({ code: 'bad-request' });
    expect(f.calls).toHaveLength(0);
  });

  it('caps requests in flight and per minute', async () => {
    let release;
    const gate = new Promise(r => (release = r));
    netBroker._reset({
      fetch: async () => (await gate, new Response('{}', { headers: { 'content-type': 'application/json' } })),
    });
    const t = tool({ network: { hosts: ['https://api.example.com'] } });
    trustStore.grant('tool', t);
    const running = [1, 2, 3, 4].map(() => request(t, 'https://api.example.com/'));
    await new Promise(r => setTimeout(r, 0));
    await expect(request(t, 'https://api.example.com/')).rejects.toMatchObject({ code: 'rate-limited' });
    release();
    await Promise.all(running);
    netBroker._reset({ fetch: fakeFetch() });
    for (let i = 0; i < 60; i++) await request(t, 'https://api.example.com/');
    await expect(request(t, 'https://api.example.com/')).rejects.toMatchObject({ code: 'rate-limited' });
  });

  it('cancels a pending request', async () => {
    netBroker._reset({
      fetch: (url, init) =>
        new Promise((_, rej) =>
          init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))),
        ),
    });
    const t = tool({ network: { hosts: ['https://api.example.com'] } });
    trustStore.grant('tool', t);
    const ctrl = new AbortController();
    const p = request(t, 'https://api.example.com/', { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('secrets in requests', () => {
  const t = tool({
    network: { hosts: ['https://api.example.com', 'https://other.example.com'] },
    secrets: [
      { id: 'api-key', label: 'API key', kind: 'api-key', hosts: ['https://api.example.com'] },
      { id: 'login', label: 'Login', kind: 'basic', hosts: ['https://api.example.com'] },
    ],
  });

  beforeEach(async () => {
    trustStore.grant('tool', t);
    await vault.save({ id: 'api-key', kind: 'api-key', value: 'sk-live-123' });
    await vault.save({ id: 'login', kind: 'basic', value: 'me:pässword' });
  });

  it('fills in granted secrets in headers, URL and body, and never follows redirects', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    await request(t, {
      url: 'https://api.example.com/v1?key={{secret:api-key}}',
      method: 'POST',
      headers: { Authorization: 'Basic {{secret:login|base64}}', 'X-Key': '{{ secret:api-key }}' },
      body: { token: '{{secret:api-key}}' },
    });
    const { url, init } = f.calls[0];
    expect(url).toBe('https://api.example.com/v1?key=sk-live-123');
    expect(init.headers['X-Key']).toBe('sk-live-123');
    expect(atob(init.headers.Authorization.slice(6))).toBe(
      String.fromCharCode(...new TextEncoder().encode('me:pässword')),
    );
    expect(JSON.parse(init.body)).toEqual({ token: 'sk-live-123' });
    expect(init.redirect).toBe('error');
  });

  it('lets a tool use any saved secret, only where that secret allows (hosts: "saved")', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    netBroker.setApprovalPrompt(async () => true);
    const client = {
      id: 'curl',
      name: 'HTTP request builder',
      builtin: true,
      permissions: perms({
        network: { userHosts: true },
        secrets: [{ id: '*', label: 'Saved secrets', hosts: 'saved' }],
      }),
    };
    expect(client.permissions.secrets[0]).toMatchObject({ id: '*', hosts: [], savedHosts: true });
    await vault.save({ id: 'gh-token', kind: 'bearer', value: 'ghp_1', hosts: ['https://api.github.com'] });
    await request(client, {
      url: 'https://api.github.com/user',
      headers: { Authorization: 'Bearer {{secret:gh-token}}' },
    });
    expect(f.calls[0].init.headers.Authorization).toBe('Bearer ghp_1');
    await expect(
      request(client, { url: 'https://evil.example.com/', headers: { A: '{{secret:gh-token}}' } }),
    ).rejects.toMatchObject({ code: 'secret-host' });
    // a secret with no "Sent only to" list can't be used this way at all
    await expect(
      request(client, { url: 'https://api.example.com/', headers: { A: '{{secret:api-key}}' } }),
    ).rejects.toMatchObject({ code: 'secret-host', message: expect.stringContaining('Sent only to') });
    expect(f.calls).toHaveLength(1);
    // "*" is only allowed with hosts: "saved", and DevHub's own secrets stay out of reach
    expect(normalizePermissions({ secrets: [{ id: '*', hosts: [] }] }).ok).toBe(false);
    await expect(
      request(client, { url: 'https://api.github.com/', headers: { A: '{{secret:devhub-gist-token}}' } }),
    ).rejects.toMatchObject({ code: 'secret-not-declared' });
  });

  it('logs a secret in the path as its reference, not its value', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    await request(t, 'https://api.example.com/hooks/{{secret:api-key}}');
    expect(netBroker.log()[0].path).toBe('/hooks/{{secret:api-key}}');
    expect(JSON.stringify(store.get(LOG_KEY))).not.toContain('sk-live');
  });

  it('never sends a secret to a host it is not bound to', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    await expect(
      request(t, { url: 'https://other.example.com/', headers: { 'X-Key': '{{secret:api-key}}' } }),
    ).rejects.toMatchObject({ code: 'secret-host' });
    await vault.save({ id: 'api-key', kind: 'api-key', hosts: ['https://elsewhere.example.com'] });
    await expect(
      request(t, { url: 'https://api.example.com/', headers: { 'X-Key': '{{secret:api-key}}' } }),
    ).rejects.toMatchObject({ code: 'secret-host' });
    expect(f.calls).toHaveLength(0);
  });

  it('refuses undeclared, ungranted and missing secrets', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    await expect(
      request(t, { url: 'https://api.example.com/', headers: { A: '{{secret:nope}}' } }),
    ).rejects.toMatchObject({
      code: 'secret-not-declared',
    });
    trustStore.removeSecret(t.id, 'api-key');
    await expect(
      request(t, { url: 'https://api.example.com/', headers: { A: '{{secret:api-key}}' } }),
    ).rejects.toMatchObject({
      code: 'secret-not-granted',
    });
    trustStore.grant('tool', t);
    await vault.remove('api-key');
    const err = await request(t, { url: 'https://api.example.com/', headers: { A: '{{secret:api-key}}' } }).catch(
      e => e,
    );
    expect(err.code).toBe('secret-missing');
    expect(err.secret.id).toBe('api-key');
  });
});

describe('responses, log and relays', () => {
  const t = tool({ network: { hosts: ['https://api.example.com', 'https://jira.example.com'] } });
  beforeEach(() => trustStore.grant('tool', t));

  it('decodes text, JSON and binary bodies and caps the size', async () => {
    netBroker._reset({
      fetch: fakeFetch(url =>
        url.endsWith('/t')
          ? { body: 'hi', type: 'text/plain' }
          : url.endsWith('/b')
            ? { body: 'PNG', type: 'image/png' }
            : url.endsWith('/big')
              ? { body: 'x', type: 'text/plain', headers: { 'content-length': String(20 * 1024 * 1024) } }
              : { body: '{"a":1}' },
      ),
    });
    expect((await request(t, 'https://api.example.com/t')).body).toBe('hi');
    expect((await request(t, 'https://api.example.com/j')).body).toEqual({ a: 1 });
    expect((await request(t, 'https://api.example.com/b')).body).toBeInstanceOf(Blob);
    expect((await request(t, { url: 'https://api.example.com/j', responseType: 'text' })).body).toBe('{"a":1}');
    await expect(request(t, 'https://api.example.com/big')).rejects.toMatchObject({ code: 'too-large' });
  });

  it('logs method, host, path and result, never the query or headers', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    await request(t, { url: 'https://api.example.com/v1/x?token=abc', headers: { Authorization: 'Bearer abc' } });
    const [e] = netBroker.log();
    expect(e).toMatchObject({ tool: 'net-tool', method: 'GET', host: 'api.example.com', path: '/v1/x', status: 200 });
    expect(JSON.stringify(store.get(LOG_KEY))).not.toContain('abc');
  });

  it('sends a host through its relay with the real address in a header', async () => {
    const f = fakeFetch();
    netBroker._reset({ fetch: f });
    netBroker.relays.set('https://jira.example.com', 'https://relay.example.dev/fwd');
    const r = await request(t, 'https://jira.example.com/rest/api/3/myself');
    expect(f.calls[0].url).toBe('https://relay.example.dev/fwd');
    expect(f.calls[0].init.headers['X-DevHub-Target']).toBe('https://jira.example.com/rest/api/3/myself');
    expect(r.url).toBe('https://jira.example.com/rest/api/3/myself');
    expect(netBroker.log()[0].relay).toBe(true);
    expect(() => netBroker.relays.set('https://a.example.com', 'http://relay.example.dev')).toThrow(/https/);
  });

  it('serves helpers.net.request for a script tool', async () => {
    netBroker._reset({ fetch: fakeFetch() });
    const host = toolNetHost(t);
    expect(host.handles('net.request')).toBe(true);
    expect((await host.call('net.request', [{ url: 'https://api.example.com/' }])).status).toBe(200);
  });
});

// A fetch whose body arrives in pieces the test pushes (push(text), end(), fail()).
function streamingFetch() {
  let ctl;
  const body = new ReadableStream({ start: c => void (ctl = c) });
  const enc = new TextEncoder();
  const fn = async (url, init) => {
    init.signal?.addEventListener('abort', () => {
      try {
        ctl.error(new DOMException('aborted', 'AbortError'));
      } catch (e) {}
    });
    const res = new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    Object.defineProperty(res, 'url', { value: url });
    return res;
  };
  fn.push = s => ctl.enqueue(enc.encode(s));
  fn.end = () => ctl.close();
  return fn;
}
const tick = () => new Promise(r => setTimeout(r, 0));

describe('streamed responses', () => {
  const t = tool({ network: { hosts: ['https://api.example.com'], stream: true } });
  beforeEach(() => trustStore.grant('tool', t));

  it('needs permissions.network.stream', async () => {
    const plain = tool({ network: { hosts: ['https://api.example.com'] } }, { id: 'plain' });
    trustStore.grant('tool', plain);
    netBroker._reset({ fetch: streamingFetch() });
    await expect(request(plain, { url: 'https://api.example.com/', stream: true })).rejects.toMatchObject({
      code: 'bad-request',
    });
  });

  it('hands over what arrived since the last read, then the end', async () => {
    const f = streamingFetch();
    netBroker._reset({ fetch: f });
    const res = await request(t, { url: 'https://api.example.com/s', stream: true });
    expect(res.body).toBe(null);
    f.push('data: a\n\n');
    f.push('data: b\n\n');
    await tick();
    expect(await res.stream.read()).toEqual({ text: 'data: a\n\ndata: b\n\n', done: false });
    const next = res.stream.read();
    f.push('tail');
    f.end();
    expect(await next).toMatchObject({ text: 'tail' });
    expect(await res.stream.read()).toEqual({ text: '', done: true });
    const entry = netBroker.log()[0];
    expect(entry).toMatchObject({ status: 200, bytes: 22, path: '/s' });
  });

  it('holds its slot until the stream ends', async () => {
    const fetches = [];
    netBroker._reset({
      fetch: async (url, init) => {
        const f = streamingFetch();
        fetches.push(f);
        return f(url, init);
      },
    });
    const open = [];
    for (let i = 0; i < 4; i++) open.push(await request(t, { url: 'https://api.example.com/', stream: true }));
    await expect(request(t, { url: 'https://api.example.com/', stream: true })).rejects.toMatchObject({
      code: 'rate-limited',
    });
    fetches[0].end();
    await open[0].stream.read();
    await tick();
    await expect(request(t, { url: 'https://api.example.com/', stream: true })).resolves.toBeTruthy();
  });

  it('stops on cancel, and on the tool abort signal', async () => {
    netBroker._reset({ fetch: streamingFetch() });
    const res = await request(t, { url: 'https://api.example.com/', stream: true });
    const pending = res.stream.read();
    res.stream.cancel();
    expect(await pending).toEqual({ text: '', done: true });
    expect(netBroker.log()[0].error).toBe('cancelled');

    netBroker._reset({ fetch: streamingFetch() });
    const ctrl = new AbortController();
    const res2 = await request(t, { url: 'https://api.example.com/', stream: true }, { signal: ctrl.signal });
    const p2 = res2.stream.read();
    ctrl.abort();
    await expect(p2).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('serves net.read and net.cancel to a script tool', async () => {
    const f = streamingFetch();
    netBroker._reset({ fetch: f });
    const host = toolNetHost(t);
    const res = await host.call('net.request', [{ url: 'https://api.example.com/', stream: true }]);
    expect(typeof res.stream).toBe('number');
    expect(host.openStreams()).toBe(1);
    f.push('hello');
    f.end();
    await tick();
    expect(await host.call('net.read', [res.stream])).toEqual({ text: 'hello', done: true });
    expect(host.openStreams()).toBe(0);
    await expect(host.call('net.read', [res.stream])).rejects.toThrow(/already been read/);
    // Every call answers with a promise, cancel included.
    await expect(host.call('net.cancel', [res.stream])).resolves.toBe(true);
  });

  it('distinguishes dismiss from explicit deny and allows clearDenied', async () => {
    netBroker._reset({ fetch: async () => new Response('ok', { status: 200 }) });
    const userTool = {
      id: 'ask-test',
      name: 'Ask Test',
      permissions: { network: { userHosts: true } },
    };
    const answers = ['dismiss', false, true];
    let asked = 0;
    netBroker.setApprovalPrompt(async () => answers[asked++]);
    await expect(request(userTool, { url: 'https://retry.example.com/a' })).rejects.toMatchObject({ code: 'denied' });
    // Dismiss does not block retry for the session.
    await expect(request(userTool, { url: 'https://retry.example.com/a' })).rejects.toMatchObject({ code: 'denied' });
    expect(asked).toBe(2);
    // Explicit false blocks until clearDenied is called.
    await expect(request(userTool, { url: 'https://retry.example.com/a' })).rejects.toMatchObject({ code: 'denied' });
    expect(asked).toBe(2);
    netBroker.clearDenied('ask-test', 'https://retry.example.com');
    await expect(request(userTool, { url: 'https://retry.example.com/a' })).resolves.toMatchObject({ status: 200 });
    expect(asked).toBe(3);
  });
});
