import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  AutoSortMode,
  OpenMode,
  PinnedViewMode,
  ProjectRecord,
  ProjectStateFile,
  deriveProjectName,
  normalizeDisplayPath,
  normalizePathKey,
  normalizeTags
} from './types';
import { reorderManual } from './ordering';

export interface ProjectInput {
  path: string;
  kind: 'folder' | 'workspace';
  name?: string;
}

export interface ProjectMetaUpdate {
  displayName?: string;
  icon?: string;
  color?: string;
  tags?: string[];
  note?: string;
}

const MIN_HISTORY = 10;
const MAX_HISTORY = 500;
const DEFAULT_HISTORY = 100;
const SELF_WRITE_TOLERANCE_MS = 5;
const AUTO_TRACK_SKIP_TTL_MS = 15_000;
const LOCK_ERROR_CODES = new Set(['EPERM', 'EBUSY']);

function createEmptyState(): ProjectStateFile {
  return {
    version: 1,
    preferredOpenMode: 'current',
    projects: []
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrnoCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as NodeJS.ErrnoException).code)
    : undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cloneRecord(record: ProjectRecord): ProjectRecord {
  return {
    ...record,
    tags: [...record.tags]
  };
}

function reindexPinned(projects: ProjectRecord[]): ProjectRecord[] {
  const pinnedSorted = projects
    .filter((p) => p.pinned)
    .sort((a, b) => {
      const aOrder = a.manualOrder ?? Number.POSITIVE_INFINITY;
      const bOrder = b.manualOrder ?? Number.POSITIVE_INFINITY;
      if (aOrder !== bOrder) {
        return aOrder - bOrder;
      }
      return b.lastOpenedAt - a.lastOpenedAt;
    });
  const orderById = new Map<string, number>();
  pinnedSorted.forEach((p, idx) => orderById.set(p.id, idx));

  return projects.map((p) => {
    const nextOrder = orderById.get(p.id);
    if (nextOrder === undefined) {
      return p;
    }
    return p.manualOrder === nextOrder ? p : { ...p, manualOrder: nextOrder };
  });
}

function sanitizeOptionalTrimmed(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function upsertOpenRecord(
  projects: ProjectRecord[],
  input: ProjectInput,
  nowMs: number
): boolean {
  const id = normalizePathKey(input.path);
  if (!id) {
    return false;
  }
  const displayPath = normalizeDisplayPath(input.path);
  const existingIdx = projects.findIndex((p) => p.id === id);

  if (existingIdx !== -1) {
    const current = projects[existingIdx]!;
    projects[existingIdx] = {
      ...current,
      path: displayPath,
      kind: input.kind,
      openCount: current.openCount + 1,
      lastOpenedAt: nowMs
    };
  } else {
    projects.push({
      id,
      path: displayPath,
      name: input.name?.trim() || deriveProjectName(displayPath, input.kind),
      kind: input.kind,
      pinned: false,
      manualOrder: null,
      openCount: 1,
      lastOpenedAt: nowMs,
      addedAt: nowMs,
      tags: []
    });
  }
  return true;
}

function sanitizeStoredRecord(raw: unknown): ProjectRecord | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  if (typeof raw.path !== 'string' || raw.path.trim().length === 0) {
    return null;
  }
  const kind: 'folder' | 'workspace' = raw.kind === 'workspace' ? 'workspace' : 'folder';
  const displayPath = normalizeDisplayPath(raw.path);
  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? normalizePathKey(raw.id)
      : normalizePathKey(displayPath);
  if (!id) {
    return null;
  }
  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim()
      : deriveProjectName(displayPath, kind);
  const pinned = raw.pinned === true;
  const manualOrder =
    typeof raw.manualOrder === 'number' && Number.isFinite(raw.manualOrder)
      ? raw.manualOrder
      : null;

  const record: ProjectRecord = {
    id,
    path: displayPath,
    name,
    kind,
    pinned,
    manualOrder,
    openCount:
      typeof raw.openCount === 'number' && Number.isFinite(raw.openCount) && raw.openCount >= 0
        ? Math.floor(raw.openCount)
        : 0,
    lastOpenedAt:
      typeof raw.lastOpenedAt === 'number' && Number.isFinite(raw.lastOpenedAt)
        ? raw.lastOpenedAt
        : 0,
    addedAt:
      typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt) ? raw.addedAt : 0,
    tags: Array.isArray(raw.tags)
      ? normalizeTags(raw.tags.filter((t): t is string => typeof t === 'string'))
      : []
  };

  if (typeof raw.displayName === 'string' && raw.displayName.trim().length > 0) {
    record.displayName = raw.displayName.trim();
  }
  if (typeof raw.icon === 'string' && raw.icon.trim().length > 0) {
    record.icon = raw.icon.trim();
  }
  if (typeof raw.color === 'string' && raw.color.trim().length > 0) {
    record.color = raw.color.trim();
  }
  if (typeof raw.note === 'string' && raw.note.trim().length > 0) {
    record.note = raw.note.trim();
  }
  return record;
}

