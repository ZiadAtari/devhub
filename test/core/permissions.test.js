import { describe, it, expect, beforeEach } from 'vitest';
import {
  canonicalPermissions,
  hostMatches,
  isOfflineOnly,
  needsConsent,
  normalizePermissions,
  originOf,
  parseHostPattern,
} from '../../src/core/permissions.js';
import { inspectToolCapabilities, trustStore } from '../../src/core/capabilities.js';
import { permissionSummaryHtml } from '../../src/core/permissions-ui.js';
import { sha256Hex, validateCustomTool } from '../../src/core/tool-schema.js';
// secret declarations are a permission extension, loaded with the secret store
import '../../src/core/permission-secrets.js';

const scriptTool = (permissions, code = 'return input;') => ({
  schemaVersion: 1,
  id: 'llm-chat',
  name: 'LLM chat',
  mode: 'script',
  code,
  ...(permissions ? { permissions } : {}),
});

const netPerms = {
  network: { hosts: ['https://api.anthropic.com', 'https://*.example.com'], stream: true },
  secrets: [{ id: 'llm-key', label: 'API key', kind: 'api-key', hosts: ['https://api.anthropic.com'] }],
};

describe('host patterns', () => {
  it('accepts https origins, subdomain wildcards and localhost http', () => {
    expect(parseHostPattern('https://API.Anthropic.com/').pattern).toBe('https://api.anthropic.com');
    expect(parseHostPattern('https://*.atlassian.net').wildcard).toBe(true);
    expect(parseHostPattern('http://localhost:11434').pattern).toBe('http://localhost:11434');
    expect(parseHostPattern('https://example.com:443').pattern).toBe('https://example.com');
  });

  it('refuses paths, bare wildcards, plain http to remote hosts and other schemes', () => {
    for (const bad of [
      '*',
      'https://*',
      'https://*.com',
      'https://example.com/v1',
      'http://example.com',
      'http://*.localhost',
      'ftp://example.com',
      'example.com',
      'https://exa mple.com',
    ]) {
      expect(parseHostPattern(bad), bad).toBeNull();
    }
  });

  it('matches URLs by scheme, host and port; wildcards cover subdomains only', () => {
    expect(hostMatches('https://api.anthropic.com', 'https://api.anthropic.com/v1/messages')).toBe(true);
    expect(hostMatches('https://api.anthropic.com', 'http://api.anthropic.com/v1')).toBe(false);
    expect(hostMatches('https://api.anthropic.com', 'https://api.anthropic.com.evil.io/')).toBe(false);
    expect(hostMatches('https://*.example.com', 'https://a.b.example.com/x')).toBe(true);
    expect(hostMatches('https://*.example.com', 'https://example.com/x')).toBe(false);
    expect(hostMatches('https://*.example.com', 'https://notexample.com/x')).toBe(false);
    expect(hostMatches('http://localhost:11434', 'http://localhost:11434/api')).toBe(true);
    expect(hostMatches('http://localhost:11434', 'http://localhost:8080/api')).toBe(false);
    expect(originOf('https://Example.com:443/a?b')).toBe('https://example.com');
    expect(originOf('javascript:alert(1)')).toBe('');
  });
});

