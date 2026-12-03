import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  StateStore,
  clampMaxHistory,
  retryOnLockError
} from '../../src/core/stateStore';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'vps-statestore-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('clampMaxHistory clamps between 10 and 500 with default 100', () => {
  assert.equal(clampMaxHistory(undefined), 100);
  assert.equal(clampMaxHistory(Number.NaN), 100);
  assert.equal(clampMaxHistory(3), 10);
  assert.equal(clampMaxHistory(10), 10);
  assert.equal(clampMaxHistory(250.4), 250);
  assert.equal(clampMaxHistory(999), 500);
});

test('recordOpen and addProjects persist atomically, increment openCount, deduplicate paths, and reload cleanly', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  const afterAdd = await store.addProjects(
    [
      { path: 'D:\\Work\\RepoA\\', kind: 'folder' },
      { path: 'd:/work/repoa', kind: 'folder' },
      { path: 'D:\\Work\\Team.code-workspace', kind: 'workspace' }
    ],
    1_000
  );
  assert.equal(afterAdd.addedCount, 2);
  assert.equal(afterAdd.state.projects.length, 2);
  assert.equal(afterAdd.state.projects[0]?.openCount, 0);
  assert.equal(afterAdd.state.projects[0]?.name, 'RepoA');
  assert.equal(afterAdd.state.projects[1]?.name, 'Team');

  const afterOpen1 = await store.recordOpen(
    { path: 'd:\\Repo\\', kind: 'folder' },
    2_000
  );
  assert.equal(afterOpen1.projects.length, 3);
  const repo1 = afterOpen1.projects.find((p) => p.id === 'd:/repo');
  assert.ok(repo1);
  assert.equal(repo1.openCount, 1);
  assert.equal(repo1.lastOpenedAt, 2_000);

  const afterOpen2 = await store.recordOpen(
    { path: 'D:/Repo', kind: 'folder' },
    5_000
  );
  assert.equal(afterOpen2.projects.length, 3);
  const repo2 = afterOpen2.projects.find((p) => p.id === 'd:/repo');
  assert.ok(repo2);
  assert.equal(repo2.openCount, 2);
  assert.equal(repo2.lastOpenedAt, 5_000);
  assert.equal(repo2.addedAt, 2_000);
  assert.equal(repo2.path, 'D:/Repo');

  const stat = await fs.stat(store.stateFilePath);
  assert.equal(store.isSelfWrite(stat.mtimeMs), true);
  assert.equal(store.isSelfWrite(stat.mtimeMs + 2), true);
  assert.equal(store.isSelfWrite(stat.mtimeMs + 25), false);
  assert.equal(store.isSelfWrite(stat.mtimeMs + 500), false);

  const reloadedStore = new StateStore(storageDir);
  const loaded = await reloadedStore.load();
  assert.equal(loaded.version, 1);
  assert.equal(loaded.preferredOpenMode, 'current');
  assert.equal(loaded.projects.length, 3);
  assert.equal(loaded.projects.find((p) => p.id === 'd:/repo')?.openCount, 2);
  assert.equal(reloadedStore.isSelfWrite(stat.mtimeMs), false);
});

test('corrupted state.json backs up to state.json.corrupt.<ts> and recovers cleanly', async () => {
  const storageDir = await makeTempDir();
  const statePath = path.join(storageDir, 'state.json');
  await fs.writeFile(statePath, '{ "version": 1, "projects": [', 'utf8');

  const store = new StateStore(storageDir);
  const loaded = await store.load();
  assert.deepEqual(loaded, {
    version: 1,
    preferredOpenMode: 'current',
    projects: []
  });

  const entries = await fs.readdir(storageDir);
  const corruptBackup = entries.find((name) => name.startsWith('state.json.corrupt.'));
  assert.ok(corruptBackup, 'expected state.json.corrupt.<ts> backup file');
  const backupContent = await fs.readFile(path.join(storageDir, corruptBackup), 'utf8');
  assert.equal(backupContent, '{ "version": 1, "projects": [');
});

