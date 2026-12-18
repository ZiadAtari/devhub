import { describe, it, expect } from 'vitest';
import { parseLockfile, analyse } from '../../src/tools/lockfile/parse.js';

const npmLock = JSON.stringify({
  name: 'app',
  lockfileVersion: 3,
  packages: {
    '': { name: 'app', dependencies: { a: '^1.0.0', b: '^1.0.0' } },
    'node_modules/a': { version: '1.0.0', dependencies: { c: '^1.0.0' } },
    'node_modules/b': { version: '1.0.0', dependencies: { c: '^2.0.0' } },
    'node_modules/c': { version: '1.2.0' },
    'node_modules/b/node_modules/c': { version: '2.1.0' },
  },
});

const yarn = `# yarn lockfile v1

a@^1.0.0:
  version "1.0.0"
  dependencies:
    c "^1.0.0"

c@^1.0.0:
  version "1.2.0"
`;

describe('lockfile inspector', () => {
  it('reads package-lock v3 and finds duplicate versions', () => {
    const g = parseLockfile(npmLock);
    expect(g.nodes.size).toBe(4);
    const { dupes } = analyse(g);
    expect(dupes).toEqual([
      expect.objectContaining({ name: 'c', versions: expect.arrayContaining(['1.2.0', '2.1.0']) }),
    ]);
  });
  it('reads yarn.lock v1', () => {
    const g = parseLockfile(yarn);
    const names = [...g.nodes.values()].map(n => n.name + '@' + n.version).sort();
    expect(names).toEqual(['a@1.0.0', 'c@1.2.0']);
  });
  it('refuses a package.json with a clear message', () => {
    expect(() => parseLockfile('{"name":"x","dependencies":{"a":"^1"}}')).toThrow(/not a package-lock/);
  });
});
