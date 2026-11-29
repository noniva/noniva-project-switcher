---
name: Noniva Project Switcher
description: Warm-dark matte bento dashboard for instant VS Code workspace switching.
colors:
  canvas-dark: "#232122"
  rail-dark: "#141314"
  surface-dark: "#333031"
  surface-hover-dark: "#3E3B3C"
  border-subtle: "#474344"
  ink-primary: "#F4F2F0"
  ink-secondary: "#B8B2AE"
  cta-porcelain: "#F7F5F3"
  cta-ink: "#141314"
  accent-ember: "#EB6325"
  accent-amber: "#E6B84C"
  badge-active: "#7ED49B"
  badge-client: "#7CB7F2"
  badge-experiment: "#E6B84C"
  badge-archive: "#9E9895"
  canvas-light: "#F6F6F7"
  surface-light: "#FFFFFF"
  ink-light-primary: "#181718"
  ink-light-secondary: "#5A5655"
  accent-light-ember: "#C94A12"
typography:
  display:
    fontFamily: "\"Inter\", \"Segoe UI\", system-ui, -apple-system, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "\"Inter\", \"Segoe UI\", system-ui, -apple-system, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  title:
    fontFamily: "\"Inter\", \"Segoe UI\", system-ui, -apple-system, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "\"Inter\", \"Segoe UI\", system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "\"Inter\", \"Segoe UI\", system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.02em"
  mono:
    fontFamily: "\"JetBrains Mono\", \"Cascadia Code\", Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  rail: "16px"
  panel: "20px"
  card: "16px"
  row: "12px"
  pill: "9999px"
  control: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.cta-porcelain}"
    textColor: "{colors.cta-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "8px 18px"
  button-primary-hover:
    backgroundColor: "{colors.ink-primary}"
    textColor: "{colors.cta-ink}"
  card-pinned:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.card}"
    padding: "16px"
  row-recent:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.row}"
    padding: "12px 16px"
  input-search:
    backgroundColor: "{colors.rail-dark}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.control}"
    padding: "10px 14px"
  badge-pill:
    backgroundColor: "{colors.surface-hover-dark}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
---

<!-- SEED: anchored to uploaded visual reference; re-run /impeccable document once implementation code exists to extract live tokens and generate .impeccable/design.json. -->

# Design System: Noniva Project Switcher

## 1. Overview

**Creative North Star: "The Tactile Espresso Workbench"**

Noniva Project Switcher uses a **Hybrid Bento** architecture tuned for fast workspace scanning and multi-window launching. On the left edge sits a slim dark icon rail (`rail-dark`, 56px wide at desktop) providing one-click access to Dashboard home, Add Folders, Form Config, and Reload Config. The main workbench opens onto a warm-dark matte canvas (`canvas-dark`) split into an asymmetric top bento zone (a 64%-width Hero Banner housing instant search, tag filter pills, and a frosted summary strip alongside a 36%-width stack for the OS Dropzone and Last-Opened Spotlight), a middle tier of draggable Pinned project cards, and a lower tier of structured Recent & Frequent rows.

Depth is built through quiet tonal steps between matte charcoal layers (`#141314` -> `#232122` -> `#333031` -> `#3E3B3C`) and hairline borders (`1px solid rgba(255, 248, 240, 0.08)`), reserving warm ember radial glow strictly for the Hero Banner focal zone. When VS Code runs under a light or high-contrast-light theme (`body.vscode-light`, `body.vscode-high-contrast-light`), the entire workbench switches cleanly to a neutral off-white fallback (`#F6F6F7` canvas, `#FFFFFF` elevated cards) rather than warm cream or beige.

This system explicitly rejects generic noisy SaaS dashboards, uniform identical card grids, hero-metric gradient cliches, decorative glassmorphism, raw Unicode emojis, unstyled default HTML inputs, jarring neon/purple gradients, and modal-heavy editing flows.

**Key Characteristics:**
- Hybrid Bento spatial hierarchy: asymmetric Hero + Utility Bento -> Draggable Pinned Cards -> Structured Recent & Frequent Rows.
- Warm-dark matte surface discipline with porcelain high-contrast primary actions and strictly rationed ember/amber highlights.
- Responsive structural adaptation: the top bento grid stacks vertically below `900px`, and the slim left icon rail collapses cleanly into the top header action bar below `720px`.
- 150–250ms exponential ease-out (`cubic-bezier(0.22, 1, 0.36, 1)`) state transitions with full `prefers-reduced-motion` instant/crossfade support.

## 2. Colors

A restrained warm-dark matte palette anchored in espresso charcoal neutrals, porcelain white primary actions, and a single warm ember focal accent paired with muted semantic status hues.

