/* =============================================================================
   PERMISSIONS SECTION (Customize > Permissions): every tool grant in this
   browser, with reversible host/secret/schedule toggles and one-click revoke.
   Grants never sync or export.
   ============================================================================= */
import Hub from './hub.js';
import { esc, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, confirmDialog } from './ui.js';
import { addToolGrantItem, inspectToolCapabilities, trustStore } from './capabilities.js';
import { isOfflineOnly, networkRequest } from './permissions.js';
import { scheduleRequest, describeEvery } from './schedule.js';
import './permissions.css';

const toolName = id => Hub.byId?.[id]?.name || id;

function grantCard(rec) {
  const tool = Hub.byId?.[rec.id];
  const declaredHosts = rec.builtin ? [] : networkRequest(tool?.permissions)?.hosts || [];
  const grantedDeclaredHosts = rec.hosts || [];
  const revokedDeclaredHosts = declaredHosts.filter(h => !grantedDeclaredHosts.includes(h));
  const hosts = [
    ...grantedDeclaredHosts.map(h => ({ h, user: false, off: false })),
    ...revokedDeclaredHosts.map(h => ({ h, user: false, off: true })),
    ...(rec.userHosts || []).map(h => ({ h, user: true, off: false })),
  ];

  const declaredSecrets = rec.builtin ? [] : (tool?.permissions?.secrets || []).map(s => s.id);
  const grantedSecrets = rec.secrets || [];
  const revokedSecrets = declaredSecrets.filter(s => !grantedSecrets.includes(s));
  const secrets = [...grantedSecrets.map(s => ({ s, off: false })), ...revokedSecrets.map(s => ({ s, off: true }))];

  const sch = rec.builtin ? null : scheduleRequest(tool?.permissions);
  const chip = (label, attrs, title) =>
    `<span class="chip perm-chip"><span class="mono">${esc(label)}</span><button type="button" class="perm-x" ${attrs} title="${esc(title)}" aria-label="${esc(title)}">${icon('x', 12)}</button></span>`;
  const offChip = (label, attrs, title) =>
    `<span class="chip perm-chip is-off"><span class="mono">${esc(label)}</span><button type="button" class="btn sm ghost perm-allow-btn" ${attrs} title="${esc(title)}" aria-label="${esc(title)}">Allow</button></span>`;

  return `<div class="panel perm-card" data-perm-tool="${esc(rec.id)}">
    <div class="row perm-card-head"><b>${esc(toolName(rec.id))}</b><span class="faint perm-meta">${rec.builtin ? 'Built-in tool' : 'Script trusted'}${rec.grantedAt ? ' · ' + esc(relTime(rec.grantedAt)) : ''}</span><div class="spacer"></div><button type="button" class="btn sm danger" data-perm-revoke="${esc(rec.id)}">Revoke all</button></div>
    ${
      hosts.length
        ? `<div class="perm-row"><span class="perm-label">Hosts</span><div class="perm-chips">${hosts
            .map(({ h, user, off }) =>
              off
                ? offChip(h, `data-perm-host-add="${esc(h)}"`, `Allow ${toolName(rec.id)} to reach ${h} again`)
                : chip(
                    user ? `${h} (added by you)` : h,
                    `data-perm-host="${esc(h)}"`,
                    `Stop ${toolName(rec.id)} reaching ${h}`,
                  ),
            )
            .join('')}</div></div>`
        : ''
    }
    ${
      secrets.length
        ? `<div class="perm-row"><span class="perm-label">Secrets</span><div class="perm-chips">${secrets
            .map(({ s, off }) =>
              off
                ? offChip(s, `data-perm-secret-add="${esc(s)}"`, `Allow ${toolName(rec.id)} to use ${s} again`)
                : chip(s, `data-perm-secret="${esc(s)}"`, `Stop ${toolName(rec.id)} using ${s}`),
            )
            .join('')}</div></div>`
        : ''
    }
    ${
      sch
        ? `<div class="perm-row"><span class="perm-label">Schedule</span><div class="perm-chips">${
            rec.schedule
              ? chip(
                  describeEvery(sch.everyMs),
                  'data-perm-schedule="off"',
                  `Stop ${toolName(rec.id)} running by itself`,
                )
              : `<span class="faint">Off</span><button type="button" class="btn sm" data-perm-schedule="on">Run ${esc(describeEvery(sch.everyMs))}</button>`
          }</div></div>`
        : ''
    }
    ${!hosts.length && !secrets.length && !sch ? '<div class="faint perm-none">No network or secret access.</div>' : ''}
  </div>`;
}