/**
 * Clamps maxHistory to the supported [10, 500] range, defaulting to 100.
 */
export function clampMaxHistory(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_HISTORY;
  }
  return Math.min(MAX_HISTORY, Math.max(MIN_HISTORY, Math.round(value)));
}

/**
 * Retries transient Windows EPERM/EBUSY lock errors with exponential backoff.
 */
export async function retryOnLockError<T>(
  fn: () => Promise<T>,
  maxAttempts = 5,
  baseDelayMs = 15
): Promise<T> {
  const attempts = Math.max(1, Math.floor(maxAttempts));
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const code = getErrnoCode(err);
      if (!code || !LOCK_ERROR_CODES.has(code) || attempt >= attempts) {
        throw err;
      }
      const waitMs = Math.max(0, baseDelayMs) * 2 ** (attempt - 1);
      if (waitMs > 0) {
        await delay(waitMs);
      }
    }
  }
}

function applyProjectMetaPatch(updated: ProjectRecord, patch: ProjectMetaUpdate): boolean {
  let changed = false;
  for (const key of ['displayName', 'icon', 'color', 'note'] as const) {
    if (patch[key] !== undefined) {
      const clean = sanitizeOptionalTrimmed(patch[key]);
      if (clean !== updated[key]) {
        if (clean) {
          updated[key] = clean;
        } else {
          delete updated[key];
        }
        changed = true;
      }
    }
  }
  if (patch.tags !== undefined) {
    const nextTags = normalizeTags(patch.tags);
    const sameTags =
      nextTags.length === updated.tags.length &&
      nextTags.every((tag, idx) => tag === updated.tags[idx]);
    if (!sameTags) {
      updated.tags = nextTags;
      changed = true;
    }
  }
  return changed;
}

/**
 * Atomic, multi-window-safe global state store backed by state.json.
 */
export class StateStore {
  readonly stateFilePath: string;
  private readonly storageDir: string;
  private readonly defaultMaxHistory: number;
  private queue: Promise<void> = Promise.resolve();
  private lastWrittenMtimeMs: number | null = null;

