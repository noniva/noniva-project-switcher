import {
  HostToWebviewMessage,
  OpenMode,
  ProjectRecord,
  ProjectViewItem,
  SwitcherConfig,
  WebviewToHostMessage,
  normalizeTags
} from '../core/types';
import { filterProjects } from '../core/ordering';
import { ICON_NAMES, escapeHtml, renderIconSvg } from './icons';
import {
  DeckTab,
  PinnedViewMode,
  RenderState,
  buildMetaUpdateMessage,
  renderAppHtml,
  toggleBadgeTag
} from './render';

interface WebviewUiState {
  pinnedViewMode?: PinnedViewMode;
}

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void;
  getState?: () => WebviewUiState | undefined;
  setState?: (state: WebviewUiState) => void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface PopoverDraft {
  id: string;
  title: string;
  displayName: string;
  icon: string;
  color: string;
  tags: string[];
  note: string;
  overriddenFields: Set<string>;
}

const POPOVER_COLOR_SWATCHES = [
  '#EB6325',
  '#7ED49B',
  '#7CB7F2',
  '#E6B84C',
  '#F28B82',
  '#B39DDB',
  '#4FD1C5',
  '#9E9895',
  '#FFFFFF',
  '#000000'
] as const;

const DEFAULT_SHELL_CONFIG: SwitcherConfig = {
  version: 1,
  banner: {
    enabled: true,
    title: 'Noniva Project Switcher',
    subtitle: 'Pin active workspaces, search by tag or path, and launch windows in one click.',
    style: 'minimal',
    icon: 'layers'
  },
  defaults: {
    openMode: 'current',
    autoSort: 'frequency_recency',
    maxHistory: 100,
    autoOpenPanelFromSidebar: true,
    autoTrackOpenedWorkspaces: true
  },
  defaultIcon: 'folder-git',
  cardFields: {
    showPath: true,
    showLastOpened: true,
    showOpenCount: false,
    showTags: true,
    showNote: true,
    showOpenModeHint: true
  },
  badges: [],
  projectOverrides: {}
};

const vscode = acquireVsCodeApi();

function loadSavedPinnedViewMode(): PinnedViewMode {
  const saved = vscode.getState?.()?.pinnedViewMode;
  return saved === 'mini' || saved === 'list' ? saved : 'full';
}

const state: RenderState = {
  items: [],
  config: DEFAULT_SHELL_CONFIG,
  openMode: 'current',
  deckTab: 'search',
  pinnedViewMode: loadSavedPinnedViewMode(),
  tagsExpanded: false,
  query: '',
  activeTag: null,
  selectedIds: new Set<string>(),
  focusedId: null,
  configError: null,
  dropNotice: null,
  missingNotice: null,
  activeProjects: [],
  brandIconUri: document.getElementById('app')?.getAttribute('data-brand-icon') ?? undefined
};

let lastSelectedAnchorId: string | null = null;
let internalDragIds: string[] | null = null;
let osDragDepth = 0;
let popoverDraft: PopoverDraft | null = null;
let popoverTriggerEl: HTMLElement | null = null;
let pendingUndoRecords: ProjectRecord[] = [];
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const appRoot = document.getElementById('app');

const popoverEl = document.createElement('div');
popoverEl.id = 'metaPopover';
popoverEl.className = 'meta-popover';
popoverEl.setAttribute('role', 'dialog');
popoverEl.setAttribute('aria-label', 'Edit project metadata');
document.body.appendChild(popoverEl);

const toastEl = document.createElement('div');
toastEl.id = 'toast';
toastEl.className = 'toast';
toastEl.setAttribute('role', 'status');
toastEl.setAttribute('aria-live', 'polite');
document.body.appendChild(toastEl);

const SYNC_REGIONS = [
  'topbar-mode',
  'banners',
  'deck-tabs',
  'hero-header',
  'kbd-hints',
  'pills',
  'stats',
  'results'
] as const;

function getSearchInput(): HTMLInputElement | null {
  return document.getElementById('searchInput') as HTMLInputElement | null;
}

function focusSearchInput(selectAll = false): void {
  const input = getSearchInput();
  if (!input) {
    return;
  }
  input.focus();
  if (selectAll) {
    input.select();
  }
}

