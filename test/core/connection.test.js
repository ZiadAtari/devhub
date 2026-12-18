import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { connection } from '../../src/core/connection.js';
import { BUILD } from '../../src/core/version.js';
import Hub from '../../src/core/hub.js';

describe('runtime offline/online guard and badge', () => {
  const prevMode = BUILD.connection.mode;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="toasts"></div>';
    BUILD.connection.mode = 'online';
    connection.setOffline(true, false);
    connection.init();
  });

  afterEach(() => {
    BUILD.connection.mode = prevMode;
    connection.setOffline(false, false);
    localStorage.clear();
  });

  it('starts Offline by default and blocks outbound network APIs', async () => {
    expect(connection.isOffline()).toBe(true);
    expect(connection.isNetworkGuarded()).toBe(true);
    expect(connection.isHostAllowed('https://api.github.com/user').ok).toBe(false);

    await expect(window.fetch('https://example.com')).rejects.toThrow(/Offline mode/);

    const xhr = new XMLHttpRequest();
    expect(() => xhr.open('GET', 'https://example.com')).toThrow(/Offline mode/);

    if (typeof window.WebSocket === 'function') {
      expect(() => new window.WebSocket('wss://example.com')).toThrow(/Offline mode/);
    }
    if (typeof navigator.sendBeacon === 'function') {
      expect(navigator.sendBeacon('https://example.com', 'x')).toBe(false);
    }

    const badge = connection.getBadgeInfo();
    expect(badge.offline).toBe(true);
    expect(badge.label).toBe('Offline · private');
  });

  it('toggles Online to lift guard and re-engages guard when switched back Offline', async () => {
    expect(connection.canToggleOnline()).toBe(true);
    expect(connection.toggleOffline(false)).toBe(true);
    expect(connection.isOffline()).toBe(false);
    expect(connection.isNetworkGuarded()).toBe(false);
    expect(connection.isHostAllowed('https://api.github.com/user').ok).toBe(true);
    expect(connection.getBadgeInfo().label).toBe('Online');

    expect(connection.toggleOffline(false)).toBe(true);
    expect(connection.isOffline()).toBe(true);
    expect(connection.isNetworkGuarded()).toBe(true);
    await expect(window.fetch('https://example.com')).rejects.toThrow(/Offline mode/);
  });

  it('exports buildMode() cleanly in build config and respects hard-offline builds', () => {
    const cfg = JSON.parse(Hub.exportBuildConfig());
    expect(cfg.connection.mode).toBe('online');

    BUILD.connection.mode = 'offline';
    expect(connection.canToggleOnline()).toBe(false);
    expect(connection.setOffline(false, false)).toBe(false);
    expect(connection.isOffline()).toBe(true);
    expect(connection.getBadgeInfo().label).toBe('Offline · locked');
  });
});