test('two separate StateStore instances perform alternating mutations and preserve both changes', async () => {
  const storageDir = await makeTempDir();
  const storeA = new StateStore(storageDir);
  const storeB = new StateStore(storageDir);

  await storeA.recordOpen({ path: 'D:\\Projects\\Alpha', kind: 'folder' }, 1_000);
  await storeB.recordOpen({ path: 'D:\\Projects\\Beta', kind: 'folder' }, 2_000);
  await storeA.recordOpen({ path: 'D:\\Projects\\Alpha', kind: 'folder' }, 3_000);
  await storeB.setPinned(['d:/projects/beta'], true);
  await storeA.setPreferredOpenMode('newWindow');

  const finalState = await new StateStore(storageDir).load();
  assert.equal(finalState.preferredOpenMode, 'newWindow');
  assert.equal(finalState.projects.length, 2);

  const alpha = finalState.projects.find((p) => p.id === 'd:/projects/alpha');
  const beta = finalState.projects.find((p) => p.id === 'd:/projects/beta');
  assert.ok(alpha);
  assert.ok(beta);
  assert.equal(alpha.openCount, 2);
  assert.equal(alpha.lastOpenedAt, 3_000);
  assert.equal(beta.pinned, true);
  assert.equal(beta.manualOrder, 0);
});

test('retryOnLockError retries transient EPERM and EBUSY errors and fails immediately on ENOENT', async () => {
  let lockAttempts = 0;
  const result = await retryOnLockError(
    async () => {
      lockAttempts += 1;
      if (lockAttempts === 1) {
        const err = new Error('locked') as NodeJS.ErrnoException;
        err.code = 'EPERM';
        throw err;
      }
      if (lockAttempts === 2) {
        const err = new Error('busy') as NodeJS.ErrnoException;
        err.code = 'EBUSY';
        throw err;
      }
      return 'ok';
    },
    5,
    1
  );
  assert.equal(result, 'ok');
  assert.equal(lockAttempts, 3);

  let enoentAttempts = 0;
  await assert.rejects(
    retryOnLockError(
      async () => {
        enoentAttempts += 1;
        const err = new Error('missing') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      },
      5,
      1
    ),
    (err: NodeJS.ErrnoException) => err.code === 'ENOENT'
  );
  assert.equal(enoentAttempts, 1);
});

test('enforceCap keeps all pinned projects safe and evicts oldest unpinned entries', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir, { maxHistory: 10 });

  for (let i = 1; i <= 4; i++) {
    await store.recordOpen({ path: `D:\\Pinned\\P${i}`, kind: 'folder' }, i * 100);
  }
  await store.setPinned(
    ['d:/pinned/p1', 'd:/pinned/p2', 'd:/pinned/p3', 'd:/pinned/p4'],
    true
  );

  for (let i = 1; i <= 8; i++) {
    await store.recordOpen({ path: `D:\\Unpinned\\U${i}`, kind: 'folder' }, 1_000 + i * 100);
  }

  const state = await store.load();
  assert.equal(state.projects.length, 10);

  const pinnedIds = state.projects.filter((p) => p.pinned).map((p) => p.id);
  assert.deepEqual(pinnedIds, [
    'd:/pinned/p1',
    'd:/pinned/p2',
    'd:/pinned/p3',
    'd:/pinned/p4'
  ]);

  const unpinnedIds = state.projects.filter((p) => !p.pinned).map((p) => p.id);
  assert.deepEqual(unpinnedIds, [
    'd:/unpinned/u3',
    'd:/unpinned/u4',
    'd:/unpinned/u5',
    'd:/unpinned/u6',
    'd:/unpinned/u7',
    'd:/unpinned/u8'
  ]);
});

test('removeProjects updates state.json only and never deletes directories on disk, and supports restoreProjects', async () => {
  const storageDir = await makeTempDir();
  const realProjectDir = await makeTempDir('vps-real-project-');
  const markerFile = path.join(realProjectDir, 'README.md');
  await fs.writeFile(markerFile, '# Keep me safe\n', 'utf8');

  const store = new StateStore(storageDir);
  await store.recordOpen({ path: realProjectDir, kind: 'folder' }, 1_000);
  const projectId = (await store.load()).projects[0]!.id;

  const { state: afterRemove, removed } = await store.removeProjects([projectId]);
  assert.equal(afterRemove.projects.length, 0);
  assert.equal(removed.length, 1);
  assert.equal(removed[0]?.id, projectId);
  assert.equal(fsSync.existsSync(realProjectDir), true);
  assert.equal(fsSync.existsSync(markerFile), true);

  const afterRestore = await store.restoreProjects(removed);
  assert.equal(afterRestore.projects.length, 1);
  assert.equal(afterRestore.projects[0]?.id, projectId);
});

