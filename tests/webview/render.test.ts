import test from 'node:test';
import assert from 'node:assert/strict';
import type { OpenMode, ProjectViewItem, SwitcherConfig } from '../../src/core/types';
import { DEFAULT_CONFIG } from '../../src/core/schemaLoader';
import { ICON_NAMES, renderIconSvg } from '../../src/webview/icons';
import {
  RenderState,
  buildMetaUpdateMessage,
  escapeHtml,
  renderAppHtml,
  toggleBadgeTag
} from '../../src/webview/render';

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

function makeItem(
  overrides: Partial<ProjectViewItem> & { id: string; name: string }
): ProjectViewItem {
  return {
    path: `D:\\Work\\${overrides.name}`,
    displayName: overrides.displayName ?? overrides.name,
    kind: 'folder',
    pinned: false,
    manualOrder: null,
    openCount: 3,
    lastOpenedAt: 1_700_000_000_000,
    lastOpenedLabel: '5m ago',
    addedAt: 1_699_000_000_000,
    icon: 'folder-git',
    badges: [],
    tags: [],
    note: '',
    overriddenFields: [],
    ...overrides
  };
}

function makeState(overrides: Partial<RenderState> = {}): RenderState {
  const config: SwitcherConfig = {
    ...DEFAULT_CONFIG,
    banner: { ...DEFAULT_CONFIG.banner },
    defaults: { ...DEFAULT_CONFIG.defaults },
    cardFields: { ...DEFAULT_CONFIG.cardFields },
    badges: DEFAULT_CONFIG.badges.map((b) => ({ ...b })),
    projectOverrides: {}
  };

  return {
    items: [],
    config,
    openMode: 'current',
    query: '',
    activeTag: null,
    selectedIds: new Set<string>(),
    focusedId: null,
    configError: null,
    dropNotice: null,
    missingNotice: null,
    ...overrides
  };
}

test('escapeHtml escapes &, <, >, ", and single quote', () => {
  const raw = `& < > " '`;
  assert.equal(escapeHtml(raw), '&amp; &lt; &gt; &quot; &#39;');
});

test('renderIconSvg supports all ICON_NAMES, falls back to folder, and escapes label', () => {
  assert.ok(ICON_NAMES.includes('layers'));
  assert.ok(ICON_NAMES.includes('app-window'));
  assert.ok(ICON_NAMES.includes('undo-2'));
  assert.ok(ICON_NAMES.includes('copy'));

  for (const name of ICON_NAMES) {
    const svg = renderIconSvg(name);
    assert.match(svg, /^<svg\b[^>]*aria-hidden="true"[^>]*>.*<\/svg>$/s);
  }

  const fallbackSvg = renderIconSvg('nonexistent-icon', 18);
  assert.equal(fallbackSvg, renderIconSvg('folder', 18));

  const labeledSvg = renderIconSvg('pin', 16, 'Pin "this" <project>');
  assert.match(labeledSvg, /role="img"/);
  assert.match(labeledSvg, /aria-label="Pin &quot;this&quot; &lt;project&gt;"/);
  assert.doesNotMatch(labeledSvg, /aria-hidden="true"/);
});

