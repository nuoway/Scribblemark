# Scribblemark Desktop

The formal desktop application for Scribblemark. It uses a direct-editing Markdown surface: rendered typography is the editing surface, with no separate preview pane.

## Stack

| Layer | Technology |
| --- | --- |
| Desktop shell | Tauri 2 |
| UI | React 18 + TypeScript |
| Build | Vite 6 |
| Editor | TipTap 3 on ProseMirror |
| Source mode | CodeMirror 6, lazy-loaded |
| Markdown | TipTap Markdown (`marked` pipeline) |
| State | Zustand |
| Native commands | Rust |
| File watching | `notify` 6 in Rust |
| Styling | CSS custom properties |

The production bundle is local-first. The only runtime network capability currently allowed by the CSP is the local Tauri IPC channel and the Vite development server.

`v0.2.2` added image insertion, and the release-ready `v0.2.3` completes the image workflow: paste/drop import, missing-image recovery, image context actions, clipboard copy, and relative-path rewriting when documents move or use Save As. Imported images still live in the workspace `assets/images/` directory and the `scribblemark-asset` protocol only serves validated images from that directory.

## Supported Platforms

| Platform | Architecture | Package |
| --- | --- | --- |
| macOS 10.15+ | Apple Silicon (`aarch64`) | `.dmg` |
| macOS 10.15+ | Intel (`x86_64` / amd64) | `.dmg` |
| Windows 10/11 | x64 (`x86_64` / amd64) | NSIS `.exe`, MSI `.msi` |

Windows builds require the Microsoft Edge WebView2 Runtime and Rust's MSVC toolchain. The NSIS installer can download the WebView2 bootstrapper when the machine is online; offline deployments should preinstall WebView2.

The current release pipeline produces ad-hoc signed, unnotarized macOS packages and unsigned Windows packages. See the latest release notes for Gatekeeper and SmartScreen instructions.

## Structure

```text
desktop/
  src/
    components/          Application chrome and dialogs
    features/editor/     TipTap direct-editing surface
    lib/                 Text, export, and shared utilities
    platform/            Tauri and browser filesystem adapters
    stores/              Workspace and preference state
    styles/              Tokens, app chrome, editor, print
  src-tauri/
    capabilities/        Tauri permission scope
    icons/               Generated application icons
    src/commands.rs      Workspace and file commands
    src/menu.rs          Native menu builder and event bridge
    src/watcher.rs       Recursive workspace file watcher
    tauri.conf.json      Window, CSP, bundle configuration
```

## Requirements

- Node.js 20.19 or newer
- pnpm 11
- Rust stable
- macOS: Xcode Command Line Tools
- Linux: the system packages required by Tauri 2
- Windows 10/11 x64: WebView2 and the Rust MSVC toolchain

## Develop

```bash
cd desktop
pnpm install
pnpm dev
```

`pnpm dev` opens the browser fallback at `http://localhost:1420`. The fallback uses a local demo workspace so the full UI can be reviewed without the native shell.

Run the native desktop app:

```bash
pnpm tauri:dev
```

Build a platform bundle:

```bash
pnpm tauri:build
```

Explicit target builds:

```bash
# macOS Apple Silicon
pnpm tauri build --target aarch64-apple-darwin --bundles dmg

# macOS Intel
pnpm tauri build --target x86_64-apple-darwin --bundles dmg

# Windows x64
pnpm tauri build --target x86_64-pc-windows-msvc --bundles nsis,msi
```

When building a macOS bundle locally with `--ci`, set `APPLE_SIGNING_IDENTITY="-"` so the complete app bundle is ad-hoc signed. The release workflow sets this automatically; without it, Tauri may leave only the executable's linker signature.

## Continuous Integration

`.github/workflows/desktop-ci.yml` runs:

- Frontend TypeScript and Vite build on Ubuntu.
- Native Rust tests and Tauri release compilation on Windows x64, macOS Intel, and macOS Apple Silicon.

The native matrix uses `windows-latest`, `macos-15-intel`, and `macos-15`. The two macOS labels are important: GitHub's `macos-15` runner is arm64, while Intel builds require `macos-15-intel`.

