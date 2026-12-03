import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  ActiveProjectInfo,
  HostToWebviewMessage,
  OpenMode,
  SwitcherConfig,
  WebviewToHostMessage,
  deriveProjectName,
  normalizeDisplayPath,
  normalizePathKey
} from '../core/types';
import { sortProjects } from '../core/ordering';
import {
  DEFAULT_CONFIG,
  buildProjectViewItems,
  parseAndValidateConfig
} from '../core/schemaLoader';
import { ProjectInput, ProjectMetaUpdate, StateStore } from '../core/stateStore';
import {
  isLocalIconPath,
  isLocalProjectMetaFile,
  loadLocalIconDataUri,
  readLocalProjectMeta,
  resolveProjectRootDir
} from './localMeta';
import { extractLocalWorkspaceTargets, parseDroppedUriList } from './uriHelpers';

const STATE_WATCH_DEBOUNCE_MS = 120;

export function reportAsyncError(action: string, error: unknown, silent = false): void {
  console.error(`[Noniva Project Switcher] ${action} failed:`, error);
  if (silent) {
    return;
  }
  const detail = error instanceof Error ? error.message : String(error);
  void vscode.window.showErrorMessage(`Noniva Project Switcher: ${action} failed - ${detail}`);
}

export async function ensureConfigFiles(
  extensionUri: vscode.Uri,
  globalStoragePath: string
): Promise<void> {
  await fs.mkdir(globalStoragePath, { recursive: true });

  const configPath = path.join(globalStoragePath, 'switcher.config.json');
  try {
    await fs.writeFile(configPath, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx'
    });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as NodeJS.ErrnoException).code)
        : undefined;
    if (code !== 'EEXIST') {
      throw error;
    }
  }

  const schemaSource = vscode.Uri.joinPath(extensionUri, 'media', 'switcher.schema.json').fsPath;
  const schemaDest = path.join(globalStoragePath, 'switcher.schema.json');
  await fs.copyFile(schemaSource, schemaDest);
}

