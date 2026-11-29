import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectRecord, SwitcherConfig } from '../../src/core/types';
import {
  DEFAULT_CONFIG,
  buildProjectViewItems,
  formatRelativeTime,
  parseAndValidateConfig,
  parseLocalProjectMeta
} from '../../src/core/schemaLoader';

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

test('DEFAULT_CONFIG defines starter badges, defaults, banner, and cardFields', () => {
  assert.equal(DEFAULT_CONFIG.$schema, './switcher.schema.json');
  assert.equal(DEFAULT_CONFIG.version, 1);
  assert.equal(DEFAULT_CONFIG.defaults.maxHistory, 100);
  assert.equal(DEFAULT_CONFIG.defaults.openMode, 'current');
  assert.equal(DEFAULT_CONFIG.defaults.autoSort, 'frequency_recency');
  assert.equal(DEFAULT_CONFIG.defaults.autoOpenPanelFromSidebar, true);
  assert.equal(DEFAULT_CONFIG.defaults.autoTrackOpenedWorkspaces, true);
  assert.equal(DEFAULT_CONFIG.defaultIcon, 'folder-git');
  assert.equal(DEFAULT_CONFIG.banner.style, 'minimal');
  assert.equal(DEFAULT_CONFIG.banner.icon, 'layers');
  assert.deepEqual(
    DEFAULT_CONFIG.badges.map((b) => b.id),
    ['Active', 'Client', 'Experiment', 'Archive']
  );
  assert.deepEqual(DEFAULT_CONFIG.projectOverrides, {});
});

test('parseAndValidateConfig deep-merges partial valid JSON, clamps maxHistory, and normalizes override keys', () => {
  const lowClamp = parseAndValidateConfig(
    JSON.stringify({
      banner: { title: 'My Lab', style: 'accent' },
      defaults: { maxHistory: 2, openMode: 'newWindow', autoSort: 'invalid-mode' },
      cardFields: { showNote: false },
      badges: [{ id: 'Urgent', label: 'Urgent', color: '#ef4444' }, { id: 'NoColor', label: 'NoColor' }],
      projectOverrides: {
        'D:/Work/Api/': { displayName: 'Old Name', tags: ['Active', 'active', 'custom'] },
        'd:\\work\\api': { displayName: 'Api Gateway', note: 'Primary backend' }
      }
    })
  );

  assert.equal(lowClamp.usedFallback, false);
  assert.equal(lowClamp.error, null);
  assert.equal(lowClamp.config.banner.title, 'My Lab');
  assert.equal(lowClamp.config.banner.style, 'accent');
  assert.equal(lowClamp.config.banner.enabled, true);
  assert.equal(lowClamp.config.defaults.maxHistory, 10);
  assert.equal(lowClamp.config.defaults.openMode, 'newWindow');
  assert.equal(lowClamp.config.defaults.autoSort, 'frequency_recency');
  assert.equal(lowClamp.config.cardFields.showNote, false);
  assert.equal(lowClamp.config.cardFields.showPath, true);
  assert.deepEqual(lowClamp.config.badges, [
    { id: 'Urgent', label: 'Urgent', color: '#ef4444' },
    { id: 'NoColor', label: 'NoColor', color: '#9E9895' }
  ]);
  assert.deepEqual(lowClamp.config.projectOverrides, {
    'd:/work/api': { displayName: 'Api Gateway', note: 'Primary backend' }
  });
  // Verify DEFAULT_CONFIG was not mutated
  assert.equal(DEFAULT_CONFIG.banner.title, 'Noniva Project Switcher');
  assert.deepEqual(DEFAULT_CONFIG.projectOverrides, {});

  const highClamp = parseAndValidateConfig(
    JSON.stringify({
      defaults: { maxHistory: 9999 }
    })
  );
  assert.equal(highClamp.usedFallback, false);
  assert.equal(highClamp.config.defaults.maxHistory, 500);
});

test('parseAndValidateConfig returns fallbackConfig verbatim with error on malformed JSON or non-object root', () => {
  const customFallback: SwitcherConfig = {
    ...DEFAULT_CONFIG,
    banner: { ...DEFAULT_CONFIG.banner, title: 'Custom Fallback' },
    defaults: { ...DEFAULT_CONFIG.defaults, maxHistory: 42 },
    cardFields: { ...DEFAULT_CONFIG.cardFields },
    badges: [...DEFAULT_CONFIG.badges],
    projectOverrides: { 'd:/x': { note: 'keep' } }
  };

  for (const badInput of ['{not valid json', 'null', '[]', '"hello"', '123', 'true']) {
    const result = parseAndValidateConfig(badInput, customFallback);
    assert.equal(result.usedFallback, true);
    assert.ok(result.error && result.error.length > 0, `expected error for input: ${badInput}`);
    assert.equal(result.config, customFallback);
  }
});

