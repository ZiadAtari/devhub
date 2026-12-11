/* =============================================================================
   HOME: built-in landing view. Zero hard dependencies on any optional tool.
   ============================================================================= */
import DevHub from './hub.js';
import './home.css';
import { bannerHTML } from './storage-ui.js';

DevHub.register({
  id: 'home',
  order: 0,
  name: 'Home',
  group: '',
  icon: 'home',
  desc: '',
  onArg(arg) {
    DevHub.homeWidgets.forEach(w => {
      if (!DevHub.isHidden(w.id) && typeof w.onArg === 'function') {
        try {
          w.onArg(arg);
        } catch (e) {
          console.error(e);
        }
      }
    });
  },
  render(el, ctx) {
    const { icon, esc, go, $ } = DevHub;
    const d = new Date();
    const visible = DevHub.visibleTools().filter(t => t.id !== 'home');
    const groups = [];
    visible.forEach(t => {
      let g = groups.find(x => x[0] === t.group);
      if (!g) groups.push((g = [t.group, []]));
      g[1].push(t);
    });

    const badge = DevHub.connection.getBadgeInfo();
    const isOffline = badge.mode === 'offline';
    const hosts = DevHub.connection.allowedHosts();
    const securityCopy = isOffline
      ? `<b>Nothing is sent over the network.</b> This page's security policy blocks every request. Tool inputs such as passwords, tokens and keys are never saved. Only tickets and settings are kept, in this browser's storage or in a file you choose.`
      : badge.mode === 'allowlist'
        ? `<b>Allowlisted connection mode.</b> Network sync is restricted by CSP to: <span class="mono">${esc(hosts.join(', ') || 'none')}</span>. Tool inputs such as passwords, tokens and keys are never stored or synced.`
        : `<b>Online connection mode.</b> HTTPS and localhost sync endpoints are permitted by CSP. Tool inputs such as passwords, tokens and keys stay local-only and are never stored or synced.`;

    el.innerHTML = `<div style="max-width:1100px">
      <div class="home-banner">${bannerHTML()}</div>
      <div class="hsmart"><div class="hsmart-in">${icon('wand', 18)}<textarea id="hm-smart" rows="1" spellcheck="false" placeholder="Paste anything: an error, a log, a JWT, JSON, a curl command, a cron expression, a UUID, a certificate… DevHub picks the tool."></textarea></div><div class="hsmart-out" id="hm-smart-out"></div></div>
      <div class="h2">${esc(d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</div>
      <div id="hm-widgets"></div>
      <div class="row" style="margin-bottom:10px">
        <div class="h2" style="margin:0">Tools</div>
        <span class="faint" style="font-size:12px">${visible.length} active</span>
        <div class="spacer"></div>
        <button class="btn sm ghost" id="hm-cust">${icon('sliders', 14)} Customize</button>
      </div>
      ${
        groups.length
          ? groups
              .map(
                ([g, ts]) =>
                  `<div class="tool-group"><div class="tool-group-name">${esc(g)}</div><div class="tools">${ts.map(t => `<div class="tool-card" data-go="${t.id}"><div class="tool-ic">${icon(t.icon, 18)}</div><div><b>${esc(t.name)}</b><span>${esc(t.desc || '')}</span></div></div>`).join('')}</div></div>`,
              )
              .join('')
          : `<div class="panel"><div class="muted">No tools are currently visible. Open <b>Customize</b> to show hidden tools or rebuild with a preset.</div></div>`
      }
      <div class="privacy${isOffline ? '' : ' conn-warn'}">${icon(badge.icon)}<div>${securityCopy}</div></div>
    </div>`;

    const widgetsHost = $('#hm-widgets', el);
    const widgetCleanups = [];
    DevHub.homeWidgets.forEach(w => {
      if (DevHub.isHidden(w.id)) return;
      const box = document.createElement('div');
      box.className = 'hm-widget';
      box.dataset.widget = w.id;
      try {
        const clean = w.render(box, { arg: ctx && ctx.arg, go, esc, icon });
        if (typeof clean === 'function') widgetCleanups.push(clean);
        if (box.innerHTML.trim()) widgetsHost.appendChild(box);
      } catch (e) {
        console.error(e);
      }
    });

    const sm = $('#hm-smart', el),
      so = $('#hm-smart-out', el);
    const smart = () => {
      const v = sm.value.trim();
      sm.style.height = 'auto';
      sm.style.height = Math.min(220, sm.scrollHeight) + 'px';
      const hits = v ? DevHub.detect(v).filter(h => DevHub.byId[h.tool] && !DevHub.isHidden(h.tool)) : [];
      so.innerHTML = hits.length
        ? `<span class="faint">Looks like ${esc(hits[0].what)}:</span>` +
          hits
            .slice(0, 5)
            .map(
              (h, i) =>
                `<button class="btn sm${i ? '' : ' primary'}" data-smart="${h.tool}">${icon(DevHub.byId[h.tool].icon, 14)} ${esc(h.label)}</button>`,
            )
            .join('')
        : '';
    };
    sm.addEventListener('input', smart);
    sm.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        const b = $('[data-smart]', so);
        if (b) {
          e.preventDefault();
          b.click();
        }
      }
    });
    so.addEventListener('click', e => {
      const b = e.target.closest('[data-smart]');
      if (b) DevHub.send(b.dataset.smart, sm.value.trim());
    });
    $('#hm-cust', el).addEventListener('click', () => DevHub.openCustomize && DevHub.openCustomize());
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-t]');
      if (t) return go('tasks', t.dataset.t);
      const g = e.target.closest('[data-go]');
      if (g) go(g.dataset.go);
    });
    return () => {
      widgetCleanups.forEach(fn => {
        try {
          fn();
        } catch (e) {
          console.error(e);
        }
      });
    };
  },
});