describe('normalizePermissions', () => {
  it('returns null for tools that ask for nothing and keeps network: never', () => {
    expect(normalizePermissions(undefined)).toEqual({ ok: true, permissions: null });
    expect(normalizePermissions({})).toEqual({ ok: true, permissions: null });
    const off = normalizePermissions({ network: 'never' });
    expect(off.permissions).toEqual({ network: 'never' });
    expect(isOfflineOnly(off.permissions)).toBe(true);
    expect(needsConsent(off.permissions)).toBe(false);
  });

  it('normalises hosts and secrets', () => {
    const res = normalizePermissions(netPerms);
    expect(res.ok).toBe(true);
    expect(res.permissions.network).toEqual({
      hosts: ['https://api.anthropic.com', 'https://*.example.com'],
      userHosts: false,
      stream: true,
    });
    expect(res.permissions.secrets[0]).toEqual({
      id: 'llm-key',
      label: 'API key',
      kind: 'api-key',
      hosts: ['https://api.anthropic.com'],
    });
    expect(needsConsent(res.permissions)).toBe(true);
  });

  it('allows offline-only secrets (signing, TOTP) without network', () => {
    const res = normalizePermissions({ network: 'never', secrets: [{ id: 'totp', kind: 'totp' }] });
    expect(res.ok).toBe(true);
    expect(res.permissions.secrets[0].hosts).toEqual([]);
  });

  it('refuses contradictions and bad entries', () => {
    const bad = [
      { network: { hosts: [] } },
      { network: { hosts: ['https://example.com/path'] } },
      { network: 'sometimes' },
      { network: 'never', secrets: [{ id: 'k', hosts: ['https://example.com'] }] },
      { secrets: [{ id: 'k', hosts: ['https://example.com'] }] },
      { network: { hosts: ['https://a.com'] }, secrets: [{ id: 'k', hosts: ['https://b.com'] }] },
      { secrets: [{ id: 'Bad Id' }] },
      { secrets: [{ id: 'k', kind: 'password-manager' }] },
      { secrets: [{ id: 'k' }, { id: 'k' }] },
      { network: { hosts: Array.from({ length: 21 }, (_, i) => `https://h${i}.example.com`) } },
    ];
    for (const raw of bad) expect(normalizePermissions(raw).ok, JSON.stringify(raw)).toBe(false);
  });

  it('accepts userHosts without fixed hosts', () => {
    const res = normalizePermissions({ network: { userHosts: true } });
    expect(res.ok).toBe(true);
    expect(res.permissions.network).toEqual({ hosts: [], userHosts: true, stream: false });
  });
});

describe('tool schema permissions', () => {
  it('keeps permissions on script tools', () => {
    const res = validateCustomTool(scriptTool(netPerms));
    expect(res.ok).toBe(true);
    expect(res.tool.permissions.network.hosts).toContain('https://api.anthropic.com');
  });

  it('lets any mode declare offline-only but only scripts ask for hosts', () => {
    const tpl = {
      schemaVersion: 1,
      id: 'tpl-tool',
      name: 'Tpl',
      mode: 'template',
      outputs: [{ label: 'Out', template: 'x' }],
    };
    expect(validateCustomTool({ ...tpl, permissions: { network: 'never' } }).tool.permissions).toEqual({
      network: 'never',
    });
    const res = validateCustomTool({ ...tpl, permissions: { network: { hosts: ['https://a.com'] } } });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Only script tools/);
  });
});

describe('capability review and trust grants', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the old digest for scripts without network or secrets', () => {
    const tool = validateCustomTool(scriptTool(null)).tool;
    expect(inspectToolCapabilities(tool).digest).toBe(sha256Hex('return input;'));
    const off = validateCustomTool(scriptTool({ network: 'never' })).tool;
    expect(inspectToolCapabilities(off).digest).toBe(sha256Hex('return input;'));
    expect(canonicalPermissions(off.permissions)).toBe('');
  });

  it('lists network and secrets as elevated capabilities and summarises them', () => {
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    const m = inspectToolCapabilities(tool);
    expect(m.elevated.map(c => c.id)).toEqual(['script', 'network', 'secrets']);
    expect(m.hosts).toEqual(['https://api.anthropic.com', 'https://*.example.com']);
    expect(m.secrets).toEqual(['llm-key']);
    const html = permissionSummaryHtml(tool);
    expect(html).toContain('https://api.anthropic.com');
    expect(html).toContain('API key (api-key), sent to https://api.anthropic.com');
  });

  it('shows an Offline only capability for tools that declare it', () => {
    const tool = validateCustomTool(scriptTool({ network: 'never' })).tool;
    expect(inspectToolCapabilities(tool).capabilities.map(c => c.id)).toContain('offline-only');
  });

  it('asks again when hosts or secrets change, even with the same code', () => {
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    trustStore.grant('tool', tool);
    expect(trustStore.isTrusted('tool', tool)).toBe(true);
    const moreHosts = validateCustomTool(
      scriptTool({ ...netPerms, network: { ...netPerms.network, hosts: [...netPerms.network.hosts, 'https://x.io'] } }),
    ).tool;
    expect(trustStore.isTrusted('tool', moreHosts)).toBe(false);
    const fewerSecrets = validateCustomTool(scriptTool({ network: netPerms.network })).tool;
    expect(trustStore.isTrusted('tool', fewerSecrets)).toBe(false);
  });

  it('records only the hosts and secrets the user approved', () => {
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    trustStore.grant('tool', tool, { hosts: ['https://api.anthropic.com'], secrets: [] });
    expect(trustStore.isHostGranted('llm-chat', 'https://api.anthropic.com/v1/messages')).toBe(true);
    expect(trustStore.isHostGranted('llm-chat', 'https://a.example.com/')).toBe(false);
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(false);
    expect(trustStore.isHostGranted('other-tool', 'https://api.anthropic.com/')).toBe(false);
  });

  it('defaults to everything requested, and supports removing and adding hosts', () => {
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    trustStore.grant('tool', tool);
    expect(trustStore.isHostGranted('llm-chat', 'https://b.example.com/')).toBe(true);
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(true);

    expect(trustStore.removeHost('llm-chat', 'https://*.example.com')).toBe(true);
    expect(trustStore.isHostGranted('llm-chat', 'https://b.example.com/')).toBe(false);
    expect(trustStore.removeHost('llm-chat', 'https://*.example.com')).toBe(false);

    expect(trustStore.addUserHost('llm-chat', 'https://jira.internal.dev/rest/api')).toBe(true);
    expect(trustStore.get('tool', 'llm-chat').userHosts).toEqual(['https://jira.internal.dev']);
    expect(trustStore.isHostGranted('llm-chat', 'https://jira.internal.dev/other')).toBe(true);
    expect(trustStore.addUserHost('llm-chat', 'not a url')).toBe(false);

    expect(trustStore.removeSecret('llm-chat', 'llm-key')).toBe(true);
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(false);

    trustStore.revoke('tool', 'llm-chat');
    expect(trustStore.isHostGranted('llm-chat', 'https://api.anthropic.com/')).toBe(false);
  });
});