test('buildProjectViewItems preserves order, applies normalized overrides, tracks overriddenFields, and maps badges', () => {
  const now = 1_700_000_000_000;
  const configResult = parseAndValidateConfig(
    JSON.stringify({
      projectOverrides: {
        'D:/Work/Api/': {
          displayName: 'API Service',
          icon: 'server',
          tags: ['active', 'Backend', 'backend'],
          note: 'Core REST API'
        }
      }
    })
  );
  assert.equal(configResult.usedFallback, false);

  const projects: ProjectRecord[] = [
    makeProject({
      id: 'p2',
      name: 'web',
      path: 'D:\\Work\\Web',
      lastOpenedAt: now - 5 * 60_000,
      tags: ['Client']
    }),
    makeProject({
      id: 'p1',
      name: 'api',
      path: 'd:\\work\\api',
      displayName: 'Original Api',
      icon: 'code',
      lastOpenedAt: now - 3 * 86_400_000,
      tags: ['Archive']
    })
  ];

  const items = buildProjectViewItems(projects, configResult.config, now);
  assert.deepEqual(
    items.map((i) => i.id),
    ['p2', 'p1']
  );

  const webItem = items[0];
  assert.equal(webItem.displayName, 'web');
  assert.equal(webItem.icon, 'folder-git');
  assert.equal(webItem.note, '');
  assert.equal(webItem.lastOpenedLabel, '5m ago');
  assert.deepEqual(webItem.overriddenFields, []);
  assert.deepEqual(webItem.badges, [
    { id: 'Client', label: 'Client', color: '#7CB7F2', icon: 'briefcase' }
  ]);

  const apiItem = items[1];
  assert.equal(apiItem.displayName, 'API Service');
  assert.equal(apiItem.icon, 'server');
  assert.equal(apiItem.note, 'Core REST API');
  assert.equal(apiItem.lastOpenedLabel, '3d ago');
  assert.deepEqual(apiItem.tags, ['active', 'Backend']);
  assert.deepEqual(apiItem.overriddenFields, ['displayName', 'icon', 'tags', 'note']);
  assert.deepEqual(apiItem.badges, [
    { id: 'Active', label: 'Active', color: '#7ED49B', icon: 'zap' },
    { id: 'Backend', label: 'Backend', color: '#9E9895', isCustom: true }
  ]);
});

test('whitespace projectOverrides displayName falls back to record.name and badge strings are trimmed', () => {
  const parsed = parseAndValidateConfig(
    JSON.stringify({
      badges: [{ id: 'Trim', label: 'Trim', color: ' #7ED49B ', bgColor: ' #112233 ', icon: ' zap ' }],
      projectOverrides: {
        'D:/Work/BlankTitle': {
          displayName: '   ',
          icon: '  rocket  '
        }
      }
    })
  );

  assert.deepEqual(parsed.config.badges, [
    { id: 'Trim', label: 'Trim', color: '#7ED49B', bgColor: '#112233', icon: 'zap' }
  ]);
  assert.deepEqual(parsed.config.projectOverrides['d:/work/blanktitle'], {
    icon: 'rocket'
  });

  const items = buildProjectViewItems(
    [makeProject({ id: 'd:/work/blanktitle', name: 'BlankTitle', path: 'D:\\Work\\BlankTitle' })],
    parsed.config,
    1_700_000_000_000
  );
  assert.equal(items[0]?.displayName, 'BlankTitle');
  assert.equal(items[0]?.icon, 'rocket');
  assert.deepEqual(items[0]?.overriddenFields, ['icon']);
});

test('formatRelativeTime formats <=0, seconds, minutes, hours, and days', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(0, now), 'never');
  assert.equal(formatRelativeTime(-100, now), 'never');
  assert.equal(formatRelativeTime(now - 30_000, now), 'just now');
  assert.equal(formatRelativeTime(now + 5_000, now), 'just now');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5m ago');
  assert.equal(formatRelativeTime(now - 2 * 3_600_000, now), '2h ago');
  assert.equal(formatRelativeTime(now - 3 * 86_400_000, now), '3d ago');
});

test('parseLocalProjectMeta parses valid, partial, description-alias, color, and invalid JSON safely', () => {
  const valid = parseLocalProjectMeta(
    JSON.stringify({
      displayName: '  Switcher Tool  ',
      icon: ' layers ',
      color: ' #4FD1C5 ',
      tags: [' Active ', 'active', 'Tools'],
      description: '  Local workspace dashboard  '
    })
  );
  assert.equal(valid.error, null);
  assert.deepEqual(valid.meta, {
    displayName: 'Switcher Tool',
    icon: 'layers',
    color: '#4FD1C5',
    tags: ['Active', 'Tools'],
    note: 'Local workspace dashboard'
  });

  const viewItems = buildProjectViewItems(
    [makeProject({ id: 'd:/work/c', name: 'C', path: 'D:\\Work\\C', color: '#7CB7F2' })],
    parseAndValidateConfig(
      JSON.stringify({ projectOverrides: { 'D:\\Work\\C': { color: '#EB6325' } } })
    ).config,
    1_700_000_000_000
  );
  assert.equal(viewItems[0]?.color, '#EB6325');
  assert.deepEqual(viewItems[0]?.overriddenFields, ['color']);

  const partial = parseLocalProjectMeta(
    JSON.stringify({
      displayName: '   ',
      note: 'Explicit note wins',
      description: 'Ignored when note exists'
    })
  );
  assert.equal(partial.error, null);
  assert.deepEqual(partial.meta, { note: 'Explicit note wins' });

  const invalid = parseLocalProjectMeta('{ bad json');
  assert.equal(invalid.meta, null);
  assert.ok(invalid.error && invalid.error.includes('Invalid local config JSON'));

  const arrayRoot = parseLocalProjectMeta('[]');
  assert.equal(arrayRoot.meta, null);
  assert.ok(arrayRoot.error && arrayRoot.error.includes('must be an object'));
});
