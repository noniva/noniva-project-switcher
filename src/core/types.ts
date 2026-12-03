export type OpenMode = 'current' | 'newWindow';

export type PinnedViewMode = 'full' | 'mini' | 'list';

export type AutoSortMode = 'frequency_recency' | 'recency' | 'frequency';

export interface BadgeDefinition {
  id: string;
  label: string;
  color: string;
  bgColor?: string;
  icon?: string;
  isCustom?: boolean;
}

export interface CardFieldsConfig {
  showPath: boolean;
  showLastOpened: boolean;
  showOpenCount: boolean;
  showTags: boolean;
  showNote: boolean;
  showOpenModeHint: boolean;
}

export interface BannerConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  style: 'minimal' | 'accent' | 'subtle';
  icon: string;
}

export interface ProjectOverride {
  displayName?: string;
  icon?: string;
  color?: string;
  tags?: string[];
  note?: string;
}

export interface SwitcherConfig {
  $schema?: string;
  version: number;
  banner: BannerConfig;
  defaults: {
    openMode: OpenMode;
    autoSort: AutoSortMode;
    maxHistory: number;
    autoOpenPanelFromSidebar: boolean;
    autoTrackOpenedWorkspaces: boolean;
  };
  defaultIcon: string;
  cardFields: CardFieldsConfig;
  badges: BadgeDefinition[];
  projectOverrides: Record<string, ProjectOverride>;
}

export interface ProjectRecord {
  id: string;
  path: string;
  name: string;
  displayName?: string;
  kind: 'folder' | 'workspace';
  pinned: boolean;
  manualOrder: number | null;
  openCount: number;
  lastOpenedAt: number;
  addedAt: number;
  icon?: string;
  color?: string;
  tags: string[];
  note?: string;
}

export interface PendingAutoTrackSkip {
  id: string;
  expiresAt: number;
}

export interface ProjectStateFile {
  version: 1;
  preferredOpenMode: OpenMode;
  hasExplicitOpenMode?: boolean;
  pinnedViewMode?: PinnedViewMode;
  pendingAutoTrackSkip?: PendingAutoTrackSkip;
  projects: ProjectRecord[];
}

export interface ProjectViewItem {
  id: string;
  path: string;
  name: string;
  displayName: string;
  kind: 'folder' | 'workspace';
  pinned: boolean;
  manualOrder: number | null;
  openCount: number;
  lastOpenedAt: number;
  lastOpenedLabel: string;
  addedAt: number;
  icon: string;
  iconDataUri?: string;
  color?: string;
  badges: BadgeDefinition[];
  tags: string[];
  note: string;
  overriddenFields: string[];
}

export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'openProject'; id: string; openMode?: OpenMode }
  | { type: 'removeProjects'; ids: string[] }
  | { type: 'restoreProjects'; records: ProjectRecord[] }
  | {
      type: 'reorderManual';
      draggedIds: string[];
      targetId: string | null;
      position: 'before' | 'after' | 'end-of-pinned';
    }
  | { type: 'setPinned'; ids: string[]; pinned: boolean }
  | {
      type: 'updateProjectMeta';
      id: string;
      displayName?: string;
      icon?: string;
      color?: string;
      tags?: string[];
      note?: string;
    }
  | { type: 'addFolders' }
  | { type: 'dropPaths'; urisText: string; filePaths: string[] }
  | { type: 'setOpenMode'; openMode: OpenMode }
  | { type: 'setPinnedView'; pinnedViewMode: PinnedViewMode }
  | { type: 'openConfig' }
  | { type: 'reloadConfig' }
  | { type: 'refreshLocalMeta' }
  | { type: 'locateProject'; id: string }
  | { type: 'copyPath'; path: string };

export interface ActiveProjectInfo {
  id: string;
  name: string;
  path: string;
}

export type HostToWebviewMessage =
  | {
      type: 'stateSync';
      items: ProjectViewItem[];
      config: SwitcherConfig;
      openMode: OpenMode;
      pinnedViewMode?: PinnedViewMode;
      configError: string | null;
      activeProjects?: ActiveProjectInfo[];
      undoRecords?: ProjectRecord[];
    }
  | { type: 'dropFallback'; reason: string }
  | { type: 'missingPath'; id: string; path: string }
  | { type: 'undoToast'; message: string; records: ProjectRecord[] }
  | { type: 'focusSearch' };

export function normalizePathKey(inputPath: string): string {
  const forward = inputPath.trim().replace(/\\/g, '/').replace(/(?!^)\/+/g, '/');
  if (forward === '/' || /^[a-zA-Z]:\/$/.test(forward)) {
    return forward.toLowerCase();
  }
  const stripped = forward.replace(/\/+$/, '');
  const isWindowsPath = /^[a-zA-Z]:\//.test(stripped) || stripped.startsWith('//');
  return isWindowsPath ? stripped.toLowerCase() : stripped;
}

export function normalizeDisplayPath(inputPath: string): string {
  const trimmed = inputPath.trim();
  if (trimmed === '/' || trimmed === '\\' || /^[a-zA-Z]:[\\/]$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/[\\/]+$/, '');
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) {
      continue;
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(tag);
  }
  return result;
}

export function deriveProjectName(fsPath: string, kind: 'folder' | 'workspace'): string {
  const normalized = normalizeDisplayPath(fsPath);
  const parts = normalized.split(/[\\/]/).filter(Boolean);
  const lastSegment = parts[parts.length - 1] ?? normalized;
  if (kind === 'workspace') {
    const stripped = lastSegment.replace(/\.code-workspace$/i, '');
    return stripped || lastSegment;
  }
  return lastSegment;
}
