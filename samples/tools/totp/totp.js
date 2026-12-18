// ╔══════════════════════════════════════════════════════════════════════╗
// ║  AUTHENTICATOR: 2FA codes from seeds saved in DevHub's secret vault. ║
// ║  A DevHub script tool: a live 2D canvas in the sandboxed Worker.     ║
// ║                                                                      ║
// ║  The tool never sees a seed. It asks DevHub for the current code     ║
// ║  (helpers.secrets.totp) for each secret named totp-…                 ║
// ║  Click a code to copy it · type in the input box to filter           ║
// ║  1-9 copy that code · N add a seed                                   ║
// ╚══════════════════════════════════════════════════════════════════════╝
const W = 720; // layout size; the canvas is drawn at 2x so text stays sharp when it is scaled up
const H = 470;
const PX = 2;
const PAD = 20;
const TOP = 64;
const COLS = 2;
const CARD_H = 112;
const GAP = 14;
const CARD_W = (W - PAD * 2 - GAP * (COLS - 1)) / COLS;
const MAX_ROWS = Math.floor((H - TOP - PAD + GAP) / (CARD_H + GAP));

// ---------------------------------------------------------------- theme
const T = {
  bg: '#101217',
  panel: '#171a21',
  line: '#2a2f3a',
  text: '#e8eaf0',
  muted: '#9aa1b2',
  faint: '#646b7d',
  accent: '#7c6cff',
  onAccent: '#ffffff',
  warn: '#f5a524',
  ok: '#3ecf8e',
  radius: 10,
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, Consolas, monospace',
  key: '',
};
const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : null);
function applyTheme(th) {
  const key = JSON.stringify(th);
  if (!th || key === T.key || !hex(th.bg) || !hex(th.text)) return;
  T.key = key;
  Object.assign(T, {
    bg: hex(th.bg),
    panel: hex(th.panel) || T.panel,
    line: hex(th.border) || T.line,
    text: hex(th.text),
    muted: hex(th.muted) || T.muted,
    faint: hex(th.faint) || T.faint,
    accent: hex(th.accent) || T.accent,
    onAccent: hex(th.onAccent) || T.onAccent,
    warn: hex(th.warn) || T.warn,
    ok: hex(th.ok) || T.ok,
    radius: Math.min(18, Math.max(0, Number(th.radius) || 10)),
    sans: th.sans || T.sans,
    mono: th.mono || T.mono,
  });
}
const font = (px, w = 400, mono = false) => `${w} ${px}px ${mono ? T.mono : T.sans}`;
function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}

// ---------------------------------------------------------------- state
const S = {
  list: [], // [{ id, label }]
  codes: {}, // id -> { code, period, validUntil, issuer } | { error }
  listAt: -1e9,
  busy: false,
  hits: [],
  flash: '',
  flashT: 0,
  error: '',
};

const pretty = code =>
  code.length === 6
    ? code.slice(0, 3) + ' ' + code.slice(3)
    : code.length === 8
      ? code.slice(0, 4) + ' ' + code.slice(4)
      : code;

// Asks DevHub for the saved totp-… secrets and the current code of each one. Runs in the background;
// frames keep drawing while it waits.
async function refresh(now) {
  if (S.busy) return;
  S.busy = true;
  try {
    if (now - S.listAt > 5000) {
      S.list = await helpers.secrets.list();
      S.listAt = now;
    }
    for (const s of S.list) {
      const c = S.codes[s.id];
      if (c && !c.error && c.validUntil > Date.now()) continue;
      try {
        const r = await helpers.secrets.totp(s.id);
        S.codes[s.id] = {
          code: r.code,
          period: r.period,
          issuer: r.issuer,
          validUntil: Date.now() + r.remaining * 1000,
        };
      } catch (e) {
        S.codes[s.id] = { error: e.message, validUntil: Date.now() + 5000 };
      }
    }
    S.error = '';
  } catch (e) {
    S.error = e.message;
  } finally {
    S.busy = false;
  }
}

function needsRefresh(now) {
  if (now - S.listAt > 5000) return true;
  return S.list.some(s => !S.codes[s.id] || S.codes[s.id].validUntil <= Date.now());
}

// ---------------------------------------------------------------- drawing
function drawButton(g, x, y, label, act) {
  g.font = font(13, 600);
  const w = g.measureText(label).width + 26;
  rrect(g, x - w, y, w, 32, T.radius);
  g.fillStyle = T.accent;
  g.fill();
  g.fillStyle = T.onAccent;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, x - w / 2, y + 16);
  S.hits.push({ x: x - w, y, w, h: 32, act });
}

function drawRing(g, cx, cy, r, frac, color) {
  g.lineWidth = 4;
  g.strokeStyle = T.line;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  g.stroke();
}

