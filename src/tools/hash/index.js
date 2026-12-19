/* =============================================================================
   HASH / HMAC
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { savedKeyField } from '../../core/secret-picker.js';
import { promptUnlock } from '../../core/secrets-ui.js';
import './hash.css';

const { $, esc, icon, utf8enc, toHex, bytesToB64, debounce } = DevHub;
const ALGS = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];
DevHub.register({
  id: 'hash',
  permissions: { network: 'never' },
  order: 41,
  name: 'Hash & HMAC',
  group: 'Inspect',
  icon: 'hash',
  kit: 'inspect',
  desc: 'SHA-1/256/384/512 digests and HMACs',
  keywords: 'sha sha256 sha512 hmac digest checksum hash compare',
  render(el) {
    const st = { fmt: 'hex' };
    el.innerHTML = `<div style="max-width:1000px">
      <div class="panel"><label class="lbl" for="h-in">Input text</label><textarea class="input mono" id="h-in" rows="6" style="width:100%" placeholder="Text to hash…" spellcheck="false"></textarea>
        <div class="row sec-key-row" style="margin-top:10px"><input class="input mono" id="h-key" placeholder="HMAC key (leave empty for a plain hash)" aria-label="HMAC key" spellcheck="false"><div class="seg" id="h-fmt" role="group" aria-label="Digest output format"><button type="button" data-v="hex" aria-pressed="true">Hex</button><button type="button" data-v="base64" aria-pressed="false">Base64</button></div></div></div>
      <div class="panel"><div class="panel-head"><h3 id="h-title">Digests</h3><div class="spacer"></div><input class="input sm mono" id="h-cmp" placeholder="Paste an expected hash to compare" aria-label="Expected hash to compare" style="flex:0 1 320px;min-width:160px;max-width:100%" spellcheck="false"></div>
        <div id="h-out"></div><div id="h-msg"></div></div></div>`;
    async function run() {
      [...$('#h-fmt', el).children].forEach(b => {
        const on = b.dataset.v === st.fmt;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      const data = utf8enc.encode($('#h-in', el).value);
      if (!crypto.subtle) {
        $('#h-out', el).innerHTML = `<div class="msg err">WebCrypto is unavailable in this browser context.</div>`;
        return;
      }
      let key;
      try {
        key = await keyField.value({ prompt: false });
      } catch (e) {
        const locked = /locked/i.test(e.message || '');
        $('#h-out', el).innerHTML = locked
          ? `<div class="msg warn">${esc(e.message)} <button type="button" class="btn sm" id="h-unlock" style="margin-left:8px">Unlock</button></div>`
          : `<div class="msg err">${esc(e.message)}</div>`;
        $('#h-unlock', el)?.addEventListener('click', async () => {
          if (await promptUnlock()) run();
        });
        return;
      }
      $('#h-title', el).textContent = key ? 'HMAC' : 'Digests';
      const out = await Promise.all(
        ALGS.map(async a => {
          let buf;
          if (key) {
            const k = await crypto.subtle.importKey('raw', utf8enc.encode(key), { name: 'HMAC', hash: a }, false, [
              'sign',
            ]);
            buf = await crypto.subtle.sign('HMAC', k, data);
          } else buf = await crypto.subtle.digest(a, data);
          const b = new Uint8Array(buf);
          return [a, st.fmt === 'hex' ? toHex(b) : bytesToB64(b)];
        }),
      );
      // Hex compares case-insensitively; Base64 is case-sensitive, so only the sha256: prefix is matched loosely there.
      const raw = $('#h-cmp', el)
          .value.trim()
          .replace(/^sha\d*[:=]/i, ''),
        cmp = st.fmt === 'hex' ? raw.toLowerCase() : raw;
      let matched = false;
      $('#h-out', el).innerHTML = out
        .map(([a, v]) => {
          const m = cmp && (st.fmt === 'hex' ? v.toLowerCase() : v) === cmp;
          if (m) matched = true;
          return `<div class="hash-row${m ? ' match' : ''}"><span class="name">${a}${key ? ' HMAC' : ''}</span><span class="val">${esc(v)}</span><button type="button" class="btn sm ghost icon" data-copy-text="${esc(v)}" title="Copy" aria-label="Copy ${a}${key ? ' HMAC' : ''}">${icon('copy', 14)}</button></div>`;
        })
        .join('');
      $('#h-msg', el).innerHTML = cmp
        ? matched
          ? `<div class="msg ok">${icon('check', 14)} Match</div>`
          : `<div class="msg err">No match for any algorithm${st.fmt === 'base64' ? ' (try Hex)' : ''}</div>`
        : '';
    }
    const keyField = savedKeyField($('#h-key', el), { onChange: () => run() });
    const d = debounce(run, 120);
    $('#h-in', el).addEventListener('input', d);
    $('#h-key', el).addEventListener('input', d);
    $('#h-cmp', el).addEventListener('input', d);
    $('#h-fmt', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) {
        st.fmt = b.dataset.v;
        run();
      }
    });
    run();
    $('#h-in', el).focus();
  },
});