function render(preserveSearchInput = true): void {
  if (!appRoot) {
    return;
  }
  const existingInput = getSearchInput();
  if (!preserveSearchInput || !existingInput) {
    appRoot.innerHTML = renderAppHtml(state);
    return;
  }

  const tpl = document.createElement('template');
  tpl.innerHTML = renderAppHtml(state);

  const nextHero = tpl.content.querySelector('.hero-card');
  const curHero = appRoot.querySelector('.hero-card');
  if (nextHero && curHero) {
    curHero.className = nextHero.className;
  }

  for (const region of SYNC_REGIONS) {
    const cur = appRoot.querySelector(`[data-region="${region}"]`);
    const next = tpl.content.querySelector(`[data-region="${region}"]`);
    if (cur && next) {
      cur.innerHTML = next.innerHTML;
    }
  }

  if (existingInput.value !== state.query) {
    existingInput.value = state.query;
  }
}

function getVisibleProjectIds(): string[] {
  const filtered = filterProjects(state.items, state.query, state.activeTag);
  const pinned = filtered.filter((item) => item.pinned);
  const recent = filtered.filter((item) => !item.pinned);
  return [...pinned, ...recent].map((item) => item.id);
}

function updateFocusedHighlight(scrollIntoView = false): void {
  if (!appRoot) {
    return;
  }
  const nodes = Array.from(
    appRoot.querySelectorAll<HTMLElement>('.project-card[data-project-id], .recent-row[data-project-id]')
  );
  for (const node of nodes) {
    const id = node.getAttribute('data-project-id');
    const isFocused = id !== null && id === state.focusedId;
    node.classList.toggle('is-kbd-focus', isFocused);
    if (isFocused && scrollIntoView) {
      node.scrollIntoView({ block: 'nearest' });
    }
  }
}

function postOpenProject(id: string, overrideMode?: OpenMode): void {
  if (state.missingNotice?.id === id) {
    state.missingNotice = null;
  }
  vscode.postMessage({
    type: 'openProject',
    id,
    openMode: overrideMode ?? state.openMode
  });
}

function toggleSelection(id: string, shiftKey: boolean): void {
  const next = new Set(state.selectedIds);
  if (shiftKey && lastSelectedAnchorId) {
    const visible = getVisibleProjectIds();
    const startIdx = visible.indexOf(lastSelectedAnchorId);
    const endIdx = visible.indexOf(id);
    if (startIdx !== -1 && endIdx !== -1) {
      const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
      for (let i = lo; i <= hi; i += 1) {
        next.add(visible[i]);
      }
      state.selectedIds = next;
      render();
      return;
    }
  }

  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
    lastSelectedAnchorId = id;
  }
  state.selectedIds = next;
  render();
}

function openMetaPopover(item: ProjectViewItem, trigger: HTMLElement): void {
  popoverTriggerEl = trigger;
  popoverDraft = {
    id: item.id,
    title: item.name,
    displayName: item.displayName,
    icon: item.icon || state.config.defaultIcon,
    color: item.color ?? '',
    tags: [...item.tags],
    note: item.note,
    overriddenFields: new Set(item.overriddenFields)
  };
  renderPopover();
  popoverEl.classList.add('is-open');
  positionPopover(trigger);
  const nameInput = popoverEl.querySelector<HTMLInputElement>('#popoverDisplayName');
  nameInput?.focus();
}

function closeMetaPopover(restoreFocus = false): void {
  popoverEl.classList.remove('is-open');
  popoverDraft = null;
  if (restoreFocus && popoverTriggerEl?.isConnected) {
    popoverTriggerEl.focus();
  }
  popoverTriggerEl = null;
}

function positionPopover(trigger: HTMLElement): void {
  const rect = trigger.getBoundingClientRect();
  const popRect = popoverEl.getBoundingClientRect();
  const width = popRect.width || 320;
  const height = popRect.height || 340;
  const margin = 12;

  const left = Math.min(
    Math.max(margin, rect.right - width),
    Math.max(margin, window.innerWidth - width - margin)
  );
  const fitsBelow = rect.bottom + 8 + height <= window.innerHeight - margin;
  const top = fitsBelow
    ? rect.bottom + 8
    : Math.max(margin, rect.top - height - 8);

  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.top = `${Math.round(top)}px`;
}

function lockHintHtml(field: string, overridden: ReadonlySet<string>): string {
  if (!overridden.has(field)) {
    return '';
  }
  return '<span class="field-lock-hint" title="Overridden by switcher.config.json">Overridden in config</span>';
}

