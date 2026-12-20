/* =============================================================================
   TOOL NETWORK UI: turns the broker on for this build (Hub.net), asks the user
   before a tool reaches a new host, and adds Customize > Network (request log
   and relays). Only builds that let tools use the network import this file.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { modal, toast, confirmDialog } from './ui.js';
import { netBroker, toolNetHost } from './net-broker.js';
import { isOfflineOnly } from './permissions.js';
import { makeStreamReader } from './net-stream.js';
import './net.css';

function safePathOf(url) {
  try {
    const u = new URL(url);
    return u.pathname || '/';
  } catch (e) {
    return '/';
  }
}

/** "Allow <tool> to connect to <host>?" Resolves true (allow), false (explicit deny), or 'dismiss' (Esc/Close). */
export function askHostApproval({ tool, origin, url, method = 'GET' }) {
  return new Promise(resolve => {
    let answered = false;
    const done = val => {
      if (answered) return;
      answered = true;
      resolve(val);
    };
    const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Allow a connection', onClose: () => done('dismiss') });
    const name = esc(tool.name || tool.id);
    const reqPreview = url ? `${esc(String(method || 'GET').toUpperCase())} ${esc(safePathOf(url))}` : '';
    m.box.innerHTML = `<div class="dlg net-ask">
      <div class="dlg-head"><b>Let ${name} connect to ${esc(origin)}?</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
      <p class="muted" style="margin:0 0 8px">${name} wants to send a request to <span class="mono">${esc(origin)}</span>. It can send that site anything it shows or you type into it, and DevHub remembers your answer for this tool.</p>
      ${reqPreview ? `<div class="mono faint net-ask-req">First request: ${reqPreview}</div>` : ''}
      <p class="faint net-ask-note">You can take it back any time in Customize &gt; Permissions.</p>
      <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-net-deny>Don't allow</button><button type="button" class="btn sm primary" data-net-allow>${icon('network', 13)} Allow</button></div>
    </div>`;
    m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
    $('[data-net-deny]', m.box).addEventListener('click', () => {
      done(false);
      m.close();
    });
    $('[data-net-allow]', m.box).addEventListener('click', () => {
      done(true);
      m.close();
    });
    setTimeout(() => $('[data-net-deny]', m.box)?.focus(), 0);
  });
}

const toolName = id => Hub.byId?.[id]?.name || id;
const fmtBytes = n =>
  n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const ERROR_TEXT = {
  blocked: 'Blocked (Offline or not allowed by this build)',
  'host-not-granted': 'Host not allowed',
  denied: 'You said no',
  'secret-not-declared': 'Secret not declared',
  'secret-not-granted': 'Secret not allowed',
  'secret-host': 'Secret not for this host',
  'secret-missing': 'Secret not saved',
  'rate-limited': 'Over the limit',
  timeout: 'Timed out',
  cancelled: 'Cancelled',
  'too-large': 'Too large',
  redirect: 'Redirect refused',
  network: 'Failed (network or CORS)',
  'bad-json': 'Bad JSON',
};

const filterState = { mode: 'all', tool: '' };
let logUnsub = null;

function buildTableHtml(allLog) {
  const log = allLog.filter(e => {
    if (filterState.mode === 'errors' && !e.error && e.status < 400) return false;
    if (filterState.tool && e.tool !== filterState.tool) return false;
    return true;
  });
  return log.length
    ? `<div class="net-log-wrap"><table class="tbl net-log"><thead><tr><th>When</th><th>Tool</th><th>Request</th><th>Result</th><th class="num">Size</th><th class="num">Time</th></tr></thead><tbody>${log
        .map(
          e => `<tr>
      <td class="faint">${esc(relTime(e.t))}</td>
      <td>${esc(toolName(e.tool))}</td>
      <td><div class="net-req-cell"><span class="net-method mono">${esc(e.method)}</span><span class="mono net-url" title="${esc(e.host + e.path)}">${esc(e.host)}${esc(e.path)}</span>${e.relay ? '<span class="chip">relay</span>' : ''}</div></td>
      <td>${e.error ? `<span class="chip err">${esc(ERROR_TEXT[e.error] || e.error)}</span>` : `<span class="chip ${e.status < 400 ? 'ok' : 'warn'}">${esc(String(e.status))}</span>`}</td>
      <td class="num faint">${esc(fmtBytes(e.bytes))}</td>
      <td class="num faint">${e.ms != null ? esc(String(e.ms)) + ' ms' : ''}</td>
    </tr>`,
        )
        .join('')}</tbody></table></div>`
    : allLog.length
      ? `<div class="panel net-empty">${icon('network', 16)} <span>No requests match this filter.</span></div>`
      : `<div class="panel net-empty">${icon('network', 16)} <span>No tool has made a request yet.</span></div>`;
}

