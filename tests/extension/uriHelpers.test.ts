import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  extractLocalWorkspaceTargets,
  parseDroppedUriList
} from '../../src/extension/uriHelpers';

test('extractLocalWorkspaceTargets returns only the local .code-workspace file when present', () => {
  const result = extractLocalWorkspaceTargets(
    { scheme: 'file', fsPath: 'D:\\Work\\suite.code-workspace' },
    [
      { uri: { scheme: 'file', fsPath: 'D:\\Work\\api' }, name: 'api' },
      { uri: { scheme: 'file', fsPath: 'D:\\Work\\web' }, name: 'web' }
    ]
  );

  assert.deepEqual(result, [
    {
      path: 'D:\\Work\\suite.code-workspace',
      kind: 'workspace',
      name: 'suite'
    }
  ]);
});

test('extractLocalWorkspaceTargets ignores untitled/remote workspaceFile and filters remote folders', () => {
  const withUntitled = extractLocalWorkspaceTargets(
    { scheme: 'untitled', fsPath: 'Untitled-1' },
    [
      { uri: { scheme: 'vscode-remote', fsPath: '/home/dev/remote-app' }, name: 'remote-app' },
      { uri: { scheme: 'file', fsPath: 'D:\\Work\\local-app' }, name: 'local-app' }
    ]
  );

  assert.deepEqual(withUntitled, [
    {
      path: 'D:\\Work\\local-app',
      kind: 'folder',
      name: 'local-app'
    }
  ]);

  const withRemoteWorkspace = extractLocalWorkspaceTargets(
    { scheme: 'vscode-remote', fsPath: '/home/dev/suite.code-workspace' },
    [
      { uri: { scheme: 'vscode-remote', fsPath: '/home/dev/api' }, name: 'api' }
    ]
  );

  assert.deepEqual(withRemoteWorkspace, []);
});

test('parseDroppedUriList decodes local file:// URIs and ignores comments and non-file URIs', () => {
  const raw = [
    '# comment line',
    '',
    'https://example.com/repo',
    'vscode-remote://wsl+Ubuntu/home/user/app',
    'not a valid uri',
    'file:///D:/Process/my%20app',
    'file:///D:/Process/second-app/'
  ].join('\r\n');

  const expectedFirst = fileURLToPath('file:///D:/Process/my%20app');
  const expectedSecond = fileURLToPath('file:///D:/Process/second-app').replace(/[\\/]+$/, '');

  assert.deepEqual(parseDroppedUriList(raw), [expectedFirst, expectedSecond]);
});
