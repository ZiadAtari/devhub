/* =============================================================================
   WORLD CLOCK: the time where your teammates are, and a meeting planner that
   lines up everyone's hours for a day. Uses the browser's time zone data.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './clock.css';
import { promptDialog } from '../../core/ui.js';
import {
  wall,
  offsetMinutes,
  fmtOffset,
  fmtDiff,
  diffMinutes,
  validZone,
  allZones,
  cityOf,
  searchZones,
  hoursOfDay,
  fit,
} from './zones.js';

const { $, esc, icon, store, copy } = DevHub;
const LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const pad = n => String(n).padStart(2, '0');
const todayStr = () => {
  const p = wall(LOCAL, new Date());
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
};

DevHub.register({
  id: 'clock',
  order: 73,
  name: 'World clock',
  group: 'Reference',
  icon: 'clock',
  kit: 'reference',
  desc: 'Time in other zones, and a planner to find a meeting time that suits everyone',
  keywords: 'world clock time zone timezone meeting planner utc offset team convert city',
  render(el) {
    // [{ zone, label }]; your own zone is always first
    let zones = store.get('clock-zones', null) || [{ zone: 'UTC', label: '' }];
    zones = zones.filter(z => z && validZone(z.zone) && z.zone !== LOCAL);
    const hours = store.get('clock-hours', { start: 9, end: 17 });
    let day = todayStr(),
      pick = null; // the chosen column (an instant)
    el.innerHTML = `<div class="wc">
      <div class="panel"><div class="panel-head"><h3>Now</h3><div class="spacer"></div>
          <div class="wc-add"><input class="input" id="wc-q" placeholder="Add a city or zone: London, Tokyo, America/Chicago…" autocomplete="off" spellcheck="false"><div class="wc-sug" id="wc-sug" hidden></div></div></div>
        <div class="wc-now" id="wc-now"></div>
      </div>
      <div class="panel"><div class="panel-head"><h3>Meeting planner</h3><div class="spacer"></div>
          <button class="btn sm icon" id="wc-prev" title="Previous day" aria-label="Previous day">‹</button><input class="input" type="date" id="wc-day"><button class="btn sm icon" id="wc-next" title="Next day" aria-label="Next day">›</button>
          <span class="faint" style="font-size:12.5px">Working hours</span><select class="input sm" id="wc-start"></select><span class="faint">to</span><select class="input sm" id="wc-end"></select></div>
        <div class="wc-grid-wrap"><div class="wc-grid" id="wc-grid"></div></div>
        <div class="wc-pick" id="wc-pick"></div>
      </div>
    </div>`;
    const hourOpts = sel =>
      Array.from(
        { length: 24 },
        (_, h) => `<option value="${h}"${h === sel ? ' selected' : ''}>${pad(h)}:00</option>`,
      ).join('');
    $('#wc-start', el).innerHTML = hourOpts(hours.start);
    $('#wc-end', el).innerHTML = hourOpts(hours.end);
    const all = () => [{ zone: LOCAL, label: 'You', you: true }].concat(zones);
    const save = () => store.set('clock-zones', zones);
    const name = z => z.label || cityOf(z.zone);

    function renderNow() {
      const now = new Date(),
        me = wall(LOCAL, now);
      $('#wc-now', el).innerHTML = all()
        .map((z, i) => {
          const p = wall(z.zone, now),
            dd = Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(me.y, me.mo - 1, me.d);
          const dayNote = dd > 0 ? 'tomorrow' : dd < 0 ? 'yesterday' : '';
          return `<div class="mini wc-card${z.you ? ' you' : ''}" data-i="${i}">
            <div class="wc-t mono">${pad(p.h)}:${pad(p.mi)}</div>
            <div class="wc-n"><b>${esc(name(z))}</b>${z.label ? `<span class="faint"> · ${esc(cityOf(z.zone))}</span>` : ''}</div>
            <div class="faint wc-m">${esc(p.wd)}${dayNote ? ' · ' + dayNote : ''} · ${fmtOffset(offsetMinutes(z.zone, now))}${z.you ? '' : ' · ' + fmtDiff(diffMinutes(LOCAL, z.zone, now))}</div>
            ${z.you ? '' : `<div class="wc-act"><button class="btn sm ghost icon" data-label="${i}" title="Name it (a teammate, an office)" aria-label="Name it">${icon('tag', 13)}</button><button class="btn sm ghost icon" data-up="${i}" title="Move up" aria-label="Move up">↑</button><button class="btn sm ghost icon" data-del="${i}" title="Remove" aria-label="Remove">${icon('x', 13)}</button></div>`}
          </div>`;
        })
        .join('');
    }

    function renderGrid() {
      $('#wc-day', el).value = day;
      const cols = hoursOfDay(day, LOCAL),
        now = Date.now();
      const nowCol = cols.findIndex(t => now >= t && now < t + 36e5);
      const rows = all();
      // columns where everyone is inside working hours
      const good = cols.map(t => rows.every(z => fit(wall(z.zone, new Date(t)).h, hours.start, hours.end) === 'work'));
      let html = `<div class="wc-row head"><div class="wc-lab"></div>${cols
        .map(
          (t, c) =>
            `<div class="wc-c${good[c] ? ' good' : ''}${c === nowCol ? ' now' : ''}" data-c="${c}">${good[c] ? '✓' : ''}</div>`,
        )
        .join('')}</div>`;
      rows.forEach(z => {
        html += `<div class="wc-row"><div class="wc-lab"><b>${esc(name(z))}</b><span class="faint">${esc(fmtOffset(offsetMinutes(z.zone, new Date(cols[12] || cols[0]))))}</span></div>${cols
          .map((t, c) => {
            const p = wall(z.zone, new Date(t));
            const midnight = p.h === 0;
            return `<div class="wc-c ${fit(p.h, hours.start, hours.end)}${c === nowCol ? ' now' : ''}${pick === t ? ' pick' : ''}" data-c="${c}" title="${esc(p.wd)} ${pad(p.h)}:${pad(p.mi)}">${midnight ? `<span class="wc-day">${esc(p.wd)}</span>` : pad(p.h)}${p.mi ? `<sup>${pad(p.mi)}</sup>` : ''}</div>`;
          })
          .join('')}</div>`;
      });
      const grid = $('#wc-grid', el);
      grid.innerHTML = html;
      grid.style.setProperty('--cols', cols.length);
      grid.onclick = e => {
        const c = e.target.closest('[data-c]');
        if (!c) return;
        pick = cols[+c.dataset.c];
        renderGrid();
      };
      grid.onmouseover = e => {
        const c = e.target.closest('[data-c]');
        grid.querySelectorAll('.hover').forEach(x => x.classList.remove('hover'));
        if (c) grid.querySelectorAll(`[data-c="${c.dataset.c}"]`).forEach(x => x.classList.add('hover'));
      };
      const n = good.filter(Boolean).length;
      if (pick && cols.includes(pick)) {
        const line = rows
          .map(z => {
            const p = wall(z.zone, new Date(pick));
            return `${pad(p.h)}:${pad(p.mi)} ${name(z)}`;
          })
          .join(' · ');
        const when = new Date(pick).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        const text = `${when}: ${line}`;
        $('#wc-pick', el).innerHTML =
          `<span class="mono">${esc(text)}</span><button class="btn sm" id="wc-cp">${icon('copy', 13)} Copy</button><button class="btn sm ghost" id="wc-cp-utc" title="${esc(new Date(pick).toISOString())}">Copy as UTC</button>`;
        $('#wc-cp', el).onclick = () => copy(text, 'Meeting time');
        $('#wc-cp-utc', el).onclick = () => copy(new Date(pick).toISOString().replace(/:00\.000Z$/, 'Z'), 'UTC time');
      } else
        $('#wc-pick', el).innerHTML = `<span class="faint">${
          rows.length < 2
            ? 'Add a city above to compare hours.'
            : n
              ? `${n} hour${n === 1 ? '' : 's'} (✓) fall inside everyone's working hours. Click an hour to copy it for each zone.`
              : "No hour falls inside everyone's working hours that day. Amber hours are just outside. Click an hour to copy it."
        }</span>`;
    }
    const renderAll = () => {
      renderNow();
      renderGrid();
    };

    /* ---- adding zones ---- */
    const q = $('#wc-q', el),
      sug = $('#wc-sug', el),
      zonesList = allZones();
    let hits = [],
      hi = 0;
    function showSug() {
      hits = searchZones(q.value, zonesList.concat(['UTC']));
      hi = 0;
      sug.hidden = !hits.length;
      sug.innerHTML = hits
        .map(
          (z, i) =>
            `<div class="wc-s${i === hi ? ' on' : ''}" data-z="${esc(z)}"><b>${esc(cityOf(z))}</b> <span class="faint">${esc(z)} · ${fmtOffset(offsetMinutes(z))}</span></div>`,
        )
        .join('');
    }
    function add(z) {
      if (!z) return;
      if (z !== LOCAL && !zones.some(x => x.zone === z)) zones.push({ zone: z, label: '' });
      save();
      q.value = '';
      sug.hidden = true;
      renderAll();
    }
    q.addEventListener('input', showSug);
    q.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        hi = (hi + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length);
        [...sug.children].forEach((c, i) => c.classList.toggle('on', i === hi));
      } else if (e.key === 'Enter') add(hits[hi] || (validZone(q.value.trim()) && q.value.trim()));
      else if (e.key === 'Escape') sug.hidden = true;
    });
    sug.addEventListener('mousedown', e => {
      const s = e.target.closest('[data-z]');
      if (s) {
        e.preventDefault();
        add(s.dataset.z);
      }
    });
    q.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 100));

    $('#wc-now', el).addEventListener('click', e => {
      const b = e.target.closest('[data-del],[data-up],[data-label]');
      if (!b) return;
      const i = +(b.dataset.del || b.dataset.up || b.dataset.label) - 1; // row 0 is you
      if (b.dataset.del) zones.splice(i, 1);
      else if (b.dataset.up && i > 0) [zones[i - 1], zones[i]] = [zones[i], zones[i - 1]];
      else if (b.dataset.label) {
        const z = zones[i];
        promptDialog({
          title: `Name for ${cityOf(z.zone)}`,
          message: 'A teammate or an office. Leave empty to show the city.',
          value: z.label,
          onConfirm: v => {
            z.label = v.trim().slice(0, 40);
            save();
            renderAll();
          },
        });
        return;
      }
      save();
      renderAll();
    });

    /* ---- planner controls ---- */
    const shift = n => {
      const [y, m, d] = day.split('-').map(Number),
        t = new Date(y, m - 1, d + n);
      day = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
      pick = null;
      renderGrid();
    };
    $('#wc-prev', el).onclick = () => shift(-1);
    $('#wc-next', el).onclick = () => shift(1);
    $('#wc-day', el).onchange = e => {
      if (e.target.value) {
        day = e.target.value;
        pick = null;
        renderGrid();
      }
    };
    const setHours = () => {
      hours.start = +$('#wc-start', el).value;
      hours.end = +$('#wc-end', el).value;
      if (hours.end === hours.start) {
        hours.end = (hours.start + 1) % 24;
        $('#wc-end', el).value = hours.end;
      }
      store.set('clock-hours', hours);
      renderGrid();
    };
    $('#wc-start', el).onchange = setHours;
    $('#wc-end', el).onchange = setHours;

    renderAll();
    const timer = setInterval(renderNow, 15e3);
    if (!zones.length || (zones.length === 1 && zones[0].zone === 'UTC')) q.focus();
    return () => clearInterval(timer);
  },
});
