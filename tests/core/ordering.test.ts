import test from 'node:test';
import assert from 'node:assert/strict';
import type { BadgeDefinition, ProjectRecord, ProjectViewItem } from '../../src/core/types';
import {
  collectFilterTags,
  filterProjects,
  reorderManual,
  sortProjects
} from '../../src/core/ordering';

function makeProject(overrides: Partial<ProjectRecord> & { id: string; name: string }): ProjectRecord {
  return {
    path: `D:\\Work\\${overrides.name}`,
    kind: 'folder',
    pinned: false,
    manualOrder: null,
    openCount: 0,
    lastOpenedAt: 0,
    addedAt: 0,
    tags: [],
    ...overrides
  };
}

function makeViewItem(
  overrides: Partial<ProjectViewItem> & { id: string; name: string }
): ProjectViewItem {
  return {
    path: `D:\\Work\\${overrides.name}`,
    displayName: overrides.name,
    kind: 'folder',
    pinned: false,
    manualOrder: null,
    openCount: 0,
    lastOpenedAt: 0,
    lastOpenedLabel: 'just now',
    addedAt: 0,
    icon: 'folder',
    badges: [],
    tags: [],
    note: '',
    overriddenFields: [],
    ...overrides
  };
}

test('sortProjects keeps Tier 1 pinned before Tier 2 unpinned across all autoSort modes', () => {
  const now = 1_700_000_000_000;
  const projects: ProjectRecord[] = [
    makeProject({ id: 'u1', name: 'unpinned-hot', pinned: false, openCount: 500, lastOpenedAt: now }),
    makeProject({ id: 'p-null-b', name: 'beta', pinned: true, manualOrder: null, lastOpenedAt: now - 5_000 }),
    makeProject({ id: 'p-1', name: 'pinned-1', pinned: true, manualOrder: 1, lastOpenedAt: 100 }),
    makeProject({ id: 'p-null-a', name: 'alpha', pinned: true, manualOrder: null, lastOpenedAt: now - 5_000 }),
    makeProject({ id: 'p-0', name: 'pinned-0', pinned: true, manualOrder: 0, lastOpenedAt: 50 })
  ];
  const snapshot = projects.map((p) => p.id);

  for (const mode of ['recency', 'frequency', 'frequency_recency'] as const) {
    const sorted = sortProjects(projects, mode, now);
    assert.deepEqual(
      sorted.map((p) => p.id),
      ['p-0', 'p-1', 'p-null-a', 'p-null-b', 'u1']
    );
  }

  assert.deepEqual(
    projects.map((p) => p.id),
    snapshot,
    'sortProjects must not mutate input array'
  );
});

test('sortProjects sorts Tier 2 by recency, frequency, and frequency_recency with tie-breaks', () => {
  const dayMs = 86_400_000;
  const now = 1_700_000_000_000;

  const recencyItems: ProjectRecord[] = [
    makeProject({ id: 'a', name: 'zeta', lastOpenedAt: 1000, openCount: 10 }),
    makeProject({ id: 'b', name: 'beta', lastOpenedAt: 2000, openCount: 1 }),
    makeProject({ id: 'c', name: 'alpha', lastOpenedAt: 2000, openCount: 1 }),
    makeProject({ id: 'd', name: 'gamma', lastOpenedAt: 2000, openCount: 5 })
  ];
  assert.deepEqual(
    sortProjects(recencyItems, 'recency', now).map((p) => p.id),
    ['d', 'c', 'b', 'a']
  );

  const frequencyItems: ProjectRecord[] = [
    makeProject({ id: 'a', name: 'beta', openCount: 5, lastOpenedAt: 1000 }),
    makeProject({ id: 'b', name: 'alpha', openCount: 5, lastOpenedAt: 1000 }),
    makeProject({ id: 'c', name: 'gamma', openCount: 5, lastOpenedAt: 2000 }),
    makeProject({ id: 'd', name: 'top', openCount: 9, lastOpenedAt: 100 })
  ];
  assert.deepEqual(
    sortProjects(frequencyItems, 'frequency', now).map((p) => p.id),
    ['d', 'c', 'b', 'a']
  );

  // frequency_recency:
  // maxLogFreq = ln(1 + 20)
  // 'balanced' opened today with 5 opens vs 'stale-heavy' opened 60 days ago with 20 opens vs 'fresh-once' opened today with 1 open
  const freqRecItems: ProjectRecord[] = [
    makeProject({ id: 'stale-heavy', name: 'stale', openCount: 20, lastOpenedAt: now - 60 * dayMs }),
    makeProject({ id: 'fresh-once', name: 'fresh', openCount: 1, lastOpenedAt: now }),
    makeProject({ id: 'balanced', name: 'balanced', openCount: 5, lastOpenedAt: now })
  ];
  assert.deepEqual(
    sortProjects(freqRecItems, 'frequency_recency', now).map((p) => p.id),
    ['balanced', 'fresh-once', 'stale-heavy']
  );

  // Tie-break in frequency_recency when scores are equal: lastOpenedAt desc, then name asc
  const tieItems: ProjectRecord[] = [
    makeProject({ id: 't2', name: 'b-proj', openCount: 4, lastOpenedAt: now }),
    makeProject({ id: 't1', name: 'a-proj', openCount: 4, lastOpenedAt: now })
  ];
  assert.deepEqual(
    sortProjects(tieItems, 'frequency_recency', now).map((p) => p.id),
    ['t1', 't2']
  );
});