### Primary
- **Porcelain CTA (`cta-porcelain` / `cta-ink`):** High-contrast pill actions (`+ Add Folders`, primary hero action, active mode indicator) that stand out cleanly against matte charcoal without neon saturation.
- **Ember Focal Glow (`accent-ember`):** Used strictly for the Hero Banner's subtle atmospheric radial glow, active dropzone highlights, and insertion drop indicators (never as a full-screen wash or decorative text gradient).
- **Light Theme Accent (`accent-light-ember`):** Deepened burnt-ember counterpart used for focus rings, active dropzones, and primary highlights when VS Code is in a light theme so >= 4.5:1 text/control contrast holds.

### Secondary
- **Warm Amber (`accent-amber`):** Reserved for live-recency/pin indicators, sparkline-style frequency hints, and active drag-target emphasis.
- **Semantic Status Badges (`badge-active`, `badge-client`, `badge-experiment`, `badge-archive`):** Desaturated luminous tones rendered as subtle tinted pills (14% opacity fill with readable label ink and paired Lucide icon) for `Active`, `Client`, `Experiment`, and `Archive` tags.

### Neutral
- **Rail Obsidian (`rail-dark`):** Deepest matte layer for the slim left navigation rail, recessed search input well, and segmented toggle track.
- **Espresso Canvas (`canvas-dark`):** Primary workbench backdrop providing a calm, low-glare surface around bento modules.
- **Matte Charcoal Surface (`surface-dark` / `surface-hover-dark`):** Elevated card, widget, and recent-row surface with a soft lift on hover/selection.
- **Hairline Border (`border-subtle`):** Crisp 1px structural divider separating bento panels, rows, and table headers without heavy drop shadows.
- **Warm Ivory Ink (`ink-primary` / `ink-secondary`):** Primary titles and secondary metadata/paths calibrated to exceed 4.5:1 AA contrast on both `canvas-dark` and `surface-dark`.

### Light Theme Fallback
- **True Neutral Off-White (`canvas-light` / `surface-light`):** Activated via `body.vscode-light` or `body.vscode-high-contrast-light` using crisp `#F6F6F7` canvas and `#FFFFFF` surfaces with `#181718` primary ink and `#5A5655` secondary ink—deliberately avoiding cream/beige tints.

### Named Rules
- **The Ember Restraint Rule.** Saturated ember (`accent-ember`) and amber (`accent-amber`) occupy <= 10% of any viewport, restricted to the Hero atmospheric glow, active focus/drag indicators, and pin highlights.
- **The Warm Matte Layering Rule.** Surface hierarchy steps strictly from `rail-dark` (recessed) -> `canvas-dark` (base) -> `surface-dark` (cards/rows) -> `surface-hover-dark` (interactive hover/popover). Never invert elevation order.
- **The AA Readability Rule.** Every body label, input placeholder, path string, and badge label must meet >= 4.5:1 contrast against its immediate surface (`>= 3:1` for headings >= 18px and UI borders).

## 3. Typography

**Display & Body Font:** `"Inter", "Segoe UI", system-ui, -apple-system, sans-serif`
**Label / Path Mono Font:** `"JetBrains Mono", "Cascadia Code", Consolas, monospace`

**Character:** A single disciplined geometric-humanist system sans carries all interface hierarchy via weight and tight fixed-rem stepping, paired with tabular monospace strictly for normalized filesystem paths and keyboard shortcut keycaps (`Enter`, `Ctrl+Enter`).

### Hierarchy
- **Display** (`600`, `1.75rem` / `28px`, `1.2` line-height, `-0.02em` tracking): Hero Banner title (`Noniva Project Switcher`); paired with `text-wrap: balance`.
- **Headline** (`600`, `1.125rem` / `18px`, `1.3` line-height, `-0.015em` tracking): Top workbench header title and right-bento widget headings.
- **Title** (`600`, `0.9375rem` / `15px`, `1.35` line-height, `-0.01em` tracking): Project card names, recent row titles, and spotlight project title.
- **Body** (`400`, `0.875rem` / `14px`, `1.5` line-height): Hero subtitle, user notes (capped at 65–75ch), and inline banner descriptions.
- **Label** (`500`, `0.75rem` / `12px`, `1.3` line-height, `0.02em` tracking): Section headers (`Pinned & Manual Order`, `Recent & Frequent`), filter chips, buttons, and metadata counts (`tabular-nums`).
- **Mono** (`400`, `0.75rem` / `12px`, `1.4` line-height): Normalized folder/workspace paths with middle-truncation or clean ellipsis + full-path `title` tooltip, and `<kbd>` hints.

### Named Rules
- **The Fixed Scale Rule.** Use a fixed `rem` scale (1.125–1.2 ratio between steps) rather than fluid `clamp()` sizing so density stays predictable inside narrow VS Code split panes and sidebars.
- **The Tabular Metrics Rule.** All open counts, relative timestamps, and selection counters must use `font-variant-numeric: tabular-nums` so numbers align vertically in the Recent list and Hero Stat Strip without layout jitter.

