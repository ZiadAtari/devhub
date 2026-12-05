/* Filled in at build time from package.json (see vite.config.js). */
/* global __APP_VERSION__, __BUILD_DATE__, __REPO_URL__ */
export const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
export const BUILD_DATE = typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : '';
export const REPO_URL = typeof __REPO_URL__ !== 'undefined' ? __REPO_URL__ : '';
