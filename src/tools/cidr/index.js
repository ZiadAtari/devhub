/* =============================================================================
   SUBNET CALCULATOR: IPv4 CIDR ranges. Network, broadcast, host range, masks,
   address type, splitting into smaller subnets, "is this IP in range?" and an
   overlap check for a list of CIDRs (VPCs, Docker networks, VPN routes).
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon, store } = DevHub;

const toInt = ip => {
  const p = ip.trim().split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255))
    throw new Error(`"${ip}" is not a valid IPv4 address`);
  return p.reduce((a, x) => a * 256 + +x, 0);
};
const toIp = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const maskOf = p => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
function parse(s) {
  s = s.trim();
  let ip, p;
  let m = /^([\d.]+)\s*\/\s*(\d{1,2})$/.exec(s);
  if (m) {
    ip = m[1];
    p = +m[2];
  } else if ((m = /^([\d.]+)\s+([\d.]+)$/.exec(s))) {
    ip = m[1];
    const mk = toInt(m[2]);
    p = mk.toString(2).replace(/0+$/, '').length;
    if (maskOf(p) !== mk) throw new Error('That netmask is not contiguous');
  } else {
    ip = s;
    p = 32;
  }
  if (p > 32) throw new Error('Prefix must be 0–32');
  const n = toInt(ip),
    mask = maskOf(p),
    net = (n & mask) >>> 0,
    bc = (net | ~mask) >>> 0;
  return { ip: n, p, mask, net, bc, size: 2 ** (32 - p) };
}
const RANGES = [
  ['0.0.0.0/8', '"This" network'],
  ['10.0.0.0/8', 'Private (RFC 1918)'],
  ['100.64.0.0/10', 'Carrier-grade NAT / Tailscale'],
  ['127.0.0.0/8', 'Loopback'],
  ['169.254.0.0/16', 'Link-local (no DHCP; also cloud metadata 169.254.169.254)'],
  ['172.16.0.0/12', 'Private (RFC 1918; Docker uses 172.17+)'],
  ['192.0.2.0/24', 'Documentation (TEST-NET-1)'],
  ['192.168.0.0/16', 'Private (RFC 1918)'],
  ['198.18.0.0/15', 'Benchmarking'],
  ['198.51.100.0/24', 'Documentation (TEST-NET-2)'],
  ['203.0.113.0/24', 'Documentation (TEST-NET-3)'],
  ['224.0.0.0/4', 'Multicast'],
  ['240.0.0.0/4', 'Reserved'],
  ['255.255.255.255/32', 'Broadcast'],
];
// The type of an address, or of a whole block from n to end.
export const kindOf = (n, end = n) => {
  let partly = false;
  for (const [c, k] of RANGES) {
    const r = parse(c);
    if (n >= r.net && end <= r.bc) return k;
    if (n <= r.bc && end >= r.net) partly = true;
  }
  return partly ? 'Mixed: public and special-purpose addresses' : 'Public';
};
const bin = n =>
  n
    .toString(2)
    .padStart(32, '0')
    .replace(/(.{8})(?!$)/g, '$1.');

DevHub.register({
  id: 'cidr',
  order: 52,
  name: 'Subnet calculator',
  group: 'Web & network',
  icon: 'network',
  kit: 'web',
  desc: 'IPv4 CIDR ranges, masks, host counts, splitting and overlap checks',
  keywords: 'cidr subnet ip ipv4 netmask mask network broadcast range hosts calculator vpc overlap private address',
  detect: {
    priority: 45,
    test: ({ raw, one }) =>
      one &&
      /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(raw) &&
      raw
        .split('/')[0]
        .split('.')
        .every(o => +o <= 255) &&
      !(+raw.split('/')[1] > 32) && { what: 'an IPv4 address', label: 'Calculate this subnet' },
  },
  render(el, ctx) {
    el.innerHTML = `<div class="narrow" style="max-width:1000px"><div class="panel"><div class="row"><input class="input mono" id="ci-in" style="flex:1;font-size:15px;height:40px" placeholder="10.20.0.0/16 · 192.168.1.10 255.255.255.0" spellcheck="false"></div><div id="ci-err"></div><div id="ci-out" style="margin-top:14px"></div></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h3>Is an IP in this range?</h3></div><input class="input mono" id="ci-test" style="width:100%" placeholder="10.20.5.17"><div id="ci-test-out"></div></div>
        <div class="panel"><div class="panel-head"><h3>Split into subnets</h3></div><div class="row"><span class="muted">New prefix /</span><input class="input mono num" id="ci-split" type="number" min="1" max="32"></div><div id="ci-split-out" style="margin-top:10px;max-height:260px;overflow:auto"></div></div></div>
      <div class="panel"><div class="panel-head"><h3>Overlap check</h3><span class="faint" style="font-size:12.5px">one CIDR per line, e.g. your VPCs, VPN routes and Docker networks</span></div><textarea class="input mono" id="ci-list" rows="5" style="width:100%" spellcheck="false" placeholder="10.0.0.0/16\n10.0.128.0/20\n172.17.0.0/16\n192.168.0.0/24"></textarea><div id="ci-list-out"></div></div></div>`;
    const inp = $('#ci-in', el);
    let cur = null;
    function run() {
      store.set('cidr-last', inp.value);
      $('#ci-err', el).innerHTML = '';
      try {
        cur = inp.value.trim() ? parse(inp.value) : null;
      } catch (e) {
        cur = null;
        $('#ci-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
      if (!cur) {
        $('#ci-out', el).innerHTML = '';
        return;
      }
      const c = cur,
        hosts = c.p >= 31 ? c.size : c.size - 2;
      const first = c.p >= 31 ? c.net : c.net + 1,
        lastH = c.p >= 31 ? c.bc : c.bc - 1;
      const rows = [
        ['CIDR', `${toIp(c.net)}/${c.p}`],
        ['Netmask', toIp(c.mask)],
        ['Wildcard', toIp(~c.mask >>> 0)],
        ['Network', toIp(c.net)],
        ['Broadcast', c.p >= 31 ? '—' : toIp(c.bc)],
        ['Usable hosts', `${toIp(first)} – ${toIp(lastH)}`],
        ['Host count', hosts.toLocaleString() + (c.p < 31 ? ` (${c.size.toLocaleString()} addresses)` : '')],
        ['Type', kindOf(c.net, c.bc)],
        ['Binary IP', bin(c.ip)],
        ['Binary mask', bin(c.mask)],
      ];
      $('#ci-out', el).innerHTML =
        `<div class="kv" style="grid-template-columns:120px 1fr auto">${rows.map(([k, v]) => `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" aria-label="Copy value">${icon('copy', 13)}</button>`).join('')}</div>${c.ip !== c.net && c.p < 32 ? `<div class="msg warn">${toIp(c.ip)} is a host inside ${toIp(c.net)}/${c.p}, not the network address. Most tools expect ${toIp(c.net)}/${c.p}.</div>` : ''}`;
      const sp = $('#ci-split', el);
      if (!sp.value || +sp.value <= c.p) sp.value = Math.min(32, c.p + 2);
      split();
      test();
    }
    function split() {
      const o = $('#ci-split-out', el),
        np = +$('#ci-split', el).value;
      if (!cur || !np || np <= cur.p || np > 32) {
        o.innerHTML = cur ? '<span class="faint">Pick a prefix longer than /' + cur.p + '</span>' : '';
        return;
      }
      const n = 2 ** (np - cur.p),
        step = 2 ** (32 - np);
      o.innerHTML = `<div class="faint" style="font-size:12.5px;margin-bottom:6px">${n.toLocaleString()} subnets of ${step.toLocaleString()} addresses</div><table class="tbl">${Array.from(
        { length: Math.min(n, 256) },
        (_, i) => {
          const s = cur.net + i * step;
          return `<tr><td class="mono">${toIp(s)}/${np}</td><td class="mono faint">${toIp(s)} – ${toIp(s + step - 1)}</td></tr>`;
        },
      ).join('')}</table>${n > 256 ? `<div class="faint">…${n - 256} more</div>` : ''}`;
    }
    function test() {
      const v = $('#ci-test', el).value.trim(),
        o = $('#ci-test-out', el);
      if (!v || !cur) {
        o.innerHTML = '';
        return;
      }
      try {
        const n = toInt(v);
        o.innerHTML =
          n >= cur.net && n <= cur.bc
            ? `<div class="msg ok">${icon('check', 13)} ${esc(v)} is inside ${toIp(cur.net)}/${cur.p}${n === cur.net ? ' (it is the network address)' : n === cur.bc && cur.p < 31 ? ' (it is the broadcast address)' : ''}.</div>`
            : `<div class="msg err">${esc(v)} is outside ${toIp(cur.net)}/${cur.p}. Type: ${esc(kindOf(n))}.</div>`;
      } catch (e) {
        o.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
    }
    function overlap() {
      const o = $('#ci-list-out', el),
        L = $('#ci-list', el)
          .value.split('\n')
          .map(s => s.replace(/#.*/, '').trim())
          .filter(Boolean);
      store.set('cidr-list', $('#ci-list', el).value);
      if (!L.length) {
        o.innerHTML = '';
        return;
      }
      const rs = [];
      const errs = [];
      L.forEach(s => {
        try {
          rs.push({ s, ...parse(s) });
        } catch (e) {
          errs.push(e.message);
        }
      });
      const hits = [];
      for (let i = 0; i < rs.length; i++)
        for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i],
            b = rs[j];
          if (a.net <= b.bc && b.net <= a.bc)
            hits.push(
              `${a.s} and ${b.s} overlap${a.net <= b.net && a.bc >= b.bc ? ` (${b.s} is inside ${a.s})` : b.net <= a.net && b.bc >= a.bc ? ` (${a.s} is inside ${b.s})` : ''}`,
            );
        }
      o.innerHTML =
        errs.map(e => `<div class="msg err">${esc(e)}</div>`).join('') +
        (hits.length
          ? hits.map(h => `<div class="msg warn">${esc(h)}</div>`).join('')
          : rs.length > 1
            ? `<div class="msg ok">${icon('check', 13)} No overlaps between ${rs.length} ranges.</div>`
            : '');
    }
    inp.oninput = run;
    $('#ci-split', el).oninput = split;
    $('#ci-test', el).oninput = test;
    $('#ci-list', el).oninput = DevHub.debounce(overlap, 150);
    inp.value = ctx.input != null ? ctx.input.trim() : store.get('cidr-last', '10.20.0.0/16');
    $('#ci-list', el).value = store.get('cidr-list', '');
    run();
    overlap();
    inp.focus();
  },
});