test('renderAppHtml neutralizes script and event-handler XSS in untrusted fields', () => {
  const scriptPayload = '<script>alert(1)</script>';
  const attrPayload = '" onmouseover="alert(1)';

  const state = makeState({
    query: attrPayload,
    configError: scriptPayload,
    dropNotice: attrPayload,
    missingNotice: { id: 'p1', path: `C:\\Projects\\${scriptPayload}` },
    config: {
      ...DEFAULT_CONFIG,
      banner: {
        ...DEFAULT_CONFIG.banner,
        title: `Title ${scriptPayload}`,
        subtitle: `Sub ${attrPayload}`
      }
    },
    items: [
      makeItem({
        id: 'p1',
        name: 'p1',
        pinned: true,
        displayName: `App ${scriptPayload} ${attrPayload}`,
        path: `D:\\Repos\\${attrPayload}\\${scriptPayload}`,
        note: `Note ${scriptPayload}`,
        tags: [`tag-${scriptPayload}`, `tag-${attrPayload}`],
        badges: [
          {
            id: `b-${attrPayload}`,
            label: `Badge ${scriptPayload}`,
            color: '#EB6325; background:url(javascript:alert(1))'
          }
        ]
      })
    ]
  });

  const html = renderAppHtml(state);
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /"\s*onmouseover=/i);
  assert.doesNotMatch(html, /javascript:/i);
  assert.equal(html.includes(scriptPayload), false);
  assert.equal(html.includes(attrPayload), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&quot; onmouseover=&quot;alert(1)'));
});

test('renderAppHtml produces zero raw Unicode emojis across populated, empty, error, and missing-path states', () => {
  const states: RenderState[] = [
    makeState({
      items: [
        makeItem({
          id: 'p1',
          name: 'api-gateway',
          pinned: true,
          badges: [{ ...DEFAULT_CONFIG.badges[0] }],
          tags: ['Active', 'custom-tag'],
          note: 'Core API service'
        }),
        makeItem({
          id: 'p2',
          name: 'web-app',
          pinned: false,
          kind: 'workspace',
          badges: [{ ...DEFAULT_CONFIG.badges[1] }],
          tags: ['Client']
        })
      ]
    }),
    makeState({ items: [] }),
    makeState({
      items: [makeItem({ id: 'p1', name: 'api' })],
      query: 'no-match-zzz'
    }),
    makeState({
      items: [makeItem({ id: 'p1', name: 'api' })],
      configError: 'Invalid JSON near line 4',
      dropNotice: 'Sandboxed drop failed',
      missingNotice: { id: 'p1', path: 'D:\\Missing\\api' }
    })
  ];

  for (const state of states) {
    const html = renderAppHtml(state);
    assert.equal(EMOJI_PATTERN.test(html), false, 'Rendered HTML must contain zero raw Unicode emojis');
  }
});

test('every icon-only action button carries a non-empty aria-label and inline svg across open modes', () => {
  const modes: OpenMode[] = ['current', 'newWindow'];
  const collectedLabels = new Set<string>();

  for (const openMode of modes) {
    const html = renderAppHtml(
      makeState({
        openMode,
        items: [
          makeItem({ id: 'pinned-1', name: 'pinned-app', pinned: true }),
          makeItem({ id: 'recent-1', name: 'recent-app', pinned: false })
        ]
      })
    );

    const buttonMatches = html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g);
    for (const match of buttonMatches) {
      const attrs = match[1];
      const inner = match[2];
      const textOnly = inner.replace(/<[^>]+>/g, '').trim();
      const hasSvg = /<svg\b[^>]*>[\s\S]*<\/svg>/.test(inner);
      const ariaMatch = attrs.match(/\baria-label="([^"]*)"/);

      if (textOnly.length === 0) {
        assert.ok(ariaMatch && ariaMatch[1].trim().length > 0, `Icon-only button missing aria-label: ${match[0]}`);
        assert.ok(hasSvg, `Icon-only button missing inline svg: ${match[0]}`);
      }
      if (ariaMatch) {
        collectedLabels.add(ariaMatch[1]);
      }
    }
  }

  for (const expectedLabel of [
    'Open in New Window',
    'Open in Current Window',
    'Copy Path',
    'Pin',
    'Unpin',
    'Edit Meta',
    'Remove'
  ]) {
    assert.ok(
      collectedLabels.has(expectedLabel),
      `Expected icon-only action button with aria-label="${expectedLabel}"`
    );
  }
});

test('empty states distinguish first-run onboarding from zero-results search filter', () => {
  const firstRunHtml = renderAppHtml(makeState({ items: [] }));
  assert.ok(firstRunHtml.includes('No projects tracked yet'));
  assert.ok(!firstRunHtml.includes('Clear Filters'));

  const zeroMatchHtml = renderAppHtml(
    makeState({
      items: [makeItem({ id: 'p1', name: 'alpha-service' })],
      query: 'nonexistent-query'
    })
  );
  assert.ok(zeroMatchHtml.includes('Clear Filters'));
  assert.ok(!zeroMatchHtml.includes('No projects tracked yet'));
});

test('batch bar renders when items are selected and hides when selection is empty', () => {
  const unselected = renderAppHtml(
    makeState({
      items: [makeItem({ id: 'p1', name: 'alpha' })]
    })
  );
  assert.doesNotMatch(unselected, /class="batch-bar is-visible"/);

  const selected = renderAppHtml(
    makeState({
      items: [makeItem({ id: 'p1', name: 'alpha' })],
      selectedIds: new Set(['p1'])
    })
  );
  assert.match(selected, /class="batch-bar is-visible"/);
  assert.ok(selected.includes('1 selected'));
});

