import {
  type ActiveProjectInfo,
  type BadgeDefinition,
  type OpenMode,
  type PinnedViewMode,
  type ProjectViewItem,
  type SwitcherConfig,
  type WebviewToHostMessage,
  normalizeTags
} from '../core/types';
import { collectFilterTags, filterProjects } from '../core/ordering';
import { escapeHtml, renderIconSvg } from './icons';

export { escapeHtml, type PinnedViewMode };

export type DeckTab = 'search' | 'import';

export interface RenderState {
  items: readonly ProjectViewItem[];
  config: SwitcherConfig;
  openMode: OpenMode;
  deckTab?: DeckTab;
  pinnedViewMode?: PinnedViewMode;
  tagsExpanded?: boolean;
  query: string;
  activeTag: string | null;
  selectedIds: ReadonlySet<string>;
  focusedId: string | null;
  configError: string | null;
  dropNotice: string | null;
  missingNotice: { id: string; path: string } | null;
  activeProjects?: readonly ActiveProjectInfo[];
  brandIconUri?: string;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_RE = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;
const VAR_COLOR_RE = /^var\(--[a-zA-Z0-9-]+\)$/;

function safeColor(value: string | undefined, fallback: string): string {
  if (!value) {
    return fallback;
  }
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed) || RGB_COLOR_RE.test(trimmed) || VAR_COLOR_RE.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

const DATA_IMAGE_URI_RE =
  /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

function safeIconDataUri(uri: string | undefined): string | null {
  if (!uri) {
    return null;
  }
  const trimmed = uri.trim();
  return DATA_IMAGE_URI_RE.test(trimmed) ? trimmed : null;
}

function safeBrandIconUri(uri: string | undefined): string | null {
  if (!uri) {
    return null;
  }
  const trimmed = uri.trim();
  if (/^(https:\/\/|vscode-webview:\/\/)/i.test(trimmed) || DATA_IMAGE_URI_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function renderBrandMarkHtml(brandIconUri: string | undefined): string {
  const safeUri = safeBrandIconUri(brandIconUri);
  if (safeUri) {
    return `<span class="brand-mark has-img" aria-hidden="true"><img class="brand-mark-img" src="${escapeHtml(safeUri)}" alt="" /></span>`;
  }
  return `<span class="brand-mark" aria-hidden="true"><svg class="icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="11" rx="2"/><rect x="3" y="16" width="8" height="5" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5" fill="currentColor"/><rect x="13" y="10" width="8" height="11" rx="2"/></svg></span>`;
}

function renderProjectIconBoxHtml(
  item: Pick<ProjectViewItem, 'icon' | 'iconDataUri'>,
  defaultIcon: string,
  svgSize: number
): string {
  const dataUri = safeIconDataUri(item.iconDataUri);
  if (dataUri) {
    return `<span class="proj-icon-box has-img" aria-hidden="true"><img class="proj-icon-img" src="${dataUri}" alt="" /></span>`;
  }
  const iconName = item.icon || defaultIcon;
  return `<span class="proj-icon-box" aria-hidden="true">${renderIconSvg(iconName, svgSize)}</span>`;
}

function collectItemDisplayBadges(item: ProjectViewItem): BadgeDefinition[] {
  const seen = new Set<string>();
  const result: BadgeDefinition[] = [];
  for (const badge of item.badges) {
    const idKey = badge.id.trim().toLowerCase();
    const labelKey = badge.label.trim().toLowerCase();
    if (idKey) {
      seen.add(idKey);
    }
    if (labelKey) {
      seen.add(labelKey);
    }
    result.push(badge);
  }
  for (const tag of item.tags) {
    const trimmed = tag.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({
      id: trimmed,
      label: trimmed,
      color: '#9E9895',
      isCustom: true
    });
  }
  return result;
}

function renderBadgesHtml(item: ProjectViewItem, showTags: boolean): string {
  if (!showTags) {
    return '';
  }
  const badges = collectItemDisplayBadges(item);
  if (badges.length === 0) {
    return '';
  }
  const pills = badges
    .map((badge) => {
      const color = safeColor(badge.color, '#9E9895');
      const bgStyle = badge.bgColor ? `; --badge-bg: ${safeColor(badge.bgColor, 'transparent')}` : '';
      const iconHtml = badge.icon ? renderIconSvg(badge.icon, 12) : '';
      return `<span class="badge" style="--badge-color: ${color}${bgStyle}">${iconHtml}<span>${escapeHtml(badge.label)}</span></span>`;
    })
    .join('');
  return `<div class="badges-wrap">${pills}</div>`;
}

function renderQuickActionsHtml(item: ProjectViewItem, openMode: OpenMode): string {
  const safeId = escapeHtml(item.id);
  const altMode: OpenMode = openMode === 'current' ? 'newWindow' : 'current';
  const altLabel = altMode === 'newWindow' ? 'Open in New Window' : 'Open in Current Window';
  const altIcon = altMode === 'newWindow' ? 'external-link' : 'app-window';
  const pinLabel = item.pinned ? 'Unpin' : 'Pin';
  const pinClass = item.pinned ? 'icon-btn is-pinned' : 'icon-btn';

  return (
    `<div class="quick-actions">` +
    `<button type="button" class="icon-btn" data-action="openProjectMode" data-project-id="${safeId}" data-open-mode="${altMode}" aria-label="${altLabel}" title="${altLabel}">${renderIconSvg(altIcon, 15)}</button>` +
    `<button type="button" class="icon-btn" data-action="copyPath" data-project-id="${safeId}" aria-label="Copy Path" title="Copy Path">${renderIconSvg('copy', 15)}</button>` +
    `<button type="button" class="${pinClass}" data-action="togglePin" data-project-id="${safeId}" data-pinned="${item.pinned ? 'false' : 'true'}" aria-label="${pinLabel}" title="${pinLabel}">${renderIconSvg('pin', 15)}</button>` +
    `<button type="button" class="icon-btn" data-action="editMeta" data-project-id="${safeId}" aria-label="Edit Meta" title="Edit Meta">${renderIconSvg('pencil', 15)}</button>` +
    `<button type="button" class="icon-btn is-danger" data-action="removeProject" data-project-id="${safeId}" aria-label="Remove" title="Remove from list">${renderIconSvg('x', 15)}</button>` +
    `</div>`
  );
}

function renderStatsText(item: ProjectViewItem, config: SwitcherConfig): string {
  const parts: string[] = [];
  if (config.cardFields.showOpenCount) {
    parts.push(`${item.openCount} ${item.openCount === 1 ? 'open' : 'opens'}`);
  }
  if (config.cardFields.showLastOpened && item.lastOpenedLabel) {
    parts.push(escapeHtml(item.lastOpenedLabel));
  }
  return parts.join(' &middot; ');
}

function isActiveProject(itemId: string, activeProjects: readonly ActiveProjectInfo[] | undefined): boolean {
  return Boolean(activeProjects?.some((project) => project.id === itemId));
}

function renderCurrentPillHtml(isCurrent: boolean): string {
  if (!isCurrent) {
    return '';
  }
  return `<span class="current-pill" title="Currently open in this window"><span class="pill-dot dot-active" aria-hidden="true"></span><span>Open</span></span>`;
}

function renderPinnedCardHtml(
  item: ProjectViewItem,
  state: RenderState,
  mode: 'full' | 'mini' = 'full'
): string {
  const isMini = mode === 'mini';
  const safeId = escapeHtml(item.id);
  const safeName = escapeHtml(item.displayName);
  const safePath = escapeHtml(item.path);
  const isSelected = state.selectedIds.has(item.id);
  const isFocused = state.focusedId === item.id;
  const isCurrent = isActiveProject(item.id, state.activeProjects);
  const accent = safeColor(item.color || item.badges[0]?.color, 'var(--ember)');
  const classes = [
    'project-card',
    isMini ? 'is-mini' : '',
    isCurrent ? 'is-current' : '',
    isSelected ? 'is-selected' : '',
    isFocused ? 'is-kbd-focus' : ''
  ]
    .filter(Boolean)
    .join(' ');

  const pathHtml =
    !isMini && state.config.cardFields.showPath
      ? `<span class="card-path" title="${safePath}">${safePath}</span>`
      : '';
  const noteHtml =
    !isMini && state.config.cardFields.showNote && item.note
      ? `<p class="card-note" title="${escapeHtml(item.note)}">${escapeHtml(item.note)}</p>`
      : '';
  const badgesHtml = isMini ? '' : renderBadgesHtml(item, state.config.cardFields.showTags);
  const statsHtml = isMini ? '' : renderStatsText(item, state.config);
  const footerStatsHtml = statsHtml ? `<span class="stats-meta tabular">${statsHtml}</span>` : '';

  return (
    `<article class="${classes}" style="--card-accent: ${accent}" data-project-id="${safeId}" data-pinned="true" draggable="true" tabindex="0">` +
    `<div class="card-top">` +
    `<div class="card-identity">` +
    `<span class="grip" aria-hidden="true">${renderIconSvg('grip-vertical', 14)}</span>` +
    renderProjectIconBoxHtml(item, state.config.defaultIcon, isMini ? 42 : 20) +
    `<div class="card-title-group">` +
    `<div class="card-name-row"><span class="card-name" title="${safeName}">${safeName}</span>${renderCurrentPillHtml(isCurrent)}</div>` +
    pathHtml +
    `</div>` +
    `</div>` +
    `<input type="checkbox" class="select-check" data-action="toggleSelect" data-project-id="${safeId}"${isSelected ? ' checked' : ''} aria-label="Select ${safeName}" />` +
    `</div>` +
    noteHtml +
    badgesHtml +
    `<div class="card-footer">` +
    footerStatsHtml +
    renderQuickActionsHtml(item, state.openMode) +
    `</div>` +
    `</article>`
  );
}

function renderRecentRowHtml(item: ProjectViewItem, state: RenderState): string {
  const safeId = escapeHtml(item.id);
  const safeName = escapeHtml(item.displayName);
  const safePath = escapeHtml(item.path);
  const isSelected = state.selectedIds.has(item.id);
  const isFocused = state.focusedId === item.id;
  const isCurrent = isActiveProject(item.id, state.activeProjects);
  const accent = safeColor(item.color || item.badges[0]?.color, 'var(--ember)');
  const classes = [
    'recent-row',
    isCurrent ? 'is-current' : '',
    isSelected ? 'is-selected' : '',
    isFocused ? 'is-kbd-focus' : ''
  ]
    .filter(Boolean)
    .join(' ');

  const titleTooltip = item.note ? `${item.displayName} — ${item.note}` : item.displayName;
  const pathHtml = state.config.cardFields.showPath
    ? `<span class="card-path" title="${safePath}">${safePath}</span>`
    : '';
  const badgesHtml = renderBadgesHtml(item, state.config.cardFields.showTags);
  const openCountHtml = state.config.cardFields.showOpenCount
    ? `<span class="activity-pill tabular">${item.openCount} ${item.openCount === 1 ? 'open' : 'opens'}</span>`
    : '';
  const lastOpenedHtml =
    state.config.cardFields.showLastOpened && item.lastOpenedLabel
      ? `<span class="activity-pill tabular">${escapeHtml(item.lastOpenedLabel)}</span>`
      : '';

  return (
    `<div class="${classes}" style="--card-accent: ${accent}" data-project-id="${safeId}" data-pinned="${item.pinned ? 'true' : 'false'}" draggable="true" tabindex="0" role="listitem">` +
    `<span class="grip" aria-hidden="true">${renderIconSvg('grip-vertical', 14)}</span>` +
    `<input type="checkbox" class="select-check" data-action="toggleSelect" data-project-id="${safeId}"${isSelected ? ' checked' : ''} aria-label="Select ${safeName}" />` +
    `<div class="recent-body">` +
    `<div class="recent-line-top">` +
    `<div class="recent-head-left">` +
    renderProjectIconBoxHtml(item, state.config.defaultIcon, 14) +
    `<span class="card-name" title="${escapeHtml(titleTooltip)}">${safeName}</span>` +
    renderCurrentPillHtml(isCurrent) +
    `</div>` +
    `<div class="recent-top-right">` +
    badgesHtml +
    `<div class="recent-col-stats">${openCountHtml}${lastOpenedHtml}</div>` +
    `</div>` +
    `</div>` +
    `<div class="recent-line-bottom">` +
    pathHtml +
    `<div class="recent-col-actions">${renderQuickActionsHtml(item, state.openMode)}</div>` +
    `</div>` +
    `</div>` +
    `</div>`
  );
}

function renderBannersHtml(state: RenderState): string {
  const banners: string[] = [];

  if (state.configError) {
    banners.push(
      `<div class="banner" role="status">` +
        `<div class="banner-left">${renderIconSvg('alert-triangle', 16)}<span>Using last valid config &mdash; ${escapeHtml(state.configError)}</span></div>` +
        `<div class="banner-actions">` +
        `<button type="button" class="btn-ghost" data-action="openConfig">Open Config</button>` +
        `<button type="button" class="icon-btn" data-action="dismissConfigError" aria-label="Dismiss config warning">${renderIconSvg('x', 15)}</button>` +
        `</div>` +
        `</div>`
    );
  }

  if (state.dropNotice) {
    banners.push(
      `<div class="banner" role="status">` +
        `<div class="banner-left">${renderIconSvg('alert-triangle', 16)}<span>${escapeHtml(state.dropNotice)}</span></div>` +
        `<div class="banner-actions">` +
        `<button type="button" class="btn-ghost" data-action="addFolders">Select Folders...</button>` +
        `<button type="button" class="icon-btn" data-action="dismissDropNotice" aria-label="Dismiss drop notice">${renderIconSvg('x', 15)}</button>` +
        `</div>` +
        `</div>`
    );
  }

  if (state.missingNotice) {
    const safeId = escapeHtml(state.missingNotice.id);
    const safePath = escapeHtml(state.missingNotice.path);
    banners.push(
      `<div class="banner is-danger" role="alert">` +
        `<div class="banner-left">${renderIconSvg('alert-triangle', 16)}<span>Project path does not exist on disk: <code>${safePath}</code></span></div>` +
        `<div class="banner-actions">` +
        `<button type="button" class="btn-ghost" data-action="removeMissing" data-project-id="${safeId}">Remove from List</button>` +
        `<button type="button" class="btn-ghost" data-action="locateMissing" data-project-id="${safeId}">Locate Folder...</button>` +
        `<button type="button" class="icon-btn" data-action="dismissMissingNotice" aria-label="Dismiss missing path notice">${renderIconSvg('x', 15)}</button>` +
        `</div>` +
        `</div>`
    );
  }

  return banners.join('');
}

function renderFilterPillsHtml(state: RenderState): string {
  const tags = collectFilterTags(state.items, state.config.badges);
  const activeLower = state.activeTag ? state.activeTag.trim().toLowerCase() : null;
  const allPressed = activeLower === null ? 'true' : 'false';

  const pills = [
    `<button type="button" class="filter-pill" data-action="filterTag" data-tag="" aria-pressed="${allPressed}"><span>All</span></button>`
  ];

  for (const tag of tags) {
    const tagKey = tag.id.trim().toLowerCase();
    const isPressed = activeLower === tagKey;
    const dotColor = safeColor(tag.color, '#9E9895');
    pills.push(
      `<button type="button" class="filter-pill" data-action="filterTag" data-tag="${escapeHtml(tag.id)}" aria-pressed="${isPressed ? 'true' : 'false'}">` +
        `<span class="pill-dot" style="--dot-color: ${dotColor}" aria-hidden="true"></span>` +
        `<span>${escapeHtml(tag.label)}</span>` +
        `</button>`
    );
  }

  return pills.join('');
}

function renderFilterBarHtml(state: RenderState): string {
  const tags = collectFilterTags(state.items, state.config.badges);
  const pillsHtml = renderFilterPillsHtml(state);
  const expanded = Boolean(state.tagsExpanded);
  const rowClass = expanded ? 'pills-row is-expanded' : 'pills-row';
  const toggleBtnHtml =
    tags.length > 4
      ? `<button type="button" class="pill-toggle" data-action="toggleTagsExpanded" aria-expanded="${expanded ? 'true' : 'false'}"><span>${expanded ? 'Less' : 'More'}</span>${renderIconSvg('chevron-down', 13)}</button>`
      : '';

  return (
    `<div class="${rowClass}" role="group" aria-label="Filter by tag">${pillsHtml}</div>` +
    toggleBtnHtml
  );
}

function renderDeckStatsHtml(state: RenderState): string {
  const pinnedCount = state.items.filter((item) => item.pinned).length;
  const totalOpens = state.items.reduce((sum, item) => sum + item.openCount, 0);

  return (
    `<span class="deck-stat-item tabular"><span class="pill-dot dot-client" aria-hidden="true"></span><strong>${state.items.length}</strong> Projects</span>` +
    `<span class="deck-stat-sep" aria-hidden="true">&middot;</span>` +
    `<span class="deck-stat-item tabular"><span class="pill-dot dot-amber" aria-hidden="true"></span><strong>${pinnedCount}</strong> Pinned</span>` +
    `<span class="deck-stat-sep" aria-hidden="true">&middot;</span>` +
    `<span class="deck-stat-item tabular"><span class="pill-dot dot-active" aria-hidden="true"></span><strong>${totalOpens}</strong> Opens</span>`
  );
}

function renderResultsHtml(state: RenderState): string {
  const filtered = filterProjects(state.items, state.query, state.activeTag);
  const pinnedItems = filtered.filter((item) => item.pinned);
  const recentItems = filtered.filter((item) => !item.pinned);

  const batchClass = state.selectedIds.size > 0 ? 'batch-bar is-visible' : 'batch-bar';
  const batchBarHtml =
    `<div class="${batchClass}" role="region" aria-label="Selected projects actions">` +
    `<strong class="tabular">${state.selectedIds.size} selected</strong>` +
    `<div class="batch-actions">` +
    `<button type="button" class="btn-ghost" data-action="batchPin">Pin</button>` +
    `<button type="button" class="btn-ghost" data-action="batchUnpin">Unpin</button>` +
    `<button type="button" class="btn-ghost" data-action="batchRemove">Remove</button>` +
    `<button type="button" class="btn-ghost" data-action="clearSelection">Clear</button>` +
    `</div>` +
    `</div>`;

  if (state.items.length === 0) {
    return (
      batchBarHtml +
      `<div class="empty-state">` +
      renderIconSvg('layers', 24) +
      `<h3>No projects tracked yet</h3>` +
      `<p>Add folders, drop workspaces here, or open a project in VS Code to start building your list.</p>` +
      `<button type="button" class="btn-porcelain" data-action="addFolders">Select Project Folders...</button>` +
      `</div>`
    );
  }

  if (filtered.length === 0) {
    const queryLabel = state.query.trim()
      ? `No workspaces match &quot;${escapeHtml(state.query.trim())}&quot;.`
      : 'No workspaces match the active filter.';
    return (
      batchBarHtml +
      `<div class="empty-state">` +
      renderIconSvg('search', 24) +
      `<h3>No matching workspaces</h3>` +
      `<p>${queryLabel}</p>` +
      `<button type="button" class="btn-porcelain" data-action="clearFilters">Clear Filters</button>` +
      `</div>`
    );
  }

  const pinnedViewMode: PinnedViewMode = state.pinnedViewMode ?? 'full';
  const pinnedBodyHtml =
    pinnedItems.length === 0
      ? `<div class="pinned-drop-placeholder" data-drop-zone="pinned-empty">Drag a recent row here or click Pin to keep workspaces at the top.</div>`
      : pinnedViewMode === 'list'
        ? `<div class="recent-panel pinned-list-panel"><div class="recent-list" role="list">${pinnedItems.map((item) => renderRecentRowHtml(item, state)).join('')}</div></div>`
        : `<div class="pinned-grid${pinnedViewMode === 'mini' ? ' is-mini' : ''}">${pinnedItems.map((item) => renderPinnedCardHtml(item, state, pinnedViewMode)).join('')}</div>`;

  const pinnedViewSwitcherHtml =
    `<div class="segmented" role="group" aria-label="Pinned projects view">` +
    `<button type="button" class="seg-btn" data-action="setPinnedView" data-view="full" title="Full Card" aria-pressed="${pinnedViewMode === 'full' ? 'true' : 'false'}">Full</button>` +
    `<button type="button" class="seg-btn" data-action="setPinnedView" data-view="mini" title="Mini Card" aria-pressed="${pinnedViewMode === 'mini' ? 'true' : 'false'}">Mini</button>` +
    `<button type="button" class="seg-btn" data-action="setPinnedView" data-view="list" title="List" aria-pressed="${pinnedViewMode === 'list' ? 'true' : 'false'}">List</button>` +
    `</div>`;

  const pinnedSectionHtml =
    `<section aria-label="Pinned and manual order projects">` +
    `<div class="section-head" id="pinnedDropTarget" data-drop-zone="pinned">` +
    `<div class="section-title-wrap">` +
    `<h2 class="section-title">Pinned &amp; Manual Order</h2>` +
    `<span class="section-hint">Drag cards to reorder &mdash; or drop a recent row here to pin</span>` +
    `</div>` +
    pinnedViewSwitcherHtml +
    `</div>` +
    pinnedBodyHtml +
    `</section>`;

  const recentSectionHtml =
    recentItems.length > 0
      ? `<section class="recent-panel" aria-label="Recent and frequent projects">` +
        `<div class="recent-panel-head">` +
        `<div class="section-title-wrap">` +
        `<h2 class="section-title">Recent &amp; Frequent</h2>` +
        `<span class="section-count tabular">${recentItems.length}</span>` +
        `</div>` +
        `<span class="section-hint">Auto-sorted (${escapeHtml(state.config.defaults.autoSort.replace('_', ' & '))})</span>` +
        `</div>` +
        `<div class="recent-list" role="list">${recentItems.map((item) => renderRecentRowHtml(item, state)).join('')}</div>` +
        `</section>`
      : '';

  return batchBarHtml + pinnedSectionHtml + recentSectionHtml;
}

export function toggleBadgeTag(
  tags: readonly string[],
  badge: Pick<BadgeDefinition, 'id' | 'label'>
): string[] {
  const idKey = badge.id.trim().toLowerCase();
  const labelKey = badge.label.trim().toLowerCase();
  const hasMatch = tags.some((t) => {
    const k = t.trim().toLowerCase();
    return (idKey && k === idKey) || (labelKey && k === labelKey);
  });
  if (hasMatch) {
    return tags.filter((t) => {
      const k = t.trim().toLowerCase();
      return !(idKey && k === idKey) && !(labelKey && k === labelKey);
    });
  }
  return normalizeTags([...tags, badge.id]);
}

export function buildMetaUpdateMessage(input: {
  id: string;
  displayName: string;
  icon: string;
  color?: string;
  tags: readonly string[];
  note: string;
  pendingTag?: string;
}): Extract<WebviewToHostMessage, { type: 'updateProjectMeta' }> {
  const tags = input.pendingTag?.trim()
    ? normalizeTags([...input.tags, input.pendingTag])
    : normalizeTags(input.tags);
  return {
    type: 'updateProjectMeta',
    id: input.id,
    displayName: input.displayName.trim(),
    icon: input.icon || undefined,
    color: (input.color ?? '').trim(),
    tags,
    note: input.note.trim()
  };
}

export function renderAppHtml(state: RenderState): string {
  const { banner, cardFields } = state.config;
  const activeTab: DeckTab = state.deckTab ?? 'search';
  const heroStyleClass = `hero-card hero-style-${banner.style}`;
  const activeProjects = state.activeProjects ?? [];
  const primaryActiveItem =
    activeProjects.length > 0
      ? state.items.find((item) => item.id === activeProjects[0].id)
      : undefined;
  const activeAccent = safeColor(
    primaryActiveItem?.color || primaryActiveItem?.badges[0]?.color,
    'var(--ember)'
  );
  const heroHeadingHtml =
    activeProjects.length > 0
      ? `<h2 class="hero-heading" title="${escapeHtml(activeProjects.map((p) => `${p.name} (${p.path})`).join('\n'))}">` +
        `<span class="hero-heading-live" style="--card-accent: ${activeAccent}">` +
        `<span class="pill-dot dot-active" aria-hidden="true"></span>` +
        renderProjectIconBoxHtml(
          primaryActiveItem ?? { icon: state.config.defaultIcon },
          state.config.defaultIcon,
          17
        ) +
        `<span>${escapeHtml(activeProjects.map((p) => p.name).join(', '))}</span></span></h2>`
      : `<h2 class="hero-heading">${escapeHtml(banner.title)}</h2>`;
  const heroHeaderHtml = banner.enabled
    ? `<div class="hero-header" data-region="hero-header">` +
      `<div>${heroHeadingHtml}<p class="hero-sub">${escapeHtml(banner.subtitle)}</p></div>` +
      `</div>`
    : `<div class="hero-header" data-region="hero-header"></div>`;
  const kbdHintsHtml = cardFields.showOpenModeHint
    ? `<div class="kbd-hints" aria-hidden="true"><span class="kbd">Enter</span><span class="kbd">Ctrl+Enter</span></div>`
    : '';
  const kbdHintsSlotHtml = `<span class="kbd-hints-slot" data-region="kbd-hints">${kbdHintsHtml}</span>`;

  const deckBodyHtml =
    activeTab === 'import'
      ? `<div class="import-tab-head">` +
        `<div class="import-tab-title">${renderIconSvg('upload', 16)}<span>Multi-Project Import</span></div>` +
        `<span class="kbd">.code-workspace</span>` +
        `</div>` +
        `<div class="dropzone" id="dropzone" data-drop-zone="os">` +
        `<div class="dropzone-copy"><span class="dropzone-title">Drop folders or .code-workspace files here</span><span class="dropzone-sub">Adds directly to your tracked list without scanning your disk</span></div>` +
        `<button type="button" class="btn-porcelain" data-action="addFolders">Browse...</button>` +
        `</div>`
      : heroHeaderHtml +
        `<div class="search-wrap">` +
        renderIconSvg('search', 16) +
        `<input id="searchInput" type="search" value="${escapeHtml(state.query)}" placeholder="Filter by name, path, tag, or note..." autocomplete="off" aria-label="Filter projects" />` +
        kbdHintsSlotHtml +
        `</div>` +
        `<div class="pills-bar" data-region="pills">${renderFilterBarHtml(state)}</div>`;

  return (
    `<div class="workbench">` +
    `<main class="main">` +
    `<header class="topbar">` +
    `<div class="topbar-brand">` +
    renderBrandMarkHtml(state.brandIconUri) +
    `<h1 class="topbar-title">Noniva Project Switcher</h1>` +
    `</div>` +
    `<div class="topbar-right" data-region="topbar-mode">` +
    `<div class="segmented" role="group" aria-label="Default open mode">` +
    `<button type="button" class="seg-btn" data-action="setOpenMode" data-open-mode="current" aria-pressed="${state.openMode === 'current' ? 'true' : 'false'}">Current Window</button>` +
    `<button type="button" class="seg-btn" data-action="setOpenMode" data-open-mode="newWindow" aria-pressed="${state.openMode === 'newWindow' ? 'true' : 'false'}">New Window</button>` +
    `</div>` +
    `<button type="button" class="btn-porcelain" data-action="addFolders">${renderIconSvg('plus', 14)}<span>Add Folders</span></button>` +
    `<button type="button" class="btn-ghost" data-action="refreshLocalMeta" aria-label="Refresh Local Project Metadata" title="Reload config and scan .project-switcher.json across all projects">${renderIconSvg('refresh-cw', 14)}<span>Refresh</span></button>` +
    `<button type="button" class="btn-ghost" data-action="openConfig">${renderIconSvg('settings', 14)}<span>Edit Form</span></button>` +
    `</div>` +
    `</header>` +
    `<div class="banners-stack" data-region="banners">${renderBannersHtml(state)}</div>` +
    `<section class="bento-top" aria-label="Workspace Command Deck">` +
    `<div class="${heroStyleClass}">` +
    `<div class="hero-inner">` +
    `<div class="deck-top">` +
    `<div class="deck-top-left">` +
    `<div class="hero-kicker">${renderIconSvg(banner.icon || 'layers', 15)}<span>Workspace Command Deck</span></div>` +
    `<div class="deck-stats-chip" data-region="stats" aria-label="Workspace summary">${renderDeckStatsHtml(state)}</div>` +
    `</div>` +
    `<div class="segmented" role="tablist" data-region="deck-tabs" aria-label="Command Deck view">` +
    `<button type="button" role="tab" class="seg-btn" data-action="setDeckTab" data-deck-tab="search" aria-selected="${activeTab === 'search' ? 'true' : 'false'}" aria-pressed="${activeTab === 'search' ? 'true' : 'false'}">Search &amp; Filter</button>` +
    `<button type="button" role="tab" class="seg-btn" data-action="setDeckTab" data-deck-tab="import" aria-selected="${activeTab === 'import' ? 'true' : 'false'}" aria-pressed="${activeTab === 'import' ? 'true' : 'false'}">Import Projects</button>` +
    `</div>` +
    `</div>` +
    `<div class="deck-body" data-region="deck-body">${deckBodyHtml}</div>` +
    `</div>` +
    `</div>` +
    `</section>` +
    `<div class="main-results" data-region="results">${renderResultsHtml(state)}</div>` +
    `</main>` +
    `<div class="panel-drop-overlay" id="panelDropOverlay" aria-hidden="true">${renderIconSvg('upload', 28)}<strong>Drop folders or .code-workspace files to add</strong></div>` +
    `</div>`
  );
}