## 4. Elevation

The workbench relies on **tonal surface layering** plus crisp `1px` hairline borders (`rgba(255, 248, 240, 0.08)` on dark, `rgba(24, 23, 24, 0.10)` on light) rather than heavy ambient shadows. Surfaces sit flat at rest and elevate via subtle lift shadows only during active user manipulation (dragging cards, opening floating popovers, or presenting an undo toast).

### Shadow Vocabulary
- **Rest (`shadow-none`):** `none` — all static bento panels, pinned cards, and recent rows separate via surface color contrast and hairline `1px` border.
- **Workbench Backdrop Atmosphere (`workbench-ambient`):** Contained multi-point radial backdrop across `.workbench::before` (subtle ember `14%`, amber `9%`, client-blue `8%`, active-mint `7%` at `z-index: 0`) so every panel sits on softly lit matte space without washing out foreground text.
- **Hero & Per-Panel Icon Glow (`hero-ember-glow` / `--card-accent`):** The Hero Banner uses a warm radial ember atmosphere (`rgba(235, 99, 37, 0.30)`), while each Pinned Card, Recent Row, and Bento Widget radiates a contained `16%–22%` radial tint of its own primary icon/badge `--card-accent` anchored behind its sculpted icon badge (brightening gently on hover).
- **Interactive Lift (`shadow-lift`):** `0 12px 28px rgba(0, 0, 0, 0.36)` — applied solely to actively dragged cards, the inline tag/icon/note popover, and the undo toast.

### Named Rules
- **The Flat-By-Default Rule.** Cards and rows carry zero box-shadow at rest; elevation is earned strictly by hover tint, border brightening, or active drag/popover state.

## 5. Components

Every interactive component implements complete states (`default`, `hover`, `focus-visible`, `active`, `disabled`, and `selected` where applicable) with `150–250ms` `cubic-bezier(0.22, 1, 0.36, 1)` transitions (and instant fallback under `@media (prefers-reduced-motion: reduce)`).

### Slim Left Icon Rail & Top Header
- **Rail:** `56px` vertical rounded container (`16px` radius) on `rail-dark` housing the monochrome Project Switcher mark at top, primary navigation/actions (`Dashboard`, `Add Folders`, `Quick Search Focus`, `Open Config`) in the upper group, and `Reload Config` + status indicator pinned to the bottom. Active rail button receives a crisp `surface-hover-dark` pill with `ink-primary` stroke. Collapses into the Top Header toolbar below `720px` width.
- **Top Header:** Displays workbench title on the left, a two-option segmented **Open Mode** pill toggle (`Current Window` | `New Window`) and compact utility triggers (`+ Add`, `Edit Form`, `Reload`) on the right.

### Hero Banner & Frosted Stat Strip
- **Corner Style & Surface:** `20px` radius (`panel`), `24px` internal padding, `surface-dark` base with contained `hero-ember-glow` radial atmosphere on the upper-right and `1px` hairline border.
- **Contents:** Banner icon + title/subtitle (driven by `switcher.config.json`), prominent **Search Input** (`rail-dark` recessed well, `10px` radius, instant autofocus, Lucide `search` icon, `Enter` / `Ctrl+Enter` shortcut hint pill), **Tag Filter Pills** (`All`, `Active`, `Client`, `Experiment`, `Archive`, plus user-defined badges), and a bottom **Frosted Stat Strip** (`rgba(20, 19, 20, 0.52)` with subtle `backdrop-filter: blur(8px)`) showing live counts (`Total Projects`, `Pinned`, `Total Opens`, `Active Filter`) using `tabular-nums`.

### Right Bento Utility Stack (Dropzone + Spotlight)
- **Top Widget (OS Dropzone):** Compact dashed-border bento card (`20px` radius) accepting multi-folder / `.code-workspace` drops directly from OS File Explorer; shifts to warm ember border + tinted fill on `dragover`, and offers a direct `Browse Folders...` button for sandboxed environments or click-to-import.
- **Bottom Widget (Quick Resume Spotlight):** Highlights the most recently opened or top-pinned workspace with a 1-click Porcelain CTA (`Open Now`), open count, and relative timestamp—or shows a welcoming quick-start prompt in empty state.

