import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/', 'custom-tools/'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Tools inspect odd text on purpose: invisible characters, control characters, sparse destructuring.
      'no-irregular-whitespace': 'off',
      'no-control-regex': 'off',
      'no-sparse-arrays': 'off',
      'no-useless-escape': 'off',
      'preserve-caught-error': 'off',
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['scripts/**', 'templates/**', 'test/**', 'vite.config.js', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Sample Style Pack generators run in Node.
  { files: ['samples/packs/**/*.mjs'], languageOptions: { globals: { ...globals.node } } },
  // The smoke test passes functions to page.evaluate, which run in the page.
  { files: ['scripts/smoke-test.mjs'], languageOptions: { globals: { DevHub: 'readonly' } } },
];
