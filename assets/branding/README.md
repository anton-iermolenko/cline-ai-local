# Klynt branding

The Klynt mark is a geometric K with a four-point flint spark merged at its junction. It represents a local-first coding agent that turns intent into focused action.

- `klynt-mark.svg`: editable colour master (Basalt Ink rounded square tile); `klynt-mark-1024.png` is its 1024 × 1024 RGBA raster export.
- `klynt-mark-transparent.svg`: tight transparent master for dark surfaces (the cream spark needs a dark background).
- `klynt-glyph-currentcolor.svg`: 24 × 24 monochrome glyph used for the activity-bar icon and UI logo; matched to `apps/vscode/assets/icons/icon.svg`.
- `klynt-banner.png`: 2240 × 680 README banner raster; `klynt-banner-1120.png` is its 1120 × 340 native crisp export.
- `klynt-about-art-1024.png`: 1024 × 1024 About artwork; the bundled 640 × 640 webview copy lives at `apps/vscode/webview-ui/src/assets/klynt-about-art-640.png`.

The primary tagline is **Local-first coding agent.** The banner uses Arial/Helvetica with system sans-serif fallback; the mark and glyph contain no font dependency. The root README uses the banner with the tagline below the image. `local/release.py` copies that README, banner and PNG compaction diagrams into the VSIX during a build, then restores source files. SVG diagram sources are retained in [assets/docs](../docs/README.md). `local/release.json` owns the release display name and description; a branding edit does not increment the version or create a release.

VS Code icon targets live in `apps/vscode/assets/icons/`: `icon.png` (128 × 128 RGBA) is the extension icon, and `icon.svg` (24 × 24 `currentColor` glyph) is the activity-bar icon. The CLI splash frames and static fallback live in `apps/cli/src/tui/components/klynt-frames.generated.json` and `klynt-splash-static.txt`; the webview pulse assets live in `apps/vscode/webview-ui/src/assets/klynt/`. Upstream Cline artwork is no longer shipped in Klynt branding surfaces; required Apache-2.0 copyright and Cline original-creation credit remain in `LICENSE`, `apps/vscode/LICENSE` and the README/About pages.