function renderPopover(): void {
  if (!popoverDraft) {
    return;
  }
  const draft = popoverDraft;
  const tagKeys = new Set(draft.tags.map((t) => t.toLowerCase()));
  const configuredKeys = new Set(
    state.config.badges.flatMap((b) => [b.id.toLowerCase(), b.label.toLowerCase()])
  );

  const badgeToggles = state.config.badges
    .map((badge) => {
      const isOn =
        tagKeys.has(badge.id.toLowerCase()) || tagKeys.has(badge.label.toLowerCase());
      return `<button type="button" class="popover-badge-toggle${isOn ? ' is-on' : ''}" data-popover-badge="${escapeHtml(badge.id)}">${escapeHtml(badge.label)}</button>`;
    })
    .join('');

  const customTags = draft.tags.filter((tag) => !configuredKeys.has(tag.toLowerCase()));
  const customTagChips = customTags
    .map(
      (tag) =>
        `<span class="popover-tag-chip"><span>${escapeHtml(tag)}</span>` +
        `<button type="button" class="popover-tag-remove" data-popover-remove-tag="${escapeHtml(tag)}" aria-label="Remove tag ${escapeHtml(tag)}">${renderIconSvg('x', 12)}</button></span>`
    )
    .join('');

  const iconButtons = ICON_NAMES.map((iconName) => {
    const isOn = draft.icon === iconName;
    return `<button type="button" class="popover-icon-btn${isOn ? ' is-on' : ''}" data-popover-icon="${iconName}" aria-label="Icon ${iconName}" title="${iconName}">${renderIconSvg(iconName, 16)}</button>`;
  }).join('');

  const normalizedColor = draft.color.trim().toLowerCase();
  const pickerHex = /^#[0-9a-f]{6}$/i.test(draft.color.trim()) ? draft.color.trim() : '#EB6325';
  const swatchButtons = POPOVER_COLOR_SWATCHES.map((hex) => {
    const isOn = normalizedColor === hex.toLowerCase();
    return `<button type="button" class="popover-color-swatch${isOn ? ' is-on' : ''}" data-popover-color="${hex}" style="background: ${hex}" aria-label="Color ${hex}" title="${hex}"></button>`;
  }).join('');
  const isCustomColor =
    normalizedColor.length > 0 &&
    !POPOVER_COLOR_SWATCHES.some((hex) => hex.toLowerCase() === normalizedColor);

  popoverEl.innerHTML =
    `<div class="popover-head">` +
    `<span>Edit ${escapeHtml(draft.title)}</span>` +
    `<button type="button" class="icon-btn" data-popover-action="close" aria-label="Close popover">${renderIconSvg('x', 15)}</button>` +
    `</div>` +
    `<label class="popover-field">` +
    `<span class="popover-field-head"><span>Display Name</span>${lockHintHtml('displayName', draft.overriddenFields)}</span>` +
    `<input type="text" class="popover-input" id="popoverDisplayName" value="${escapeHtml(draft.displayName)}" maxlength="80" />` +
    `</label>` +
    `<div class="popover-field">` +
    `<span class="popover-field-head"><span>Icon</span>${lockHintHtml('icon', draft.overriddenFields)}</span>` +
    `<div class="popover-icons">${iconButtons}</div>` +
    `</div>` +
    `<div class="popover-field">` +
    `<span class="popover-field-head"><span>Accent Color</span>${lockHintHtml('color', draft.overriddenFields)}</span>` +
    `<div class="popover-colors">` +
    `<button type="button" class="popover-color-auto${normalizedColor === '' ? ' is-on' : ''}" data-popover-color="" title="Use badge/default color">Auto</button>` +
    swatchButtons +
    `<input type="color" class="popover-color-picker${isCustomColor ? ' is-on' : ''}" id="popoverColorInput" value="${escapeHtml(pickerHex)}" aria-label="Pick custom accent color" title="Pick custom color" />` +
    `</div>` +
    `</div>` +
    `<div class="popover-field">` +
    `<span class="popover-field-head"><span>Badges</span>${lockHintHtml('tags', draft.overriddenFields)}</span>` +
    `<div class="popover-badges">${badgeToggles}</div>` +
    `<div class="popover-tag-chips">${customTagChips}</div>` +
    `<div class="popover-tag-add">` +
    `<input type="text" class="popover-input" id="popoverNewTagInput" placeholder="+ Add tag..." maxlength="32" aria-label="Add custom tag" />` +
    `<button type="button" class="btn-ghost" data-popover-action="addTag">Add</button>` +
    `</div>` +
    `</div>` +
    `<label class="popover-field">` +
    `<span class="popover-field-head"><span>Note</span>${lockHintHtml('note', draft.overriddenFields)}</span>` +
    `<input type="text" class="popover-input" id="popoverNoteInput" value="${escapeHtml(draft.note)}" placeholder="Short note..." maxlength="120" />` +
    `</label>` +
    `<div class="popover-footer">` +
    `<button type="button" class="btn-ghost" data-popover-action="close">Cancel</button>` +
    `<button type="button" class="btn-porcelain" data-popover-action="save">Save</button>` +
    `</div>`;
}