test('setPinned, applyManualReorder, and updateProjectMeta update metadata and manual order cleanly', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  await store.addProjects(
    [
      { path: 'D:\\Work\\One', kind: 'folder' },
      { path: 'D:\\Work\\Two', kind: 'folder' },
      { path: 'D:\\Work\\Three', kind: 'folder' }
    ],
    1_000
  );

  await store.setPinned(['d:/work/one', 'd:/work/two', 'd:/work/three'], true);
  let state = await store.setPinned(['d:/work/two'], false);
  assert.equal(state.projects.find((p) => p.id === 'd:/work/one')?.manualOrder, 0);
  assert.equal(state.projects.find((p) => p.id === 'd:/work/two')?.pinned, false);
  assert.equal(state.projects.find((p) => p.id === 'd:/work/two')?.manualOrder, null);
  assert.equal(state.projects.find((p) => p.id === 'd:/work/three')?.manualOrder, 1);

  state = await store.applyManualReorder(['d:/work/three'], 'd:/work/one', 'before');
  assert.equal(state.projects.find((p) => p.id === 'd:/work/three')?.manualOrder, 0);
  assert.equal(state.projects.find((p) => p.id === 'd:/work/one')?.manualOrder, 1);

  state = await store.updateProjectMeta('d:/work/one', {
    displayName: '  Core One  ',
    icon: '  rocket  ',
    tags: ['Active', 'active', '  Core  '],
    note: '  Primary service  '
  });
  let one = state.projects.find((p) => p.id === 'd:/work/one')!;
  assert.equal(one.displayName, 'Core One');
  assert.equal(one.icon, 'rocket');
  assert.deepEqual(one.tags, ['Active', 'Core']);
  assert.equal(one.note, 'Primary service');

  state = await store.updateProjectMeta('d:/work/one', {
    displayName: '   ',
    icon: '',
    note: '  '
  });
  one = state.projects.find((p) => p.id === 'd:/work/one')!;
  assert.equal('displayName' in one, false);
  assert.equal('icon' in one, false);
  assert.equal('note' in one, false);
});

test('hasExplicitOpenMode is undefined initially and becomes true after setPreferredOpenMode', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  const initialState = await store.load();
  assert.equal(initialState.hasExplicitOpenMode, undefined);

  const afterRecord = await store.recordOpen({ path: 'D:\\Work\\Alpha', kind: 'folder' }, 1_000);
  assert.equal(afterRecord.hasExplicitOpenMode, undefined);

  const afterMode = await store.setPreferredOpenMode('newWindow');
  assert.equal(afterMode.preferredOpenMode, 'newWindow');
  assert.equal(afterMode.hasExplicitOpenMode, true);

  const reloaded = await new StateStore(storageDir).load();
  assert.equal(reloaded.preferredOpenMode, 'newWindow');
  assert.equal(reloaded.hasExplicitOpenMode, true);
});

test('setPinnedViewMode persists pinnedViewMode across reloads', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  const initialState = await store.load();
  assert.equal(initialState.pinnedViewMode, undefined);

  const afterMini = await store.setPinnedViewMode('mini');
  assert.equal(afterMini.pinnedViewMode, 'mini');

  const reloaded = await new StateStore(storageDir).load();
  assert.equal(reloaded.pinnedViewMode, 'mini');

  const afterList = await store.setPinnedViewMode('list');
  assert.equal(afterList.pinnedViewMode, 'list');
  const reloadedList = await new StateStore(storageDir).load();
  assert.equal(reloadedList.pinnedViewMode, 'list');
});

