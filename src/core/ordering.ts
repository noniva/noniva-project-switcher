import {
  AutoSortMode,
  BadgeDefinition,
  ProjectRecord,
  ProjectViewItem,
  normalizeTags
} from './types';

const MS_PER_DAY = 86_400_000;

function cloneProject(project: ProjectRecord): ProjectRecord {
  return {
    ...project,
    tags: [...project.tags]
  };
}

function compareRecencyTieBreak(a: ProjectRecord, b: ProjectRecord): number {
  if (b.lastOpenedAt !== a.lastOpenedAt) {
    return b.lastOpenedAt - a.lastOpenedAt;
  }
  return a.name.localeCompare(b.name);
}

/**
 * Sorts projects into Tier 1 (pinned, manualOrder ascending) followed by Tier 2 (unpinned, autoSort).
 */
export function sortProjects(
  projects: readonly ProjectRecord[],
  autoSort: AutoSortMode,
  nowMs: number = Date.now()
): ProjectRecord[] {
  const pinned = projects.filter((p) => p.pinned);
  const unpinned = projects.filter((p) => !p.pinned);

  pinned.sort((a, b) => {
    const aOrder = a.manualOrder ?? Number.POSITIVE_INFINITY;
    const bOrder = b.manualOrder ?? Number.POSITIVE_INFINITY;
    if (aOrder !== bOrder) {
      return aOrder - bOrder;
    }
    return compareRecencyTieBreak(a, b);
  });

  const manualUnpinned = unpinned
    .filter((p) => p.manualOrder !== null)
    .sort((a, b) => (a.manualOrder as number) - (b.manualOrder as number));
  const autoUnpinned = unpinned.filter((p) => p.manualOrder === null);

  if (autoSort === 'recency') {
    autoUnpinned.sort((a, b) => {
      if (b.lastOpenedAt !== a.lastOpenedAt) {
        return b.lastOpenedAt - a.lastOpenedAt;
      }
      if (b.openCount !== a.openCount) {
        return b.openCount - a.openCount;
      }
      return a.name.localeCompare(b.name);
    });
  } else if (autoSort === 'frequency') {
    autoUnpinned.sort((a, b) => {
      if (b.openCount !== a.openCount) {
        return b.openCount - a.openCount;
      }
      return compareRecencyTieBreak(a, b);
    });
  } else {
    const maxLogFreq = Math.max(
      1,
      ...autoUnpinned.map((p) => Math.log1p(Math.max(0, p.openCount)))
    );
    const scores = new Map<ProjectRecord, number>();
    for (const p of autoUnpinned) {
      const ageDays = Math.max(0, (nowMs - p.lastOpenedAt) / MS_PER_DAY);
      const score =
        0.55 * (Math.log1p(Math.max(0, p.openCount)) / maxLogFreq) +
        0.45 * Math.exp(-ageDays / 14);
      scores.set(p, score);
    }
    autoUnpinned.sort((a, b) => {
      const aScore = scores.get(a) ?? 0;
      const bScore = scores.get(b) ?? 0;
      if (Math.abs(aScore - bScore) > 1e-12) {
        return bScore - aScore;
      }
      return compareRecencyTieBreak(a, b);
    });
  }

  return [...pinned, ...manualUnpinned, ...autoUnpinned];
}

/**
 * Reorders dragged projects within the pinned or unpinned tier and re-indexes manualOrder 0..n-1.
 */