function addDraftTag(rawTag: string): void {
  if (!popoverDraft) {
    return;
  }
  const normalized = normalizeTags([...popoverDraft.tags, rawTag]);
  popoverDraft.tags = normalized;
  syncPopoverInputsToDraft();
  renderPopover();
}

function syncPopoverInputsToDraft(): void {
  if (!popoverDraft) {
    return;
  }
  const nameInput = popoverEl.querySelector<HTMLInputElement>('#popoverDisplayName');
  const noteInput = popoverEl.querySelector<HTMLInputElement>('#popoverNoteInput');
  if (nameInput) {
    popoverDraft.displayName = nameInput.value;
  }
  if (noteInput) {
    popoverDraft.note = noteInput.value;
  }
}

function showToast(html: string, durationMs = 8000): void {
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastEl.innerHTML = html;
  toastEl.classList.add('is-visible');
  toastTimer = setTimeout(hideToast, durationMs);
}

function showUndoToast(message: string, records: ProjectRecord[]): void {
  pendingUndoRecords = records;
  showToast(
    `${renderIconSvg('undo-2', 15)}` +
      `<span>${escapeHtml(message)}</span>` +
      `<button type="button" class="btn-porcelain" data-toast-action="undo">Undo</button>` +
      `<button type="button" class="icon-btn" data-toast-action="dismiss" aria-label="Dismiss notification">${renderIconSvg('x', 14)}</button>`
  );
}

function showInfoToast(icon: string, message: string, durationMs = 2500): void {
  pendingUndoRecords = [];
  showToast(
    `${renderIconSvg(icon, 15)}<span>${escapeHtml(message)}</span>`,
    durationMs
  );
}

function hideToast(): void {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = undefined;
  }
  toastEl.classList.remove('is-visible');
  pendingUndoRecords = [];
}

function clearDragClasses(): void {
  if (!appRoot) {
    return;
  }
  for (const el of Array.from(
    appRoot.querySelectorAll('.is-dragging, .drop-before, .drop-after, .is-pin-target')
  )) {
    el.classList.remove('is-dragging', 'drop-before', 'drop-after', 'is-pin-target');
  }
}

function setOsDropVisual(visible: boolean): void {
  const dropzone = document.getElementById('dropzone');
  const overlay = document.getElementById('panelDropOverlay');
  dropzone?.classList.toggle('is-dragover', visible);
  overlay?.classList.toggle('is-visible', visible);
}

function isOsFileDrag(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer || internalDragIds) {
    return false;
  }
  const types = Array.from(dataTransfer.types ?? []);
  return types.includes('Files') || types.includes('text/uri-list');
}

