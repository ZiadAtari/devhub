/* =============================================================================
   SECRETS & IDS
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, icon, toHex, bytesToB64, b64url } = DevHub;
function uuid4() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
DevHub.register({
  id: 'secrets',
  permissions: { network: 'never' },
  order: 61,
  name: 'Secrets & IDs',
  group: 'Generate',
  icon: 'dice',
  kit: 'generate',
  desc: 'Random keys, tokens, salts and UUIDs',
  keywords: 'uuid guid api key token salt jwt secret random bytes hex base64',
  render(el) {
    const st = { bytes: 32, fmt: 'base64url', prefix: '', n: 5, upper: false, dashes: true };
    el.innerHTML = `<div class="narrow">
      <div class="panel"><div class="panel-head"><h3>Random key / token</h3></div>
        <p class="hint">For JWT signing secrets, API keys, webhook secrets, salts and encryption keys.</p>
        <div class="row" style="margin-bottom:12px">
          <div class="seg" id="sk-bytes">${[16, 24, 32, 48, 64].map(n => `<button data-v="${n}">${n} bytes</button>`).join('')}</div>
          <div class="seg" id="sk-fmt">${[
            ['hex', 'Hex'],
            ['base64', 'Base64'],
            ['base64url', 'Base64URL'],
          ]
            .map(([v, n]) => `<button data-v="${v}">${n}</button>`)
            .join('')}</div>
          <input class="input sm mono" id="sk-prefix" placeholder="prefix, e.g. sk_live_" style="width:180px" spellcheck="false">
        </div>
        <div class="out-row"><div class="out" id="sk-out"></div><button class="btn icon" id="sk-regen" title="Regenerate" aria-label="Regenerate">${icon('refresh')}</button><button class="btn primary icon" data-copy="#sk-out" title="Copy" aria-label="Copy">${icon('copy')}</button></div>
        <div class="faint" id="sk-info" style="font-size:12.5px;margin-top:8px"></div>
      </div>
      <div class="panel"><div class="panel-head"><h3>UUID v4</h3><div class="spacer"></div>
        <label class="check"><input type="checkbox" id="u-upper"> Uppercase</label><label class="check"><input type="checkbox" id="u-dash" checked> Dashes</label>
        <input class="input sm num" type="number" id="u-n" min="1" max="500" value="5" title="How many">
        <button class="btn sm" id="u-gen">${icon('refresh', 14)} Generate</button></div>
        <textarea class="input mono" id="u-out" rows="6" readonly style="width:100%"></textarea>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-copy="#u-out">${icon('copy', 14)} Copy all</button><button class="btn sm" id="u-first">${icon('copy', 14)} Copy first</button></div>
      </div></div>`;
    function key() {
      const b = crypto.getRandomValues(new Uint8Array(st.bytes));
      const s = st.fmt === 'hex' ? toHex(b) : st.fmt === 'base64' ? bytesToB64(b) : b64url(bytesToB64(b));
      $('#sk-out', el).textContent = st.prefix + s;
      $('#sk-info', el).textContent = `${st.bytes * 8} bits of randomness · ${(st.prefix + s).length} characters`;
      ['bytes', 'fmt'].forEach(k =>
        [...$('#sk-' + k, el).children].forEach(x => x.classList.toggle('on', x.dataset.v == st[k])),
      );
    }
    function uuids() {
      const n = Math.max(1, Math.min(500, +$('#u-n', el).value || 1));
      $('#u-out', el).value = Array.from({ length: n }, () => {
        let u = uuid4();
        if (!st.dashes) u = u.replace(/-/g, '');
        return st.upper ? u.toUpperCase() : u;
      }).join('\n');
    }
    $('#sk-bytes', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) {
        st.bytes = +b.dataset.v;
        key();
      }
    });
    $('#sk-fmt', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) {
        st.fmt = b.dataset.v;
        key();
      }
    });
    $('#sk-prefix', el).addEventListener('input', e => {
      st.prefix = e.target.value;
      key();
    });
    $('#sk-regen', el).addEventListener('click', key);
    $('#u-gen', el).addEventListener('click', uuids);
    $('#u-n', el).addEventListener('change', uuids);
    $('#u-upper', el).addEventListener('change', e => {
      st.upper = e.target.checked;
      uuids();
    });
    $('#u-dash', el).addEventListener('change', e => {
      st.dashes = e.target.checked;
      uuids();
    });
    $('#u-first', el).addEventListener('click', () => DevHub.copy($('#u-out', el).value.split('\n')[0]));
    key();
    uuids();
  },
});