export function reorderManual(
  projects: readonly ProjectRecord[],
  draggedIds: readonly string[],
  targetId: string | null,
  position: 'before' | 'after' | 'end-of-pinned',
  autoSort: AutoSortMode = 'recency'
): ProjectRecord[] {
  const sorted = sortProjects(projects, autoSort);
  const draggedSet = new Set(draggedIds);
  const dragged = sorted.filter((p) => draggedSet.has(p.id));
  if (dragged.length === 0) {
    return projects.map(cloneProject);
  }

  const remainingPinned = sorted.filter((p) => p.pinned && !draggedSet.has(p.id));
  const remainingUnpinned = sorted.filter((p) => !p.pinned && !draggedSet.has(p.id));
  const targetProject = targetId !== null ? sorted.find((p) => p.id === targetId) : undefined;

  if (position !== 'end-of-pinned' && targetProject && !targetProject.pinned) {
    const targetIdx = remainingUnpinned.findIndex((p) => p.id === targetId);
    const insertIdx =
      targetIdx === -1
        ? remainingUnpinned.length
        : position === 'before'
          ? targetIdx
          : targetIdx + 1;

    const nextUnpinned = [
      ...remainingUnpinned.slice(0, insertIdx),
      ...dragged,
      ...remainingUnpinned.slice(insertIdx)
    ].map((p, index) => ({
      ...cloneProject(p),
      pinned: false,
      manualOrder: index
    }));

    return [...remainingPinned.map(cloneProject), ...nextUnpinned];
  }

  let insertIdx = remainingPinned.length;
  if (position !== 'end-of-pinned' && targetId !== null) {
    const targetIdx = remainingPinned.findIndex((p) => p.id === targetId);
    if (targetIdx !== -1) {
      insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    }
  }

  const nextPinned = [
    ...remainingPinned.slice(0, insertIdx),
    ...dragged,
    ...remainingPinned.slice(insertIdx)
  ].map((p, index) => ({
    ...cloneProject(p),
    pinned: true,
    manualOrder: index
  }));

  return [...nextPinned, ...remainingUnpinned.map(cloneProject)];
}

/**
 * Filters view items by case-insensitive active tag and whitespace-split query tokens, preserving order.
 */
export function filterProjects(
  items: readonly ProjectViewItem[],
  query: string,
  activeTag: string | null
): ProjectViewItem[] {
  const trimmedQuery = query.trim().toLowerCase();
  const tokens = trimmedQuery ? trimmedQuery.split(/\s+/) : [];
  const normalizedTag = activeTag ? activeTag.trim().toLowerCase() : '';

  if (tokens.length === 0 && !normalizedTag) {
    return [...items];
  }

  return items.filter((item) => {
    if (normalizedTag) {
      const hasTag =
        item.tags.some((t) => t.trim().toLowerCase() === normalizedTag) ||
        item.badges.some(
          (b) =>
            b.id.trim().toLowerCase() === normalizedTag ||
            b.label.trim().toLowerCase() === normalizedTag
        );
      if (!hasTag) {
        return false;
      }
    }

    if (tokens.length === 0) {
      return true;
    }

    const fields = [
      item.displayName,
      item.name,
      item.path,
      item.note,
      ...item.tags,
      ...item.badges.flatMap((b) => [b.id, b.label])
    ].map((value) => value.toLowerCase());

    return tokens.every((token) => fields.some((field) => field.includes(token)));
  });
}

/**
 * Builds the filter bar tag list: configured badges first, followed by deduplicated ad-hoc item tags.
 */
export function collectFilterTags(
  items: readonly ProjectViewItem[],
  configuredBadges: readonly BadgeDefinition[]
): BadgeDefinition[] {
  const seen = new Set<string>();
  const result: BadgeDefinition[] = [];

  for (const badge of configuredBadges) {
    const idKey = badge.id.trim().toLowerCase();
    const labelKey = badge.label.trim().toLowerCase();
    if ((idKey && seen.has(idKey)) || (labelKey && seen.has(labelKey))) {
      continue;
    }
    if (idKey) {
      seen.add(idKey);
    }
    if (labelKey) {
      seen.add(labelKey);
    }
    result.push({ ...badge });
  }

  const adHocTags = normalizeTags(items.flatMap((item) => item.tags));
  for (const tag of adHocTags) {
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({
      id: tag,
      label: tag,
      color: '#9E9895',
      isCustom: true
    });
  }

  return result;
}