function handleActionClick(target: HTMLElement, event: MouseEvent): void {
  const action = target.getAttribute('data-action');
  const projectId = target.getAttribute('data-project-id');

  switch (action) {
    case 'focusTop': {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      break;
    }
    case 'focusSearch':
      focusSearchInput(true);
      break;
    case 'addFolders':
      vscode.postMessage({ type: 'addFolders' });
      break;
    case 'openConfig':
      vscode.postMessage({ type: 'openConfig' });
      break;
    case 'reloadConfig':
      target.classList.add('is-busy');
      setTimeout(() => target.classList.remove('is-busy'), 2500);
      vscode.postMessage({ type: 'reloadConfig' });
      break;
    case 'refreshLocalMeta':
      target.classList.add('is-busy');
      setTimeout(() => target.classList.remove('is-busy'), 2500);
      vscode.postMessage({ type: 'refreshLocalMeta' });
      break;
    case 'setOpenMode': {
      const mode = target.getAttribute('data-open-mode') as OpenMode | null;
      if (mode === 'current' || mode === 'newWindow') {
        state.openMode = mode;
        render();
        vscode.postMessage({ type: 'setOpenMode', openMode: mode });
      }
      break;
    }
    case 'setDeckTab': {
      const nextTab = target.getAttribute('data-deck-tab') as DeckTab | null;
      if ((nextTab === 'search' || nextTab === 'import') && nextTab !== state.deckTab) {
        state.deckTab = nextTab;
        render(false);
        if (nextTab === 'search') {
          focusSearchInput();
        }
      }
      break;
    }
    case 'setPinnedView': {
      const nextView = target.getAttribute('data-view');
      if (
        (nextView === 'full' || nextView === 'mini' || nextView === 'list') &&
        nextView !== state.pinnedViewMode
      ) {
        state.pinnedViewMode = nextView;
        vscode.setState?.({ ...(vscode.getState?.() ?? {}), pinnedViewMode: nextView });
        render(false);
        vscode.postMessage({ type: 'setPinnedView', pinnedViewMode: nextView });
      }
      break;
    }
    case 'filterTag': {
      const rawTag = target.getAttribute('data-tag') ?? '';
      const nextTag = rawTag.trim() || null;
      state.activeTag =
        nextTag && state.activeTag?.toLowerCase() === nextTag.toLowerCase() ? null : nextTag;
      render();
      break;
    }
    case 'toggleTagsExpanded':
      state.tagsExpanded = !state.tagsExpanded;
      render();
      break;
    case 'clearFilters':
      state.query = '';
      state.activeTag = null;
      render();
      focusSearchInput();
      break;
    case 'dismissConfigError':
      state.configError = null;
      render();
      break;
    case 'dismissDropNotice':
      state.dropNotice = null;
      render();
      break;
    case 'dismissMissingNotice':
      state.missingNotice = null;
      render();
      break;
    case 'removeMissing':
      if (projectId) {
        state.missingNotice = null;
        render();
        vscode.postMessage({ type: 'removeProjects', ids: [projectId] });
      }
      break;
    case 'locateMissing':
      if (projectId) {
        if (state.missingNotice?.id === projectId) {
          state.missingNotice = null;
          render();
        }
        vscode.postMessage({ type: 'locateProject', id: projectId });
      }
      break;
    case 'openProject':
      if (projectId) {
        postOpenProject(projectId);
      }
      break;
    case 'openProjectMode': {
      event.stopPropagation();
      const mode = target.getAttribute('data-open-mode') as OpenMode | null;
      if (projectId && (mode === 'current' || mode === 'newWindow')) {
        postOpenProject(projectId, mode);
      }
      break;
    }
    case 'copyPath': {
      event.stopPropagation();
      if (projectId) {
        const item = state.items.find((p) => p.id === projectId);
        if (item) {
          vscode.postMessage({ type: 'copyPath', path: item.path });
          showInfoToast('check', `Copied path: ${item.path}`);
        }
      }
      break;
    }
    case 'togglePin':
      event.stopPropagation();
      if (projectId) {
        const pinned = target.getAttribute('data-pinned') === 'true';
        vscode.postMessage({ type: 'setPinned', ids: [projectId], pinned });
      }
      break;
    case 'editMeta': {
      event.stopPropagation();
      if (projectId) {
        const item = state.items.find((p) => p.id === projectId);
        if (item) {
          openMetaPopover(item, target);
        }
      }
      break;
    }
    case 'removeProject':
      event.stopPropagation();
      if (projectId) {
        const nextSel = new Set(state.selectedIds);
        nextSel.delete(projectId);
        state.selectedIds = nextSel;
        vscode.postMessage({ type: 'removeProjects', ids: [projectId] });
      }
      break;
    case 'toggleSelect':
      event.stopPropagation();
      if (projectId) {
        toggleSelection(projectId, event.shiftKey);
      }
      break;
    case 'batchPin':
      if (state.selectedIds.size > 0) {
        vscode.postMessage({ type: 'setPinned', ids: [...state.selectedIds], pinned: true });
      }
      break;
    case 'batchUnpin':
      if (state.selectedIds.size > 0) {
        vscode.postMessage({ type: 'setPinned', ids: [...state.selectedIds], pinned: false });
      }
      break;
    case 'batchRemove':
      if (state.selectedIds.size > 0) {
        const ids = [...state.selectedIds];
        state.selectedIds = new Set<string>();
        render();
        vscode.postMessage({ type: 'removeProjects', ids });
      }
      break;
    case 'clearSelection':
      state.selectedIds = new Set<string>();
      render();
      break;
  }
}

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === 'searchInput') {
    state.query = target.value;
    const visible = getVisibleProjectIds();
    if (state.focusedId && !visible.includes(state.focusedId)) {
      state.focusedId = visible[0] ?? null;
    }
    render(true);
  }
});