export function renderPermissionsSection(body, { rerender }) {
  const grants = trustStore
    .list()
    .filter(r => r && r.kind === 'tool')
    .sort((a, b) => toolName(a.id).localeCompare(toolName(b.id)));
  const offline = (Hub.tools || []).filter(t => t.id !== 'home' && isOfflineOnly(t.permissions));
  body.innerHTML = `<section class="settings-sec">
      <div class="settings-sec-head"><h3>Tool access</h3></div>
      <p class="muted perm-intro">Tools ask before they reach a website or use a saved secret, and only while DevHub is Online. What you allow is kept in this browser only. It never syncs or goes into backups.</p>
      ${grants.length ? grants.map(grantCard).join('') : `<div class="panel perm-empty">${icon('shield', 16)} <span>No tool has been given access yet.</span></div>`}
    </section>
    ${
      offline.length
        ? `<section class="settings-sec"><div class="settings-sec-head"><h3>Offline only</h3></div><p class="muted perm-intro">These built-in tools handle sensitive material and explicitly lock themselves offline — DevHub blocks any network request they make, even while Online. Other built-in tools only reach the network if you explicitly trigger an action and approve the host.</p><div class="perm-chips">${offline
            .map(t => `<span class="chip ok perm-static-badge">${icon('shield', 12)} ${esc(t.name)}</span>`)
            .join('')}</div></section>`
        : ''
    }`;

  body.onclick = e => {
    const card = e.target.closest('[data-perm-tool]');
    const id = card?.dataset.permTool;
    if (!id) return;
    const hostAdd = e.target.closest('[data-perm-host-add]')?.dataset.permHostAdd;
    if (hostAdd) {
      addToolGrantItem(id, 'hosts', hostAdd);
      toast(`${toolName(id)} can reach ${hostAdd} again`);
      return rerender();
    }
    const secretAdd = e.target.closest('[data-perm-secret-add]')?.dataset.permSecretAdd;
    if (secretAdd) {
      addToolGrantItem(id, 'secrets', secretAdd);
      toast(`${toolName(id)} can use ${secretAdd} again`);
      return rerender();
    }
    const host = e.target.closest('[data-perm-host]')?.dataset.permHost;
    if (host) {
      const rec = trustStore.get('tool', id);
      const wasUser = (rec?.userHosts || []).includes(host);
      trustStore.removeHost(id, host);
      toast(`${toolName(id)} can no longer reach ${host}`, 'info', {
        action: {
          label: 'Undo',
          run: () => {
            if (wasUser) {
              if (!trustStore.get('tool', id)) trustStore.grantBuiltin(id);
              trustStore.addUserHost(id, host);
            } else addToolGrantItem(id, 'hosts', host);
            if (body.isConnected) rerender();
          },
        },
      });
      return rerender();
    }
    const secret = e.target.closest('[data-perm-secret]')?.dataset.permSecret;
    if (secret) {
      trustStore.removeSecret(id, secret);
      toast(`${toolName(id)} can no longer use ${secret}`, 'info', {
        action: {
          label: 'Undo',
          run: () => {
            addToolGrantItem(id, 'secrets', secret);
            if (body.isConnected) rerender();
          },
        },
      });
      return rerender();
    }
    const sched = e.target.closest('[data-perm-schedule]')?.dataset.permSchedule;
    if (sched) {
      trustStore.setGrant(id, 'schedule', sched === 'on');
      toast(sched === 'on' ? `${toolName(id)} runs on its schedule again` : `${toolName(id)} no longer runs by itself`);
      return rerender();
    }
    if (e.target.closest('[data-perm-revoke]')) {
      const builtin = trustStore.get('tool', id)?.builtin;
      confirmDialog({
        title: `Revoke all access for ${toolName(id)}?`,
        message: builtin
          ? 'Every host it was allowed is removed. It asks again the next time it needs one.'
          : 'Its script stops running until you review and trust it again, and every host and secret it was allowed is removed.',
        confirmLabel: 'Revoke',
        onConfirm: () => {
          trustStore.revoke('tool', id);
          toast(`Revoked access for ${toolName(id)}`);
          rerender();
        },
      });
    }
  };
}

// Registered with the custom tools feature: builds without runtime custom tools have no grants to show.
export function initPermissionsSection() {
  Hub.registerSettingsSection({
    id: 'permissions',
    label: 'Permissions',
    icon: 'shield',
    order: 45,
    render: renderPermissionsSection,
  });
}

/** Plain-language lines for the hosts and secrets a tool asks for ('' when it asks for none). */
export function permissionSummaryHtml(tool) {
  const manifest = inspectToolCapabilities(tool);
  const rows = manifest.elevated
    .filter(c => c.id === 'network' || c.id === 'secrets' || c.id === 'schedule')
    .map(
      c =>
        `<div class="cap-perm"><div class="cap-perm-head">${esc(c.label)}</div><div class="muted cap-perm-detail">${esc(c.detail)}</div><ul class="cap-perm-list">${String(
          c.preview || '',
        )
          .split('\n')
          .filter(Boolean)
          .map(l => `<li class="mono">${esc(l)}</li>`)
          .join('')}</ul></div>`,
    );
  return rows.join('');
}