describe('Customize > Permissions section', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="toasts"></div>';
  });

  it('lists grants and removes a host, a secret, or everything', async () => {
    const { renderPermissionsSection } = await import('../../src/core/permissions-ui.js');
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    trustStore.grant('tool', tool);
    const body = document.createElement('div');
    document.body.appendChild(body);
    let renders = 0;
    const rerender = () => {
      renders++;
      renderPermissionsSection(body, { rerender });
    };
    renderPermissionsSection(body, { rerender });
    expect(body.textContent).toContain('https://api.anthropic.com');
    expect(body.textContent).toContain('llm-key');

    body.querySelector('[data-perm-host="https://*.example.com"]').click();
    expect(trustStore.get('tool', 'llm-chat').hosts).toEqual(['https://api.anthropic.com']);
    body.querySelector('[data-perm-secret="llm-key"]').click();
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(false);
    expect(renders).toBe(2);

    body.querySelector('[data-perm-revoke="llm-chat"]').click();
    document.querySelector('[data-confirm-ok]').click();
    expect(trustStore.get('tool', 'llm-chat')).toBeNull();
    expect(body.textContent).toContain('No tool has been given access yet');
  });

  it('re-grants a removed declared host or secret via addToolGrantItem', async () => {
    const { addToolGrantItem } = await import('../../src/core/capabilities.js');
    const tool = validateCustomTool(scriptTool(netPerms)).tool;
    trustStore.grant('tool', tool);
    trustStore.removeHost('llm-chat', 'https://*.example.com');
    trustStore.removeSecret('llm-chat', 'llm-key');
    expect(trustStore.isHostGranted('llm-chat', 'https://b.example.com/')).toBe(false);
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(false);

    expect(addToolGrantItem('llm-chat', 'hosts', 'https://*.example.com')).toBe(true);
    expect(addToolGrantItem('llm-chat', 'secrets', 'llm-key')).toBe(true);
    expect(trustStore.isHostGranted('llm-chat', 'https://b.example.com/')).toBe(true);
    expect(trustStore.isSecretGranted('llm-chat', 'llm-key')).toBe(true);
  });

  it('drops empty built-in grant records when the last user host is removed', () => {
    trustStore.grantBuiltin('jwt');
    trustStore.addUserHost('jwt', 'https://issuer.example.com/keys');
    expect(trustStore.get('tool', 'jwt')).not.toBeNull();
    expect(trustStore.removeHost('jwt', 'https://issuer.example.com')).toBe(true);
    expect(trustStore.get('tool', 'jwt')).toBeNull();
  });
});
