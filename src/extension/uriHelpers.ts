import { fileURLToPath } from 'node:url';
import {
  deriveProjectName,
  normalizeDisplayPath,
  normalizePathKey
} from '../core/types';
import { ProjectInput } from '../core/stateStore';

export interface UriLike {
  scheme: string;
  fsPath: string;
}

/**
 * Extracts local file:// workspace or folder targets, ignoring untitled and remote workspaces.
 */
export function extractLocalWorkspaceTargets(
  workspaceFile: UriLike | undefined,
  workspaceFolders: readonly { uri: UriLike; name: string }[] | undefined
): ProjectInput[] {
  if (workspaceFile?.scheme === 'file' && workspaceFile.fsPath.trim().length > 0) {
    const displayPath = normalizeDisplayPath(workspaceFile.fsPath);
    return [
      {
        path: displayPath,
        kind: 'workspace',
        name: deriveProjectName(displayPath, 'workspace')
      }
    ];
  }

  if (!workspaceFolders || workspaceFolders.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const targets: ProjectInput[] = [];
  for (const folder of workspaceFolders) {
    if (folder.uri.scheme !== 'file' || folder.uri.fsPath.trim().length === 0) {
      continue;
    }
    const key = normalizePathKey(folder.uri.fsPath);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const displayPath = normalizeDisplayPath(folder.uri.fsPath);
    targets.push({
      path: displayPath,
      kind: 'folder',
      name: folder.name?.trim() || deriveProjectName(displayPath, 'folder')
    });
  }

  return targets;
}

/**
 * Parses a text/uri-list payload into deduplicated local filesystem paths.
 */
export function parseDroppedUriList(rawUriList: string): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];

  for (const rawLine of rawUriList.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(line);
    } catch {
      continue;
    }

    if (parsedUrl.protocol !== 'file:') {
      continue;
    }

    try {
      const fsPath = normalizeDisplayPath(fileURLToPath(parsedUrl));
      const key = normalizePathKey(fsPath);
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      paths.push(fsPath);
    } catch {
      continue;
    }
  }

  return paths;
}
