import { describe, it, expect } from 'vitest';
import { parseLossless, stringifyLossless } from '../../src/tools/json/lossless.js';
import { query, formatPath } from '../../src/tools/json/query.js';

const doc = parseLossless(
  JSON.stringify({
    store: {
      books: [
        { title: 'A', price: 8, tags: ['x'] },
        { title: 'B', price: 12, tags: [] },
        { title: 'C', price: 30, author: 'Lee' },
      ],
      'content-type': 'books',
      "it's": 1,
    },
    id: 1,
  }).replace('"id":1', '"id":12345678901234567890'),
);
const q = (path, d = doc) => query(d, path).nodes.map(n => JSON.parse(stringifyLossless(n, 0)));
const raw = (path, d = doc) => query(d, path).nodes.map(n => stringifyLossless(n, 0));

describe('JSON query', () => {
  it.each([
    ['$.store.books[0].title', ['A']],
    ['.store.books[0].title', ['A']],
    ['store.books[-1].title', ['C']],
    ["$['store']['content-type']", ['books']],
    ['$["store"]["it\'s"]', [1]],
    ['$.store.books[*].price', [8, 12, 30]],
    ['.store.books[].price', [8, 12, 30]],
    ['$.store.books[1:].title', ['B', 'C']],
    ['$.store.books[:1].title', ['A']],
    ['$..price', [8, 12, 30]],
    ['$..author', ['Lee']],
    ['$.store.books[?(@.price > 10)].title', ['B', 'C']],
    ['$.store.books[?@.price <= 8].title', ['A']],
    ["$.store.books[?(@.title == 'B')].price", [12]],
    ['$.store.books[?(@.author)].title', ['C']],
    ['$.store.books[?(@.tags)].title', ['A']],
    ['$.store.books[?(@.title =~ /^[AB]$/)].title', ['A', 'B']],
    ['$.store.books[0,2].title', ['A', 'C']],
    ['$.store.books | length', [3]],
    ['$.store.books[0] | keys', [['title', 'price', 'tags']]],
    ['$.nope', []],
  ])('%s', (path, out) => {
    expect(q(path)).toEqual(out);
  });

  it('keeps big numbers exactly', () => {
    expect(raw('$.id')).toEqual(['12345678901234567890']);
  });
  it('says whether a path can match many values', () => {
    expect(query(doc, '$.store.books[0]').multi).toBe(false);
    expect(query(doc, '$.store.books[*]').multi).toBe(true);
  });
  it('returns the path of each match', () => {
    expect(query(doc, '$..author').paths).toEqual([['store', 'books', 2, 'author']]);
  });
  it('explains mistakes', () => {
    expect(() => query(doc, '$.store[')).toThrow(/Missing "\]"/);
    expect(() => query(doc, '$.store.books[?(@.price > ten)]')).toThrow(/should be a number/);
  });
});

describe('formatPath', () => {
  const p = ['store', 'content-type', 0, 'a'];
  it('writes JSONPath, jq and JavaScript', () => {
    expect(formatPath(p)).toBe("$.store['content-type'][0].a");
    expect(formatPath(p, 'jq')).toBe('.store["content-type"][0].a');
    expect(formatPath(p, 'js')).toBe('data.store["content-type"][0].a');
    expect(formatPath([], 'jq')).toBe('.');
    expect(formatPath([])).toBe('$');
  });
});