  constructor(storageDir: string, options?: { maxHistory?: number }) {
    this.storageDir = storageDir;
    this.stateFilePath = path.join(storageDir, 'state.json');
    this.defaultMaxHistory = clampMaxHistory(options?.maxHistory);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private enforceCap(projects: ProjectRecord[], maxHistory?: number): ProjectRecord[] {
    const limit = clampMaxHistory(maxHistory ?? this.defaultMaxHistory);
    if (projects.length <= limit) {
      return projects;
    }
    const unpinned = projects
      .filter((p) => !p.pinned)
      .sort(
        (a, b) =>
          a.lastOpenedAt - b.lastOpenedAt ||
          a.addedAt - b.addedAt ||
          a.id.localeCompare(b.id)
      );
    const evictCount = Math.min(projects.length - limit, unpinned.length);
    const evictIds = new Set(unpinned.slice(0, evictCount).map((p) => p.id));
    return projects.filter((p) => !evictIds.has(p.id));
  }

  private async backupCorruptState(): Promise<void> {
    const corruptPath = `${this.stateFilePath}.corrupt.${Date.now()}`;
    await retryOnLockError(() => fs.rename(this.stateFilePath, corruptPath)).catch(
      () => undefined
    );
  }

  private async readStateFromDisk(): Promise<ProjectStateFile> {
    let rawText: string;
    try {
      rawText = await retryOnLockError(() => fs.readFile(this.stateFilePath, 'utf8'));
    } catch (err) {
      if (getErrnoCode(err) === 'ENOENT') {
        return createEmptyState();
      }
      throw err;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      await this.backupCorruptState();
      return createEmptyState();
    }

    if (!isPlainObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.projects)) {
      await this.backupCorruptState();
      return createEmptyState();
    }

    const preferredOpenMode: OpenMode =
      parsed.preferredOpenMode === 'newWindow' ? 'newWindow' : 'current';
    const seen = new Set<string>();
    const projects: ProjectRecord[] = [];
    for (const item of parsed.projects) {
      const record = sanitizeStoredRecord(item);
      if (record && !seen.has(record.id)) {
        seen.add(record.id);
        projects.push(record);
      }
    }

    const state: ProjectStateFile = {
      version: 1,
      preferredOpenMode,
      projects
    };
    if (parsed.hasExplicitOpenMode === true) {
      state.hasExplicitOpenMode = true;
    }
    if (
      parsed.pinnedViewMode === 'full' ||
      parsed.pinnedViewMode === 'mini' ||
      parsed.pinnedViewMode === 'list'
    ) {
      state.pinnedViewMode = parsed.pinnedViewMode;
    }
    if (
      isPlainObject(parsed.pendingAutoTrackSkip) &&
      typeof parsed.pendingAutoTrackSkip.id === 'string' &&
      typeof parsed.pendingAutoTrackSkip.expiresAt === 'number' &&
      Number.isFinite(parsed.pendingAutoTrackSkip.expiresAt)
    ) {
      const skipId = normalizePathKey(parsed.pendingAutoTrackSkip.id);
      if (skipId) {
        state.pendingAutoTrackSkip = {
          id: skipId,
          expiresAt: parsed.pendingAutoTrackSkip.expiresAt
        };
      }
    }
    return state;
  }

  private async writeAtomic(state: ProjectStateFile): Promise<void> {
    await fs.mkdir(this.storageDir, { recursive: true });
    const tmpPath = `${this.stateFilePath}.tmp.${process.pid}.${Date.now()}.${Math.random()
      .toString(16)
      .slice(2)}`;
    await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    try {
      await retryOnLockError(() => fs.rename(tmpPath, this.stateFilePath));
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw err;
    }
    const stat = await fs.stat(this.stateFilePath);
    this.lastWrittenMtimeMs = stat.mtimeMs;
  }

  load(): Promise<ProjectStateFile> {
    return this.enqueue(() => this.readStateFromDisk());
  }

  recordOpen(
    input: ProjectInput,
    nowMs: number = Date.now(),
    maxHistory?: number,
    options?: { markPendingAutoTrackSkip?: boolean }
  ): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const id = normalizePathKey(input.path);
      if (!id) {
        return state;
      }
      const nextProjects = state.projects.map(cloneRecord);
      upsertOpenRecord(nextProjects, input, nowMs);

      const nextState: ProjectStateFile = {
        ...state,
        projects: this.enforceCap(nextProjects, maxHistory)
      };
      if (options?.markPendingAutoTrackSkip) {
        nextState.pendingAutoTrackSkip = {
          id,
          expiresAt: nowMs + AUTO_TRACK_SKIP_TTL_MS
        };
      }
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  recordAutoTrackedOpen(
    inputs: readonly ProjectInput[],
    nowMs: number = Date.now(),
    maxHistory?: number
  ): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const validInputs = inputs.filter((input) => normalizePathKey(input.path).length > 0);
      if (validInputs.length === 0) {
        return state;
      }

