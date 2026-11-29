import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePathKey,
  normalizeDisplayPath,
  normalizeTags,
  deriveProjectName
} from '../../src/core/types';

test('normalizePathKey deduplicates Windows drive case, slashes, and trailing slashes', () => {
  assert.equal(normalizePathKey('d:\\Process\\app\\'), 'd:/process/app');
  assert.equal(normalizePathKey('D:/Process/app'), 'd:/process/app');
  assert.equal(normalizePathKey('D:\\'), 'd:/');
  assert.equal(normalizePathKey('/Users/dev/app/'), '/Users/dev/app');
  assert.equal(normalizePathKey('/'), '/');
});

test('normalizeDisplayPath trims trailing slash except root', () => {
  assert.equal(normalizeDisplayPath('D:\\Process\\app\\'), 'D:\\Process\\app');
  assert.equal(normalizeDisplayPath('D:\\'), 'D:\\');
  assert.equal(normalizeDisplayPath('/Users/dev/app/'), '/Users/dev/app');
  assert.equal(normalizeDisplayPath('/'), '/');
});

test('normalizeTags trims, drops empty entries, and deduplicates case-insensitively', () => {
  assert.deepEqual(
    normalizeTags([' Active ', 'active', '', '   ', 'Client', 'CLIENT', 'My Tag']),
    ['Active', 'Client', 'My Tag']
  );
});

test('deriveProjectName strips .code-workspace suffix for workspace files', () => {
  assert.equal(deriveProjectName('D:\\Work\\platform.code-workspace', 'workspace'), 'platform');
  assert.equal(deriveProjectName('D:\\Work\\api-gateway', 'folder'), 'api-gateway');
  assert.equal(deriveProjectName('/Users/dev/monorepo.code-workspace', 'workspace'), 'monorepo');
  assert.equal(deriveProjectName('/Users/dev/app/', 'folder'), 'app');
});
