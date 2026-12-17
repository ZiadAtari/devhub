/* Filled in at build time from package.json and active build config (see vite.config.js). */
/* global __APP_VERSION__, __BUILD_DATE__, __REPO_URL__, __DEVHUB_BUILD__ */
export const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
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