function buildFilterBarHtml(allLog) {
  const tools = [...new Set(allLog.map(e => e.tool))].sort((a, b) => toolName(a).localeCompare(toolName(b)));
  if (filterState.tool && !tools.includes(filterState.tool)) filterState.tool = '';
  return `<div class="seg" role="group" aria-label="Filter requests">
    <button type="button" data-net-mode="all" aria-pressed="${filterState.mode === 'all'}"${filterState.mode === 'all' ? ' class="on"' : ''}>All (${allLog.length})</button>
    <button type="button" data-net-mode="errors" aria-pressed="${filterState.mode === 'errors'}"${filterState.mode === 'errors' ? ' class="on"' : ''}>Errors</button>
  </div>${
    tools.length > 1
      ? `<select class="input sm" id="net-tool-filter" aria-label="Filter by tool"><option value="">All tools</option>${tools
          .map(
            id =>
              `<option value="${esc(id)}"${filterState.tool === id ? ' selected' : ''}>${esc(toolName(id))}</option>`,
          )
          .join('')}</select>`
      : ''
  }`;
}

export function renderNetworkSection(body, { rerender }) {
  if (logUnsub) {
    logUnsub();
    logUnsub = null;
  }
  const allLog = netBroker.log();
  const rel = netBroker.relays.list();
  const lim = netBroker.limits;
  const offline = Hub.connection?.isOffline?.() ?? true;
  const canToggle = Hub.connection?.canToggleOnline?.() ?? false;
  body.innerHTML = `<section class="settings-sec">
      <div class="settings-sec-head"><h3>Recent requests</h3><button type="button" class="btn sm ghost" id="net-clear"${allLog.length ? '' : ' hidden'}>Clear</button></div>
      <div class="net-status-row">
        <span class="chip ${offline ? 'ok' : 'warn'}">${icon(offline ? 'shield' : 'network', 12)} ${offline ? 'Offline · private' : 'Online'}</span>
        ${canToggle ? `<button type="button" class="btn sm" id="net-conn-toggle">${offline ? 'Go Online…' : 'Switch to Offline'}</button>` : ''}
      </div>
      <p class="muted net-intro">Every request a tool makes, newest first: the tool, method, host, path, result, size and time. Headers, query strings and bodies are never recorded. Kept in this browser only (last ${esc(String(200))}).</p>
      <div class="net-filter-bar" id="net-filter-bar"${allLog.length > 5 ? '' : ' hidden'}>${allLog.length > 5 ? buildFilterBarHtml(allLog) : ''}</div>
      <div id="net-log-table-wrap">${buildTableHtml(allLog)}</div>
      <p class="faint net-limits">Limits per tool: ${lim.inFlight} concurrent, ${lim.perMinute}/min, ${lim.timeoutMs / 1000}s timeout, ${lim.maxResponseBytes / 1048576} MB max response. Requests never send cookies.</p>
    </section>
    <section class="settings-sec">
      <details class="net-relays-adv"${rel.length ? ' open' : ''}>
        <summary><span class="dh-chev" aria-hidden="true">${icon('chevron-right', 14)}</span><span>Advanced: CORS Relays${rel.length ? ` (${rel.length})` : ''}</span></summary>
        <div class="net-relays-body">
          <p class="muted net-intro">Some services don't let a browser page read their answers (no CORS headers). If you run your own forwarder for one, send its requests through it here. DevHub sends the request to the relay with the real address in an <code>X-DevHub-Target</code> header. The relay sees everything, secrets included, so only use one you run yourself.</p>
          ${rel
            .map(
              r =>
                `<div class="row net-relay" data-relay="${esc(r.host)}" data-relay-url="${esc(r.relay)}"><span class="mono">${esc(r.host)}</span><span class="faint">via</span><span class="mono net-relay-url">${esc(r.relay)}</span><div class="spacer"></div><button type="button" class="btn sm ghost" data-relay-del title="Remove relay for ${esc(r.host)}">Remove</button></div>`,
            )
            .join('')}
          <form class="net-relay-form" id="net-relay-form">
            <div class="net-relay-fields">
              <div><label class="tb-field-lbl" for="net-relay-host">Host</label><input class="input sm mono" id="net-relay-host" placeholder="https://api.example.com" style="width:100%"></div>
              <div><label class="tb-field-lbl" for="net-relay-url">Relay URL</label><input class="input sm mono" id="net-relay-url" placeholder="https://relay.example.com" style="width:100%"></div>
              <button type="submit" class="btn sm">Add relay</button>
            </div>
          </form>
          <div class="sec-err" id="net-relay-err" role="alert"></div>
        </div>
      </details>
    </section>`;

  const bindToolFilter = () => {
    const toolSel = $('#net-tool-filter', body);
    if (toolSel) {
      toolSel.value = filterState.tool;
      toolSel.addEventListener('change', () => {
        filterState.tool = toolSel.value;
        patchTableOnly();
      });
    }
  };
  const patchTableOnly = () => {
    const latest = netBroker.log();
    const clearBtn = $('#net-clear', body);
    if (clearBtn) clearBtn.hidden = !latest.length;
    const wrap = $('#net-log-table-wrap', body);
    if (wrap) wrap.innerHTML = buildTableHtml(latest);
  };
  // Update only the table + count/options in place so filter controls keep focus during background requests.
  const patchLogRegion = () => {
    const latest = netBroker.log();
    patchTableOnly();
    const bar = $('#net-filter-bar', body);
    if (!bar) return;
    if (latest.length <= 5) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const allBtn = $('[data-net-mode="all"]', bar);
    const errBtn = $('[data-net-mode="errors"]', bar);
    if (!allBtn) {
      bar.innerHTML = buildFilterBarHtml(latest);
      bindToolFilter();
      return;
    }
    allBtn.textContent = `All (${latest.length})`;
    allBtn.classList.toggle('on', filterState.mode === 'all');
    allBtn.setAttribute('aria-pressed', String(filterState.mode === 'all'));
    if (errBtn) {
      errBtn.classList.toggle('on', filterState.mode === 'errors');
      errBtn.setAttribute('aria-pressed', String(filterState.mode === 'errors'));
    }
    const tools = [...new Set(latest.map(e => e.tool))].sort((a, b) => toolName(a).localeCompare(toolName(b)));
    const sel = $('#net-tool-filter', bar);
    if (tools.length > 1 && (!sel || sel.options.length - 1 !== tools.length)) {
      bar.innerHTML = buildFilterBarHtml(latest);
      bindToolFilter();
    }
  };
  bindToolFilter();

  logUnsub = netBroker.onChange(() => {
    if (!body.isConnected) {
      logUnsub?.();
      logUnsub = null;
      return;
    }
    patchLogRegion();
  });

  body.onclick = e => {
    const modeBtn = e.target.closest('[data-net-mode]');
    if (modeBtn) {
      filterState.mode = modeBtn.dataset.netMode;
      patchLogRegion();
      return;
    }
    if (e.target.closest('#net-conn-toggle')) {
      Hub.toggleOnlineWithConfirm?.(() => rerender());
      return;
    }
    if (e.target.closest('#net-clear')) {
      confirmDialog({
        title: 'Clear the request log?',
        message: 'This removes the list of recent requests from this browser.',
        confirmLabel: 'Clear',
        onConfirm: () => {
          netBroker.clearLog();
          patchLogRegion();
        },
      });
      return;
    }
    const del = e.target.closest('[data-relay-del]');
    if (del) {
      const row = del.closest('[data-relay]');
      const host = row.dataset.relay;
      const relayUrl = row.dataset.relayUrl;
      netBroker.relays.remove(host);
      toast(`Removed relay for ${host}`, 'info', {
        action: {
          label: 'Undo',
          run: () => {
            try {
              netBroker.relays.set(host, relayUrl);
              if (body.isConnected) rerender();
            } catch (ex) {}
          },
        },
      });
      rerender();
    }
  };
  $('#net-relay-form', body).addEventListener('submit', e => {
    e.preventDefault();
    const errEl = $('#net-relay-err', body);
    errEl.textContent = '';
    try {
      const host = netBroker.relays.set($('#net-relay-host', body).value, $('#net-relay-url', body).value);
      toast(`Requests to ${host} now go through your relay`);
      rerender();
    } catch (ex) {
      errEl.textContent = ex.message;
    }
  });
}

let ready = false;
export function initToolNetwork() {
  if (ready) return;
  ready = true;
  Hub.net = { request: netBroker.request, toolHost: toolNetHost, clearDenied: netBroker.clearDenied };
  Hub.toolNet = t => ({
    available: () => !isOfflineOnly(t.permissions),
    // A streamed response comes back with chunks(), lines(), events(), text() and cancel() on it.
    request: async (opts, o) => {
      const res = await netBroker.request(
        { id: t.id, name: t.name, permissions: t.permissions || null, builtin: true },
        opts,
        o,
      );
      if (!res.stream) return res;
      const { stream, ...meta } = res;
      return {
        ...meta,
        ...makeStreamReader(
          () => stream.read(),
          () => stream.cancel(),
        ),
      };
    },
  });
  netBroker.setApprovalPrompt(askHostApproval);
  Hub.registerSettingsSection({
    id: 'network',
    label: 'Network',
    icon: 'network',
    order: 47,
    render: renderNetworkSection,
  });
}
