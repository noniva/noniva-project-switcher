import * as vscode from 'vscode';
import { OpenMode, normalizePathKey } from '../core/types';
import { sortProjects } from '../core/ordering';
import { DEFAULT_CONFIG, buildProjectViewItems } from '../core/schemaLoader';
import { StateStore } from '../core/stateStore';
import { PanelManager, ensureConfigFiles, reportAsyncError } from './panelManager';
import { SidebarLauncherProvider } from './sidebarView';
import { extractLocalWorkspaceTargets } from './uriHelpers';

interface ProjectQuickPickItem extends vscode.QuickPickItem {
  projectId?: string;
}

const BTN_OPEN_CURRENT: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('window'),
  tooltip: 'Open in Current Window'
};

const BTN_OPEN_NEW_WINDOW: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('empty-window'),
  tooltip: 'Open in New Window'
};

async function showQuickOpenPicker(
  stateStore: StateStore,
  panelManager: PanelManager
): Promise<void> {
  const config = panelManager.getConfig();
  const state = await stateStore.load();
  const sorted = sortProjects(state.projects, config.defaults.autoSort);
  const viewItems = buildProjectViewItems(sorted, config);

  if (viewItems.length === 0) {
    const action = await vscode.window.showInformationMessage(
      'No tracked projects yet.',
      'Add Folders...',
      'Open Dashboard'
    );
    if (action === 'Add Folders...') {
      await panelManager.addFoldersInteractive();
    } else if (action === 'Open Dashboard') {
      await panelManager.openOrFocus();
    }
    return;
  }

  const pinnedItems = viewItems.filter((item) => item.pinned);
  const recentItems = viewItems.filter((item) => !item.pinned);
  const qpItems: ProjectQuickPickItem[] = [];

  const toQuickPickItem = (item: (typeof viewItems)[number]): ProjectQuickPickItem => {
    const iconName = item.pinned ? 'pin' : item.kind === 'workspace' ? 'root-folder' : 'folder';
    const metaParts = [
      item.tags.join(', '),
      item.lastOpenedLabel,
      config.cardFields.showOpenCount
        ? `${item.openCount} ${item.openCount === 1 ? 'open' : 'opens'}`
        : ''
    ].filter((part) => part.length > 0);

    return {
      projectId: item.id,
      label: `$(${iconName}) ${item.displayName}`,
      description: metaParts.join(' - '),
      detail: item.path,
      buttons: [BTN_OPEN_CURRENT, BTN_OPEN_NEW_WINDOW]
    };
  };

  if (pinnedItems.length > 0) {
    qpItems.push({ label: 'Pinned', kind: vscode.QuickPickItemKind.Separator });
    qpItems.push(...pinnedItems.map(toQuickPickItem));
  }
  if (recentItems.length > 0) {
    qpItems.push({ label: 'Recent & Frequent', kind: vscode.QuickPickItemKind.Separator });
    qpItems.push(...recentItems.map(toQuickPickItem));
  }

  const quickPick = vscode.window.createQuickPick<ProjectQuickPickItem>();
  quickPick.title = 'Noniva Project Switcher: Quick Open';
  quickPick.placeholder = 'Select a project to open, or use item buttons for Current / New Window';
  quickPick.matchOnDescription = true;
  quickPick.matchOnDetail = true;
  quickPick.items = qpItems;

  quickPick.onDidTriggerItemButton(({ item, button }) => {
    if (!item.projectId) {
      return;
    }
    const overrideMode: OpenMode = button === BTN_OPEN_NEW_WINDOW ? 'newWindow' : 'current';
    quickPick.hide();
    void panelManager
      .openProjectById(item.projectId, overrideMode)
      .catch((err) => reportAsyncError('Open project', err));
  });

  quickPick.onDidAccept(() => {
    const selected = quickPick.selectedItems[0];
    if (!selected?.projectId) {
      return;
    }
    quickPick.hide();
    void panelManager
      .openProjectById(selected.projectId)
      .catch((err) => reportAsyncError('Open project', err));
  });

  quickPick.onDidHide(() => {
    quickPick.dispose();
  });

  quickPick.show();
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const globalStoragePath = context.globalStorageUri.fsPath;
  await ensureConfigFiles(context.extensionUri, globalStoragePath);

  const stateStore = new StateStore(globalStoragePath, {
    maxHistory: DEFAULT_CONFIG.defaults.maxHistory
  });
  const panelManager = new PanelManager(context.extensionUri, globalStoragePath, stateStore);
  await panelManager.reloadConfig();

  const sidebarProvider = new SidebarLauncherProvider(stateStore, panelManager);
  panelManager.setOnStateChanged(() => {
    void sidebarProvider.refresh().catch((err) => reportAsyncError('Refresh sidebar', err, true));
  });

  const trackOpenedWorkspace = async (): Promise<void> => {
    const config = panelManager.getConfig();
    if (!config.defaults.autoTrackOpenedWorkspaces) {
      return;
    }
    const targets = extractLocalWorkspaceTargets(
      vscode.workspace.workspaceFile,
      vscode.workspace.workspaceFolders
    );
    if (targets.length === 0) {
      return;
    }
    await stateStore.recordAutoTrackedOpen(targets, Date.now(), config.defaults.maxHistory);
    await panelManager.refreshLocalMeta(
      targets.map((target) => normalizePathKey(target.path)),
      false
    );
  };

  await trackOpenedWorkspace().catch((err) => reportAsyncError('Track workspace', err, true));

  context.subscriptions.push(
    panelManager,
    sidebarProvider,
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void trackOpenedWorkspace().catch((err) => reportAsyncError('Track workspace', err, true));
    }),
    vscode.window.registerWebviewViewProvider('projectSwitcher.sidebarLauncher', sidebarProvider),
    vscode.commands.registerCommand('projectSwitcher.open', () =>
      panelManager.openOrFocus().catch((err) => reportAsyncError('Open dashboard', err))
    ),
    vscode.commands.registerCommand('projectSwitcher.quickOpen', () =>
      showQuickOpenPicker(stateStore, panelManager).catch((err) =>
        reportAsyncError('Quick Open', err)
      )
    ),
    vscode.commands.registerCommand('projectSwitcher.addFolders', () =>
      panelManager.addFoldersInteractive().catch((err) => reportAsyncError('Add folders', err))
    ),
    vscode.commands.registerCommand('projectSwitcher.openConfig', () =>
      panelManager.openConfigFile().catch((err) => reportAsyncError('Open config', err))
    ),
    vscode.commands.registerCommand('projectSwitcher.reloadConfig', () =>
      panelManager.reloadConfig().catch((err) => reportAsyncError('Reload config', err))
    ),
    vscode.commands.registerCommand('projectSwitcher.refreshLocalMeta', () =>
      panelManager
        .refreshLocalMeta(undefined, true)
        .catch((err) => reportAsyncError('Refresh local project metadata', err))
    )
  );
}

export function deactivate(): void {}
