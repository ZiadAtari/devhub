/* =============================================================================
   __NAME__ (Platform API v1)
   Created with `npm run new-tool`. Delete what you don't need.
   ============================================================================= */
import DevHub from '../../core/hub.js';
// import './__ID__.css';   // optional: styles for this tool only

const { $, icon } = DevHub;

DevHub.register({
  id: '__ID__', // unique, used in the URL: DevHub.html#/__ID__
  kit: '__KIT__', // primary kit in src/kits/catalog.js
  order: 900, // sidebar position (lower = higher up). Built-ins use 0–99.
  name: '__NAME__', // sidebar + Ctrl+K label
  group: 'Tools', // sidebar section. A new name makes a new section.
  icon: 'bolt', // a key from src/core/icons.js (or register custom via icons: { myIcon: '<path .../>' })
  desc: 'One-line description', // shown in the top bar and on Home
  keywords: 'search words', // extra words for Ctrl+K

  // Optional: register paste-detection rules for Ctrl+K & Home smart paste.
  // detect: {
  //   priority: 50,
  //   test: ({ raw }) => raw.startsWith('foo:') && { what: 'a foo value', label: 'Open in __NAME__' },
  // },

  // Optional: render a summary card on Home.
  // homeWidget: {
  //   order: 50,
  //   render(box, { go, esc, icon }) { ... },
  // },

  // el: the main area. ctx.actions: the top-bar slot. ctx.onKey(fn): single-key shortcuts. ctx.arg: text after #/__ID__/
  render(el, ctx) {
    el.innerHTML = `<div class="narrow"><div class="panel">
      <div class="panel-head"><h3>Input</h3></div>
      <textarea class="input mono" id="__ID__-in" rows="5" style="width:100%" placeholder="Type something…"></textarea>
      <div class="row" style="margin-top:10px">
        <div class="out" id="__ID__-out" style="flex:1"></div>
        <button class="btn" data-copy="#__ID__-out">${icon('copy', 14)} Copy</button>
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

    // Cross-tool handoff (gracefully shows a toast if the target tool isn't in this build):
    // if (DevHub.has('json')) DevHub.send('json', text);

    // Saving:
    //   DevHub.store.get/set(key, value)  per-browser preferences (not in the data file)
    //   DevHub.data.get/set(key, value)   real data, also written to the linked data file / sync adapter
    // Tool inputs like passwords or tokens should not be saved at all.

    // return () => { ... }  // optional cleanup when leaving the tool (timers etc.)
  },
});