function drawCard(g, x, y, s, n, out) {
  const c = S.codes[s.id];
  const hover = out.hover === s.id;
  rrect(g, x, y, CARD_W, CARD_H, T.radius);
  g.fillStyle = T.panel;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = hover ? T.accent : T.line;
  g.stroke();
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = T.muted;
  g.font = font(12.5, 600);
  const title = (c && c.issuer && c.issuer.toLowerCase() !== s.label.toLowerCase() ? c.issuer + ' · ' : '') + s.label;
  g.fillText(n <= 9 ? `${n}  ${title}` : title, x + 16, y + 26, CARD_W - 32);
  if (!c) {
    g.fillStyle = T.faint;
    g.font = font(13);
    g.fillText('Loading…', x + 16, y + 70);
    return;
  }
  if (c.error) {
    g.fillStyle = T.warn;
    g.font = font(12.5);
    g.fillText(c.error, x + 16, y + 70, CARD_W - 32);
    return;
  }
  const left = Math.max(0, (c.validUntil - Date.now()) / 1000);
  const low = left <= 5;
  g.fillStyle = low ? T.warn : T.text;
  g.font = font(36, 650, true);
  g.fillText(pretty(c.code), x + 16, y + 78);
  drawRing(g, x + CARD_W - 40, y + 64, 18, left / c.period, low ? T.warn : T.accent);
  g.fillStyle = T.muted;
  g.font = font(12, 600, true);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(Math.ceil(left)), x + CARD_W - 40, y + 64);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = T.faint;
  g.font = font(11.5);
  g.fillText(hover ? 'Click to copy' : '', x + 16, y + CARD_H - 12);
  S.hits.push({ x, y, w: CARD_W, h: CARD_H, id: s.id, act: () => copyCode(s.id, out) });
}

function copyCode(id, out) {
  const c = S.codes[id];
  if (!c || !c.code) return;
  out.copy = c.code;
  S.flash = 'Copied ' + pretty(c.code);
  S.flashT = 1.6;
}

function draw(g, info, out) {
  const filter = String(info.input || '')
    .trim()
    .toLowerCase();
  const shown = S.list.filter(s => !filter || s.label.toLowerCase().includes(filter) || s.id.includes(filter));
  S.hits = [];
  g.fillStyle = T.bg;
  g.fillRect(0, 0, W, H);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = T.text;
  g.font = font(18, 700);
  g.fillText('Authenticator', PAD, 38);
  g.fillStyle = T.faint;
  g.font = font(12.5);
  g.fillText(
    S.flashT > 0 ? S.flash : 'Codes are made by DevHub. This tool never sees your seeds.',
    PAD + 136,
    38,
    W - 340,
  );
  drawButton(g, W - PAD, 18, '+ Add a 2FA seed', () => helpers.secrets.setup('totp-*').catch(() => {}));

  if (S.error) {
    g.fillStyle = T.warn;
    g.font = font(13.5);
    g.fillText(S.error, PAD, TOP + 30, W - PAD * 2);
    return;
  }
  if (!S.list.length) {
    g.fillStyle = T.muted;
    g.font = font(15, 600);
    g.textAlign = 'center';
    g.fillText(S.listAt < 0 ? 'Loading…' : 'No 2FA seeds yet', W / 2, H / 2 - 12);
    g.font = font(13);
    g.fillStyle = T.faint;
    if (S.listAt >= 0) {
      g.fillText('Add one with the button above. Paste the setup key or the otpauth:// link', W / 2, H / 2 + 14);
      g.fillText('a site shows under "Can\'t scan the QR code?".', W / 2, H / 2 + 34);
    }
    return;
  }
  const room = MAX_ROWS * COLS;
  shown.slice(0, room).forEach((s, i) => {
    const x = PAD + (i % COLS) * (CARD_W + GAP);
    const y = TOP + Math.floor(i / COLS) * (CARD_H + GAP);
    drawCard(g, x, y, s, i + 1, out);
  });
  if (shown.length > room) {
    g.fillStyle = T.faint;
    g.font = font(12);
    g.textAlign = 'right';
    g.fillText(`+${shown.length - room} more: type in the input box to filter`, W - PAD, H - 6);
  }
  if (!shown.length) {
    g.fillStyle = T.muted;
    g.font = font(13.5);
    g.textAlign = 'center';
    g.fillText(`Nothing matches "${filter}"`, W / 2, H / 2);
  }
  S.shown = shown;
}

const hitAt = (x, y) => S.hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) || null;

return {
  live: {
    width: W * PX,
    height: H * PX,
    fps: 30,
    wide: true,
    caption: 'Authenticator: current 2FA codes for the seeds saved in Customize > Secrets.',
    setup(ctx, info) {
      if (info.theme) applyTheme(info.theme);
    },
    frame(g, info) {
      if (info.theme) applyTheme(info.theme);
      g.setTransform(PX, 0, 0, PX, 0, 0);
      const now = Date.now();
      if (needsRefresh(now)) refresh(now);
      S.flashT = Math.max(0, S.flashT - (info.dt || 0));
      const out = {};
      for (const ev of info.events || []) {
        if (ev.type === 'down' && ev.button === 0) {
          const h = hitAt(ev.x / PX, ev.y / PX);
          if (h) h.act();
        } else if (ev.type === 'key' && !ev.ctrl) {
          if (/^[1-9]$/.test(ev.key) && S.shown && S.shown[+ev.key - 1]) copyCode(S.shown[+ev.key - 1].id, out);
          else if (ev.key === 'n' || ev.key === 'N') helpers.secrets.setup('totp-*').catch(() => {});
        }
      }
      const m = info.mouse && info.mouse.inside ? hitAt(info.mouse.x / PX, info.mouse.y / PX) : null;
      out.hover = m && m.id;
      draw(g, info, out);
      const res = {};
      if (out.copy) res.copy = out.copy;
      res.cursor = m ? 'pointer' : 'default';
      return res;
    },
  },
};