document.addEventListener('click', (event) => {
  const targetEl = event.target instanceof Element ? event.target : null;
  if (!targetEl) {
    return;
  }

  const actionEl = targetEl.closest<HTMLElement>('[data-action]');
  if (actionEl && appRoot?.contains(actionEl)) {
    handleActionClick(actionEl, event);
    return;
  }

  const cardEl = targetEl.closest<HTMLElement>('[data-project-id]');
  if (cardEl && appRoot?.contains(cardEl)) {
    const id = cardEl.getAttribute('data-project-id');
    if (!id) {
      return;
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      event.preventDefault();
      toggleSelection(id, event.shiftKey);
      return;
    }
    postOpenProject(id);
  }
});

document.addEventListener('pointerdown', (event) => {
  if (!popoverEl.classList.contains('is-open')) {
    return;
  }
  const target = event.target;
  if (target instanceof Node && !popoverEl.contains(target) && !popoverTriggerEl?.contains(target)) {
    closeMetaPopover();
  }
});

popoverEl.addEventListener('click', (event) => {
  const targetEl = event.target instanceof Element ? event.target : null;
  if (!targetEl || !popoverDraft) {
    return;
  }

  const badgeBtn = targetEl.closest<HTMLElement>('[data-popover-badge]');
  if (badgeBtn) {
    syncPopoverInputsToDraft();
    const badgeId = badgeBtn.getAttribute('data-popover-badge') ?? '';
    const badge = state.config.badges.find((b) => b.id === badgeId) ?? {
      id: badgeId,
      label: badgeId
    };
    popoverDraft.tags = toggleBadgeTag(popoverDraft.tags, badge);
    renderPopover();
    return;
  }

  const removeTagBtn = targetEl.closest<HTMLElement>('[data-popover-remove-tag]');
  if (removeTagBtn) {
    syncPopoverInputsToDraft();
    const tagToRemove = removeTagBtn.getAttribute('data-popover-remove-tag') ?? '';
    popoverDraft.tags = popoverDraft.tags.filter(
      (t) => t.toLowerCase() !== tagToRemove.toLowerCase()
    );
    renderPopover();
    return;
  }

  const iconBtn = targetEl.closest<HTMLElement>('[data-popover-icon]');
  if (iconBtn) {
    syncPopoverInputsToDraft();
    popoverDraft.icon = iconBtn.getAttribute('data-popover-icon') ?? popoverDraft.icon;
    renderPopover();
    return;
  }

  const colorBtn = targetEl.closest<HTMLElement>('[data-popover-color]');
  if (colorBtn) {
    syncPopoverInputsToDraft();
    popoverDraft.color = colorBtn.getAttribute('data-popover-color') ?? '';
    renderPopover();
    return;
  }

  const actionBtn = targetEl.closest<HTMLElement>('[data-popover-action]');
  if (!actionBtn) {
    return;
  }
  const action = actionBtn.getAttribute('data-popover-action');
  if (action === 'close') {
    closeMetaPopover(true);
  } else if (action === 'addTag') {
    const tagInput = popoverEl.querySelector<HTMLInputElement>('#popoverNewTagInput');
    if (tagInput && tagInput.value.trim()) {
      addDraftTag(tagInput.value);
    }
  } else if (action === 'save') {
    syncPopoverInputsToDraft();
    const pendingTagInput = popoverEl.querySelector<HTMLInputElement>('#popoverNewTagInput');
    vscode.postMessage(
      buildMetaUpdateMessage({
        id: popoverDraft.id,
        displayName: popoverDraft.displayName,
        icon: popoverDraft.icon,
        color: popoverDraft.color,
        tags: popoverDraft.tags,
        note: popoverDraft.note,
        pendingTag: pendingTagInput?.value
      })
    );
    closeMetaPopover(true);
  }
});

popoverEl.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.id !== 'popoverColorInput' || !popoverDraft) {
    return;
  }
  popoverDraft.color = target.value;
  popoverEl
    .querySelectorAll<HTMLElement>('.popover-color-auto, .popover-color-swatch')
    .forEach((el) => el.classList.remove('is-on'));
  target.classList.add('is-on');
});

popoverEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.id === 'popoverNewTagInput') {
      event.preventDefault();
      if (target.value.trim()) {
        addDraftTag(target.value);
        popoverEl.querySelector<HTMLInputElement>('#popoverNewTagInput')?.focus();
      }
    }
  }
});

