# Product

## Register

product

## Users

Developers managing multiple concurrent repositories, client projects, experiments, and archives in VS Code who rotate frequently across workspaces during deep-focus sessions and need sub-second visual project switching and multi-window launching without digging through VS Code's truncated Recent list.

## Product Purpose

A dedicated minimalist Welcome-style VS Code extension dashboard (`Noniva Project Switcher`) paired with a lightweight Activity Bar Sidebar Launcher, backed by a human-readable JSON schema configuration (`switcher.config.json`), two-tier deterministic ordering (Pinned/Manual top + Frequency/Recency bottom), instant keyboard search, multi-folder import, and dual drag-and-drop. Success means locating and launching any workspace in a single click or keystroke with zero background disk scanning and zero UI crashes on malformed config edits.

## Brand Personality

**Crisp, Tactile, High-Craft.** Calm developer confidence with tactile matte charcoal surfaces, warm atmospheric restraint, and zero visual noise—anchored to the warm-dark matte bento visual reference and the keyboard-first precision of Raycast and Linear.

## Anti-references

- Generic noisy SaaS dashboards with uniform identical card grids, hero-metric gradient cliches, and decorative glassmorphism.
- Cluttered VS Code extensions with raw Unicode emojis, unstyled default HTML inputs, or jarring neon/purple AI-slop gradients.
- Unstructured plain-text path lists where every project looks identical.
- Modal-heavy workflows that interrupt keyboard flow.

## Design Principles

1. **Keyboard-first, pointer-delightful:** Instant search autofocus on open, `Enter`/`Ctrl+Enter` workspace launching, and crisp hover/drag affordances that stay out of the way.
2. **Earned hierarchy over uniform grids:** A Hybrid Bento layout separates the Hero Banner and quick utility widgets at the top, tactile draggable Pinned Cards in the middle, and scannable Recent & Frequent rows below.
3. **Zero-risk resilience:** Malformed edits to `switcher.config.json` never blank or crash the UI; removing a project from history never touches files on disk; sandboxed drag-and-drop degrades gracefully with a clear fallback.
4. **Theme-respectful craft:** Preserves the signature Warm-Dark Matte aesthetic by default while offering a crisp neutral Light Theme fallback when VS Code runs a light or high-contrast-light theme.

## Accessibility & Inclusion

- **WCAG 2.1 AA minimum:** Body text and input placeholders maintain >= 4.5:1 contrast against their backgrounds; large headings and interactive UI boundaries/controls maintain >= 3:1 contrast.
- **Full keyboard operation:** Complete navigation across search, filter pills, pinned cards, recent rows, and quick actions via `Tab`, `ArrowUp`/`ArrowDown`, `Enter`, `Ctrl+Enter` (`Cmd+Enter` on macOS), and `Escape` with unmistakable `:focus-visible` focus rings.
- **Reduced motion:** Honors `@media (prefers-reduced-motion: reduce)` by replacing motion transitions with instant state swaps or subtle crossfades.
- **Non-color affordances & clean iconography:** Status badges always pair color with explicit text labels and bundled Lucide 24x24 SVG icons (zero raw Unicode emojis anywhere; decorative icons carry `aria-hidden="true"` and icon-only buttons carry explicit `aria-label` attributes).
