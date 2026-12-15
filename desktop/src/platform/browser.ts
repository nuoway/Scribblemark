import type {
  FileEntry,
  FileMutationResult,
  FileProperties,
  ImageInsertion,
  OpenWorkspaceResult,
  WorkspaceDirectory,
  WorkspaceSnapshot
} from "../types";
import { normalizeFileName } from "../lib/text";
import type { PlatformAdapter } from "./types";

const STORAGE_KEY = "scribblemark.browser-workspace.v1";
const IMAGE_STORAGE_KEY = "scribblemark.browser-assets.v1";
const ROOT_PATH = "demo://scribblemark";
const ROOT_NAME = "Scribblemark demo";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);

interface DemoFile extends FileEntry {
  content: string;
}

const starterFiles: DemoFile[] = [
  {
    path: `${ROOT_PATH}/welcome.md`,
    name: "welcome.md",
    relativePath: "welcome.md",
    modified: null,
    content: `# Welcome to Scribblemark

This is a **direct-editing** Markdown surface. There is no separate preview pane: what you type is already the document.

## Start with the page

- Open a folder of Markdown files from the toolbar.
- Use **⌘K** to jump to any command.
- Use the outline to move through a long draft.
- Your files stay as plain text on disk.

> The interface should disappear so the writing can stay.

## A small table

| Layer | Choice |
| --- | --- |
| Desktop shell | Tauri 2 |
| UI | React + TypeScript |
| Editor | TipTap / ProseMirror |

\`\`\`ts
export function save(document: string) {
  return document.trim();
}
\`\`\`

## Local first

No account is required. Nothing is uploaded. The editor reads and writes the files you choose.`
  },
  {
    path: `${ROOT_PATH}/writing-guide.md`,
    name: "writing-guide.md",
    relativePath: "notes/writing-guide.md",
    modified: null,
    content: `# A quiet writing system

## One surface

Write headings, lists, quotes, and code without switching modes. Formatting stays visible as typography instead of syntax.

## Keep the file portable

Markdown is the source of truth. Scribblemark should never make a document depend on its own database.

1. Choose a folder.
2. Write.
3. Keep the file.

## A checklist for each draft

- [ ] Does the opening say something specific?
- [ ] Is every section doing one job?
- [ ] Can the ending be shorter?

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘N | New file |
| ⌘S | Save |
| ⌘K | Command palette |
| ⌘\\\\ | Toggle sidebar |`
  }
];

function loadFiles(): DemoFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(starterFiles);
    const parsed = JSON.parse(raw) as { files?: DemoFile[] };
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
      return structuredClone(starterFiles);
    }
    return parsed.files;
  } catch {
    return structuredClone(starterFiles);
  }
}

function persist(files: DemoFile[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ files }));
}

function loadImageAssets(): Record<string, string> {
  try {
    const raw = localStorage.getItem(IMAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function persistImageAssets(): void {
  try {
    localStorage.setItem(
      IMAGE_STORAGE_KEY,
      JSON.stringify(imageAssets)
    );
  } catch {
  }
}

function selectDemoImage(): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp";
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), {
      once: true
    });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("imageImportFailed"))
    );
    reader.readAsDataURL(file);
  });
}