test('toggleBadgeTag removes badges matched by badge.label when badge.id differs and adds badge.id otherwise', () => {
  const badge = { id: 'client-work', label: 'Client' };

  const turnedOff = toggleBadgeTag(['Active', 'client'], badge);
  assert.deepEqual(turnedOff, ['Active']);

  const turnedOn = toggleBadgeTag(turnedOff, badge);
  assert.deepEqual(turnedOn, ['Active', 'client-work']);

  const turnedOffById = toggleBadgeTag(turnedOn, badge);
  assert.deepEqual(turnedOffById, ['Active']);
});

test('buildMetaUpdateMessage sends empty string displayName when cleared and merges pending tag', () => {
  const cleared = buildMetaUpdateMessage({
    id: 'p1',
    displayName: '   ',
    icon: 'folder-git',
    color: '  #4FD1C5 ',
    tags: ['Active'],
    note: '  ',
    pendingTag: '  backend '
  });

  assert.deepEqual(cleared, {
    type: 'updateProjectMeta',
    id: 'p1',
    displayName: '',
    icon: 'folder-git',
    color: '#4FD1C5',
    tags: ['Active', 'backend'],
    note: ''
  });

  const resetColor = buildMetaUpdateMessage({
    id: 'p1',
    displayName: 'App',
    icon: 'folder',
    tags: [],
    note: ''
  });
  assert.equal(resetColor.color, '');
});

test('renderAppHtml wraps keyboard hints in a persistent data-region="kbd-hints" slot', () => {
  const shown = renderAppHtml(makeState());
  assert.match(
    shown,
    /<span class="kbd-hints-slot" data-region="kbd-hints"><div class="kbd-hints"[^>]*>.*<\/div><\/span>/
  );

  const hiddenState = makeState();
  hiddenState.config.cardFields.showOpenModeHint = false;
  const hidden = renderAppHtml(hiddenState);
  assert.ok(hidden.includes('<span class="kbd-hints-slot" data-region="kbd-hints"></span>'));
});

test('renderAppHtml includes topbar Refresh Local Project Metadata action button', () => {
  const html = renderAppHtml(makeState());
  assert.ok(html.includes('data-action="refreshLocalMeta"'));
  assert.ok(html.includes('aria-label="Refresh Local Project Metadata"'));
});

test('renderAppHtml applies safe custom item.color to --card-accent and falls back on unsafe values', () => {
  const customHtml = renderAppHtml(
    makeState({ items: [makeItem({ id: 'p1', name: 'App', pinned: true, color: '#4FD1C5' })] })
  );
  assert.ok(customHtml.includes('--card-accent: #4FD1C5'));

  const safeHtml = renderAppHtml(
    makeState({
      items: [
        makeItem({
          id: 'p1',
          name: 'App',
          pinned: true,
          color: 'red; background:url(javascript:alert(1))'
        })
      ]
    })
  );
  assert.ok(!safeHtml.includes('javascript:alert(1)'));
});

test('renderAppHtml renders valid iconDataUri as img and rejects unsafe URIs', () => {
  const dataUri = 'data:image/png;base64,iVBORw0KGgo=';
  const imgHtml = renderAppHtml(
    makeState({
      items: [makeItem({ id: 'p1', name: 'App', pinned: true, icon: 'media/icon.png', iconDataUri: dataUri })]
    })
  );
  assert.ok(imgHtml.includes(`<img class="proj-icon-img" src="${dataUri}" alt="" />`));

  const xssHtml = renderAppHtml(
    makeState({
      items: [
        makeItem({
          id: 'p1',
          name: 'App',
          pinned: true,
          icon: 'folder-git',
          iconDataUri: 'javascript:alert(1)'
        })
      ]
    })
  );
  assert.ok(!xssHtml.includes('javascript:alert(1)'));
  assert.ok(xssHtml.includes('<svg'));
});

test('renderAppHtml renders safe brandIconUri as img inside brand-mark and falls back on unsafe URIs', () => {
  const safeUri = 'https://file+.vscode-resource.vscode-cdn.net/media/icon.png';
  const imgHtml = renderAppHtml(makeState({ brandIconUri: safeUri }));
  assert.ok(imgHtml.includes('class="brand-mark has-img"'));
  assert.ok(imgHtml.includes(`<img class="brand-mark-img" src="${safeUri}" alt="" />`));

  const xssHtml = renderAppHtml(makeState({ brandIconUri: 'javascript:alert(1)' }));
  assert.ok(!xssHtml.includes('<img class="brand-mark-img"'));
  assert.ok(!xssHtml.includes('javascript:alert(1)'));
  assert.ok(xssHtml.includes('<span class="brand-mark" aria-hidden="true"><svg'));
});

