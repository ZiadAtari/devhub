/* =============================================================================
   ENCODE / DECODE
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { keepFields } from '../../lib/keep.js';

const { $, esc, icon, utf8enc, toHex, fromHex, bytesToB64, b64ToBytes, b64url, bytesToText } = DevHub;
const CODECS = {
  base64: { name: 'Base64', enc: s => bytesToB64(utf8enc.encode(s)), dec: s => bytesToText(b64ToBytes(s)) },
  base64url: {
    name: 'Base64URL',
    enc: s => b64url(bytesToB64(utf8enc.encode(s))),
    dec: s => bytesToText(b64ToBytes(s)),
  },
  url: {
    name: 'URL',
    enc: s => encodeURIComponent(s),
    dec: s => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch (e) {
        throw new Error('Malformed URL encoding (a stray % sign?)');
      }
    },
  },
  html: {
    name: 'HTML entities',
    enc: s => esc(s),
    dec: s => {
      const t = document.createElement('textarea');
      t.innerHTML = s;
      return t.value;
    },
  },
  hex: { name: 'Hex', enc: s => toHex(utf8enc.encode(s)), dec: s => bytesToText(fromHex(s)) },
  json: {
    name: 'JSON string',
    enc: s => JSON.stringify(s),
    dec: s => {
      const v = JSON.parse(/^\s*"/.test(s) ? s : '"' + s + '"');
      if (typeof v !== 'string') throw new Error('Not a JSON string');
      return v;
    },
  },
};
DevHub.register({
  id: 'encode',
  permissions: { network: 'never' },
  order: 32,
  name: 'Encode / Decode',
  group: 'Transform',
  icon: 'swap',
  kit: 'transform',
  desc: 'Base64, Base64URL, URL, HTML, hex, JSON escaping',
  keywords: 'base64 b64 url encode decode hex html entities escape unescape',
  detect: {
    priority: 53,
    test({ raw, one, hasMatch }) {
      if (!one) return null;
      if (/%[0-9a-f]{2}/i.test(raw)) return { what: 'URL-encoded text', label: 'Decode this text' };
      if (
        raw.length >= 12 &&
        raw.length % 4 !== 1 &&
        /^[A-Za-z0-9+/_-]+={0,2}$/.test(raw) &&
        /[A-Z]/.test(raw) &&
        /[a-z0-9]/.test(raw) &&
        (/[0-9+/=_-]/.test(raw) || raw.length >= 24) &&
        !hasMatch()
      ) {
        return { what: 'Base64', label: 'Decode this Base64' };
      }
      if (/^(0x)?([0-9a-f]{2}[\s:]?){8,}$/i.test(raw) && !hasMatch()) {
        return { what: 'hex bytes', label: 'Decode this hex' };
      }
    },
  },
  render(el, ctx) {
    const st = Object.assign({ codec: 'base64', dir: 'enc' }, DevHub.store.get('enc-opts', {}));
    el.innerHTML = `<div class="row" style="margin-bottom:14px">
        <div class="seg" id="ed-codec">${Object.entries(CODECS)
          .map(([k, c]) => `<button data-v="${k}">${c.name}</button>`)
          .join('')}</div>
        <div class="seg" id="ed-dir"><button data-v="enc">Encode</button><button data-v="dec">Decode</button></div>
      </div>
      <div class="io">
        <div><div class="lbl" id="ed-in-l">Input</div><textarea class="input mono" id="ed-in" spellcheck="false" placeholder="Type or paste…"></textarea></div>
        <div><div class="lbl" id="ed-out-l">Output</div><textarea class="input mono" id="ed-out" readonly spellcheck="false"></textarea></div>
      </div>
      <div id="ed-err"></div>
      <div class="row" style="margin-top:12px"><button class="btn primary" data-copy="#ed-out">${icon('copy')} Copy output</button><button class="btn" id="ed-swap">${icon('swap')} Use output as input</button><button class="btn ghost" id="ed-clear">Clear</button><div class="spacer"></div><span class="faint" id="ed-len" style="font-size:12.5px"></span></div>`;
    const inp = $('#ed-in', el),
      out = $('#ed-out', el);
    let failed = false;
    function run() {
      failed = false;
      [...$('#ed-codec', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === st.codec));
      [...$('#ed-dir', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === st.dir));
      $('#ed-in-l', el).textContent = st.dir === 'enc' ? 'Plain text' : CODECS[st.codec].name;
      $('#ed-out-l', el).textContent = st.dir === 'enc' ? CODECS[st.codec].name : 'Plain text';
      DevHub.store.set('enc-opts', { codec: st.codec, dir: st.dir });
      $('#ed-err', el).innerHTML = '';
      if (!inp.value) {
        out.value = '';
        $('#ed-len', el).textContent = '';
        return;
      }
      try {
        out.value = CODECS[st.codec][st.dir](inp.value);
        $('#ed-len', el).textContent = `${inp.value.length} → ${out.value.length} chars`;
      } catch (e) {
        failed = true;
        out.value = '';
        $('#ed-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
      }
    }
    $('#ed-codec', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) {
        st.codec = b.dataset.v;
        run();
      }
    });
    $('#ed-dir', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) {
        st.dir = b.dataset.v;
        run();
      }
    });
    inp.addEventListener('input', run);
    $('#ed-swap', el).addEventListener('click', () => {
      // after an error the output is empty, so swapping would erase the input
      if (failed) return DevHub.toast('Fix the error first: there is no output to use', 'error');
      inp.value = out.value;
      st.dir = st.dir === 'enc' ? 'dec' : 'enc';
      run();
    });
    $('#ed-clear', el).addEventListener('click', () => {
      inp.value = '';
      run();
      inp.focus();
    });
    const keep = keepFields(el, 'encode', ['#ed-in']);
    if (ctx.input != null) {
      // came from paste detection: guess the codec and decode
      const v = ctx.input.trim();
      inp.value = v;
      st.dir = 'dec';
      st.codec = /%[0-9a-f]{2}/i.test(v)
        ? 'url'
        : /^(0x)?([0-9a-f]{2}[\s:]?)+$/i.test(v)
          ? 'hex'
          : /&[#\w]+;/.test(v)
            ? 'html'
            : /[-_]/.test(v) && !/[+/]/.test(v)
              ? 'base64url'
              : 'base64';
    }
    run();
    inp.focus();
    return keep;
  },
});