function contentHash(bytes: ArrayBuffer): string {
  let hash = 0x811c9dc5;
  for (const byte of new Uint8Array(bytes)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function demoImageSlug(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const slug = stem
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "image";
}

function relativeImageSource(
  documentPath: string,
  workspacePath: string
): string {
  const documentDirectory = relativeOf(documentPath).split("/").slice(0, -1);
  const target = workspacePath.split("/");
  let shared = 0;
  while (
    shared < documentDirectory.length &&
    shared < target.length - 1 &&
    documentDirectory[shared] === target[shared]
  ) {
    shared += 1;
  }
  return [
    ...documentDirectory.slice(shared).map(() => ".."),
    ...target.slice(shared)
  ].join("/");
}

function snapshotOf(files: DemoFile[]): WorkspaceSnapshot {
  return {
    rootPath: ROOT_PATH,
    rootName: ROOT_NAME,
    files: files.map(({ content: _content, ...entry }) => entry)
  };
}

function openResult(files: DemoFile[], activePath?: string): OpenWorkspaceResult {
  const active = files.find(file => file.path === activePath) ?? files[0] ?? null;
  return {
    snapshot: snapshotOf(files),
    activePath: active?.path ?? null,
    content: active?.content ?? ""
  };
}

function pathWithin(relativePath: string): string {
  return relativePath ? `${ROOT_PATH}/${relativePath}` : ROOT_PATH;
}

function relativeOf(path: string): string {
  return path.startsWith(`${ROOT_PATH}/`)
    ? path.slice(ROOT_PATH.length + 1)
    : "";
}

function parentRelative(relativePath: string): string {
  const parts = relativePath.split("/");
  parts.pop();
  return parts.join("/");
}

function migratedFile(file: DemoFile, path: string): DemoFile {
  const relativePath = relativeOf(path);
  return {
    ...file,
    path,
    name: relativePath.split("/").at(-1) ?? file.name,
    relativePath,
    modified: Date.now()
  };
}

function mutation(file: DemoFile): FileMutationResult {
  return {
    snapshot: snapshotOf(files),
    activePath: file.path
  };
}

let files = loadFiles();
let imageAssets = loadImageAssets();

export const browserAdapter: PlatformAdapter = {
  mode: "browser",

  async initialize() {
    return openResult(files);
  },

  async openWorkspace() {
    return openResult(files);
  },

  async openWorkspacePath(path) {
    if (path !== ROOT_PATH) throw new Error("openFailed");
    return openResult(files);
  },

  async openFile() {
    return openResult(files);
  },

  async openFilePath(path) {
    const file = files.find(entry => entry.path === path);
    if (!file) throw new Error("File not found");
    return openResult(files, file.path);
  },

  async readFile(path) {
    const file = files.find(entry => entry.path === path);
    if (!file) throw new Error("File not found");
    return file.content;
  },

  async saveFile(path, content, expectedContent) {
    const file = files.find(entry => entry.path === path);
    if (!file) throw new Error("File not found");
    if (
      expectedContent !== undefined &&
      file.content !== expectedContent
    ) {
      return {
        status: "externalModified" as const,
        diskContent: file.content
      };
    }
    file.content = content;
    file.modified = Date.now();
    persist(files);
    return {
      status: "saved" as const,
      diskContent: null
    };
  },

  async createFile(name, content) {
    const safeName = normalizeFileName(name);
    if (files.some(file => file.name === safeName)) {
      throw new Error("A file with that name already exists.");
    }
    const file: DemoFile = {
      path: `${ROOT_PATH}/${safeName}`,
      name: safeName,
      relativePath: safeName,
      modified: Date.now(),
      content
    };
    files = [...files, file];
    persist(files);
    return {
      snapshot: snapshotOf(files),
      file
    };
  },

  async saveAs(path, content, suggestedName) {
    const source = files.find(entry => entry.path === path);
    if (!source) throw new Error("File not found");
    const requested = window.prompt("Save as", suggestedName);
    if (requested === null) return null;
    const safeName = normalizeFileName(requested.trim() || suggestedName);
    const parent = parentRelative(source.relativePath);
    const targetPath = pathWithin(
      parent ? `${parent}/${safeName}` : safeName
    );
    const existing = files.find(entry => entry.path === targetPath);

    if (existing && existing.path !== source.path) {
      const overwrite = window.confirm(
        `Replace ${existing.name} in the demo workspace?`
      );
      if (!overwrite) return null;
    }

    const next: DemoFile = existing
      ? { ...existing, content, modified: Date.now() }
      : {
          path: targetPath,
          name: safeName,
          relativePath: parent ? `${parent}/${safeName}` : safeName,
          modified: Date.now(),
          content
        };
    files = existing
      ? files.map(entry =>
          entry.path === targetPath ? next : entry
        )
      : [...files, next];
    persist(files);
    return mutation(next);
  },

  async renameFile(path, name) {
    const source = files.find(entry => entry.path === path);
    if (!source) throw new Error("File not found");
    const safeName = normalizeFileName(name);
    const parent = parentRelative(source.relativePath);
    const targetPath = pathWithin(
      parent ? `${parent}/${safeName}` : safeName
    );
    if (
      files.some(
        entry => entry.path === targetPath && entry.path !== source.path
      )
    ) {
      throw new Error("fileExists");
    }
    const next = migratedFile(source, targetPath);
    files = files.map(entry =>
      entry.path === source.path ? next : entry
    );
    persist(files);
    return mutation(next);
  },

  async moveFile(path, targetDirectory) {
    const source = files.find(entry => entry.path === path);
    if (!source) throw new Error("File not found");
    if (
      targetDirectory !== ROOT_PATH &&
      !targetDirectory.startsWith(`${ROOT_PATH}/`)
    ) {
      throw new Error("moveTargetInvalid");
    }
    const targetPath = `${targetDirectory}/${source.name}`;
    if (files.some(entry => entry.path === targetPath)) {
      throw new Error("fileExists");
    }
    const next = migratedFile(source, targetPath);
    files = files.map(entry =>
      entry.path === source.path ? next : entry
    );
    persist(files);
    return mutation(next);
  },

  async trashFile(path) {
    files = files.filter(entry => entry.path !== path);
    persist(files);
    return snapshotOf(files);
  },

  async listDirectories() {
    const relativeDirectories = new Set<string>([""]);
    for (const file of files) {
      const parts = file.relativePath.split("/");
      parts.pop();
      for (let index = 1; index <= parts.length; index += 1) {
        relativeDirectories.add(parts.slice(0, index).join("/"));
      }
    }
    return [...relativeDirectories]
      .sort((left, right) => left.localeCompare(right))
      .map(relativePath => ({
        path: pathWithin(relativePath),
        relativePath
      }));
  },

  async fileProperties(path) {
    const file = files.find(entry => entry.path === path);
    if (!file) throw new Error("File not found");
    const bytes = new TextEncoder().encode(file.content);
    return {
      path: file.path,
      name: file.name,
      relativePath: file.relativePath,
      size: bytes.byteLength,
      createdAt: null,
      modifiedAt: file.modified,
      readonly: false,
      encoding: "UTF-8",
      lineCount:
        file.content.length === 0
          ? 0
          : file.content.split("\n").length
    } satisfies FileProperties;
  },

  async revealFile() {
    throw new Error("revealUnavailable");
  },

  async refreshWorkspace() {
    return snapshotOf(files);
  },

  async pathExists(paths) {
    return paths.map(
      path =>
        path === ROOT_PATH ||
        files.some(file => file.path === path)
    );
  },

  async importImage(documentPath) {
    const file = await selectDemoImage();
    if (!file) return null;
    const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
    if (
      !IMAGE_EXTENSIONS.has(extension) ||
      (file.type && !file.type.startsWith("image/"))
    ) {
      throw new Error("imageUnsupported");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("imageTooLarge");
    }

    const bytes = await file.arrayBuffer();
    const workspacePath = `assets/images/${demoImageSlug(file.name)}-${contentHash(bytes)}.${extension}`;
    const dataUrl = await readFileAsDataUrl(file);
    imageAssets = { ...imageAssets, [workspacePath]: dataUrl };
    persistImageAssets();
    return {
      source: relativeImageSource(documentPath, workspacePath),
      workspacePath,
      name: file.name.replace(/\.[^.]+$/, "") || "image"
    } satisfies ImageInsertion;
  },

  resolveImageUrl(workspacePath) {
    return imageAssets[workspacePath] ?? "";
  },

  async listenWorkspaceChanges() {
    return () => undefined;
  },

  async closeWindow() {
    window.close();
  },

  async quitApp() {
    window.close();
  },

  async exportHtml(fileName, html) {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  },

  async printDocument() {
    window.print();
  }
};
