# Changelog

All notable changes to **Noniva Project Switcher** (`tongchai.noniva-project-switcher`) will be documented in this file.

## [0.1.8] - 2026-12-03

### Added
- Display the currently open project's icon (`iconDataUri` or configured icon with project accent color) alongside the live status dot in the **Workspace Command Deck** hero heading.
- Persist the selected **Pinned & Manual Order** view mode (`Full` / `Mini` / `List`) in `state.json` alongside the preferred open mode (`Current Window` / `New Window`) so both preferences are remembered across panel closes and VS Code restarts.

## [0.1.7] - 2026-12-02

### Added
- Display the currently open project/workspace name in the **Workspace Command Deck** hero heading (with a live green status dot and full-path tooltip, falling back to `banner.title` when no folder is open), and update automatically when workspace folders change.
- Added an inline **Open** status pill on matching **Pinned** cards and **Recent & Frequent** rows for the currently open project(s).

## [0.1.6] - 2026-12-01

### Added
- Added a **Full / Mini / List** view switcher for **Pinned & Manual Order** projects, persisting the active view in webview state and supporting drag-and-drop reordering across all three modes:
  - **Full Card**: Complete project card with icon, path, note, tags, stats, and quick actions.
  - **Mini Card**: Centered launcher tile featuring a large `69x69` icon, bold centered project name, and compact quick actions with tags/path/stats hidden.
  - **List**: Compact divided row view reusing the Recent & Frequent row layout.

## [0.1.5] - 2026-12-01

### Added
- Enabled drag-and-drop manual reordering within the **Recent & Frequent** list (persisted via `manualOrder` across reloads) as well as dropping Recent rows anywhere onto `.pinned-grid` or the Pinned header to pin them.

## [0.1.4] - 2026-11-30

### Added
- Added a **Copy Path** quick-action icon button (`copy` Lucide SVG) to both Pinned Cards and Recent & Frequent rows, copying the workspace path via `vscode.env.clipboard.writeText` with toast confirmation.

## [0.1.3] - 2026-11-30

### Changed
- Replaced the bottom `.stat-strip` with a compact inline `deck-stats-chip` in the **Workspace Command Deck** header (`Projects`, `Pinned`, `Opens`) so Pinned Cards and Recent Rows stay visible above the fold without scrolling.
- Removed Quick Resume and moved **Multi-Project Import** into a dedicated **Import Projects** tab inside Workspace Command Deck.
- Collapsed Workspace Command Deck tag filter pills to a single row with a `More` / `Less` toggle.
- Tightened Recent & Frequent rows into a crisp divided list with folder paths aligned to the project icon and tags + activity time positioned cleanly at the top-right.
- Updated Dark and Light theme dashboard screenshots (`media/screenshot-dark.png`, `media/screenshot-light.png`).

## [0.1.2] - 2026-11-30

### Changed
- Pointed package `repository` metadata to the public GitHub repository (`https://github.com/noniva/noniva-project-switcher`) so VS Code Marketplace README screenshots load publicly.

## [0.1.1] - 2026-11-30

### Changed
- Unified all UI, Command Palette category, Webview tab, QuickPick, JSON schema, and documentation titles to **Noniva Project Switcher**.
- Replaced the Edit Meta card/row button icon with a clear Lucide `pencil` icon.
- Configured GitLab repository metadata in `package.json`.

### Added
- Sanitized Dark and Light theme dashboard screenshots in `README.md`.

### Fixed
- Fixed Light-theme active filter pill CSS specificity so the selected `All` / tag pill keeps high-contrast porcelain text on dark background, and added explicit `color-scheme` declarations for checkboxes.

## [0.1.0] - 2026-11-30

### Added
- Hybrid Bento Webview dashboard with instant workspace search (`Enter` / `Ctrl+Enter`), Open Mode toggle (`Current Window` / `New Window`), and pinned vs. recent ordering.
- Activity Bar launcher view with quick actions and pinned workspaces list.
- Per-project metadata editing (display name, Lucide/local image icon, accent color swatches + custom picker, tags, notes) with `.project-switcher.json` / `.vscode/project-switcher.json` support.
- Drag-and-drop pinning/reordering inside the dashboard and OS/Explorer folder or `.code-workspace` import.
- Schema-validated `switcher.config.json` customization (`switcher.schema.json`) and atomic global state persistence.
