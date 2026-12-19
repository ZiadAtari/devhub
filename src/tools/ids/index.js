/* =============================================================================
   ID INSPECTOR: decode UUIDs (version, variant, embedded time for v1/v6/v7),
   ULIDs, MongoDB ObjectIds, Snowflake IDs and KSUIDs, and generate sortable IDs.
   Handy for "when was this record created?" while debugging.
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon, store, toHex } = DevHub;
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
  B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SNOW = {
  twitter: ['Twitter / X', 1288834974657n],
  discord: ['Discord', 1420070400000n],
  instagram: ['Instagram', 1314220021721n],
  unix: ['Unix epoch (0)', 0n],
};
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const when = ms => {
  const d = new Date(Number(ms));
  return isNaN(d) ? 'invalid' : `${d.toISOString()}  ·  ${d.toLocaleString()}  ·  ${DevHub.relTime(Number(ms))}`;
};

function inspect(raw, epoch) {
  const s = raw
    .trim()
    .replace(/^\{|\}$/g, '')
    .replace(/^urn:uuid:/i, '');
  let m;
  if ((m = /^([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/i.exec(s))) {
    const hex = m.slice(1).join('').toLowerCase(),
      v = parseInt(hex[12], 16),
      vr = parseInt(hex[16], 16);
    const variant =
      vr < 8 ? 'NCS (legacy)' : vr < 12 ? 'RFC 9562 / 4122' : vr < 14 ? 'Microsoft GUID (legacy)' : 'Reserved';
    const rows = [
      ['Type', 'UUID'],
      [
        'Canonical',
        `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
      ],
      [
        'Version',
        `${v} · ${['nil', 'time + MAC', 'DCE security', 'MD5 name-based', 'random', 'SHA-1 name-based', 'reordered time', 'Unix time + random (sortable)', 'custom'][v] || 'unknown'}`,
      ],
      ['Variant', variant],
    ];
    if (hex === '0'.repeat(32)) rows.push(['Note', 'Nil UUID']);
    if (hex === 'f'.repeat(32)) rows.push(['Note', 'Max UUID']);
    const greg = t => (t - 122192928000000000n) / 10000n; // 100-ns since 1582 → ms since 1970
    if (v === 1) {
      const t = BigInt('0x' + hex.slice(13, 16) + hex.slice(8, 12) + hex.slice(0, 8));
      rows.push(
        ['Created', when(greg(t))],
        ['Clock seq', String(parseInt(hex.slice(16, 20), 16) & 0x3fff)],
        [
          'Node (MAC)',
          hex.slice(20).replace(/(..)(?!$)/g, '$1:') +
            (parseInt(hex[21], 16) & 1 ? ' (random, multicast bit set)' : ' — may identify the machine'),
        ],
      );
    }
    if (v === 6) {
      const t = BigInt('0x' + hex.slice(0, 12) + hex.slice(13, 16));
      rows.push(['Created', when(greg(t))]);
    }
    if (v === 7) rows.push(['Created', when(BigInt('0x' + hex.slice(0, 12)))]);
    rows.push(['Bytes', hex.replace(/(..)/g, '$1 ').trim()], ['Base64', DevHub.bytesToB64(DevHub.fromHex(hex))]);
    if (v === 4)
      rows.push([
        'Note',
        'v4 is random: it carries no time. Use v7 if you want sortable IDs that reveal creation time.',
      ]);
    return rows;
  }
  if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(s)) {
    const u = s.toUpperCase();
    let t = 0;
    for (const c of u.slice(0, 10)) t = t * 32 + B32.indexOf(c);
    return [
      ['Type', 'ULID'],
      ['Created', when(t)],
      ['Timestamp ms', String(t)],
      ['Randomness', u.slice(10)],
    ];
  }
  if (/^[0-9a-f]{24}$/i.test(s)) {
    const t = parseInt(s.slice(0, 8), 16) * 1000;
    return [
      ['Type', 'MongoDB ObjectId'],
      ['Created', when(t)],
      ['Random / machine', s.slice(8, 18)],
      ['Counter', String(parseInt(s.slice(18), 16))],
      ['Mongo shell', `ObjectId("${s}").getTimestamp()`],
    ];
  }
  if (/^[0-9A-Za-z]{27}$/.test(s)) {
    let n = 0n;
    for (const c of s) n = n * 62n + BigInt(B62.indexOf(c));
    if (n >> 160n) throw new Error('Not a valid KSUID (out of range: the largest is aWgEPTl1tmebfsQzFP4bxwgy80V)');
    const hex = n.toString(16).padStart(40, '0'),
      t = (parseInt(hex.slice(0, 8), 16) + 1400000000) * 1000;
    return [
      ['Type', 'KSUID'],
      ['Created', when(t)],
      ['Payload', hex.slice(8)],
    ];
  }
  if (/^\d{15,20}$/.test(s)) {
    const n = BigInt(s),
      [name, ep] = SNOW[epoch] || SNOW.twitter,
      t = (n >> 22n) + ep;
    return [
      ['Type', `Snowflake (${name} epoch)`],
      ['Created', when(t)],
      ['Worker / datacenter', String((n >> 12n) & 0x3ffn)],
      ['Sequence', String(n & 0xfffn)],
      ['Note', 'Pick the epoch of the system that issued it below if the date looks wrong.'],
    ];
  }
  if (/^\d{9,13}$/.test(s))
    return [
      ['Type', 'Looks like a Unix timestamp'],
      ['As seconds', when(+s * 1000)],
      ['As milliseconds', when(+s)],
    ];
  throw new Error('Not a UUID, ULID, ObjectId, KSUID or Snowflake ID');
}
const GEN = {
  v4: () => crypto.randomUUID(),
  v7: () => {
    const b = rnd(16),
      t = BigInt(Date.now());
    for (let i = 0; i < 6; i++) b[i] = Number((t >> BigInt(8 * (5 - i))) & 0xffn);
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = toHex(b);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  },
  ulid: () => {
    let t = Date.now(),
      ts = '';
    for (let i = 0; i < 10; i++) {
      ts = B32[t % 32] + ts;
      t = Math.floor(t / 32);
    }
    return ts + Array.from(rnd(16), x => B32[x % 32]).join('');
  },
  objectid: () =>
    Math.floor(Date.now() / 1000)
      .toString(16)
      .padStart(8, '0') + toHex(rnd(8)),
  nanoid: () =>
    Array.from(rnd(21), x => 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict'[x & 63]).join(''),
};

DevHub.register({
  id: 'ids',
  order: 42,
  name: 'ID inspector',
  group: 'Inspect',
  icon: 'fingerprint',
  kit: 'inspect',
  desc: 'Decode UUID, ULID, ObjectId, Snowflake and KSUID (incl. creation time); generate v7 / ULID',
  keywords:
    'uuid guid ulid objectid mongodb snowflake ksuid nanoid decode version timestamp v7 v4 v1 created when generate sortable id',
  detect: [
    {
      id: 'ids-std',
      priority: 41,
      test({ raw, one }) {
        if (!one) return null;
        if (/^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(raw))
          return { what: 'a UUID', label: 'Inspect this UUID' };
        if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(raw) && /[A-Z]/i.test(raw))
          return { what: 'a ULID', label: 'Inspect this ULID' };
        if (/^[0-9a-f]{24}$/i.test(raw)) return { what: 'a MongoDB ObjectId', label: 'Inspect this ObjectId' };
        if (/^[0-9A-Za-z]{27}$/.test(raw) && /[A-Z]/.test(raw) && /[a-z]/.test(raw))
          return { what: 'a KSUID', label: 'Inspect this KSUID' };
      },
    },
    {
      id: 'ids-snowflake',
      priority: 43,
      test: ({ raw, one }) =>
        one && /^\d{15,20}$/.test(raw) && { what: 'a Snowflake ID', label: 'Decode this Snowflake ID' },
    },
  ],
  render(el, ctx) {
    let epoch = store.get('ids-epoch', 'twitter');
    el.innerHTML = `<div class="narrow" style="max-width:980px"><div class="panel"><input class="input mono" id="id-in" style="width:100%;font-size:17px;height:46px" spellcheck="false" placeholder="Paste a UUID, ULID, MongoDB ObjectId, Snowflake or KSUID">
        <div id="id-out" style="margin-top:14px"></div><div class="row" id="id-ep" style="margin-top:10px;gap:8px" hidden><span class="muted" style="font-size:13px">Snowflake epoch</span><div class="seg">${Object.entries(
          SNOW,
        )
          .map(([k, [n]]) => `<button data-v="${k}">${n}</button>`)
          .join('')}</div></div></div>
      <div class="panel"><div class="panel-head"><h3>Generate</h3><div class="spacer"></div><button class="btn sm" id="id-regen">${icon('refresh', 13)} New</button></div><div class="kv" id="id-gen" style="grid-template-columns:150px 1fr auto"></div>
        <div class="faint" style="font-size:12.5px;margin-top:10px">UUID v7 and ULID start with the time, so they sort by creation and index well in databases. v4 is fully random.</div></div></div>`;
    const inp = $('#id-in', el);
    function run() {
      const s = inp.value.trim(),
        out = $('#id-out', el);
      [...$('#id-ep .seg', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === epoch));
      if (!s) {
        out.innerHTML = '';
        $('#id-ep', el).hidden = true;
        return;
      }
      try {
        const rows = inspect(s, epoch);
        out.innerHTML = `<div class="kv" style="grid-template-columns:150px 1fr auto">${rows.map(([k, v]) => `<div class="k">${esc(k)}</div><div class="v"${k === 'Note' ? ' style="font-family:var(--sans);color:var(--muted)"' : ''}>${esc(v)}</div>${k === 'Note' || k === 'Type' ? '<span></span>' : `<button class="btn sm ghost icon" data-copy-text="${esc(v.split('  ·  ')[0])}" aria-label="Copy value">${icon('copy', 13)}</button>`}`).join('')}</div>`;
        $('#id-ep', el).hidden = !/Snowflake/.test(rows[0][1]);
      } catch (e) {
        out.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        $('#id-ep', el).hidden = true;
      }
    }
    const gen = () => {
      $('#id-gen', el).innerHTML = [
        ['UUID v4', GEN.v4()],
        ['UUID v7', GEN.v7()],
        ['ULID', GEN.ulid()],
        ['ObjectId', GEN.objectid()],
        ['Nano ID', GEN.nanoid()],
      ]
        .map(
          ([k, v]) =>
            `<div class="k">${k}</div><div class="v" style="cursor:pointer" data-try="${v}">${v}</div><button class="btn sm ghost icon" data-copy-text="${v}" aria-label="Copy value">${icon('copy', 13)}</button>`,
        )
        .join('');
    };
    $('#id-gen', el).onclick = e => {
      const t = e.target.closest('[data-try]');
      if (t) {
        inp.value = t.dataset.try;
        run();
      }
    };
    $('#id-regen', el).onclick = gen;
    $('#id-ep', el).onclick = e => {
      const b = e.target.closest('[data-v]');
      if (b) {
        epoch = b.dataset.v;
        store.set('ids-epoch', epoch);
        run();
      }
    };
    inp.oninput = run;
    if (ctx.input != null) inp.value = ctx.input.trim();
    gen();
    run();
    inp.focus();
  },
});