### Pinned & Manual Order Cards (Tier 1)
- **Corner Style & Surface:** `16px` radius (`card`), `16px` internal padding, `surface-dark` background, `1px` border. Displayed in a responsive grid (`repeat(auto-fit, minmax(280px, 1fr))`) above the Recent list.
- **Contents:** Drag grip handle (`grip-vertical`), prominent sculpted workspace/folder Lucide icon badge (`42px x 42px` in Pinned cards, `38px x 38px` in Recent rows, `20px` stroke) tinted with the project's `--card-accent` + subtle icon halo + contained per-card radial back-glow, project `displayName`, up to 2–3 compact semantic status badges, normalized path (`mono`), optional 1-line note, and footer metadata (`openCount` + `lastOpenedAt`) paired with compact stop-propagation Quick Actions (`Open in New Window`, `Pin/Unpin`, `Edit Meta`, `Remove`).
- **States:** `Ctrl+Click` / `Shift+Click` (or card checkbox) applies a crisp porcelain/ember selection outline and reveals the inline batch action bar (`Pin`, `Unpin`, `Remove`, `Clear`). Dragging displays a `2px` ember insertion bar (`before` / `after`) and lifts the dragged card (`shadow-lift`).

### Recent & Frequent Rows (Tier 2)
- **Corner Style & Surface:** `12px` radius (`row`), `12px 16px` padding, stacked vertically inside a structured `20px` container inspired by the reference's lower table panel, with clean column alignment (`Project`, `Path & Tags`, `Stats`, `Actions`).
- **Interactions:** Single-click opens in active Open Mode; `draggable="true"` allows dragging any unpinned row up into the Pinned Cards section to pin and position it immediately. Keyboard `ArrowUp`/`ArrowDown` moves a crisp highlight ring seamlessly across Pinned Cards and Recent Rows.

### Inline Meta Editor Popover & Sidebar Launcher
- **Inline Popover:** Uses native Popover API or `position: fixed` anchor positioning (never clipped by `overflow: hidden` containers, never a full-screen blocking modal) to toggle badges, pick a bundled Lucide icon, edit `displayName`, or update the short note. Closes cleanly on `Escape` or outside click.
- **Sidebar Launcher (`projectSwitcher.sidebarLauncher`):** Narrow (`220–320px`) Activity Bar view matching the same matte charcoal tokens, featuring `Open Dashboard` primary button, `Add Folders`, `Edit Config`, `Reload`, and a compact clickable list of Pinned workspaces.

### Non-blocking Banners & Undo Toast
- **Config Error / Sandboxed Dropzone / Missing Path Banners:** Inline `12px` rounded alert bars directly beneath the Hero search bar using full `1px` borders + tinted fill (never thick `border-left` stripes), Lucide `alert-triangle` / `info` icon, readable explanation, and direct recovery action (`Open Config`, `Select Folders...`, or `Remove from List`).
- **Undo Toast:** Floating bottom-right pill (`shadow-lift`) after removing a project from history, confirming disk files are untouched and offering a one-click `Undo` action.

## 6. Do's and Don'ts

### Do:
- **Do** preserve the Warm-Dark Matte tonal hierarchy (`#141314` -> `#232122` -> `#333031` -> `#3E3B3C`) with `1px` hairline borders and zero resting drop shadows.
- **Do** use bundled 24x24 Lucide SVG icons from `src/webview/icons.ts` everywhere, with `aria-hidden="true"` on decorative icons and explicit `aria-label` on icon-only controls.
- **Do** enforce `>= 4.5:1` contrast for all body text, metadata labels, normalized paths, and input placeholders, plus crisp `:focus-visible` outlines.
- **Do** render light-theme overrides (`body.vscode-light`, `body.vscode-high-contrast-light`) on true neutral off-white (`#F6F6F7` / `#FFFFFF`) with darkened `#C94A12` ember accents.
- **Do** support `@media (prefers-reduced-motion: reduce)` on every hover, drag, popover, and toast transition.
- **Do** keep all sorting (`sortProjects`), reordering (`reorderManual`), and schema fallback (`schemaLoader`) strictly on the Extension Host / pure `src/core/` side—never inside DOM components.

### Don't:
- **Don't** build generic noisy SaaS dashboards with uniform identical card grids, hero-metric gradient cliches, or decorative glassmorphism.
- **Don't** create cluttered VS Code extensions with raw Unicode emojis, unstyled default HTML inputs, or jarring neon/purple AI-slop gradients.
- **Don't** fall back to unstructured plain-text path lists where every project looks identical, or modal-heavy workflows that interrupt keyboard flow.
- **Don't** use `border-left` or `border-right` greater than `1px` as a colored accent stripe on cards, list items, banners, or alerts.
- **Don't** use `background-clip: text` gradient text, arbitrary `z-index: 9999` values (use a semantic scale: `base` -> `sticky` -> `dropzone` -> `popover` -> `toast`), or cream/beige backgrounds in Light Theme fallback.
- **Don't** let malformed edits in `switcher.config.json` blank or crash the Webview UI, and never delete or modify actual folders on disk.
