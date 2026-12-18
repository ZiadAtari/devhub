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

/** "Allow <tool> to connect to <host>?" Resolves true when the user allows it. */
export function askHostApproval({ tool, origin }) {
  return new Promise(resolve => {
    let answered = false;
    const done = ok => {
      if (answered) return;
      answered = true;
      resolve(ok);
    };
    const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Allow a connection', onClose: () => done(false) });
    const name = esc(tool.name || tool.id);
    m.box.innerHTML = `<div class="dlg net-ask">
      <div class="dlg-head"><b>Let ${name} connect to ${esc(origin)}?</b></div>
      <p class="muted" style="margin:0 0 8px">${name} wants to send a request to <span class="mono">${esc(origin)}</span>. It can send that site anything it shows or you type into it, and DevHub remembers your answer for this tool.</p>
      <p class="faint" style="margin:0;font-size:12px">You can take it back any time in Customize &gt; Permissions.</p>
      <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-net-deny>Don't allow</button><button type="button" class="btn sm primary" data-net-allow>Allow</button></div>
    </div>`;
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

export function renderNetworkSection(body, { rerender }) {
  const log = netBroker.log();
  const rel = netBroker.relays.list();
  const lim = netBroker.limits;
  body.innerHTML = `<section class="settings-sec">
      <div class="settings-sec-head"><h3>Recent requests</h3>${log.length ? '<button type="button" class="btn sm ghost" id="net-clear">Clear</button>' : ''}</div>
      <p class="muted net-intro">Every request a tool makes, newest first: the tool, method, host, path, result, size and time. Headers, query strings and bodies are never recorded. Kept in this browser only (last ${esc(String(200))}).</p>
      ${
        log.length
          ? `<div class="net-log-wrap"><table class="tbl net-log"><thead><tr><th>When</th><th>Tool</th><th>Request</th><th>Result</th><th class="num">Size</th><th class="num">Time</th></tr></thead><tbody>${log
              .map(
                e => `<tr>
          <td class="faint">${esc(relTime(e.t))}</td>
          <td>${esc(toolName(e.tool))}</td>
          <td class="mono"><b>${esc(e.method)}</b> ${esc(e.host)}${esc(e.path)}${e.relay ? ' <span class="chip">relay</span>' : ''}</td>
          <td>${e.error ? `<span class="chip err">${esc(ERROR_TEXT[e.error] || e.error)}</span>` : `<span class="chip ${e.status < 400 ? 'ok' : 'warn'}">${esc(String(e.status))}</span>`}</td>
          <td class="num faint">${esc(fmtBytes(e.bytes))}</td>
          <td class="num faint">${e.ms != null ? esc(String(e.ms)) + ' ms' : ''}</td>
        </tr>`,
              )
              .join('')}</tbody></table></div>`
          : `<div class="panel net-empty">${icon('network', 16)} <span>No tool has made a request yet.</span></div>`
      }
      <p class="faint net-limits">Limits per tool: ${lim.inFlight} requests at once, ${lim.perMinute} a minute, ${lim.timeoutMs / 1000} s each, ${lim.maxResponseBytes / 1048576} MB per answer. Requests never send cookies.</p>
    </section>
    <section class="settings-sec">
      <div class="settings-sec-head"><h3>Relays</h3></div>
      <p class="muted net-intro">Some services don't let a browser page read their answers (no CORS headers). If you run your own forwarder for one, send its requests through it here. DevHub sends the request to the relay with the real address in an <code>X-DevHub-Target</code> header. The relay sees everything, secrets included, so only use one you run yourself.</p>
      ${rel
        .map(
          r =>
            `<div class="row net-relay" data-relay="${esc(r.host)}"><span class="mono">${esc(r.host)}</span><span class="faint">via</span><span class="mono net-relay-url">${esc(r.relay)}</span><div class="spacer"></div><button type="button" class="btn sm ghost" data-relay-del title="Remove relay for ${esc(r.host)}">Remove</button></div>`,
        )
        .join('')}
      <form class="row net-relay-form" id="net-relay-form">
        <input class="input sm mono" id="net-relay-host" placeholder="https://yourcompany.atlassian.net" aria-label="Host">
        <input class="input sm mono" id="net-relay-url" placeholder="https://relay.example.workers.dev" aria-label="Relay URL">
        <button type="submit" class="btn sm">Add relay</button>
      </form>
    </section>`;

  body.onclick = e => {
    if (e.target.closest('#net-clear')) {
      confirmDialog({
        title: 'Clear the request log?',
        message: 'This removes the list of recent requests from this browser.',
        confirmLabel: 'Clear',
        onConfirm: () => {
          netBroker.clearLog();
          rerender();
        },
      });
      return;
    }
    const del = e.target.closest('[data-relay-del]');
    if (del) {
      netBroker.relays.remove(del.closest('[data-relay]').dataset.relay);
      rerender();
    }
  };
  $('#net-relay-form', body).addEventListener('submit', e => {
    e.preventDefault();
    try {
      const host = netBroker.relays.set($('#net-relay-host', body).value, $('#net-relay-url', body).value);
      toast(`Requests to ${host} now go through your relay`);
      rerender();
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });
}

let ready = false;
export function initToolNetwork() {
  if (ready) return;
  ready = true;
  Hub.net = { request: netBroker.request, toolHost: toolNetHost };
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