      const skip = state.pendingAutoTrackSkip;
      const skipMatched =
        skip !== undefined &&
        nowMs <= skip.expiresAt &&
        validInputs.some((input) => normalizePathKey(input.path) === skip.id);
      const skipExpired = skip !== undefined && nowMs > skip.expiresAt;

      const nextProjects = state.projects.map(cloneRecord);
      let recordedCount = 0;
      for (const input of validInputs) {
        const id = normalizePathKey(input.path);
        if (skipMatched && id === skip.id) {
          continue;
        }
        if (upsertOpenRecord(nextProjects, input, nowMs)) {
          recordedCount += 1;
        }
      }

      if (!skipMatched && !skipExpired && recordedCount === 0) {
        return state;
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: this.enforceCap(nextProjects, maxHistory)
      };
      if (skipMatched || skipExpired) {
        delete nextState.pendingAutoTrackSkip;
      }
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  addProjects(
    inputs: readonly ProjectInput[],
    nowMs: number = Date.now(),
    maxHistory?: number
  ): Promise<{ state: ProjectStateFile; addedCount: number }> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const existingIds = new Set(state.projects.map((p) => p.id));
      const nextProjects = state.projects.map(cloneRecord);
      let addedCount = 0;

      for (const input of inputs) {
        const id = normalizePathKey(input.path);
        if (!id || existingIds.has(id)) {
          continue;
        }
        existingIds.add(id);
        const displayPath = normalizeDisplayPath(input.path);
        nextProjects.push({
          id,
          path: displayPath,
          name: input.name?.trim() || deriveProjectName(displayPath, input.kind),
          kind: input.kind,
          pinned: false,
          manualOrder: null,
          openCount: 0,
          lastOpenedAt: nowMs,
          addedAt: nowMs,
          tags: []
        });
        addedCount += 1;
      }

