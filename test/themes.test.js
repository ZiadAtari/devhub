import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { themes } from '../src/core/themes.js';
import Hub from '../src/core/hub.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

describe('theme pairing & bulk visibility', () => {
  beforeAll(() => {
    for (const id of ['dark', 'light', 'nord', 'catppuccin-mocha', 'solarized-light']) {
      themes.register(loadThemeJson(id));
    }
    if (!Hub.has('home')) Hub.register({ id: 'home', name: 'Home', icon: 'home', render() {} });
    if (!Hub.has('json')) Hub.register({ id: 'json', name: 'JSON', group: 'Transform', icon: 'braces', render() {} });
    if (!Hub.has('diff')) Hub.register({ id: 'diff', name: 'Diff', group: 'Compare', icon: 'diff', render() {} });
    if (!Hub.has('regex')) Hub.register({ id: 'regex', name: 'Regex', group: 'Debug', icon: 'regex', render() {} });
  });

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<nav id="nav"></nav><button id="theme"></button><div id="toasts"></div>';
  });

  it('persists last dark and light picks and toggles cleanly between the paired themes', () => {
    themes.apply('catppuccin-mocha', true);
    expect(themes.preferredFor('dark').id).toBe('catppuccin-mocha');
    expect(document.querySelector('#theme').title).toBe('Switch to DevHub Light (light)');

    themes.apply('solarized-light', true);
    expect(themes.preferredFor('light').id).toBe('solarized-light');
    expect(document.querySelector('#theme').title).toBe('Switch to Catppuccin Mocha (dark)');

    const toggledDark = themes.toggleLightDark();
    expect(toggledDark.id).toBe('catppuccin-mocha');
    expect(document.documentElement.dataset.themeId).toBe('catppuccin-mocha');
    expect(document.querySelector('#theme').title).toBe('Switch to Solarized Light (light)');

    const toggledLight = themes.toggleLightDark();
    expect(toggledLight.id).toBe('solarized-light');
    expect(document.documentElement.dataset.themeId).toBe('solarized-light');
  });

  it('updates toggle pair via setPreferred and uses pair in system mode', () => {
    themes.apply('solarized-light', true);
    const picked = themes.setPreferred('dark', 'nord');
    expect(picked.id).toBe('nord');
    expect(themes.pair().dark.id).toBe('nord');
    expect(document.querySelector('#theme').title).toBe('Switch to Nord (dark)');
    expect(document.querySelector('#theme').getAttribute('aria-label')).toBe('Switch to Nord (dark)');

    // Follow system resolves to preferredFor(systemScheme()) instead of hardcoded dark/light
    const prevMatchMedia = window.matchMedia;
    window.matchMedia = q => ({
      matches: q.includes('light') ? false : true,
      addEventListener() {},
    });
    try {
      const sysDark = themes.apply('system', true);
      expect(sysDark.id).toBe('nord');
      window.matchMedia = q => ({
        matches: q.includes('light') ? true : false,
        addEventListener() {},
      });
      const sysLight = themes.apply('system', true);
      expect(sysLight.id).toBe('solarized-light');
    } finally {
      window.matchMedia = prevMatchMedia;
    }
  });

  it('bulk hides, shows, and sets visible-only tools without ever hiding home', () => {
    Hub.setManyHidden(['json', 'diff'], true);
    expect(Hub.isHidden('json')).toBe(true);
    expect(Hub.isHidden('diff')).toBe(true);
    expect(Hub.isHidden('regex')).toBe(false);

    Hub.setManyHidden(['json'], false);
    expect(Hub.isHidden('json')).toBe(false);
    expect(Hub.isHidden('diff')).toBe(true);

    Hub.setVisibleOnly(['regex']);
    expect(Hub.isHidden('home')).toBe(false);
    expect(Hub.isHidden('regex')).toBe(false);
    expect(Hub.isHidden('json')).toBe(true);
    expect(Hub.isHidden('diff')).toBe(true);
  });
});