test('reorderManual moves single and multiple dragged items before, after, and to end-of-pinned', () => {
  const initial: ProjectRecord[] = [
    makeProject({ id: 'p0', name: 'p0', pinned: true, manualOrder: 0, lastOpenedAt: 300 }),
    makeProject({ id: 'p1', name: 'p1', pinned: true, manualOrder: 1, lastOpenedAt: 200 }),
    makeProject({ id: 'p2', name: 'p2', pinned: true, manualOrder: 2, lastOpenedAt: 100 }),
    makeProject({ id: 'u1', name: 'u1', pinned: false, manualOrder: null, lastOpenedAt: 400 }),
    makeProject({ id: 'u2', name: 'u2', pinned: false, manualOrder: null, lastOpenedAt: 50 })
  ];

  // Move p2 and unpinned u1 before p1 -> canonical visual order of dragged items is [p2, u1]
  const movedBefore = reorderManual(initial, ['u1', 'p2'], 'p1', 'before');
  const pinnedBefore = movedBefore.filter((p) => p.pinned);
  assert.deepEqual(
    pinnedBefore.map((p) => [p.id, p.manualOrder]),
    [
      ['p0', 0],
      ['p2', 1],
      ['u1', 2],
      ['p1', 3]
    ]
  );
  assert.deepEqual(
    movedBefore.filter((p) => !p.pinned).map((p) => [p.id, p.manualOrder]),
    [['u2', null]]
  );
  // Ensure original objects were not mutated
  assert.equal(initial.find((p) => p.id === 'u1')?.pinned, false);
  assert.equal(initial.find((p) => p.id === 'p2')?.manualOrder, 2);

  // Move p0 after p1
  const movedAfter = reorderManual(initial, ['p0'], 'p1', 'after');
  assert.deepEqual(
    movedAfter.filter((p) => p.pinned).map((p) => [p.id, p.manualOrder]),
    [
      ['p1', 0],
      ['p0', 1],
      ['p2', 2]
    ]
  );

  // Move u2 to end-of-pinned
  const movedEnd = reorderManual(initial, ['u2'], null, 'end-of-pinned');
  assert.deepEqual(
    movedEnd.filter((p) => p.pinned).map((p) => [p.id, p.manualOrder]),
    [
      ['p0', 0],
      ['p1', 1],
      ['p2', 2],
      ['u2', 3]
    ]
  );

  // Missing draggedIds returns cloned array unchanged
  const unchanged = reorderManual(initial, ['does-not-exist'], 'p0', 'before');
  assert.deepEqual(unchanged, initial);
  assert.notEqual(unchanged[0], initial[0]);
});

