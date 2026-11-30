import {
  AutoSortMode,
  BadgeDefinition,
  BannerConfig,
  CardFieldsConfig,
  OpenMode,
  ProjectOverride,
  ProjectRecord,
  ProjectViewItem,
  SwitcherConfig,
  normalizePathKey,
  normalizeTags
} from './types';

export const LOCAL_CONFIG_FILENAMES = [
  '.project-switcher.json',
  '.vscode/project-switcher.json'
] as const;

export interface ConfigLoadResult {
  config: SwitcherConfig;
  error: string | null;
  usedFallback: boolean;
}

export interface LocalMetaLoadResult {
  meta: ProjectOverride | null;
  error: string | null;
}

export const DEFAULT_CONFIG: SwitcherConfig = {
  $schema: './switcher.schema.json',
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
  badges: [
    { id: 'Active', label: 'Active', color: '#7ED49B', icon: 'zap' },
    { id: 'Client', label: 'Client', color: '#7CB7F2', icon: 'briefcase' },
    { id: 'Experiment', label: 'Experiment', color: '#E6B84C', icon: 'flask-conical' },
    { id: 'Archive', label: 'Archive', color: '#9E9895', icon: 'archive' }
  ],
  projectOverrides: {}
};

const DEFAULT_BADGE_COLOR = '#9E9895';
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BANNER_STYLES: ReadonlySet<BannerConfig['style']> = new Set(['minimal', 'accent', 'subtle']);
const OPEN_MODES: ReadonlySet<OpenMode> = new Set(['current', 'newWindow']);
const AUTO_SORT_MODES: ReadonlySet<AutoSortMode> = new Set([
  'frequency_recency',
  'recency',
  'frequency'
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(value: unknown, fallback: string, requireNonEmpty = false): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  if (requireNonEmpty) {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  return value;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clampMaxHistory(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_CONFIG.defaults.maxHistory;
  }
  return Math.min(500, Math.max(10, Math.round(value)));
}

function parseBanner(raw: unknown): BannerConfig {
  const b = isPlainObject(raw) ? raw : {};
  const d = DEFAULT_CONFIG.banner;
  return {
    enabled: pickBool(b.enabled, d.enabled),
    title: pickString(b.title, d.title),
    subtitle: pickString(b.subtitle, d.subtitle),
    style: BANNER_STYLES.has(b.style as BannerConfig['style'])
      ? (b.style as BannerConfig['style'])
      : d.style,
    icon: pickString(b.icon, d.icon, true)
  };
}

function parseCardFields(raw: unknown): CardFieldsConfig {
  const c = isPlainObject(raw) ? raw : {};
  const d = DEFAULT_CONFIG.cardFields;
  return {
    showPath: pickBool(c.showPath, d.showPath),
    showLastOpened: pickBool(c.showLastOpened, d.showLastOpened),
    showOpenCount: pickBool(c.showOpenCount, d.showOpenCount),
    showTags: pickBool(c.showTags, d.showTags),
    showNote: pickBool(c.showNote, d.showNote),
    showOpenModeHint: pickBool(c.showOpenModeHint, d.showOpenModeHint)
  };
}

function parseBadges(raw: unknown): BadgeDefinition[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_CONFIG.badges.map((badge) => ({ ...badge }));
  }
  const result: BadgeDefinition[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) {
      continue;
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!id || !label) {
      continue;
    }
    const badge: BadgeDefinition = {
      id,
      label,
      color: pickString(item.color, DEFAULT_BADGE_COLOR, true)
    };
    if (typeof item.bgColor === 'string') {
      const bgColor = item.bgColor.trim();
      if (bgColor.length > 0) {
        badge.bgColor = bgColor;
      }
    }
    if (typeof item.icon === 'string') {
      const icon = item.icon.trim();
      if (icon.length > 0) {
        badge.icon = icon;
      }
    }
    result.push(badge);
  }
  return result;
}

function parseOverrideObject(
  rawValue: Record<string, unknown>,
  allowDescriptionAlias: boolean
): ProjectOverride {
  const override: ProjectOverride = {};
  if (typeof rawValue.displayName === 'string') {
    const trimmed = rawValue.displayName.trim();
    if (trimmed.length > 0) {
      override.displayName = trimmed;
    }
  }
  if (typeof rawValue.icon === 'string') {
    const trimmed = rawValue.icon.trim();
    if (trimmed.length > 0) {
      override.icon = trimmed;
    }
  }
  if (typeof rawValue.color === 'string') {
    const trimmed = rawValue.color.trim();
    if (trimmed.length > 0) {
      override.color = trimmed;
    }
  }
  if (Array.isArray(rawValue.tags)) {
    override.tags = normalizeTags(
      rawValue.tags.filter((tag): tag is string => typeof tag === 'string')
    );
  }
  if (typeof rawValue.note === 'string') {
    override.note = rawValue.note.trim();
  } else if (allowDescriptionAlias && typeof rawValue.description === 'string') {
    override.note = rawValue.description.trim();
  }
  return override;
}

function parseProjectOverrides(raw: unknown): Record<string, ProjectOverride> {
  if (!isPlainObject(raw)) {
    return {};
  }
  const result: Record<string, ProjectOverride> = {};
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    const key = normalizePathKey(rawKey);
    if (!key || UNSAFE_KEYS.has(key) || !isPlainObject(rawValue)) {
      continue;
    }
    result[key] = parseOverrideObject(rawValue, false);
  }
  return result;
}

/**
 * Parses per-project local metadata JSON (.project-switcher.json or .vscode/project-switcher.json) safely.
 */
