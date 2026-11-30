Inspect this workspace and create (or update) `.project-switcher.json` at the project root for the **Noniva Project Switcher** VS Code extension.

### 1. Gather context from existing project files (read-only)
Check whatever exists in the repo root and common folders:
- Manifests: `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `composer.json`, `pubspec.yaml`, `*.csproj`
- Docs & branding: `README.md`, `DESIGN.md`, `manifest.json`, `tailwind.config.*`, CSS theme variables
- Local logo/icon assets (prefer square icons `<= 512 KB`): `media/icon.*`, `public/logo.*`, `public/favicon.*`, `app/icon.*`, `assets/logo.*`, `assets/icon.*`, `src/assets/*`

### 2. Write `.project-switcher.json` using this exact schema
```json
{
  "displayName": "Short Human-Readable Project Name",
  "icon": "media/icon.png",
  "color": "#EB6325",
  "tags": ["Active", "TypeScript"],
  "note": "One concise sentence (under 90 chars) explaining what this project does."
}
```

### 3. Field rules
- **`displayName`**: Clean, readable title (not a raw kebab-case slug unless it is the brand name).
- **`icon`**:
  - First, if a local project logo/icon file exists inside the repo with extension `.png`, `.svg`, `.webp`, `.jpg`, `.jpeg`, or `.gif` and size `<= 512 KB`, use its relative forward-slash path (no `..`, e.g. `"media/icon.png"` or `"public/logo.svg"`).
  - Otherwise, choose the best built-in Lucide icon name from: `folder-git`, `layers`, `zap`, `briefcase`, `flask-conical`, `archive`, `app-window`, `settings`, `folder`.
- **`color`**: Hex color (`#RRGGBB`). Use the project's primary brand color if defined in the repo; otherwise pick one from `#EB6325`, `#7ED49B`, `#7CB7F2`, `#E6B84C`, `#F28B82`, `#B39DDB`, `#4FD1C5`, `#9E9895`, `#FFFFFF`, `#000000`.
- **`tags`**: 2 to 4 short tags. Include one status badge from `Active`, `Client`, `Experiment`, `Archive` if clear from context, plus 1-3 stack/domain tags (e.g. `Next.js`, `API`, `Python`, `Extension`).
- **`note`**: One plain-text sentence under 90 characters summarizing the project's purpose.
- **Strict constraints**: Valid JSON object at root, zero emojis, no comments or trailing commas, and never include secrets, tokens, or private URLs.

After writing `.project-switcher.json`, validate that it parses as valid JSON and confirm the chosen `icon` path exists (if using a local image).
