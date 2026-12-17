/* Filled in at build time from package.json and active build config (see vite.config.js). */
/* global __APP_VERSION__, __BUILD_DATE__, __REPO_URL__, __DEVHUB_BUILD__ */
export const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
/**
 * How DevHub shows a version: vMM.mm.pp, each part padded to two digits (1.0.0 -> v01.00.00).
 * package.json keeps plain semver because npm rejects leading zeros. Tags and releases use this form.
 */
export const formatVersion = v =>
  /^\d+\.\d+\.\d+/.test(v)
    ? 'v' + v.replace(/^(\d+)\.(\d+)\.(\d+)/, (_, a, b, c) => [a, b, c].map(n => n.padStart(2, '0')).join('.'))
    : v;
export const DISPLAY_VERSION = formatVersion(VERSION);
export const BUILD_DATE = typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : '';
export const REPO_URL = typeof __REPO_URL__ !== 'undefined' ? __REPO_URL__ : '';
export const API_VERSION = 1;
export const BUILD =
  typeof __DEVHUB_BUILD__ !== 'undefined'
    ? __DEVHUB_BUILD__
    : {
        preset: 'dev',
        name: 'DevHub',
        kits: [],
        tools: [],
        themes: [],
        defaultTheme: 'system',
        connection: { mode: 'online', allowedHosts: [], adapters: ['file', 'gist', 'rest'] },
      };