test('launch with markPendingAutoTrackSkip avoids double-counting openCount on matching auto-track within 15s', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  await store.recordOpen(
    { path: 'D:\\Work\\Launched', kind: 'folder' },
    10_000,
    undefined,
    { markPendingAutoTrackSkip: true }
  );

  // Different project opening in another window still counts normally and preserves skip for Launched
  const afterOther = await store.recordAutoTrackedOpen(
    [{ path: 'D:\\Work\\Other', kind: 'folder' }],
    11_000
  );
  assert.equal(afterOther.projects.find((p) => p.id === 'd:/work/other')?.openCount, 1);
  assert.equal(afterOther.pendingAutoTrackSkip?.id, 'd:/work/launched');

  // Matching project activating within 15s does not double-increment and clears the skip marker
  const afterAutoTrack = await store.recordAutoTrackedOpen(
    [{ path: 'D:\\Work\\Launched', kind: 'folder' }],
    15_000
  );
  assert.equal(afterAutoTrack.projects.find((p) => p.id === 'd:/work/launched')?.openCount, 1);
  assert.equal(afterAutoTrack.pendingAutoTrackSkip, undefined);

  // Subsequent launch with expired (>15s) skip marker increments normally and clears expired marker
  await store.recordOpen(
    { path: 'D:\\Work\\Launched', kind: 'folder' },
    20_000,
    undefined,
    { markPendingAutoTrackSkip: true }
  );
  const afterExpired = await store.recordAutoTrackedOpen(
    [{ path: 'D:\\Work\\Launched', kind: 'folder' }],
    35_001
  );
  assert.equal(afterExpired.projects.find((p) => p.id === 'd:/work/launched')?.openCount, 3);
  assert.equal(afterExpired.pendingAutoTrackSkip, undefined);
});

test('restoreProjects reindexes pinned items so restored records never collide on manualOrder', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  await store.addProjects(
    [
      { path: 'D:\\Pin\\A', kind: 'folder' },
      { path: 'D:\\Pin\\B', kind: 'folder' },
      { path: 'D:\\Pin\\C', kind: 'folder' }
    ],
    1_000
  );
  await store.setPinned(['d:/pin/a', 'd:/pin/b', 'd:/pin/c'], true);

  const { state: afterRemove, removed } = await store.removeProjects(['d:/pin/b']);
  assert.deepEqual(
    afterRemove.projects.map((p) => [p.id, p.manualOrder]),
    [
      ['d:/pin/a', 0],
      ['d:/pin/c', 1]
    ]
  );

  const afterRestore = await store.restoreProjects(removed);
  const orders = afterRestore.projects
    .filter((p) => p.pinned)
    .map((p) => p.manualOrder)
    .sort((a, b) => (a ?? 0) - (b ?? 0));
  assert.deepEqual(orders, [0, 1, 2]);
});

test('applyLocalMetaBatch updates matching projects atomically and skips disk write on no-op', async () => {
  const storageDir = await makeTempDir();
  const store = new StateStore(storageDir);

  await store.addProjects(
    [
      { path: 'D:\\Local\\One', kind: 'folder' },
      { path: 'D:\\Local\\Two', kind: 'folder' }
    ],
    1_000
  );

  const first = await store.applyLocalMetaBatch([
    {
      id: 'd:/local/one',
      meta: { displayName: 'Project One', icon: 'zap', tags: ['Active', 'Core'], note: 'Service A' }
    },
    {
      id: 'd:/local/missing',
      meta: { note: 'Should ignore' }
    }
  ]);
  assert.equal(first.updatedCount, 1);
  const one = first.state.projects.find((p) => p.id === 'd:/local/one');
  assert.equal(one?.displayName, 'Project One');
  assert.equal(one?.icon, 'zap');
  assert.deepEqual(one?.tags, ['Active', 'Core']);
  assert.equal(one?.note, 'Service A');

  // Re-applying identical metadata skips disk write (updatedCount === 0)
  const noop = await store.applyLocalMetaBatch([
    {
      id: 'd:/local/one',
      meta: { displayName: 'Project One', icon: 'zap', tags: ['Active', 'Core'], note: 'Service A' }
    }
  ]);
  assert.equal(noop.updatedCount, 0);

  // Partial update preserves untouched fields and supports setting/clearing custom color
  const partial = await store.applyLocalMetaBatch([
    { id: 'd:/local/one', meta: { note: 'Updated note', color: '#4FD1C5' } }
  ]);
  assert.equal(partial.updatedCount, 1);
  const reloaded = await new StateStore(storageDir).load();
  const reloadedOne = reloaded.projects.find((p) => p.id === 'd:/local/one');
  assert.equal(reloadedOne?.displayName, 'Project One');
  assert.equal(reloadedOne?.icon, 'zap');
  assert.equal(reloadedOne?.color, '#4FD1C5');
  assert.equal(reloadedOne?.note, 'Updated note');

  const clearedColor = await store.updateProjectMeta('d:/local/one', { color: '   ' });
  assert.equal('color' in clearedColor.projects.find((p) => p.id === 'd:/local/one')!, false);
});
