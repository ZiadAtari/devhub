/* =============================================================================
   __NAME__ (Platform API v1)
   Created with `npm run new-tool`. Delete what you don't need.
   ============================================================================= */
import DevHub from '__HUB_IMPORT__';
// import './__ID__.css';   // optional: styles for this tool only

const { $, icon } = DevHub;

DevHub.register({
  id: '__ID__', // unique, used in the URL: DevHub.html#/__ID__
  kit: '__KIT__', // primary kit in src/kits/catalog.js (or 'custom')
  order: 900, // sidebar position (lower = higher up). Built-ins use 0–99.
  name: '__NAME__', // sidebar + Ctrl+K label
  group: '__GROUP__', // sidebar section. A new name makes a new section.
  icon: 'bolt', // run `npm run devhub -- icons` for keys, or pass icons: { myIcon: '<path .../>' }
  desc: 'One-line description', // shown in the top bar and on Home
  keywords: 'search words', // extra words for Ctrl+K

  // Optional: register paste-detection rules for Ctrl+K & Home smart paste.
  // detect: {
  //   priority: 50,
  //   test: ({ raw, one, lines, json, hasMatch }) =>
  //     raw.startsWith('foo:') && { what: 'a foo value', label: 'Open in __NAME__' },
  // },

  // Optional: contribute search results to Ctrl+K Command Palette.
  // palette: q => (!q || q.length < 2 ? [] : [{ section: '__NAME__', label: '...', icon: 'bolt', run: () => DevHub.go('__ID__') }]),

  // Optional: handle URL argument updates when already on #/__ID__/...
  // onArg(arg) { ... },

  // Optional: render one or more summary cards on Home (homeWidget or homeWidgets: [...]).
  // homeWidget: {
  //   order: 50,
  //   render(box, { arg, go, esc, icon }) { ... },
  // },

  // el: the main area. Always scope queries to `el` ($(sel, el)) so Split Pane works cleanly!
  // ctx: { arg, input, actions, onKey(fn) }. Avoid [data-copy="#id"] in split pane; copy via click handler + DevHub.copy().
  render(el, ctx) {
    el.innerHTML = `<div class="narrow"><div class="panel">
      <div class="panel-head"><h3>Input</h3></div>
      <textarea class="input mono" id="__ID__-in" rows="5" style="width:100%" placeholder="Type something…"></textarea>
      <div class="row" style="margin-top:10px">
        <div class="out" id="__ID__-out" style="flex:1"></div>
        <button type="button" class="btn" id="__ID__-copy">${icon('copy', 14)} Copy</button>
      </div>
    </div></div>`;
    const input = $('#__ID__-in', el),
      out = $('#__ID__-out', el);
    if (ctx.input != null) {
      input.value = ctx.input;
      out.textContent = ctx.input.toUpperCase();
    }
    input.addEventListener('input', () => {
      out.textContent = input.value.toUpperCase();
    });
    $('#__ID__-copy', el).addEventListener('click', () => DevHub.copy(out.textContent));

    // Cross-tool handoff (gracefully shows a toast if the target tool isn't in this build):
    // if (DevHub.has('json')) DevHub.send('json', text);

    // Saving & sync:
    //   DevHub.store.get/set(key, value)  per-browser preferences (never written to data file)
    //   DevHub.data.get/set(key, value)   user data, persisted and synced. Use { items: [{ id, updated }] }
    //                                     for automatic item-by-item 3-way merge across machines!
    //   Tool inputs like passwords or tokens should never be saved.
    //   Network calls: check DevHub.connection.isHostAllowed(url) before fetch; never use eval/new Function (blocked by CSP).

    // return () => { ... }  // optional cleanup when leaving the tool (timers, workers, subscriptions)
  },
});
