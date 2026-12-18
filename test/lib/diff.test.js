import { describe, it, expect } from 'vitest';
import { diffArrays } from '../../src/lib/diff.js';

// Rebuild both sides from the ops: a correct diff always reproduces its inputs.
const replay = (A, B, ops) => ({
  a: ops.filter(o => o.t !== '+').map(o => A[o.a]),
  b: ops.filter(o => o.t !== '-').map(o => B[o.b]),
});
const changes = ops => ops.filter(o => o.t !== '=').length;

describe('Myers diff', () => {
  it('has no changes for identical input', () => {
    expect(changes(diffArrays(['a', 'b'], ['a', 'b']))).toBe(0);
  });
  it('finds a minimal single-line change', () => {
    const A = ['a', 'b', 'c'],
      B = ['a', 'x', 'c'],
      ops = diffArrays(A, B);
    expect(changes(ops)).toBe(2);
    expect(replay(A, B, ops)).toEqual({ a: A, b: B });
  });
  it('handles empty sides', () => {
    expect(diffArrays([], ['a']).map(o => o.t)).toEqual(['+']);
    expect(diffArrays(['a'], []).map(o => o.t)).toEqual(['-']);
  });
  it('reproduces both inputs for random edits', () => {
    let seed = 7;
    const rnd = n => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    for (let run = 0; run < 50; run++) {
      const A = Array.from({ length: rnd(30) }, () => 'l' + rnd(6));
      const B = Array.from({ length: rnd(30) }, () => 'l' + rnd(6));
      expect(replay(A, B, diffArrays(A, B))).toEqual({ a: A, b: B });
    }
  });
});
