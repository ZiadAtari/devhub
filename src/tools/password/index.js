/* =============================================================================
   PASSWORD GENERATOR
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './password.css';

const { $, $$, esc, icon, store, randInt, copy } = DevHub;
const SETS = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digits: '0123456789' };
const AMBIG = /[Il1O0o|`'"]/g;
const DEFAULT_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.<>?/~';

function gen(o) {
  const sets = [];
  ['upper', 'lower', 'digits'].forEach(k => {
    if (o[k]) sets.push(SETS[k]);
  });
  if (o.symbols && o.symbolSet) sets.push(o.symbolSet);
  // arrays of code points, so emoji and other astral symbols are never split into half surrogate pairs
  const clean = sets.map(s => [...new Set(o.noAmbig ? s.replace(AMBIG, '') : s)]).filter(s => s.length);
  if (!clean.length) return { pw: '', pool: 0 };
  const pool = [...new Set(clean.flat())];
  const chars = [];
  if (o.requireEach && o.length >= clean.length) clean.forEach(s => chars.push(s[randInt(s.length)]));
  while (chars.length < o.length) chars.push(pool[randInt(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { pw: chars.join(''), pool: pool.length };
}

DevHub.register({
  id: 'password',
  permissions: { network: 'never' },
  order: 60,
  name: 'Password generator',
  group: 'Generate',
  icon: 'key',
  kit: 'generate',
  desc: 'Cryptographically random passwords',
  keywords: 'pass pwd secret random strong',
  render(el, ctx) {
    const o = Object.assign(
      {
        length: 24,
        upper: true,
        lower: true,
        digits: true,
        symbols: true,
        noAmbig: false,
        requireEach: true,
        symbolSet: DEFAULT_SYMBOLS,
      },
      store.get('pw-opts', {}),
    );
    let hidden = false,
      cur = ''; // cur: the shown password, '' when there is none (so Copy never copies the placeholder)
    el.innerHTML = `<div class="narrow">
      <div class="panel">
        <div class="pw-out mono" id="pw-main"></div>
        <div class="pw-top"><button class="btn primary" id="pw-copy">${icon('copy')} Copy</button><button class="btn" id="pw-regen">${icon('refresh')} Regenerate <span class="kbd">R</span></button><div class="spacer"></div><button class="btn ghost icon" id="pw-hide" title="Blur on screen" aria-label="Blur on screen">${icon('eye')}</button></div>
        <div class="meter"><div id="pw-bar"></div></div>
        <div class="pw-stats"><span id="pw-strength"></span><span class="muted" id="pw-bits"></span></div>
      </div>
      <div class="panel">
        <div class="field-row"><label for="pw-len">Length</label><input class="input num mono" type="number" id="pw-len-n" min="4" max="256"></div>
        <input type="range" id="pw-len" min="4" max="128">
        <div class="checks">
          <label class="check"><input type="checkbox" data-o="upper"> Uppercase <span class="mono faint">A–Z</span></label>
          <label class="check"><input type="checkbox" data-o="lower"> Lowercase <span class="mono faint">a–z</span></label>
          <label class="check"><input type="checkbox" data-o="digits"> Digits <span class="mono faint">0–9</span></label>
          <label class="check"><input type="checkbox" data-o="symbols"> Symbols</label>
          <label class="check"><input type="checkbox" data-o="noAmbig"> Avoid look-alikes <span class="mono faint">I l 1 O 0</span></label>
          <label class="check"><input type="checkbox" data-o="requireEach"> At least one of each type</label>
        </div>
        <div class="field" style="margin:0"><label>Symbols to use</label><div class="row"><input class="input mono" id="pw-sym" style="flex:1" spellcheck="false"><button class="btn sm ghost" id="pw-sym-reset">Reset</button></div></div>
      </div>
      <div class="panel"><div class="panel-head"><h3>Alternatives</h3><div class="spacer"></div><button class="btn sm" id="pw-more">${icon('refresh', 14)} New batch</button></div><div class="pw-list" id="pw-list"></div></div>
    </div>`;
    const sync = () => {
      $('#pw-len', el).value = Math.min(128, o.length);
      $('#pw-len-n', el).value = o.length;
      $('#pw-sym', el).value = o.symbolSet;
      $$('[data-o]', el).forEach(c => {
        c.checked = !!o[c.dataset.o];
      });
    };
    const save = () => store.set('pw-opts', o);
    function one() {
      const { pw, pool } = gen(o);
      cur = pw;
      $('#pw-main', el).textContent = pw || 'Select at least one character type';
      const bits = pw ? Math.round(o.length * Math.log2(pool)) : 0;
      const [label, color] =
        bits < 45
          ? ['Weak', 'var(--err)']
          : bits < 64
            ? ['Fair', 'var(--warn)']
            : bits < 100
              ? ['Strong', 'var(--ok)']
              : ['Very strong', 'var(--ok)'];
      $('#pw-bar', el).style.cssText = `width:${Math.min(100, (bits / 128) * 100)}%;background:${color}`;
      $('#pw-strength', el).innerHTML = `<span style="color:${color}">${label}</span>`;
      $('#pw-bits', el).textContent = pw ? `≈ ${bits} bits of entropy · ${pool} possible characters` : '';
    }
    function batch() {
      $('#pw-list', el).innerHTML = Array.from({ length: 6 }, () => gen(o).pw)
        .filter(Boolean)
        .map(
          p =>
            `<div class="out-row"><div class="out">${esc(p)}</div><button class="btn sm icon" data-copy-text="${esc(p)}" title="Copy" aria-label="Copy">${icon('copy', 14)}</button></div>`,
        )
        .join('');
    }
    const all = () => {
      one();
      batch();
    };
    $('#pw-len', el).addEventListener('input', e => {
      o.length = +e.target.value;
      $('#pw-len-n', el).value = o.length;
      save();
      all();
    });
    $('#pw-len-n', el).addEventListener('change', e => {
      o.length = Math.max(4, Math.min(256, +e.target.value || 24));
      sync();
      save();
      all();
    });
    $$('[data-o]', el).forEach(c =>
      c.addEventListener('change', () => {
        o[c.dataset.o] = c.checked;
        save();
        all();
      }),
    );
    $('#pw-sym', el).addEventListener('input', e => {
      o.symbolSet = e.target.value;
      save();
      all();
    });
    $('#pw-sym-reset', el).addEventListener('click', () => {
      o.symbolSet = DEFAULT_SYMBOLS;
      sync();
      save();
      all();
    });
    $('#pw-copy', el).addEventListener('click', () => copy(cur, 'Password copied'));
    $('#pw-regen', el).addEventListener('click', one);
    $('#pw-more', el).addEventListener('click', batch);
    $('#pw-hide', el).addEventListener('click', () => {
      hidden = !hidden;
      $('#pw-main', el).classList.toggle('hidden', hidden);
      $('#pw-list', el).classList.toggle('hidden', hidden);
    });
    ctx.onKey(e => {
      if (e.key === 'r' || e.key === 'R') one();
      else if (e.key === 'c') copy(cur, 'Password copied');
    });
    sync();
    all();
  },
});
