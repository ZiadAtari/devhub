/* =============================================================================
   PERMISSIONS SECTION (Customize > Permissions): every tool grant in this
   browser, with one-click revoke. Grants never sync or export.
   ============================================================================= */
import Hub from './hub.js';
import { esc, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, confirmDialog } from './ui.js';
import { inspectToolCapabilities, trustStore } from './capabilities.js';
import { isOfflineOnly } from './permissions.js';
import { scheduleRequest, describeEvery } from './schedule.js';
import './permissions.css';

const toolName = id => Hub.byId?.[id]?.name || id;

function grantCard(rec) {
  const hosts = [
    ...(rec.hosts || []).map(h => ({ h, user: false })),
    ...(rec.userHosts || []).map(h => ({ h, user: true })),
  ];
  const secrets = rec.secrets || [];
  const sch = rec.builtin ? null : scheduleRequest(Hub.byId?.[rec.id]?.permissions);
  const chip = (label, attrs, title) =>
    `<span class="chip perm-chip"><span class="mono">${esc(label)}</span><button type="button" class="perm-x" ${attrs} title="${esc(title)}" aria-label="${esc(title)}">${icon('x', 12)}</button></span>`;
  return `<div class="panel perm-card" data-perm-tool="${esc(rec.id)}">
    <div class="row perm-card-head"><b>${esc(toolName(rec.id))}</b><span class="faint perm-meta">${rec.builtin ? 'Built-in tool' : 'Script trusted'}${rec.grantedAt ? ' · ' + esc(relTime(rec.grantedAt)) : ''}</span><div class="spacer"></div><button type="button" class="btn sm danger" data-perm-revoke="${esc(rec.id)}">Revoke all</button></div>
    ${
      hosts.length
        ? `<div class="perm-row"><span class="perm-label">Hosts</span><div class="perm-chips">${hosts
            .map(({ h, user }) =>
              chip(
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
            .map(s => chip(s, `data-perm-secret="${esc(s)}"`, `Stop ${toolName(rec.id)} using ${s}`))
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
        ? `<section class="settings-sec"><div class="settings-sec-head"><h3>Offline only</h3></div><p class="muted perm-intro">These tools never use the network. DevHub blocks any request they make, even while Online.</p><div class="perm-chips">${offline
            .map(t => `<span class="chip ok">${icon('shield', 12)} ${esc(t.name)}</span>`)
            .join('')}</div></section>`
        : ''
    }`;

  body.onclick = e => {
    const card = e.target.closest('[data-perm-tool]');
    const id = card?.dataset.permTool;
    if (!id) return;
    const host = e.target.closest('[data-perm-host]')?.dataset.permHost;
    if (host) {
      trustStore.removeHost(id, host);
      toast(`${toolName(id)} can no longer reach ${host}`);
      return rerender();
    }
    const secret = e.target.closest('[data-perm-secret]')?.dataset.permSecret;
    if (secret) {
      trustStore.removeSecret(id, secret);
      toast(`${toolName(id)} can no longer use ${secret}`);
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
