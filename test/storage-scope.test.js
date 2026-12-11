import { describe, it, expect, afterEach } from 'vitest';
import { store, fileScopeId, isFileScopedKey } from '../src/core/storage.js';

describe('per-file setup scope', () => {
  afterEach(() => {
    store.scope = '';
    localStorage.clear();
  });

  it('gives each file path its own id and leaves web pages unscoped', () => {
    const a = fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub.html' });
    const b = fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub%20(1).html' });
    expect(a).toMatch(/^[0-9a-z]+$/);
    expect(a).not.toBe(b);
    expect(fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub.html' })).toBe(a);
    expect(fileScopeId({ protocol: 'https:', pathname: '/DevHub.html' })).toBe('');
  });

  it('scopes setup keys only', () => {
    for (const k of [
      'theme',
      'theme-last-dark',
      'removed-builtin-tools',
      'removed-builtin-themes',
      'pins',
      'hidden-tools',
      'custom-themes',
    ])
      expect(isFileScopedKey(k)).toBe(true);
    for (const k of ['data', 'sync-gist-cfg', 'network-offline', 'json-indent', 'tasks'])
      expect(isFileScopedKey(k)).toBe(false);
  });

  it('keeps two files apart and moves pre-existing setup to the first file opened', () => {
    localStorage.setItem('devhub:theme', JSON.stringify('nord'));
    localStorage.setItem('devhub:removed-builtin-tools', JSON.stringify(['json']));
    localStorage.setItem('devhub:json-indent', JSON.stringify(4));

    store.initScope('filea');
    expect(store.get('theme')).toBe('nord');
    expect(store.get('removed-builtin-tools')).toEqual(['json']);
    expect(localStorage.getItem('devhub:theme')).toBeNull();
    expect(store.get('json-indent')).toBe(4);

    store.initScope('fileb');
    expect(store.get('theme', 'system')).toBe('system');
    expect(store.get('removed-builtin-tools', [])).toEqual([]);
    expect(store.get('json-indent')).toBe(4);
    store.set('theme', 'light');

    store.initScope('filea');
    expect(store.get('theme')).toBe('nord');
  });
});