test('renderAppHtml hides per-project openCount by default and renders it when showOpenCount is enabled', () => {
  const hiddenHtml = renderAppHtml(
    makeState({
      items: [
        makeItem({ id: 'p1', name: 'pinned-app', pinned: true, openCount: 3, lastOpenedLabel: '5m ago' }),
        makeItem({ id: 'p2', name: 'recent-app', pinned: false, openCount: 1, lastOpenedLabel: '2h ago' })
      ]
    })
  );
  assert.equal(hiddenHtml.includes('3 opens'), false);
  assert.equal(hiddenHtml.includes('1 open'), false);
  assert.ok(hiddenHtml.includes('5m ago'));
  assert.ok(hiddenHtml.includes('2h ago'));

  const shownState = makeState({
    items: [
      makeItem({ id: 'p1', name: 'pinned-app', pinned: true, openCount: 3, lastOpenedLabel: '5m ago' }),
      makeItem({ id: 'p2', name: 'recent-app', pinned: false, openCount: 1, lastOpenedLabel: '2h ago' })
    ]
  });
  shownState.config.cardFields.showOpenCount = true;
  const shownHtml = renderAppHtml(shownState);
  assert.ok(shownHtml.includes('3 opens'));
  assert.ok(shownHtml.includes('1 open'));
});

test('renderAppHtml removes Quick Resume and switches Command Deck between search and import tabs', () => {
  const searchHtml = renderAppHtml(makeState({ items: [makeItem({ id: 'p1', name: 'App' })] }));
  assert.equal(searchHtml.includes('Quick Resume'), false);
  assert.ok(searchHtml.includes('id="searchInput"'));
  assert.equal(searchHtml.includes('id="dropzone"'), false);

  const importHtml = renderAppHtml(
    makeState({ deckTab: 'import', items: [makeItem({ id: 'p1', name: 'App' })] })
  );
  assert.equal(importHtml.includes('Quick Resume'), false);
  assert.equal(importHtml.includes('id="searchInput"'), false);
  assert.ok(importHtml.includes('id="dropzone"'));
  assert.ok(importHtml.includes('Multi-Project Import'));
});

test('renderAppHtml collapses tag filter bar by default with More toggle when >4 tags and expands on tagsExpanded', () => {
  const manyTagsItem = makeItem({
    id: 'p1',
    name: 'App',
    tags: ['Active', 'Client', 'Experiment', 'Archive', 'backend']
  });

  const collapsedHtml = renderAppHtml(makeState({ items: [manyTagsItem], tagsExpanded: false }));
  assert.ok(collapsedHtml.includes('class="pills-row"'));
  assert.ok(collapsedHtml.includes('data-action="toggleTagsExpanded" aria-expanded="false"><span>More</span>'));

  const expandedHtml = renderAppHtml(makeState({ items: [manyTagsItem], tagsExpanded: true }));
  assert.ok(expandedHtml.includes('class="pills-row is-expanded"'));
  assert.ok(expandedHtml.includes('data-action="toggleTagsExpanded" aria-expanded="true"><span>Less</span>'));
});

test('renderAppHtml renders compact inline deck-stats-chip without stat-strip', () => {
  const html = renderAppHtml(
    makeState({
      items: [
        makeItem({ id: 'p1', name: 'A', pinned: true, openCount: 4 }),
        makeItem({ id: 'p2', name: 'B', pinned: false, openCount: 2 })
      ]
    })
  );
  assert.equal(html.includes('class="stat-strip"'), false);
  assert.ok(html.includes('class="deck-stats-chip" data-region="stats"'));
  assert.ok(html.includes('<strong>2</strong> Projects'));
  assert.ok(html.includes('<strong>1</strong> Pinned'));
  assert.ok(html.includes('<strong>6</strong> Opens'));
});