## Release

Pushing a semantic tag that matches `desktop/src-tauri/tauri.conf.json` triggers `.github/workflows/desktop-release.yml`:

```bash
git tag v0.2.3
git push origin v0.2.3
```

The workflow builds all three platforms, uploads their installers to the GitHub Release, and adds a cross-platform `SHA256SUMS.txt`. It also supports manual reruns for an existing tag. A matching `docs/releases/v<version>.md` file is required.

Release notes are written to `docs/releases/`. The workflow will not publish if the tag, Tauri version, or notes file disagree.

## File Safety

- Folder access is granted through the native dialog.
- Rust stores the active workspace root and rejects paths outside it.
- Reads and writes are limited to `.md`, `.markdown`, and `.txt`.
- Saves use an atomic write primitive.
- Every automatic or manual save first compares the expected disk version. If another program changed the file, the write is cancelled and the conflict dialog opens instead of overwriting external work.
- The native watcher recursively monitors the active workspace, debounces filesystem events for 300ms in Rust, then coalesces UI refreshes for 320ms.
- Changes without local edits reload silently. Changes with unsaved local edits open a conflict dialog with Reload from Disk, Keep My Version, and Save As.
- If the active file is moved or deleted externally, the editor keeps the in-memory text and offers Close File or Save As.
- While a conflict is unresolved, save, file switching, close, and quit are blocked; the status bar can reopen the dialog.
- New files are created with `create_new`, preventing accidental overwrite.
- Rename and move operations stay inside the workspace and reject collisions.
- Delete moves the file to the system Trash instead of unlinking it directly.
- Save As may switch the active workspace root to the chosen destination folder.
- Moving a document rewrites relative image paths for validated workspace assets. Missing assets keep a workspace-relative path so the editor can show a recovery placeholder.
- Saving outside the current workspace copies only referenced, signature-validated images into the new workspace `assets/images/` directory before rewriting their Markdown paths.
- Pasted and dropped images travel through validated raw IPC when running as the desktop app; their bytes are not trusted until extension, signature, size, and workspace-boundary checks pass.
- Copying an image to the system clipboard reads it through the restricted asset path and writes a PNG representation; the original file on disk is not modified.
- HTML export uses a native save dialog and only accepts an `.html` or `.htm` target.
- Recent files and workspaces are validated in one native batch. Missing paths are removed before the native menu is rebuilt.

## Current Scope

v0.2 core slice implements direct editing, folder and single-file opening, automatic save, HTML export and print/PDF, four sidebar views (files, outline, documents, filename search), quick open, recent files and workspaces in both the native submenus and quick-open panel, command palette, find and replace, whole-document stats, source mode, focus mode, typewriter mode, task lists, common formatting shortcuts, dark/light themes, custom CSS, and complete Chinese/English UI copy.

Source mode is a lazy-loaded CodeMirror 6 chunk. The direct editor remains mounted and synchronized underneath it, so switching surfaces preserves content and avoids an edit/preview split.

Native application menus are generated from a single frontend menu tree and rebuilt when language, document state, save state, view mode, or theme changes. macOS uses the system menu bar; Windows and Linux use the window menu bar. Menu selections and the browser shortcut router share the same command IDs with timestamp-based de-duplication.

The file lifecycle now covers Save As, rename, move, move to Trash, reveal in file manager, file properties, close window, and quit. Closing or quitting waits for pending automatic saves first. Rename, move, and delete are confirmed where appropriate, and read-only files remain exportable and Save-As-able.

The image workflow now covers picker insert, clipboard paste, drag-and-drop, missing-image placeholders with relink, replace, reveal, copy image, copy Markdown path, and path-preserving move/Save As behavior. Image sizing, alignment, captions, orphan cleanup, and HTML asset bundling remain later roadmap items.

The native menu rebuilds its Recent Files and Recent Workspaces submenus as paths change. Workspace changes from outside Scribblemark are detected by the Rust watcher and handled without an edit/preview split or a blocking reload.

Not yet implemented: image asset protocol, math/callout/TOC blocks, SQLite full-text search, recovery snapshots, DOCX export, and updater signing.
