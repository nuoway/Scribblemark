# Scribblemark

Scribblemark is a Typora-inspired Markdown writing app for developers and writers.

## Repository structure

- `docs/product-architecture.md` — product architecture and technology stack.
- `preview/` — static product website, deployed to GitHub Pages.
- `app/` — lightweight static editor prototype retained for interaction history.
- `desktop/` — formal Tauri 2 + React + TypeScript desktop application.
- `docs/v0.2/` — v0.2 interaction design, wireframes, shortcut map, and technical breakdown.
- `docs/roadmap.md` — released and planned version roadmap.

## Local preview

Run the static site from the `preview/` folder:

```bash
cd preview
python3 -m http.server 4173 --bind 127.0.0.1
```

Open `http://127.0.0.1:4173/` in your browser.

The preview supports English and Chinese switching through the language button in the navigation bar.

## App prototype

Run the editor prototype from the `app/` folder:

```bash
cd app
python3 -m http.server 4176 --bind 127.0.0.1
```

Open `http://127.0.0.1:4176/` in your browser.

The prototype includes Markdown rendering, file and outline navigation, sample workspace persistence, custom CSS, HTML export, print-to-PDF, and a command palette.

## GitHub Pages

The site deploys automatically from `main` through `.github/workflows/deploy-pages.yml`.

After GitHub Pages is enabled with **Source: GitHub Actions**, open:

https://nuoway.github.io/Scribblemark/

The GitHub Pages deployment remains unchanged and serves the static site from `preview/`.
The workflow also builds the desktop frontend into `preview/app/`, so the direct-editing browser demo is available at `/app/`.

## Desktop application

The formal desktop project lives in `desktop/`. It uses Tauri 2, React, TypeScript, TipTap/ProseMirror, CodeMirror 6, Zustand, and Rust file-system commands.

The v0.2 core slice includes native application menus, Recent Files and Recent Workspaces submenus, external file watching with conflict recovery, the full file lifecycle (Save As, rename, move, Trash, reveal, properties, close, quit), four sidebar views, quick open, unified command routing, find and replace, whole-document statistics, source/focus/typewriter modes, task lists, and complete Chinese/English UI copy. `v0.2.2` added workspace-scoped image insertion and a restricted asset protocol. The `v0.2.3` release completes the image workflow with paste/drop import, missing-image recovery, image context actions, clipboard copy, and path rewriting across Move and Save As.

```bash
cd desktop
pnpm install
pnpm tauri:dev
```

See `desktop/README.md` for prerequisites, browser fallback, build commands, and current scope.

## Desktop platforms

| Platform | Architecture | Package |
| --- | --- | --- |
| macOS 10.15+ | Apple Silicon (`aarch64`) | `.dmg` |
| macOS 10.15+ | Intel (`x86_64` / amd64) | `.dmg` |
| Windows 10/11 | x64 (`x86_64` / amd64) | NSIS `.exe`, MSI `.msi` |

The desktop release workflow builds all three targets on GitHub Actions and publishes the installers with `SHA256SUMS.txt`. Download builds from the [GitHub Releases](https://github.com/nuoway/Scribblemark/releases) page.

Current macOS packages are ad-hoc signed and Windows packages are unsigned. The release notes include Gatekeeper, SmartScreen, and WebView2 requirements.