export class PanelManager implements vscode.Disposable {
  readonly configFilePath: string;
  private panel: vscode.WebviewPanel | undefined;
  private panelDisposables: vscode.Disposable[] = [];
  private readonly disposables: vscode.Disposable[] = [];
  private lastValidConfig: SwitcherConfig = DEFAULT_CONFIG;
  private configError: string | null = null;
  private pendingFocusSearch = false;
  private stateWatchTimer: ReturnType<typeof setTimeout> | undefined;
  private onStateChangedListener: (() => void) | undefined;
  private readonly iconUriCache = new Map<string, string | null>();
  private disposed = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly globalStoragePath: string,
    private readonly stateStore: StateStore
  ) {
    this.configFilePath = path.join(globalStoragePath, 'switcher.config.json');

    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.uri.scheme !== 'file') {
          return;
        }
        if (normalizePathKey(doc.uri.fsPath) === normalizePathKey(this.configFilePath)) {
          void this.reloadConfig().catch((err) => {
            if (!this.disposed) {
              reportAsyncError('Reload config', err);
            }
          });
          return;
        }
        const localMatch = isLocalProjectMetaFile(doc.uri.fsPath);
        if (localMatch.isMatch && localMatch.projectDir) {
          void this.refreshLocalMetaForDir(localMatch.projectDir).catch((err) => {
            if (!this.disposed) {
              reportAsyncError('Refresh local project metadata', err);
            }
          });
        }
      })
    );

    const stateWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(this.globalStoragePath), 'state.json')
    );
    const scheduleExternalStateSync = () => this.scheduleExternalStateSync();
    this.disposables.push(
      stateWatcher,
      stateWatcher.onDidChange(scheduleExternalStateSync),
      stateWatcher.onDidCreate(scheduleExternalStateSync),
      stateWatcher.onDidDelete(scheduleExternalStateSync),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        if (this.panel && !this.disposed) {
          void this.syncState().catch((err) => {
            if (!this.disposed) {
              reportAsyncError('Sync workspace folders', err, true);
            }
          });
        }
      })
    );
  }

  setOnStateChanged(listener: () => void): void {
    this.onStateChangedListener = listener;
  }

  getConfig(): SwitcherConfig {
    return this.lastValidConfig;
  }

  private scheduleExternalStateSync(): void {
    if (this.disposed) {
      return;
    }
    if (this.stateWatchTimer) {
      clearTimeout(this.stateWatchTimer);
    }
    this.stateWatchTimer = setTimeout(() => {
      this.stateWatchTimer = undefined;
      void this.handleExternalStateEvent().catch((err) => {
        if (!this.disposed) {
          reportAsyncError('Sync state', err, true);
        }
      });
    }, STATE_WATCH_DEBOUNCE_MS);
  }

  private async handleExternalStateEvent(): Promise<void> {
    if (this.disposed) {
      return;
    }
    try {
      const stat = await fs.stat(this.stateStore.stateFilePath);
      if (this.stateStore.isSelfWrite(stat.mtimeMs)) {
        return;
      }
    } catch {
      // File removed or temporarily unavailable; syncState handles ENOENT safely.
    }
    await this.syncState();
  }

  async openOrFocus(focusSearch = false): Promise<void> {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      if (focusSearch) {
        void Promise.resolve(
          this.panel.webview.postMessage({ type: 'focusSearch' } satisfies HostToWebviewMessage)
        ).catch(() => undefined);
      }
      return;
    }

    this.pendingFocusSearch = focusSearch;
    const panel = vscode.window.createWebviewPanel(
      'projectSwitcher.dashboard',
      'Noniva Project Switcher',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, 'dist'),
          vscode.Uri.joinPath(this.extensionUri, 'media')
        ]
      }
    );

    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
    panel.webview.html = this.getWebviewHtml(panel.webview);

    this.panel = panel;
    this.panelDisposables.push(
      panel.onDidDispose(() => {
        this.panel = undefined;
        this.pendingFocusSearch = false;
        while (this.panelDisposables.length > 0) {
          this.panelDisposables.pop()?.dispose();
        }
      }),
      panel.webview.onDidReceiveMessage((message: WebviewToHostMessage) => {
        void this.handleWebviewMessage(message).catch((err) => {
          if (!this.disposed) {
            reportAsyncError('Handle dashboard action', err);
          }
        });
      })
    );
  }

  async reloadConfig(sync = true): Promise<void> {
    this.iconUriCache.clear();
    try {
      const rawText = await fs.readFile(this.configFilePath, 'utf8');
      const result = parseAndValidateConfig(rawText, this.lastValidConfig);
      this.lastValidConfig = result.config;
      this.configError = result.error;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as NodeJS.ErrnoException).code)
          : undefined;
      if (code === 'ENOENT') {
        this.lastValidConfig = DEFAULT_CONFIG;
        this.configError = null;
      } else {
        const detail = error instanceof Error ? error.message : String(error);
        this.configError = `Failed to read switcher.config.json: ${detail}`;
      }
    }

    if (sync) {
      await this.syncState();
    }
  }

  async syncState(extraMessage?: HostToWebviewMessage): Promise<void> {
    const state = await this.stateStore.load();
    const sorted = sortProjects(state.projects, this.lastValidConfig.defaults.autoSort);
    const items = buildProjectViewItems(sorted, this.lastValidConfig);

    await Promise.all(
      items.map(async (item) => {
        if (!isLocalIconPath(item.icon)) {
          return;
        }
        const cacheKey = `${item.id}|${item.icon}`;
        if (!this.iconUriCache.has(cacheKey)) {
          const dataUri = await loadLocalIconDataUri(item.path, item.kind, item.icon);
          this.iconUriCache.set(cacheKey, dataUri);
        }
        const cached = this.iconUriCache.get(cacheKey);
        if (cached) {
          item.iconDataUri = cached;
        }
      })
    );

    if (this.panel) {
      const effectiveMode = state.hasExplicitOpenMode
        ? state.preferredOpenMode
        : this.lastValidConfig.defaults.openMode;
      const itemsById = new Map(items.map((item) => [item.id, item]));
      const activeProjects: ActiveProjectInfo[] = extractLocalWorkspaceTargets(
        vscode.workspace.workspaceFile,
        vscode.workspace.workspaceFolders
      ).map((target) => {
        const id = normalizePathKey(target.path);
        const matched = itemsById.get(id);
        return {
          id,
          name: matched?.displayName || target.name || deriveProjectName(target.path, target.kind),
          path: target.path
        };
      });
      const syncMsg: HostToWebviewMessage = {
        type: 'stateSync',
        items,
        config: this.lastValidConfig,
        openMode: effectiveMode,
        pinnedViewMode: state.pinnedViewMode ?? 'full',
        configError: this.configError,
        activeProjects
      };
      await this.panel.webview.postMessage(syncMsg);
      if (extraMessage) {
        await this.panel.webview.postMessage(extraMessage);
      }
    }

    this.onStateChangedListener?.();
  }

  async openProjectById(id: string, overrideMode?: OpenMode): Promise<void> {
    const state = await this.stateStore.load();
    const project = state.projects.find((p) => p.id === id);
    if (!project) {
      return;
    }

    try {
      await fs.access(project.path);
    } catch {
      if (this.panel) {
        void Promise.resolve(
          this.panel.webview.postMessage({
            type: 'missingPath',
            id: project.id,
            path: project.path
          } satisfies HostToWebviewMessage)
        ).catch(() => undefined);
      }

      const choice = await vscode.window.showWarningMessage(
        `Project path does not exist on disk: ${project.path}`,
        'Remove from List',
        'Locate Folder...'
      );
      if (choice === 'Remove from List') {
        const { removed } = await this.stateStore.removeProjects([project.id]);
        await this.syncState(
          removed.length > 0
            ? {
                type: 'undoToast',
                message: 'Removed missing project from list (disk files untouched).',
                records: removed
              }
            : undefined
        );
      } else if (choice === 'Locate Folder...') {
        await this.locateProjectById(project.id);
      }
      return;
    }

    const effectiveMode =
      overrideMode ??
      (state.hasExplicitOpenMode
        ? state.preferredOpenMode
        : this.lastValidConfig.defaults.openMode);
    const forceNewWindow = effectiveMode === 'newWindow';

    await this.stateStore.recordOpen(
      { path: project.path, kind: project.kind, name: project.name },
      Date.now(),
      this.lastValidConfig.defaults.maxHistory,
      { markPendingAutoTrackSkip: true }
    );
    await this.syncState();

    await vscode.commands.executeCommand(
      'vscode.openFolder',
      vscode.Uri.file(project.path),
      { forceNewWindow }
    );
  }

  async addFoldersInteractive(): Promise<void> {
    const uris = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: true,
      openLabel: 'Add to Noniva Project Switcher'
    });
    if (!uris || uris.length === 0) {
      return;
    }

    const inputs: ProjectInput[] = [];
    for (const uri of uris) {
      if (uri.scheme !== 'file') {
        continue;
      }
      try {
        const stat = await fs.stat(uri.fsPath);
        if (stat.isDirectory()) {
          const displayPath = normalizeDisplayPath(uri.fsPath);
          inputs.push({
            path: displayPath,
            kind: 'folder',
            name: deriveProjectName(displayPath, 'folder')
          });
        }
      } catch {
        // Ignore unreadable selections.
      }
    }

    if (inputs.length === 0) {
      return;
    }

    await this.stateStore.addProjects(inputs, Date.now(), this.lastValidConfig.defaults.maxHistory);
    await this.refreshLocalMeta(
      inputs.map((input) => normalizePathKey(input.path)),
      false
    );
  }

  async openConfigFile(): Promise<void> {
    await ensureConfigFiles(this.extensionUri, this.globalStoragePath);
    await this.reloadConfig();
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(this.configFilePath));
    await vscode.window.showTextDocument(doc, { preview: false });
  }

  private async locateProjectById(id: string): Promise<void> {
    const state = await this.stateStore.load();
    const existing = state.projects.find((p) => p.id === id);
    if (!existing) {
      return;
    }

    const isWorkspace = existing.kind === 'workspace';
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: isWorkspace,
      canSelectFolders: !isWorkspace,
      canSelectMany: false,
      filters: isWorkspace ? { 'VS Code Workspace': ['code-workspace'] } : undefined,
      openLabel: isWorkspace ? 'Select Workspace File' : 'Select Project Folder'
    });

    const targetUri = picked?.[0];
    if (!targetUri || targetUri.scheme !== 'file') {
      return;
    }

    const nextPath = normalizeDisplayPath(targetUri.fsPath);
    const nextId = normalizePathKey(nextPath);
    if (!nextId) {
      return;
    }

    if (nextId !== existing.id) {
      await this.stateStore.removeProjects([existing.id]);
      await this.stateStore.restoreProjects(
        [
          {
            ...existing,
            id: nextId,
            path: nextPath,
            name: deriveProjectName(nextPath, existing.kind)
          }
        ],
        this.lastValidConfig.defaults.maxHistory
      );
    }
    await this.syncState();
  }

  private async handleDropPaths(urisText: string, filePaths: string[]): Promise<void> {
    const candidates = new Map<string, string>();
    for (const raw of [...parseDroppedUriList(urisText), ...filePaths]) {
      const trimmed = raw.trim();
      if (!trimmed) {
        continue;
      }
      const displayPath = normalizeDisplayPath(trimmed);
      const key = normalizePathKey(displayPath);
      if (key && !candidates.has(key)) {
        candidates.set(key, displayPath);
      }
    }

    if (candidates.size === 0) {
      await this.syncState({
        type: 'dropFallback',
        reason: 'No local folder or .code-workspace paths were detected in the drop payload.'
      });
      return;
    }

    const inputs: ProjectInput[] = [];
    for (const displayPath of candidates.values()) {
      try {
        const stat = await fs.stat(displayPath);
        if (stat.isDirectory()) {
          inputs.push({
            path: displayPath,
            kind: 'folder',
            name: deriveProjectName(displayPath, 'folder')
          });
        } else if (stat.isFile() && displayPath.toLowerCase().endsWith('.code-workspace')) {
          inputs.push({
            path: displayPath,
            kind: 'workspace',
            name: deriveProjectName(displayPath, 'workspace')
          });
        }
      } catch {
        // Ignore missing or inaccessible paths.
      }
    }

    if (inputs.length === 0) {
      await this.syncState({
        type: 'dropFallback',
        reason: 'Dropped items were not valid local folders or .code-workspace files.'
      });
      return;
    }

    await this.stateStore.addProjects(inputs, Date.now(), this.lastValidConfig.defaults.maxHistory);
    await this.refreshLocalMeta(
      inputs.map((input) => normalizePathKey(input.path)),
      false
    );
  }

  async refreshLocalMeta(targetIds?: readonly string[], notify = false): Promise<void> {
    this.iconUriCache.clear();
    const state = await this.stateStore.load();
    const idFilter = targetIds ? new Set(targetIds) : null;
    const targets = idFilter
      ? state.projects.filter((project) => idFilter.has(project.id))
      : state.projects;

    if (targets.length === 0) {
      await this.syncState();
      if (notify) {
        void vscode.window.showInformationMessage('No projects in list to refresh.');
      }
      return;
    }

    const reads = await Promise.all(
      targets.map(async (project) => ({
        id: project.id,
        result: await readLocalProjectMeta(project.path, project.kind)
      }))
    );

    const updates: { id: string; meta: ProjectMetaUpdate }[] = [];
    const errors: string[] = [];
    for (const entry of reads) {
      if (entry.result.error) {
        errors.push(entry.result.error);
        continue;
      }
      if (entry.result.meta) {
        updates.push({ id: entry.id, meta: entry.result.meta });
      }
    }

    const { updatedCount } = await this.stateStore.applyLocalMetaBatch(updates);
    await this.syncState();

    if (notify) {
      if (errors.length > 0) {
        void vscode.window.showWarningMessage(
          `Scanned ${targets.length} project${targets.length === 1 ? '' : 's'} (${updatedCount} updated, ${errors.length} invalid local config${errors.length === 1 ? '' : 's'}): ${errors[0]}`
        );
      } else {
        void vscode.window.showInformationMessage(
          `Refreshed local metadata across ${targets.length} project${targets.length === 1 ? '' : 's'} (${updatedCount} updated).`
        );
      }
    }
  }

  private async refreshLocalMetaForDir(projectDir: string): Promise<void> {
    const dirKey = normalizePathKey(projectDir);
    const state = await this.stateStore.load();
    const matchingIds = state.projects
      .filter((p) => normalizePathKey(resolveProjectRootDir(p.path, p.kind)) === dirKey)
      .map((p) => p.id);
    if (matchingIds.length > 0) {
      await this.refreshLocalMeta(matchingIds, false);
    }
  }

  private async handleWebviewMessage(message: WebviewToHostMessage): Promise<void> {
    switch (message.type) {
      case 'ready': {
        const extra = this.pendingFocusSearch ? ({ type: 'focusSearch' } as const) : undefined;
        this.pendingFocusSearch = false;
        await this.syncState(extra);
        break;
      }
      case 'openProject':
        await this.openProjectById(message.id, message.openMode);
        break;
      case 'removeProjects': {
        const { removed } = await this.stateStore.removeProjects(message.ids);
        await this.syncState(
          removed.length > 0
            ? {
                type: 'undoToast',
                message: `Removed ${removed.length} project${removed.length === 1 ? '' : 's'} from list (disk files untouched).`,
                records: removed
              }
            : undefined
        );
        break;
      }
      case 'restoreProjects':
        await this.stateStore.restoreProjects(
          message.records,
          this.lastValidConfig.defaults.maxHistory
        );
        await this.syncState();
        break;
      case 'reorderManual':
        await this.stateStore.applyManualReorder(
          message.draggedIds,
          message.targetId,
          message.position,
          this.lastValidConfig.defaults.autoSort
        );
        await this.syncState();
        break;
      case 'setPinned':
        await this.stateStore.setPinned(message.ids, message.pinned);
        await this.syncState();
        break;
      case 'updateProjectMeta':
        await this.stateStore.updateProjectMeta(message.id, {
          displayName: message.displayName,
          icon: message.icon,
          color: message.color,
          tags: message.tags,
          note: message.note
        });
        await this.syncState();
        break;
      case 'addFolders':
        await this.addFoldersInteractive();
        break;
      case 'dropPaths':
        await this.handleDropPaths(message.urisText, message.filePaths);
        break;
      case 'setOpenMode':
        await this.stateStore.setPreferredOpenMode(message.openMode);
        await this.syncState();
        break;
      case 'setPinnedView':
        await this.stateStore.setPinnedViewMode(message.pinnedViewMode);
        await this.syncState();
        break;
      case 'openConfig':
        await this.openConfigFile();
        break;
      case 'reloadConfig':
        await this.reloadConfig();
        break;
      case 'refreshLocalMeta':
        await this.reloadConfig(false);
        await this.refreshLocalMeta(undefined, true);
        break;
      case 'copyPath':
        if (message.path) {
          await vscode.env.clipboard.writeText(message.path);
        }
        break;
      case 'locateProject':
        await this.locateProjectById(message.id);
        break;
    }
  }

  private getWebviewHtml(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('base64');
    const cssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.css')
    );
    const jsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js')
    );
    const brandIconUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png')
    );

    return [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;" />`,
      '  <title>Noniva Project Switcher</title>',
      `  <link rel="stylesheet" href="${cssUri.toString()}" />`,
      '</head>',
      '<body>',
      `  <div id="app" data-brand-icon="${brandIconUri.toString()}"></div>`,
      `  <script nonce="${nonce}" src="${jsUri.toString()}"></script>`,
      '</body>',
      '</html>'
    ].join('\n');
  }

  dispose(): void {
    this.disposed = true;
    if (this.stateWatchTimer) {
      clearTimeout(this.stateWatchTimer);
      this.stateWatchTimer = undefined;
    }
    this.panel?.dispose();
    while (this.panelDisposables.length > 0) {
      this.panelDisposables.pop()?.dispose();
    }
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }
}