test('reorderManual reorders unpinned recent items within Recent and sortProjects preserves order', () => {
  const initial = [
    makeProject({ id: 'p0', name: 'p0', pinned: true, manualOrder: 0, lastOpenedAt: 500 }),
    makeProject({ id: 'r1', name: 'r1', pinned: false, manualOrder: null, lastOpenedAt: 300 }),
    makeProject({ id: 'r2', name: 'r2', pinned: false, manualOrder: null, lastOpenedAt: 200 }),
    makeProject({ id: 'r3', name: 'r3', pinned: false, manualOrder: null, lastOpenedAt: 100 })
  ];

  const movedBefore = reorderManual(initial, ['r3'], 'r1', 'before', 'recency');
  assert.deepEqual(
    movedBefore.filter((p) => !p.pinned).map((p) => [p.id, p.manualOrder]),
    [
      ['r3', 0],
      ['r1', 1],
      ['r2', 2]
    ]
  );
  assert.deepEqual(
    movedBefore.filter((p) => p.pinned).map((p) => [p.id, p.manualOrder]),
    [['p0', 0]]
  );

  // Subsequent sortProjects keeps manual unpinned order before new auto-sorted items
  const withNew = [
    ...movedBefore,
    makeProject({ id: 'r4', name: 'r4', pinned: false, manualOrder: null, lastOpenedAt: 999 })
  ];
  assert.deepEqual(
    sortProjects(withNew, 'recency').map((p) => p.id),
    ['p0', 'r3', 'r1', 'r2', 'r4']
  );
});

test('filterProjects matches multi-token queries across fields and activeTag while preserving order', () => {
  const activeBadge: BadgeDefinition = { id: 'Active', label: 'Active Work', color: '#00ff00' };
  const archiveBadge: BadgeDefinition = { id: 'archive', label: 'Archived', color: '#888888' };

  const items: ProjectViewItem[] = [
    makeViewItem({
      id: '1',
      name: 'alpha-core',
      displayName: 'Alpha Core',
      path: 'D:\\Clients\\Acme\\alpha',
      note: 'Primary billing service',
      badges: [activeBadge],
      tags: ['Active', 'Backend']
    }),
    makeViewItem({
      id: '2',
      name: 'beta-ui',
      displayName: 'Beta Dashboard',
      path: 'D:\\Internal\\beta-ui',
      note: 'Admin portal',
      badges: [archiveBadge],
      tags: ['Frontend']
    }),
    makeViewItem({
      id: '3',
      name: 'gamma-api',
      displayName: 'Gamma API',
      path: 'D:\\Clients\\Acme\\gamma',
      note: 'Legacy gateway',
      badges: [activeBadge],
      tags: ['Active']
    })
  ];

  // Preserves order with empty query and null activeTag
  assert.deepEqual(
    filterProjects(items, '   ', null).map((i) => i.id),
    ['1', '2', '3']
  );

  // Multi-token across displayName, path, note, and badges
  assert.deepEqual(
    filterProjects(items, 'acme billing work', null).map((i) => i.id),
    ['1']
  );

  // Match on path + tag
  assert.deepEqual(
    filterProjects(items, 'clients active', null).map((i) => i.id),
    ['1', '3']
  );

  // activeTag case-insensitive matching badge.id, badge.label, or tag
  assert.deepEqual(
    filterProjects(items, '', '  active work ').map((i) => i.id),
    ['1', '3']
  );
  assert.deepEqual(
    filterProjects(items, '', 'frontend').map((i) => i.id),
    ['2']
  );

  // Combined activeTag + query
  assert.deepEqual(
    filterProjects(items, 'legacy', 'ACTIVE').map((i) => i.id),
    ['3']
  );
});

test('collectFilterTags puts configured badges first and appends deduplicated ad-hoc tags', () => {
  const configuredBadges: BadgeDefinition[] = [
    { id: 'active', label: 'Active', color: '#22c55e' },
    { id: 'Active', label: 'Duplicate Active', color: '#ff0000' },
    { id: 'client', label: 'Client Work', color: '#3b82f6' }
  ];

  const items: ProjectViewItem[] = [
    makeViewItem({
      id: '1',
      name: 'one',
      tags: [' Active ', 'active', 'custom', 'CUSTOM']
    }),
    makeViewItem({
      id: '2',
      name: 'two',
      tags: ['client work', 'Ops', '  ops  ']
    })
  ];

  const result = collectFilterTags(items, configuredBadges);
  assert.deepEqual(result, [
    { id: 'active', label: 'Active', color: '#22c55e' },
    { id: 'client', label: 'Client Work', color: '#3b82f6' },
    { id: 'custom', label: 'custom', color: '#9E9895', isCustom: true },
    { id: 'Ops', label: 'Ops', color: '#9E9895', isCustom: true }
  ]);
});