export function parseLocalProjectMeta(rawText: string): LocalMetaLoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { meta: null, error: `Invalid local config JSON: ${message}` };
  }

  if (!isPlainObject(parsed)) {
    return { meta: null, error: 'Invalid local config: root JSON value must be an object.' };
  }

  return {
    meta: parseOverrideObject(parsed, true),
    error: null
  };
}

/**
 * Parses and validates switcher.config.json text, deep-merging with defaults or returning fallbackConfig on invalid root/JSON.
 */
export function parseAndValidateConfig(
  rawText: string,
  fallbackConfig: SwitcherConfig = DEFAULT_CONFIG
): ConfigLoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      config: fallbackConfig,
      error: `Invalid JSON in switcher.config.json: ${detail}`,
      usedFallback: true
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      config: fallbackConfig,
      error: 'Invalid switcher.config.json: root value must be a JSON object.',
      usedFallback: true
    };
  }

  const rawDefaults = isPlainObject(parsed.defaults) ? parsed.defaults : {};
  const d = DEFAULT_CONFIG.defaults;

  const config: SwitcherConfig = {
    $schema: pickString(parsed.$schema, DEFAULT_CONFIG.$schema ?? './switcher.schema.json', true),
    version:
      typeof parsed.version === 'number' && Number.isFinite(parsed.version)
        ? parsed.version
        : DEFAULT_CONFIG.version,
    banner: parseBanner(parsed.banner),
    defaults: {
      openMode: OPEN_MODES.has(rawDefaults.openMode as OpenMode)
        ? (rawDefaults.openMode as OpenMode)
        : d.openMode,
      autoSort: AUTO_SORT_MODES.has(rawDefaults.autoSort as AutoSortMode)
        ? (rawDefaults.autoSort as AutoSortMode)
        : d.autoSort,
      maxHistory: clampMaxHistory(rawDefaults.maxHistory),
      autoOpenPanelFromSidebar: pickBool(
        rawDefaults.autoOpenPanelFromSidebar,
        d.autoOpenPanelFromSidebar
      ),
      autoTrackOpenedWorkspaces: pickBool(
        rawDefaults.autoTrackOpenedWorkspaces,
        d.autoTrackOpenedWorkspaces
      )
    },
    defaultIcon: pickString(parsed.defaultIcon, DEFAULT_CONFIG.defaultIcon, true),
    cardFields: parseCardFields(parsed.cardFields),
    badges: parseBadges(parsed.badges),
    projectOverrides: parseProjectOverrides(parsed.projectOverrides)
  };

  return {
    config,
    error: null,
    usedFallback: false
  };
}

/**
 * Formats a timestamp into a compact relative label ('never', 'just now', '5m ago', '2h ago', '3d ago').
 */
export function formatRelativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'never';
  }
  const diffMs = Math.max(0, nowMs - timestampMs);
  if (diffMs < 60_000) {
    return 'just now';
  }
  if (diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)}m ago`;
  }
  if (diffMs < 86_400_000) {
    return `${Math.floor(diffMs / 3_600_000)}h ago`;
  }
  return `${Math.floor(diffMs / 86_400_000)}d ago`;
}

/**
 * Resolves display metadata, overrides, badges, and relative timestamps for ordered projects without re-sorting.
 */
export function buildProjectViewItems(
  orderedProjects: readonly ProjectRecord[],
  config: SwitcherConfig,
  nowMs: number = Date.now()
): ProjectViewItem[] {
  const overrideMap = new Map<string, ProjectOverride>();
  for (const [key, override] of Object.entries(config.projectOverrides)) {
    const normalized = normalizePathKey(key);
    if (normalized) {
      overrideMap.set(normalized, override);
    }
  }

  const badgeMap = new Map<string, BadgeDefinition>();
  for (const badge of config.badges) {
    const idKey = badge.id.trim().toLowerCase();
    const labelKey = badge.label.trim().toLowerCase();
    if (idKey && !badgeMap.has(idKey)) {
      badgeMap.set(idKey, badge);
    }
    if (labelKey && !badgeMap.has(labelKey)) {
      badgeMap.set(labelKey, badge);
    }
  }

  return orderedProjects.map((record) => {
    const override = overrideMap.get(normalizePathKey(record.path));
    const overriddenFields: string[] = [];
    if (override?.displayName !== undefined) {
      overriddenFields.push('displayName');
    }
    if (override?.icon !== undefined) {
      overriddenFields.push('icon');
    }
    if (override?.color !== undefined) {
      overriddenFields.push('color');
    }
    if (override?.tags !== undefined) {
      overriddenFields.push('tags');
    }
    if (override?.note !== undefined) {
      overriddenFields.push('note');
    }

    const tags = normalizeTags(override?.tags ?? record.tags);
    const badges: BadgeDefinition[] = tags.map((tag) => {
      const configured = badgeMap.get(tag.toLowerCase());
      if (configured) {
        return { ...configured };
      }
      return {
        id: tag,
        label: tag,
        color: DEFAULT_BADGE_COLOR,
        isCustom: true
      };
    });

    return {
      id: record.id,
      path: record.path,
      name: record.name,
      displayName: override?.displayName ?? record.displayName ?? record.name,
      kind: record.kind,
      pinned: record.pinned,
      manualOrder: record.manualOrder,
      openCount: record.openCount,
      lastOpenedAt: record.lastOpenedAt,
      lastOpenedLabel: formatRelativeTime(record.lastOpenedAt, nowMs),
      addedAt: record.addedAt,
      icon: override?.icon ?? record.icon ?? config.defaultIcon,
      color: override?.color ?? record.color,
      badges,
      tags,
      note: override?.note ?? record.note ?? '',
      overriddenFields
    };
  });
}