toastEl.addEventListener('click', (event) => {
  const targetEl = event.target instanceof Element ? event.target : null;
  const btn = targetEl?.closest<HTMLElement>('[data-toast-action]');
  if (!btn) {
    return;
  }
  const action = btn.getAttribute('data-toast-action');
  if (action === 'undo' && pendingUndoRecords.length > 0) {
    vscode.postMessage({ type: 'restoreProjects', records: pendingUndoRecords });
    hideToast();
  } else if (action === 'dismiss') {
    hideToast();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (popoverEl.classList.contains('is-open')) {
      event.preventDefault();
      closeMetaPopover(true);
      return;
    }
    if (state.selectedIds.size > 0) {
      event.preventDefault();
      state.selectedIds = new Set<string>();
      render();
      return;
    }
    if (state.query || state.activeTag) {
      event.preventDefault();
      state.query = '';
      state.activeTag = null;
      render();
      focusSearchInput();
    }
    return;
  }

  if (popoverEl.classList.contains('is-open')) {
    return;
  }

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const visible = getVisibleProjectIds();
    if (visible.length === 0) {
      return;
    }
    event.preventDefault();
    const curIdx = state.focusedId ? visible.indexOf(state.focusedId) : -1;
    const nextIdx =
      event.key === 'ArrowDown'
        ? curIdx < visible.length - 1
          ? curIdx + 1
          : 0
        : curIdx > 0
          ? curIdx - 1
          : visible.length - 1;
    state.focusedId = visible[nextIdx];
    updateFocusedHighlight(true);
    return;
  }

  if (event.key === 'Enter') {
    const active = document.activeElement;
    if (
      active instanceof HTMLButtonElement ||
      (active instanceof HTMLInputElement && active.type === 'checkbox')
    ) {
      return;
    }
    const visible = getVisibleProjectIds();
    if (visible.length === 0) {
      return;
    }
    const activeProjectId =
      active instanceof HTMLElement ? active.getAttribute('data-project-id') : null;
    const targetId =
      activeProjectId ??
      (state.focusedId && visible.includes(state.focusedId) ? state.focusedId : visible[0]);
    if (targetId) {
      event.preventDefault();
      const mode: OpenMode = event.ctrlKey || event.metaKey ? 'newWindow' : state.openMode;
      postOpenProject(targetId, mode);
    }
  }
});

document.addEventListener('dragstart', (event) => {
  const targetEl = event.target instanceof Element ? event.target : null;
  const card = targetEl?.closest<HTMLElement>('[data-project-id][draggable="true"]');
  if (!card || !event.dataTransfer) {
    return;
  }
  const id = card.getAttribute('data-project-id');
  if (!id) {
    return;
  }
  internalDragIds = state.selectedIds.has(id) ? [...state.selectedIds] : [id];
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-project-switcher-ids', JSON.stringify(internalDragIds));
  for (const draggedId of internalDragIds) {
    appRoot
      ?.querySelector<HTMLElement>(`[data-project-id="${CSS.escape(draggedId)}"]`)
      ?.classList.add('is-dragging');
  }
});

document.addEventListener('dragenter', (event) => {
  if (isOsFileDrag(event.dataTransfer)) {
    osDragDepth += 1;
    setOsDropVisual(true);
  }
});

document.addEventListener('dragleave', (event) => {
  if (isOsFileDrag(event.dataTransfer)) {
    osDragDepth = Math.max(0, osDragDepth - 1);
    if (osDragDepth === 0) {
      setOsDropVisual(false);
    }
  }
});

function resolveInternalDropTarget(event: DragEvent): {
  reorderCard: HTMLElement | null;
  isHorizontalCard: boolean;
  pinnedTarget: HTMLElement | null;
} {
  const targetEl = event.target instanceof Element ? event.target : null;
  const pinnedCard = targetEl?.closest<HTMLElement>('.project-card[data-pinned="true"]') ?? null;
  const listRow = targetEl?.closest<HTMLElement>('.recent-row[data-project-id]') ?? null;
  const pinnedTarget =
    targetEl?.closest<HTMLElement>(
      '#pinnedDropTarget, .pinned-grid, .pinned-list-panel, [data-drop-zone="pinned-empty"]'
    ) ?? null;
  return {
    reorderCard: pinnedCard ?? listRow,
    isHorizontalCard: Boolean(pinnedCard),
    pinnedTarget
  };
}