      if (addedCount === 0) {
        return { state, addedCount: 0 };
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: this.enforceCap(nextProjects, maxHistory)
      };
      await this.writeAtomic(nextState);
      return { state: nextState, addedCount };
    });
  }

  removeProjects(
    ids: readonly string[]
  ): Promise<{ state: ProjectStateFile; removed: ProjectRecord[] }> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const removeSet = new Set(ids);
      const removed: ProjectRecord[] = [];
      let remaining: ProjectRecord[] = [];

      for (const project of state.projects) {
        if (removeSet.has(project.id)) {
          removed.push(cloneRecord(project));
        } else {
          remaining.push(cloneRecord(project));
        }
      }

      if (removed.length === 0) {
        return { state, removed: [] };
      }

      if (removed.some((p) => p.pinned)) {
        remaining = reindexPinned(remaining);
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: remaining
      };
      await this.writeAtomic(nextState);
      return { state: nextState, removed };
    });
  }

  restoreProjects(
    records: readonly ProjectRecord[],
    maxHistory?: number
  ): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const existingIds = new Set(state.projects.map((p) => p.id));
      const nextProjects = state.projects.map(cloneRecord);
      let restoredCount = 0;
      let restoredPinned = false;

      for (const record of records) {
        if (!record.id || existingIds.has(record.id)) {
          continue;
        }
        existingIds.add(record.id);
        nextProjects.push(cloneRecord(record));
        restoredCount += 1;
        if (record.pinned) {
          restoredPinned = true;
        }
      }

      if (restoredCount === 0) {
        return state;
      }

      const normalizedProjects = restoredPinned ? reindexPinned(nextProjects) : nextProjects;
      const nextState: ProjectStateFile = {
        ...state,
        projects: this.enforceCap(normalizedProjects, maxHistory)
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  setPinned(ids: readonly string[], pinned: boolean): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      let nextProjects = state.projects.map(cloneRecord);
      let changed = false;

      if (pinned) {
        let nextOrder =
          nextProjects.reduce((max, p) => {
            if (p.pinned && typeof p.manualOrder === 'number' && Number.isFinite(p.manualOrder)) {
              return Math.max(max, p.manualOrder);
            }
            return max;
          }, -1) + 1;
        const byId = new Map(nextProjects.map((p) => [p.id, p]));
        for (const id of new Set(ids)) {
          const target = byId.get(id);
          if (target && !target.pinned) {
            target.pinned = true;
            target.manualOrder = nextOrder++;
            changed = true;
          }
        }
      } else {
        const targetSet = new Set(ids);
        for (const project of nextProjects) {
          if (targetSet.has(project.id) && (project.pinned || project.manualOrder !== null)) {
            project.pinned = false;
            project.manualOrder = null;
            changed = true;
          }
        }
        if (changed) {
          nextProjects = reindexPinned(nextProjects);
        }
      }

      if (!changed) {
        return state;
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: nextProjects
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  applyManualReorder(
    draggedIds: readonly string[],
    targetId: string | null,
    position: 'before' | 'after' | 'end-of-pinned',
    autoSort: AutoSortMode = 'recency'
  ): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const reordered = reorderManual(state.projects, draggedIds, targetId, position, autoSort);
      const prevById = new Map(state.projects.map((p) => [p.id, p]));
      const changed =
        reordered.length !== state.projects.length ||
        reordered.some((p) => {
          const prev = prevById.get(p.id);
          return !prev || prev.pinned !== p.pinned || prev.manualOrder !== p.manualOrder;
        });
      if (!changed) {
        return state;
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: reordered
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  updateProjectMeta(id: string, patch: ProjectMetaUpdate): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      const idx = state.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        return state;
      }

      const nextProjects = state.projects.map(cloneRecord);
      const updated = nextProjects[idx]!;
      if (!applyProjectMetaPatch(updated, patch)) {
        return state;
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: nextProjects
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  applyLocalMetaBatch(
    updates: readonly { id: string; meta: ProjectMetaUpdate }[]
  ): Promise<{ state: ProjectStateFile; updatedCount: number }> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      if (updates.length === 0) {
        return { state, updatedCount: 0 };
      }

      const nextProjects = state.projects.map(cloneRecord);
      const byId = new Map(nextProjects.map((p) => [p.id, p]));
      let updatedCount = 0;

      for (const entry of updates) {
        const target = byId.get(entry.id);
        if (target && applyProjectMetaPatch(target, entry.meta)) {
          updatedCount += 1;
        }
      }

      if (updatedCount === 0) {
        return { state, updatedCount: 0 };
      }

      const nextState: ProjectStateFile = {
        ...state,
        projects: nextProjects
      };
      await this.writeAtomic(nextState);
      return { state: nextState, updatedCount };
    });
  }

  setPreferredOpenMode(mode: OpenMode): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      if (state.preferredOpenMode === mode && state.hasExplicitOpenMode === true) {
        return state;
      }
      const nextState: ProjectStateFile = {
        ...state,
        preferredOpenMode: mode,
        hasExplicitOpenMode: true
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  setPinnedViewMode(mode: PinnedViewMode): Promise<ProjectStateFile> {
    return this.enqueue(async () => {
      const state = await this.readStateFromDisk();
      if (state.pinnedViewMode === mode) {
        return state;
      }
      const nextState: ProjectStateFile = {
        ...state,
        pinnedViewMode: mode
      };
      await this.writeAtomic(nextState);
      return nextState;
    });
  }

  isSelfWrite(mtimeMs: number): boolean {
    return (
      this.lastWrittenMtimeMs !== null &&
      Math.abs(mtimeMs - this.lastWrittenMtimeMs) <= SELF_WRITE_TOLERANCE_MS
    );
  }
}
