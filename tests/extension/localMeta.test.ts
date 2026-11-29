import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  isLocalIconPath,
  isLocalProjectMetaFile,
  loadLocalIconDataUri,
  readLocalProjectMeta,
  resolveProjectRootDir
} from '../../src/extension/localMeta';
import { normalizePathKey } from '../../src/core/types';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vps-localmeta-'));
  tempDirs.push(dir);
  return dir;
}

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('readLocalProjectMeta prefers root .project-switcher.json and falls back to .vscode/project-switcher.json', async () => {
  const projectDir = await makeTempDir();
  await fs.mkdir(path.join(projectDir, '.vscode'), { recursive: true });
  await fs.writeFile(
    path.join(projectDir, '.vscode', 'project-switcher.json'),
    JSON.stringify({ displayName: 'Fallback', icon: 'folder', note: 'From .vscode' }),
    'utf8'
  );

  const fallback = await readLocalProjectMeta(projectDir, 'folder');
  assert.equal(fallback.error, null);
  assert.deepEqual(fallback.meta, {
    displayName: 'Fallback',
    icon: 'folder',
    note: 'From .vscode'
  });

  await fs.writeFile(
    path.join(projectDir, '.project-switcher.json'),
    JSON.stringify({ displayName: 'Root Winner', icon: 'zap', tags: ['Active'] }),
    'utf8'
  );

  const rootRes = await readLocalProjectMeta(projectDir, 'folder');
  assert.equal(rootRes.error, null);
  assert.deepEqual(rootRes.meta, {
    displayName: 'Root Winner',
    icon: 'zap',
    tags: ['Active']
  });
});

test('readLocalProjectMeta resolves workspace parent folder and reports malformed JSON safely', async () => {
  const projectDir = await makeTempDir();
  const wsPath = path.join(projectDir, 'demo.code-workspace');
  assert.equal(resolveProjectRootDir(wsPath, 'workspace'), projectDir);

  const absent = await readLocalProjectMeta(wsPath, 'workspace');
  assert.deepEqual(absent, { meta: null, filePath: null, error: null });

  await fs.writeFile(path.join(projectDir, '.project-switcher.json'), '{ broken', 'utf8');
  const broken = await readLocalProjectMeta(wsPath, 'workspace');
  assert.equal(broken.meta, null);
  assert.ok(broken.error && broken.error.includes('Invalid local config JSON'));
});

test('isLocalProjectMetaFile detects both root and .vscode config filenames', () => {
  const rootMatch = isLocalProjectMetaFile('D:\\Work\\App\\.project-switcher.json');
  assert.equal(rootMatch.isMatch, true);
  assert.equal(normalizePathKey(rootMatch.projectDir ?? ''), 'd:/work/app');

  const vscodeMatch = isLocalProjectMetaFile('D:\\Work\\App\\.vscode\\project-switcher.json');
  assert.equal(vscodeMatch.isMatch, true);
  assert.equal(normalizePathKey(vscodeMatch.projectDir ?? ''), 'd:/work/app');

  const other = isLocalProjectMetaFile('D:\\Work\\App\\package.json');
  assert.deepEqual(other, { isMatch: false, projectDir: null });
});

test('isLocalIconPath and loadLocalIconDataUri load valid local images and reject traversal/missing/oversized files', async () => {
  assert.equal(isLocalIconPath('media/icon.png'), true);
  assert.equal(isLocalIconPath('assets/logo.SVG'), true);
  assert.equal(isLocalIconPath('folder-git'), false);

  const projectDir = await makeTempDir();
  await fs.mkdir(path.join(projectDir, 'media'), { recursive: true });
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  await fs.writeFile(path.join(projectDir, 'media', 'icon.png'), pngBytes);

  const loaded = await loadLocalIconDataUri(projectDir, 'folder', 'media/icon.png');
  assert.equal(loaded, `data:image/png;base64,${pngBytes.toString('base64')}`);

  const missing = await loadLocalIconDataUri(projectDir, 'folder', 'media/missing.png');
  assert.equal(missing, null);

  const oversized = await loadLocalIconDataUri(projectDir, 'folder', 'media/icon.png', 4);
  assert.equal(oversized, null);

  const traversal = await loadLocalIconDataUri(projectDir, 'folder', '../outside.png');
  assert.equal(traversal, null);
});
