import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ProjectOverride, normalizeDisplayPath, normalizePathKey } from '../core/types';
import { LOCAL_CONFIG_FILENAMES, parseLocalProjectMeta } from '../core/schemaLoader';

export interface LocalMetaReadResult {
  meta: ProjectOverride | null;
  filePath: string | null;
  error: string | null;
}

export function resolveProjectRootDir(projectPath: string, kind: 'folder' | 'workspace'): string {
  const cleanPath = normalizeDisplayPath(projectPath);
  return kind === 'workspace' ? path.dirname(cleanPath) : cleanPath;
}

export async function readLocalProjectMeta(
  projectPath: string,
  kind: 'folder' | 'workspace'
): Promise<LocalMetaReadResult> {
  const rootDir = resolveProjectRootDir(projectPath, kind);
  for (const relName of LOCAL_CONFIG_FILENAMES) {
    const candidate = path.join(rootDir, relName);
    let rawText: string;
    try {
      rawText = await fs.readFile(candidate, 'utf8');
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as NodeJS.ErrnoException).code)
          : undefined;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        continue;
      }
      const message = error instanceof Error ? error.message : String(error);
      return { meta: null, filePath: candidate, error: `Failed to read ${candidate}: ${message}` };
    }

    const parsed = parseLocalProjectMeta(rawText);
    return {
      meta: parsed.meta,
      filePath: candidate,
      error: parsed.error
    };
  }

  return { meta: null, filePath: null, error: null };
}

export function isLocalProjectMetaFile(fsPath: string): {
  isMatch: boolean;
  projectDir: string | null;
} {
  const clean = normalizeDisplayPath(fsPath);
  const key = normalizePathKey(clean);
  if (key.endsWith('/.vscode/project-switcher.json')) {
    return {
      isMatch: true,
      projectDir: path.dirname(path.dirname(clean))
    };
  }
  if (key.endsWith('/.project-switcher.json')) {
    return {
      isMatch: true,
      projectDir: path.dirname(clean)
    };
  }
  return { isMatch: false, projectDir: null };
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

export function isLocalIconPath(icon: string): boolean {
  const ext = path.extname(icon.trim()).toLowerCase();
  return Object.hasOwn(IMAGE_MIME_BY_EXT, ext);
}

export async function loadLocalIconDataUri(
  projectPath: string,
  kind: 'folder' | 'workspace',
  iconPath: string,
  maxBytes = 512 * 1024
): Promise<string | null> {
  const trimmed = iconPath.trim();
  const ext = path.extname(trimmed).toLowerCase();
  const mime = Object.hasOwn(IMAGE_MIME_BY_EXT, ext) ? IMAGE_MIME_BY_EXT[ext] : undefined;
  if (!trimmed || !mime) {
    return null;
  }

  const rootDir = path.resolve(resolveProjectRootDir(projectPath, kind));
  const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(rootDir, trimmed);
  if (!path.isAbsolute(trimmed)) {
    const rel = path.relative(rootDir, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return null;
    }
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile() || stat.size <= 0 || stat.size > maxBytes) {
      return null;
    }
    const bytes = await fs.readFile(resolved);
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}
