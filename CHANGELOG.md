# Changelog

All notable changes to **Noniva Project Switcher** (`tongchai.noniva-project-switcher`) will be documented in this file.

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
