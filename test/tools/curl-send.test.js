// HTTP request builder: environment variables and turning the builder's request into a network request.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from '../../src/core/storage.js';
import {
  ENVS_KEY,
  readEnvs,
  activeVars,
  expandText,
  expandRequest,
  toBrokerRequest,
} from '../../src/tools/curl/send.js';

const base = {
  method: 'POST',
  url: '{{baseUrl}}/users/{{id}}',
  headers: [
    ['Authorization', 'Bearer {{secret:api-token}}'],
    ['X-Env', '{{env}}'],
  ],
  body: '{"name":"{{name}}"}',
  bodyFile: '',
  form: [],
  auth: '',
};

beforeEach(() => localStorage.clear());

describe('environments', () => {
  it('reads only well-formed environments and falls back to none', () => {
    store.set(ENVS_KEY, { active: 'gone', list: [{ name: ' dev ', vars: [['a', 1]] }, { vars: [] }, null] });
    expect(readEnvs()).toEqual({ active: '', list: [{ name: 'dev', vars: [['a', '1']] }] });
  });

  it('uses the active environment, later rows winning and bad names skipped', () => {
    const envs = {
      active: 'dev',
      list: [
        {
          name: 'dev',
          vars: [
            ['baseUrl', 'https://a'],
            ['bad name', 'x'],
            ['baseUrl', 'https://dev.example.com'],
          ],
        },
      ],
    };
    expect(activeVars(envs)).toEqual({ baseUrl: 'https://dev.example.com' });
    expect(activeVars({ ...envs, active: '' })).toEqual({});
  });

  it('fills variables everywhere, leaves secrets for DevHub, and lists what is missing', () => {
    const { req, missing } = expandRequest(base, {
      baseUrl: 'https://{{host}}',
      host: 'api.example.com',
      id: '42',
      env: 'dev',
    });
    expect(req.url).toBe('https://api.example.com/users/42');
    expect(req.headers).toEqual([
      ['Authorization', 'Bearer {{secret:api-token}}'],
      ['X-Env', 'dev'],
    ]);
    expect(missing).toEqual(['name']);
    expect(expandText('{{ id }}', { id: '7' })).toBe('7');
  });
});

describe('send', () => {
  it('builds broker options with basic auth as a header', () => {
    const r = toBrokerRequest({ ...base, url: 'https://a.example.com', auth: 'me:pw', body: '' });
    expect(r).toMatchObject({ method: 'POST', url: 'https://a.example.com', body: undefined, responseType: 'text' });
    expect(r.headers.Authorization).toBe('Bearer {{secret:api-token}}');
    const r2 = toBrokerRequest({ ...base, headers: [], auth: 'me:pw' });
    expect(r2.headers.Authorization).toBe('Basic ' + btoa('me:pw'));
  });

  it('refuses what a browser page cannot send', () => {
    expect(() => toBrokerRequest({ ...base, body: '', bodyFile: 'data.json' })).toThrow(/file data.json/);
    expect(() => toBrokerRequest({ ...base, body: '', form: [['f', '@a.png']] })).toThrow(/Multipart/);
    expect(() => toBrokerRequest({ ...base, headers: [], auth: 'me:{{secret:pw}}' })).toThrow(/base64/);
  });
});