document.addEventListener('dragover', (event) => {
  if (isOsFileDrag(event.dataTransfer)) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
    return;
  }

  if (!internalDragIds) {
    return;
  }

  const { reorderCard, isHorizontalCard, pinnedTarget } = resolveInternalDropTarget(event);

  for (const el of Array.from(
    appRoot?.querySelectorAll('.drop-before, .drop-after, .is-pin-target') ?? []
  )) {
    el.classList.remove('drop-before', 'drop-after', 'is-pin-target');
  }

  if (reorderCard) {
    const targetId = reorderCard.getAttribute('data-project-id');
    if (targetId && !internalDragIds.includes(targetId)) {
      event.preventDefault();
      const rect = reorderCard.getBoundingClientRect();
      const isBefore = isHorizontalCard
        ? event.clientX < rect.left + rect.width / 2
        : event.clientY < rect.top + rect.height / 2;
      reorderCard.classList.add(isBefore ? 'drop-before' : 'drop-after');
    }
  } else if (pinnedTarget) {
    event.preventDefault();
    pinnedTarget.classList.add('is-pin-target');
  }
});

document.addEventListener('drop', (event) => {
  if (isOsFileDrag(event.dataTransfer)) {
    event.preventDefault();
    osDragDepth = 0;
    setOsDropVisual(false);

    const urisText =
      event.dataTransfer?.getData('text/uri-list') ||
      event.dataTransfer?.getData('text/plain') ||
      '';
    const filePaths = Array.from(event.dataTransfer?.files ?? [])
      .map((file) => (file as File & { path?: string }).path)
      .filter((p): p is string => typeof p === 'string' && p.length > 0);

    vscode.postMessage({ type: 'dropPaths', urisText, filePaths });
    return;
  }

  if (!internalDragIds) {
    return;
  }

  const draggedIds = internalDragIds;
  const { reorderCard, isHorizontalCard, pinnedTarget } = resolveInternalDropTarget(event);

  if (reorderCard) {
    event.preventDefault();
    const targetId = reorderCard.getAttribute('data-project-id');
    if (targetId && !draggedIds.includes(targetId)) {
      const rect = reorderCard.getBoundingClientRect();
      const isBefore = isHorizontalCard
        ? event.clientX < rect.left + rect.width / 2
        : event.clientY < rect.top + rect.height / 2;
      const position = isBefore ? 'before' : 'after';
      vscode.postMessage({ type: 'reorderManual', draggedIds, targetId, position });
    }
  } else if (pinnedTarget) {
    event.preventDefault();
    vscode.postMessage({
      type: 'reorderManual',
      draggedIds,
      targetId: null,
      position: 'end-of-pinned'
    });
  }

  internalDragIds = null;
  clearDragClasses();
});

document.addEventListener('dragend', () => {
  internalDragIds = null;
  osDragDepth = 0;
  setOsDropVisual(false);
  clearDragClasses();
});

window.addEventListener('message', (event: MessageEvent<HostToWebviewMessage>) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') {
    return;
  }

  switch (msg.type) {
    case 'stateSync': {
      state.items = msg.items;
      state.config = msg.config;
      state.openMode = msg.openMode;
      if (
        msg.pinnedViewMode === 'full' ||
        msg.pinnedViewMode === 'mini' ||
        msg.pinnedViewMode === 'list'
      ) {
        state.pinnedViewMode = msg.pinnedViewMode;
        vscode.setState?.({ ...(vscode.getState?.() ?? {}), pinnedViewMode: msg.pinnedViewMode });
      }
      state.configError = msg.configError;
      state.activeProjects = msg.activeProjects ?? [];
      const validIds = new Set(msg.items.map((item) => item.id));
      state.selectedIds = new Set([...state.selectedIds].filter((id) => validIds.has(id)));
      if (state.focusedId && !validIds.has(state.focusedId)) {
        state.focusedId = null;
      }
      if (state.missingNotice && !validIds.has(state.missingNotice.id)) {
        state.missingNotice = null;
      }
      document
        .querySelectorAll<HTMLElement>('.is-busy')
        .forEach((el) => el.classList.remove('is-busy'));
      render(true);
      break;
    }
    case 'dropFallback':
      state.dropNotice = msg.reason;
      render(true);
      break;
    case 'missingPath':
      state.missingNotice = { id: msg.id, path: msg.path };
      render(true);
      break;
    case 'undoToast':
      showUndoToast(msg.message, msg.records);
      break;
    case 'focusSearch':
      focusSearchInput(true);
      break;
  }
});

render(false);
focusSearchInput();
vscode.postMessage({ type: 'ready' });
