/* =============================================================================
   MOCK DATA: describe the fields once and get realistic test rows as JSON, CSV,
   SQL INSERTs or YAML. Seeded, so the same seed gives the same data. Also
   Lorem ipsum and edge-case strings that break naive code.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { FORMATS } from '../../lib/formats.js';
import './mock.css';

const { $, esc, icon, store } = DevHub;
const FIRST =
  'Ava Liam Noah Emma Olivia Mia Lucas Omar Layla Yusuf Sofia Mateo Hana Arjun Zara Leo Nora Ivan Chloe Amir Elena Kai Maya Felix Aisha Diego Ines Tariq Lena Hugo Sara Rami Julia Sami Freya Malik'.split(
    ' ',
  );
const LAST =
  'Smith Garcia Haddad Müller Rossi Kim Nakamura Silva Novak Cohen Okafor Jensen Dubois Petrov Ahmed Lopez Walsh Costa Khan Berg Hughes Santos Ibrahim Moreau Fischer Rahman Murphy Larsen'.split(
    ' ',
  );
const CITY =
  'Amman London Berlin Lisbon Toronto Austin Dubai Seoul Oslo Madrid Nairobi Tokyo Sydney Warsaw Dublin Cairo Prague Denver Milan Helsinki'.split(
    ' ',
  );
const COUNTRY = 'JO GB DE PT CA US AE KR NO ES KE JP AU PL IE EG CZ IT FI NL'.split(' ');
const STREET = 'Oak Maple Cedar Hill Lake Park Station Mill River King Queen Church Garden'.split(' ');
const CO1 = 'Blue Bright North Iron Silver Quantum Rapid Summit Nova Atlas Cobalt Pine'.split(' '),
  CO2 = 'Labs Systems Logistics Works Analytics Dynamics Cloud Foods Health Bank Studio'.split(' ');
const LOREM =
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur'.split(
    ' ',
  );
const EDGE = [
  '',
  ' ',
  'null',
  'undefined',
  '0',
  '-1',
  'NaN',
  'true',
  "O'Brien",
  'Robert"); DROP TABLE users;--',
  '<script>alert(1)</script>',
  '${7*7}',
  '{{7*7}}',
  '../../etc/passwd',
  'Zoë Çelik-Ñúñez',
  '名前テスト',
  'مرحبا بالعالم',
  '👩‍💻🚀',
  'a'.repeat(256),
  'line1\nline2',
  '\t tab and spaces ',
  '​zero width',
  '٣٤٥ (Arabic digits)',
  '9007199254740993',
  '1e309',
  'test@例え.jp',
  'Ω≈ç√∫',
  '🏳️‍🌈',
  'ＡＢＣ fullwidth',
];

// Dates count back from a fixed day, not from now, so the same seed gives the same rows tomorrow.
const REF = Date.UTC(2026, 11, 1);
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TYPES = {
  id: ['Sequence 1, 2, 3…', (r, i) => i + 1],
  uuid: [
    'UUID v4',
    r =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const v = Math.floor(r() * 16);
        return (c === 'x' ? v : (v & 3) | 8).toString(16);
      }),
  ],
  first: ['First name', r => pick(r, FIRST)],
  last: ['Last name', r => pick(r, LAST)],
  name: ['Full name', r => pick(r, FIRST) + ' ' + pick(r, LAST)],
  email: [
    'Email',
    (r, i, row) =>
      (row.__n || pick(r, FIRST) + '.' + pick(r, LAST))
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\w.]/g, '')
        .replace(/\s+/g, '.') +
      (i + 1) +
      '@example.com',
  ],
  username: ['Username', r => pick(r, FIRST).toLowerCase() + '_' + Math.floor(r() * 999)],
  phone: ['Phone', r => '+1 555 ' + String(Math.floor(r() * 900) + 100) + ' ' + String(Math.floor(r() * 9000) + 1000)],
  company: ['Company', r => pick(r, CO1) + ' ' + pick(r, CO2)],
  city: ['City', r => pick(r, CITY)],
  country: ['Country code', r => pick(r, COUNTRY)],
  address: [
    'Street address',
    r => Math.floor(r() * 300) + 1 + ' ' + pick(r, STREET) + ' ' + pick(r, ['St', 'Ave', 'Rd', 'Lane']),
  ],
  zip: ['Postcode', r => String(Math.floor(r() * 90000) + 10000)],
  int: [
    'Integer (min–max)',
    (r, i, row, a) => {
      const [lo, hi] = range(a, 1, 1000);
      return Math.floor(r() * (hi - lo + 1)) + lo;
    },
  ],
  price: [
    'Price (min–max)',
    (r, i, row, a) => {
      const [lo, hi] = range(a, 1, 500);
      return Math.round((r() * (hi - lo) + lo) * 100) / 100;
    },
  ],
  bool: ['Boolean', r => r() < 0.5],
  date: ['Date (past year)', r => new Date(REF - Math.floor(r() * 365 * 864e5)).toISOString().slice(0, 10)],
  datetime: [
    'Timestamp (past year)',
    r => new Date(REF - Math.floor(r() * 365 * 864e5)).toISOString().replace(/\.\d+Z/, 'Z'),
  ],
  enum: [
    'One of (a, b, c)',
    (r, i, row, a) =>
      pick(
        r,
        (a || 'active, pending, disabled').split(',').map(s => s.trim()),
      ),
  ],
  status: ['HTTP status', r => pick(r, [200, 200, 200, 201, 204, 301, 400, 401, 403, 404, 409, 422, 500, 502, 503])],
  ip: ['IPv4', r => [10, Math.floor(r() * 255), Math.floor(r() * 255), Math.floor(r() * 254) + 1].join('.')],
  url: ['URL', r => 'https://' + pick(r, CO1).toLowerCase() + '.example.com/' + pick(r, LOREM)],
  color: [
    'Hex colour',
    r =>
      '#' +
      Math.floor(r() * 0xffffff)
        .toString(16)
        .padStart(6, '0'),
  ],
  words: ['Lorem words', r => Array.from({ length: 3 + Math.floor(r() * 4) }, () => pick(r, LOREM)).join(' ')],
  sentence: ['Lorem sentence', r => sentence(r)],
  edge: ['Nasty edge cases', (r, i) => EDGE[i % EDGE.length]],
};
function pick(r, a) {
  return a[Math.floor(r() * a.length)];
}
function range(a, lo, hi) {
  const m = /(-?\d+(?:\.\d+)?)\s*[-–,]\s*(-?\d+(?:\.\d+)?)/.exec(a || '');
  return m ? [+m[1], +m[2]] : [lo, hi];
}
function sentence(r) {
  const w = Array.from({ length: 6 + Math.floor(r() * 10) }, () => pick(r, LOREM)).join(' ');
  return w[0].toUpperCase() + w.slice(1) + '.';
}
const DEFAULT = [
  ['id', 'id', ''],
  ['name', 'name', ''],
  ['email', 'email', ''],
  ['company', 'company', ''],
  ['city', 'city', ''],
  ['role', 'enum', 'admin, developer, viewer'],
  ['active', 'bool', ''],
  ['created_at', 'datetime', ''],
];

DevHub.register({
  id: 'mock',
  permissions: { network: 'never' },
  order: 62,
  name: 'Mock data',
  group: 'Generate',
  icon: 'table',
  kit: 'generate',
  desc: 'Realistic test rows as JSON, CSV, SQL or YAML; Lorem ipsum; nasty edge-case strings',
  keywords:
    'mock fake data generator test data seed json csv sql insert lorem ipsum names emails edge cases fixtures faker',
  render(el) {
    const o = Object.assign(
      { fields: DEFAULT, n: 10, seed: 42, fmt: 'json', table: 'users' },
      store.get('mock-opts', {}),
    );
    el.innerHTML = `<div class="split" style="grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)">
      <div><div class="panel"><div class="panel-head"><h3>Fields</h3><div class="spacer"></div><button class="btn sm ghost" id="mk-add">${icon('plus', 13)} Add field</button><button class="btn sm ghost" id="mk-reset">Reset</button></div><div id="mk-fields"></div>
        <div class="row" style="margin-top:12px;gap:10px"><label class="muted" style="font-size:13px">Rows <input class="input sm num" id="mk-n" type="number" min="1" max="10000"></label><label class="muted" style="font-size:13px">Seed <input class="input sm num" id="mk-seed" type="number"></label><button class="btn sm" id="mk-shuffle">${icon('dice', 13)} New seed</button></div></div>
        <div class="panel"><div class="panel-head"><h3>Lorem ipsum</h3><div class="spacer"></div><button class="btn sm" id="mk-lorem">${icon('refresh', 13)} Paragraphs</button><button class="btn sm" data-copy="#mk-lorem-out">${icon('copy', 13)}</button></div><div class="out" id="mk-lorem-out" style="font-family:var(--sans);max-height:180px;overflow:auto;word-break:normal"></div></div></div>
      <div class="panel"><div class="panel-head"><div class="seg" id="mk-fmt">${['json', 'csv', 'sql', 'yaml', 'md'].map(f => `<button data-v="${f}">${FORMATS[f].name}</button>`).join('')}</div><input class="input sm mono" id="mk-table" style="width:100px" placeholder="table"><div class="spacer"></div><button class="btn sm" data-copy="#mk-out">${icon('copy', 13)} Copy</button><button class="btn sm ghost icon" id="mk-dl" title="Download" aria-label="Download">${icon('download', 13)}</button></div><pre class="code-out" id="mk-out" style="min-height:calc(100vh - 250px);max-height:calc(100vh - 250px)"></pre></div></div>`;
    function drawFields() {
      $('#mk-fields', el).innerHTML = o.fields
        .map(
          ([n, t, a], i) =>
            `<div class="mk-row"><input class="input sm mono" data-n="${i}" value="${esc(n)}"><select class="input sm" data-t="${i}">${Object.entries(
              TYPES,
            )
              .map(([k, [l]]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${l}</option>`)
              .join(
                '',
              )}</select><input class="input sm" data-a="${i}" value="${esc(a)}" placeholder="${t === 'enum' ? 'a, b, c' : /int|price/.test(t) ? '1-100' : ''}" ${/enum|int|price/.test(t) ? '' : 'disabled'}><button class="btn sm ghost icon" data-x="${i}" aria-label="Remove">${icon('x', 13)}</button></div>`,
        )
        .join('');
    }
    function gen() {
      store.set('mock-opts', o);
      [...$('#mk-fmt', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === o.fmt));
      $('#mk-table', el).hidden = o.fmt !== 'sql';
      const r = rng(o.seed),
        rows = [];
      for (let i = 0; i < Math.min(10000, Math.max(1, o.n)); i++) {
        const row = {}; // an email after a name field reuses that name
        o.fields.forEach(([n, t, a]) => {
          const v = TYPES[t][1](r, i, row, a);
          row[n || t] = v;
          if (t === 'name') row.__n = v;
        });
        delete row.__n;
        rows.push(row);
      }
      $('#mk-out', el).textContent = FORMATS[o.fmt].write(rows, { indent: 2, table: o.table || 'my_table' });
    }
    const lorem = () => {
      const r = rng(Date.now());
      $('#mk-lorem-out', el).innerHTML = Array.from(
        { length: 3 },
        () =>
          `<p style="margin:0 0 10px">${Array.from({ length: 4 + Math.floor(r() * 3) }, () => sentence(r)).join(' ')}</p>`,
      ).join('');
    };
    const f = $('#mk-fields', el);
    f.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.n != null) o.fields[+t.dataset.n][0] = t.value;
      if (t.dataset.a != null) o.fields[+t.dataset.a][2] = t.value;
      gen();
    });
    f.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.t != null) {
        o.fields[+t.dataset.t][1] = t.value;
        drawFields();
        gen();
      }
    });
    f.addEventListener('click', e => {
      const x = e.target.closest('[data-x]');
      if (x) {
        o.fields.splice(+x.dataset.x, 1);
        drawFields();
        gen();
      }
    });
    $('#mk-add', el).onclick = () => {
      o.fields.push(['field' + (o.fields.length + 1), 'words', '']);
      drawFields();
      gen();
    };
    $('#mk-reset', el).onclick = () => {
      o.fields = JSON.parse(JSON.stringify(DEFAULT));
      drawFields();
      gen();
    };
    $('#mk-n', el).value = o.n;
    $('#mk-seed', el).value = o.seed;
    $('#mk-table', el).value = o.table;
    $('#mk-n', el).oninput = e => {
      o.n = +e.target.value || 1;
      gen();
    };
    $('#mk-seed', el).oninput = e => {
      o.seed = +e.target.value || 0;
      gen();
    };
    $('#mk-table', el).oninput = e => {
      o.table = e.target.value;
      gen();
    };
    $('#mk-shuffle', el).onclick = () => {
      o.seed = DevHub.randInt(1e6);
      $('#mk-seed', el).value = o.seed;
      gen();
    };
    $('#mk-fmt', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        o.fmt = b.dataset.v;
        gen();
      }
    };
    $('#mk-dl', el).onclick = () =>
      DevHub.download(
        'mock-data.' + { json: 'json', csv: 'csv', sql: 'sql', yaml: 'yaml', md: 'md' }[o.fmt],
        $('#mk-out', el).textContent,
        'text/plain',
      );
    $('#mk-lorem', el).onclick = lorem;
    drawFields();
    gen();
    lorem();
  },
});
