import { describe, it, expect } from 'vitest';
import { extractRoutes } from '../../src/tools/routes/index.js';

describe('extractRoutes', () => {
  it('parses array route paths with strings and regex literals', () => {
    const src = `
      import express from 'express';
      const app = express();
      app.get(['/a', '/b', /^\\/files\\/.*/i], listFiles);
    `;
    const { routes } = extractRoutes(src);
    expect(routes.map(r => [r.method, r.path, r.handler])).toEqual([
      ['GET', '/^\\/files\\/.*/i', 'listFiles'],
      ['GET', '/a', 'listFiles'],
      ['GET', '/b', 'listFiles'],
    ]);
  });

  it('parses chained Express .route() handlers with nested parens and commas', () => {
    const src = `
      import express from 'express';
      const users = express.Router();
      users.route('/:id/avatar').get(getAvatar).put(upload.single('file', { limit: 1 }), putAvatar);
    `;
    const { routes } = extractRoutes(src);
    expect(routes.map(r => [r.method, r.path, r.handler, r.mw])).toEqual([
      ['GET', '/:id/avatar', 'getAvatar', 0],
      ['PUT', '/:id/avatar', 'putAvatar', 1],
    ]);
  });

  it('finishes quickly on adversarial backtracking-style inputs', () => {
    const start = Date.now();
    const evilArray = `app.get([/${'\\.'.repeat(5000)}], h);`;
    const evilChain = `app.route('/x').get(${'()('.repeat(2000)}`;
    expect(() => extractRoutes(evilArray)).not.toThrow();
    expect(() => extractRoutes(evilChain)).not.toThrow();
    expect(Date.now() - start).toBeLessThan(500);
  });
});
