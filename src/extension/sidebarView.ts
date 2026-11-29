import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { ProjectViewItem } from '../core/types';
import { sortProjects } from '../core/ordering';
import { buildProjectViewItems } from '../core/schemaLoader';
import { StateStore } from '../core/stateStore';
import { PanelManager, reportAsyncError } from './panelManager';

type SidebarMessage =
  | { type: 'openDashboard' }
  | { type: 'addFolders' }
  | { type: 'openConfig' }
  | { type: 'reloadConfig' }
  | { type: 'refreshLocalMeta' }
  | { type: 'openProject'; id: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SVG_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICONS = {
  dashboard: `<svg ${SVG_ATTRS}><rect x="3" y="3" width="8" height="11" rx="2"/><rect x="3" y="16" width="8" height="5" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5" fill="currentColor"/><rect x="13" y="10" width="8" height="11" rx="2"/></svg>`,
  folderPlus: `<svg ${SVG_ATTRS}><path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
  sliders: `<svg ${SVG_ATTRS}><line x1="4" x2="20" y1="21" y2="21"/><line x1="4" x2="20" y1="14" y2="14"/><line x1="4" x2="20" y1="7" y2="7"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="14" r="2"/><circle cx="16" cy="21" r="2"/></svg>`,
  refresh: `<svg ${SVG_ATTRS}><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>`,
  pin: `<svg ${SVG_ATTRS}><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
  folder: `<svg ${SVG_ATTRS}><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
  workspace: `<svg ${SVG_ATTRS}><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>`
} as const;

export class SidebarLauncherProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private readonly viewDisposables: vscode.Disposable[] = [];
  private disposed = false;

  constructor(
    private readonly stateStore: StateStore,
    private readonly panelManager: PanelManager
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.disposeViewListeners();
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: []
    };

    const runRefresh = () => {
      void this.refresh().catch((err) => {
        if (!this.disposed) {
          reportAsyncError('Refresh sidebar', err, true);
        }
      });
    };

    const runAutoOpen = () => {
      if (this.panelManager.getConfig().defaults.autoOpenPanelFromSidebar) {
        void this.panelManager.openOrFocus().catch((err) => {
          if (!this.disposed) {
            reportAsyncError('Open dashboard', err);
          }
        });
      }
    };

    this.viewDisposables.push(
      webviewView.webview.onDidReceiveMessage((msg: SidebarMessage) => {
        this.handleMessage(msg);
      }),
      webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          runRefresh();
          runAutoOpen();
        }
      }),
      webviewView.onDidDispose(() => {
        this.view = undefined;
        this.disposeViewListeners();
      })
    );

    runRefresh();
    if (webviewView.visible) {
      runAutoOpen();
    }
  }

  async refresh(): Promise<void> {
    const view = this.view;
    if (!view) {
      return;
    }
    const config = this.panelManager.getConfig();
    const state = await this.stateStore.load();
    if (this.view !== view) {
      return;
    }
    const pinnedSorted = sortProjects(
      state.projects.filter((p) => p.pinned),
      config.defaults.autoSort
    );
    const pinnedItems = buildProjectViewItems(pinnedSorted, config);
    view.webview.html = this.renderHtml(view.webview, pinnedItems);
  }

  private handleMessage(msg: SidebarMessage): void {
    const run = (action: string, task: Promise<unknown>) => {
      void task.catch((err) => {
        if (!this.disposed) {
          reportAsyncError(action, err);
        }
      });
    };

    switch (msg.type) {
      case 'openDashboard':
        run('Open dashboard', this.panelManager.openOrFocus());
        break;
      case 'addFolders':
        run('Add folders', this.panelManager.addFoldersInteractive());
        break;
      case 'openConfig':
        run('Open config', this.panelManager.openConfigFile());
        break;
      case 'reloadConfig':
        run('Reload config', this.panelManager.reloadConfig());
        break;
      case 'refreshLocalMeta':
        run('Refresh local project metadata', this.panelManager.refreshLocalMeta(undefined, true));
        break;
      case 'openProject':
        if (typeof msg.id === 'string' && msg.id.length > 0) {
          run('Open project', this.panelManager.openProjectById(msg.id));
        }
        break;
    }
  }

  private renderHtml(webview: vscode.Webview, pinnedItems: readonly ProjectViewItem[]): string {
    const nonce = crypto.randomBytes(16).toString('base64');
    const pinnedListHtml =
      pinnedItems.length === 0
        ? '<p class="empty-hint">No pinned workspaces yet. Pin favorites inside the Dashboard.</p>'
        : pinnedItems
            .map((item) => {
              const iconSvg = item.kind === 'workspace' ? ICONS.workspace : ICONS.folder;
              const safeId = escapeHtml(item.id);
              const safeName = escapeHtml(item.displayName);
              const safePath = escapeHtml(item.path);
              return `
                <button type="button" class="pinned-item" data-action="openProject" data-project-id="${safeId}" title="${safePath}">
                  <span class="pinned-icon">${iconSvg}</span>
                  <span class="pinned-copy">
                    <span class="pinned-name">${safeName}</span>
                    <span class="pinned-path">${safePath}</span>
                  </span>
                </button>`;
            })
            .join('\n');

    return [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;" />`,
      '  <title>Noniva Project Switcher</title>',
      '  <style>',
      '    :root {',
      '      --bg-canvas: #232122;',
      '      --bg-rail: #141314;',
      '      --bg-surface: #333031;',
      '      --bg-hover: #3E3B3C;',
      '      --border-subtle: rgba(255, 248, 240, 0.08);',
      '      --ink-primary: #F4F2F0;',
      '      --ink-secondary: #B8B2AE;',
      '      --cta-bg: #F7F5F3;',
      '      --cta-ink: #141314;',
      '      --accent: #EB6325;',
      '      --pin-accent: #E6B84C;',
      '    }',
      '    body.vscode-light, body.vscode-high-contrast-light {',
      '      --bg-canvas: #F6F6F7;',
      '      --bg-rail: #ECECEF;',
      '      --bg-surface: #FFFFFF;',
      '      --bg-hover: #F0F0F2;',
      '      --border-subtle: rgba(24, 23, 24, 0.10);',
      '      --ink-primary: #181718;',
      '      --ink-secondary: #5A5655;',
      '      --cta-bg: #181718;',
      '      --cta-ink: #FFFFFF;',
      '      --accent: #C94A12;',
      '      --pin-accent: #B47B09;',
      '    }',
      '    * { box-sizing: border-box; }',
      '    body {',
      '      margin: 0;',
      '      padding: 12px;',
      '      background: var(--bg-canvas);',
      '      color: var(--ink-primary);',
      '      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;',
      '      font-size: 13px;',
      '      line-height: 1.4;',
      '    }',
      '    .stack { display: flex; flex-direction: column; gap: 10px; }',
      '    .btn-primary {',
      '      display: inline-flex; align-items: center; justify-content: center; gap: 8px;',
      '      width: 100%; padding: 9px 14px; border: 1px solid transparent; border-radius: 9999px;',
      '      background: var(--cta-bg); color: var(--cta-ink);',
      '      font-weight: 600; font-size: 12.5px; cursor: pointer;',
      '      transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;',
      '    }',
      '    .btn-primary:hover { opacity: 0.92; }',
      '    .btn-primary:active { transform: scale(0.98); }',
      '    .btn-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }',
      '    .btn-action {',
      '      display: flex; align-items: center; gap: 7px; width: 100%; min-width: 0;',
      '      padding: 8px 9px; border: 1px solid var(--border-subtle); border-radius: 10px;',
      '      background: var(--bg-surface); color: var(--ink-primary);',
      '      font-size: 12px; font-weight: 500; cursor: pointer; text-align: left;',
      '      transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);',
      '    }',
      '    .btn-action span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '    .btn-action svg { flex-shrink: 0; }',
      '    .btn-action:hover { background: var(--bg-hover); }',
      '    .btn-action:active { transform: scale(0.98); }',
      '    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }',
      '    .section-head {',
      '      display: flex; align-items: center; gap: 6px; margin-top: 6px;',
      '      color: var(--ink-secondary); font-size: 11px; font-weight: 600;',
      '      letter-spacing: 0.04em; text-transform: uppercase;',
      '    }',
      '    .section-head svg { color: var(--pin-accent); width: 13px; height: 13px; }',
      '    .pinned-list { display: flex; flex-direction: column; gap: 6px; }',
      '    .pinned-item {',
      '      display: flex; align-items: center; gap: 9px; width: 100%;',
      '      padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 12px;',
      '      background: var(--bg-surface); color: var(--ink-primary);',
      '      cursor: pointer; text-align: left;',
      '      transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), transform 160ms cubic-bezier(0.22, 1, 0.36, 1);',
      '    }',
      '    .pinned-item:hover { background: var(--bg-hover); }',
      '    .pinned-item:active { transform: scale(0.99); }',
      '    .pinned-icon {',
      '      display: inline-flex; align-items: center; justify-content: center;',
      '      width: 28px; height: 28px; border-radius: 10px; flex-shrink: 0;',
      '      background: var(--bg-rail); color: var(--accent);',
      '    }',
      '    .pinned-copy { display: flex; flex-direction: column; min-width: 0; flex: 1; }',
      '    .pinned-name { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '    .pinned-path {',
      '      font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace;',
      '      font-size: 10.5px; color: var(--ink-secondary);',
      '      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;',
      '    }',
      '    .empty-hint { margin: 2px 0 0; color: var(--ink-secondary); font-size: 12px; }',
      '    @media (prefers-reduced-motion: reduce) { .btn-primary, .btn-action, .pinned-item { transition: none; } }',
      '  </style>',
      '</head>',
      '<body>',
      '  <div class="stack">',
      `    <button type="button" class="btn-primary" data-action="openDashboard">${ICONS.dashboard}<span>Open Dashboard</span></button>`,
      '    <div class="btn-grid">',
      `      <button type="button" class="btn-action" data-action="addFolders">${ICONS.folderPlus}<span>Add Folders</span></button>`,
      `      <button type="button" class="btn-action" data-action="openConfig">${ICONS.sliders}<span>Edit Form Config</span></button>`,
      `      <button type="button" class="btn-action" data-action="reloadConfig">${ICONS.refresh}<span>Reload Config</span></button>`,
      `      <button type="button" class="btn-action" data-action="refreshLocalMeta">${ICONS.refresh}<span>Refresh Local</span></button>`,
      '    </div>',
      `    <div class="section-head">${ICONS.pin}<span>Pinned Workspaces</span></div>`,
      `    <div class="pinned-list">${pinnedListHtml}</div>`,
      '  </div>',
      `  <script nonce="${nonce}">`,
      '    const vscode = acquireVsCodeApi();',
      '    document.addEventListener("click", (event) => {',
      '      const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;',
      '      if (!target) return;',
      '      const action = target.getAttribute("data-action");',
      '      if (action === "openProject") {',
      '        const id = target.getAttribute("data-project-id");',
      '        if (id) vscode.postMessage({ type: "openProject", id });',
      '        return;',
      '      }',
      '      if (action) vscode.postMessage({ type: action });',
      '    });',
      '  </script>',
      '</body>',
      '</html>'
    ].join('\n');
  }

  private disposeViewListeners(): void {
    while (this.viewDisposables.length > 0) {
      this.viewDisposables.pop()?.dispose();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.view = undefined;
    this.disposeViewListeners();
  }
}
