/* =============================================================================
   SEARCH: the one search behind every search box (Command Palette and the Home
   box). Lists tools, built-in actions, layout and skins, tool-registered
   sources (Hub.paletteSources: tickets, snippets...) and, for pasted data,
   "Looks like ..." suggestions from the detectors. Hidden tools never show up.
   ============================================================================= */
import { isLowGraphics, setGraphicsMode } from './graphics.js';

/** Builds Hub.search(typed, raw) for a hub. Everything it needs is read from the hub at call time. */
export function createSearch(Hub) {
  const paletteBase = () => {
    const current = Hub.current();
    const { go, isHidden, isPinned, togglePin, navGroupNames, showKeys, toggleTheme, themes, appearance, workbench } =
      Hub;
    const setAllGroups = Hub.setAllNavGroups;
    return [
      ...Hub.tools
        .filter(t => !isHidden(t.id))
        .map(t => ({
          section: 'Tools',
          label: t.name,
          hint: t.group,
          icon: t.icon,
          tool: t.id,
          kw: (t.keywords || '') + ' ' + (t.desc || ''),
          run: () => go(t.id),
        })),
      {
        section: 'Actions',
        label: 'Toggle light / dark theme',
        hint: (() => {
          const cur = themes.resolvedTheme();
          const next = themes.preferredFor(cur.colorScheme === 'dark' ? 'light' : 'dark');
          return next && next.id !== cur.id ? '→ ' + next.name : '';
        })(),
        icon: 'sun',
        kw: 'theme dark light mode',
        run: toggleTheme,
      },
      {
        section: 'Actions',
        label: isLowGraphics() ? 'Turn low graphics off' : 'Turn on low graphics (for slower computers)',
        icon: 'zap',
        kw: 'performance graphics low slow lag stutter animation motion effects',
        run: () => {
          const low = !isLowGraphics();
          setGraphicsMode(low ? 'low' : 'full');
          themes.repaint();
          Hub.toast(low ? 'Low graphics on' : 'Full graphics on');
        },
      },
      ...(current && current !== 'home'
        ? [
            {
              section: 'Actions',
              label: (isPinned(current) ? 'Unpin ' : 'Pin ') + Hub.byId[current].name,
              icon: 'star',
              kw: 'pin favorite star sidebar',
              run: () => togglePin(current),
            },
          ]
        : []),
      ...(() => {
        const names = navGroupNames();
        if (names.length < 2) return [];
        const closed = Hub.store.get('nav-collapsed', []).filter(n => names.includes(n)).length;
        return [
          closed < names.length && {
            section: 'Actions',
            label: 'Collapse all tool groups',
            icon: 'panel-left',
            kw: 'sidebar groups collapse fold close all nav sections',
            run: () => setAllGroups(true),
          },
          closed > 0 && {
            section: 'Actions',
            label: 'Expand all tool groups',
            icon: 'panel-left',
            kw: 'sidebar groups expand unfold open all nav sections',
            run: () => setAllGroups(false),
          },
        ].filter(Boolean);
      })(),
      {
        section: 'Actions',
        label: appearance.get().sidebar === 'collapsed' ? 'Expand sidebar' : 'Collapse sidebar',
        icon: 'panel-left',
        kw: 'sidebar rail collapse expand nav',
        run: () => appearance.toggleSidebar(),
      },
      {
        section: 'Actions',
        label: workbench.splitId(Hub) ? 'Close split pane' : 'Open split pane',
        icon: 'columns',
        kw: 'split pane side by side workbench dual',
        run: () => {
          if (workbench.splitId(Hub)) workbench.closeSplit(current, Hub);
          else workbench.openSplit(null, current, Hub);
        },
      },
      ...(workbench.splitId(Hub)
        ? [
            {
              section: 'Actions',
              label: 'Swap split panes',
              icon: 'swap',
              kw: 'swap split panes left right',
              run: () => workbench.swapPanes(current, Hub),
            },
          ]
        : []),
      ...appearance.listShells().map(s => ({
        section: 'Layout & Skins',
        label: `Shell: ${s.name}`,
        hint: s.desc,
        icon: 'layout',
        kw: `shell layout ${s.id} ${s.name}`,
        run: () => appearance.setShell(s.id),
      })),
      ...appearance.listSkins().map(s => ({
        section: 'Layout & Skins',
        label: `Skin: ${s.name}`,
        hint: s.desc,
        icon: 'palette',
        kw: `skin theme ${s.id} ${s.name}`,
        run: () => appearance.setSkin(s.id),
      })),
      ...(workbench.tabs(Hub).length >= 2
        ? [
            {
              section: 'Actions',
              label: 'Close all tabs',
              icon: 'x',
              kw: 'close all tabs workbench clear',
              run: () => workbench.closeAllWithUndo(current, Hub),
            },
          ]
        : []),
      {
        section: 'Actions',
        label: 'Keyboard shortcuts',
        icon: 'keyboard',
        kw: 'help keys shortcuts hotkeys',
        run: showKeys,
      },
    ];
  };

  /**
   * One search for every search box (Command Palette and the Home box): tools, actions, layout,
   * tool-registered sources (tickets, snippets...) and, for pasted data, "Looks like ..." suggestions.
   * Hidden tools never show up, neither as a result nor through their search sources or detectors.
   * `typed` is the visible query; `raw` is the full text when a multi-line paste was flattened.
   */
  return function searchAll(typed, raw = typed) {
    const { isHidden, send, detect } = Hub;
    const q = String(typed || '')
        .trim()
        .toLowerCase(),
      words = q.split(/\s+/).filter(Boolean);
    let all = paletteBase();
    Hub.paletteSources.forEach(src => {
      try {
        const res = typeof src === 'function' ? src(q) : src && typeof src.fn === 'function' ? src.fn(q) : [];
        all = all.concat(res || []);
      } catch (e) {
        console.error(e);
      }
    });
    // Rank: a label that starts with the query, then one that contains every word, then keyword-only matches.
    // Sorting by rank keeps sections together, because tools and actions come first in `all`.
    const rank = it => {
      const l = it.label.toLowerCase();
      return l.startsWith(q) ? 0 : words.every(w => l.includes(w)) ? 1 : 2;
    };
    let matches = all.filter(it =>
      !words.length
        ? !it.searchOnly
        : words.every(w => (it.label + ' ' + (it.kw || '') + ' ' + (it.hint || '')).toLowerCase().includes(w)),
    );
    if (words.length)
      matches = matches
        .map((it, i) => [rank(it), i, it])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .map(x => x[2]);
    // Pasted something recognisable (a JWT, a stack trace, a curl command...)? Offer the right tool first.
    // The catch-all "some text" suggestions only count for pasted multi-line text, not for a typed search,
    // and a typed query that names a tool or action keeps that match on top.
    const text = String(raw || '').trim();
    let found = [];
    if (text.length > 6)
      found = detect(text)
        .filter(d => Hub.byId[d.tool] && !isHidden(d.tool) && (/\n/.test(text) || !/^(some )?text$/.test(d.what)))
        .map(d => ({
          section: 'Looks like ' + d.what,
          label: d.label,
          icon: Hub.byId[d.tool].icon,
          hint: Hub.byId[d.tool].name,
          tool: d.tool,
          detected: true,
          run: () => send(d.tool, text),
        }));
    const named = matches.length && rank(matches[0]) < 2;
    return named ? matches.concat(found) : found.concat(matches);
  };
}