test('renderAppHtml switches pinned projects between full card, mini card, and list views', () => {
  const pinnedItem = makeItem({
    id: 'p1',
    name: 'Alpha',
    path: '/work/alpha',
    note: 'Core workspace',
    tags: ['Active'],
    pinned: true,
    openCount: 5,
    lastOpenedLabel: '2m ago'
  });

  const fullHtml = renderAppHtml(makeState({ items: [pinnedItem] }));
  assert.ok(fullHtml.includes('class="pinned-grid"'));
  assert.ok(fullHtml.includes('class="project-card"'));
  assert.ok(fullHtml.includes('/work/alpha'));
  assert.ok(fullHtml.includes('Core workspace'));
  assert.ok(fullHtml.includes('class="badges-wrap"'));
  assert.ok(fullHtml.includes('data-action="setPinnedView" data-view="full" title="Full Card" aria-pressed="true"'));

  const miniHtml = renderAppHtml(makeState({ items: [pinnedItem], pinnedViewMode: 'mini' }));
  assert.ok(miniHtml.includes('class="pinned-grid is-mini"'));
  assert.ok(miniHtml.includes('class="project-card is-mini"'));
  assert.equal(miniHtml.includes('class="card-path"'), false);
  assert.equal(miniHtml.includes('class="card-note"'), false);
  assert.equal(miniHtml.includes('class="badges-wrap"'), false);
  assert.equal(miniHtml.includes('class="stats-meta'), false);
  assert.ok(miniHtml.includes('data-action="setPinnedView" data-view="mini" title="Mini Card" aria-pressed="true"'));

  const listHtml = renderAppHtml(makeState({ items: [pinnedItem], pinnedViewMode: 'list' }));
  assert.ok(listHtml.includes('class="recent-panel pinned-list-panel"'));
  assert.ok(listHtml.includes('class="recent-row"'));
  assert.ok(listHtml.includes('data-project-id="p1" data-pinned="true"'));
  assert.ok(listHtml.includes('/work/alpha'));
  assert.ok(listHtml.includes('data-action="setPinnedView" data-view="list" title="List" aria-pressed="true"'));
});

test('renderAppHtml displays currently open project in hero heading and marks matching cards/rows', () => {
  const pinnedItem = makeItem({ id: 'p1', name: 'Alpha', path: 'D:\\Work\\alpha', pinned: true });
  const recentItem = makeItem({ id: 'p2', name: 'Beta', path: 'D:\\Work\\beta', pinned: false });

  const emptyHtml = renderAppHtml(makeState({ items: [pinnedItem, recentItem], activeProjects: [] }));
  assert.ok(emptyHtml.includes('<h2 class="hero-heading">Noniva Project Switcher</h2>'));
  assert.equal(emptyHtml.includes('class="hero-heading-live"'), false);
  assert.equal(emptyHtml.includes('class="current-pill"'), false);

  const singleHtml = renderAppHtml(
    makeState({
      items: [pinnedItem, recentItem],
      activeProjects: [{ id: 'p2', name: 'Beta <App>', path: 'D:\\Work\\beta' }]
    })
  );
  assert.ok(singleHtml.includes('class="hero-heading-live"'));
  assert.ok(singleHtml.includes('class="proj-icon-box"'));
  assert.ok(singleHtml.includes('<span>Beta &lt;App&gt;</span>'));
  assert.ok(singleHtml.includes('class="recent-row is-current"'));
  assert.equal(singleHtml.includes('class="project-card is-current"'), false);
  assert.ok(singleHtml.includes('class="current-pill"'));

  const customIconItem = makeItem({
    id: 'p3',
    name: 'Gamma',
    path: 'D:\\Work\\gamma',
    color: '#7ED49B',
    iconDataUri: 'data:image/png;base64,iVBORw0KGgo='
  });
  const customIconHtml = renderAppHtml(
    makeState({
      items: [customIconItem],
      activeProjects: [{ id: 'p3', name: 'Gamma', path: 'D:\\Work\\gamma' }]
    })
  );
  assert.ok(customIconHtml.includes('style="--card-accent: #7ED49B"'));
  assert.ok(customIconHtml.includes('<span class="proj-icon-box has-img" aria-hidden="true"><img class="proj-icon-img" src="data:image/png;base64,iVBORw0KGgo=" alt="" /></span>'));

  const untrackedHtml = renderAppHtml(
    makeState({
      items: [pinnedItem],
      activeProjects: [{ id: 'p-untracked', name: 'Untracked', path: 'D:\\Work\\untracked' }]
    })
  );
  assert.ok(untrackedHtml.includes('class="hero-heading-live"'));
  assert.ok(untrackedHtml.includes('<span>Untracked</span>'));

  const multiHtml = renderAppHtml(
    makeState({
      items: [pinnedItem, recentItem],
      activeProjects: [
        { id: 'p1', name: 'Alpha', path: 'D:\\Work\\alpha' },
        { id: 'p2', name: 'Beta', path: 'D:\\Work\\beta' }
      ]
    })
  );
  assert.ok(multiHtml.includes('<span>Alpha, Beta</span>'));
  assert.ok(multiHtml.includes('class="project-card is-current"'));
  assert.ok(multiHtml.includes('class="recent-row is-current"'));
});
