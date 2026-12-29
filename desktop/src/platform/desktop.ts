import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  imageFileNameForFile,
  isSupportedImageFile
} from "../lib/imageAssets";
import { writeImageBlobToClipboard } from "../lib/clipboard";
import type {
  FileEntry,
  FileMutationResult,
  FileProperties,
  ImageInsertion,
  OpenWorkspaceResult,
  SaveFileResult,
  WorkspaceDirectory,
  WorkspaceSnapshot
} from "../types";
import type { PlatformAdapter } from "./types";

const LAST_WORKSPACE_KEY = "scribblemark.last-workspace";
const MARKDOWN_FILTERS = [
  {
    name: "Markdown",
    extensions: ["md", "markdown", "txt"]
  }
];
const IMAGE_FILTERS = [
  {
    name: "Images",
    extensions: ["png", "jpg", "jpeg", "gif", "webp"]
  }
];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_MIME_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp"
};

async function loadSnapshot(rootPath: string): Promise<WorkspaceSnapshot> {
  return invoke<WorkspaceSnapshot>("open_workspace", { rootPath });
}

async function resultFromSnapshot(
  snapshot: WorkspaceSnapshot,
  preferredPath?: string
): Promise<OpenWorkspaceResult> {
  const active =
    snapshot.files.find(file => file.path === preferredPath) ??
    snapshot.files[0] ??
    null;
  const content = active
    ? await invoke<string>("read_workspace_file", { path: active.path })
    : "";
  return {
    snapshot,
    activePath: active?.path ?? null,
    content
  };
}

async function openWorkspaceFromPath(
  rootPath: string
): Promise<OpenWorkspaceResult> {
  const snapshot = await loadSnapshot(rootPath);
  localStorage.setItem(LAST_WORKSPACE_KEY, rootPath);
  return resultFromSnapshot(snapshot);
}

async function openFileFromPath(
  filePath: string
): Promise<OpenWorkspaceResult> {
  const snapshot = await invoke<WorkspaceSnapshot>("open_single_file", {
    filePath
  });
  localStorage.setItem(LAST_WORKSPACE_KEY, snapshot.rootPath);
  return resultFromSnapshot(snapshot, filePath);
}

export const desktopAdapter: PlatformAdapter = {
  mode: "desktop",

  async initialize() {
    const rootPath = localStorage.getItem(LAST_WORKSPACE_KEY);
    if (!rootPath) return null;
    try {
      const snapshot = await loadSnapshot(rootPath);
      return await resultFromSnapshot(snapshot);
    } catch {
      localStorage.removeItem(LAST_WORKSPACE_KEY);
      return null;
    }
  },

  async openWorkspace() {
    const selected = await open({
      title: "Open Markdown folder",
      directory: true,
      multiple: false,
      recursive: true
    });
    const rootPath = Array.isArray(selected) ? selected[0] : selected;
    if (!rootPath) return null;

    return openWorkspaceFromPath(rootPath);
  },

  async openWorkspacePath(rootPath) {
    return openWorkspaceFromPath(rootPath);
  },

  async openFile() {
    const selected = await open({
      title: "Open Markdown file",
      directory: false,
      multiple: false,
      filters: MARKDOWN_FILTERS
    });
    const filePath = Array.isArray(selected) ? selected[0] : selected;
    if (!filePath) return null;

    return openFileFromPath(filePath);
  },

  async openFilePath(filePath) {
    return openFileFromPath(filePath);
  },

  async readFile(path) {
    return invoke<string>("read_workspace_file", { path });
  },

  async saveFile(path, content, expectedContent) {
    return invoke<SaveFileResult>("save_workspace_file", {
      path,
      content,
      expectedContent: expectedContent ?? null
    });
  },

  async createFile(name, content) {
    const file = await invoke<FileEntry>("create_workspace_file", {
      name,
      content
    });
    const snapshot = await invoke<WorkspaceSnapshot>("refresh_workspace");
    return { snapshot, file };
  },

  async saveAs(path, content, suggestedName) {
    const targetPath = await save({
      title: "Save Markdown file as",
      defaultPath: suggestedName,
      filters: MARKDOWN_FILTERS
    });
    if (!targetPath) return null;
    const result = await invoke<FileMutationResult>(
      "save_workspace_file_as",
      {
        path,
        targetPath,
        content
      }
    );
    localStorage.setItem(
      LAST_WORKSPACE_KEY,
      result.snapshot.rootPath
    );
    return result;
  },

  async renameFile(path, name) {
    return invoke<FileMutationResult>("rename_workspace_file", {
      path,
      name
    });
  },

  async moveFile(path, targetDirectory) {
    return invoke<FileMutationResult>("move_workspace_file", {
      path,
      targetDirectory
    });
  },

  async trashFile(path) {
    return invoke<WorkspaceSnapshot>("trash_workspace_file", { path });
  },

  async listDirectories() {
    return invoke<WorkspaceDirectory[]>("list_workspace_directories");
  },

  async fileProperties(path) {
    return invoke<FileProperties>("workspace_file_properties", { path });
  },

  async revealFile(path) {
    await invoke("reveal_workspace_file", { path });
  },

  async refreshWorkspace() {
    return invoke<WorkspaceSnapshot>("refresh_workspace");
  },

  async pathExists(paths) {
    return invoke<boolean[]>("existing_paths", { paths });
  },

  async importImage(documentPath) {
    const selected = await open({
      title: "Insert image",
      directory: false,
      multiple: false,
      filters: IMAGE_FILTERS
    });
    const sourcePath = Array.isArray(selected) ? selected[0] : selected;
    if (!sourcePath) return null;
    return invoke<ImageInsertion>("import_workspace_image", {
      sourcePath,
      documentPath
    });
  },

  async importImageFile(documentPath, file) {
    if (!isSupportedImageFile(file)) {
      throw new Error("imageUnsupported");
    }
    const fileName = imageFileNameForFile(file);
    if (!fileName) throw new Error("imageUnsupported");
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("imageTooLarge");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return invoke<ImageInsertion>(
      "import_workspace_image_bytes",
      bytes,
      {
        headers: {
          "x-file-name": encodeURIComponent(fileName),
          "x-document-path": encodeURIComponent(documentPath)
        }
      }
    );
  },

  resolveImageUrl(workspacePath) {
    return convertFileSrc(workspacePath, "scribblemark-asset");
  },

  async revealAsset(workspacePath) {
    await invoke("reveal_workspace_asset", { workspacePath });
  },

  async copyAssetImage(workspacePath) {
    const extension =
      workspacePath.split(".").at(-1)?.toLowerCase() ?? "";
    const mime = IMAGE_MIME_TYPES[extension];
    if (!mime) throw new Error("imageUnsupported");
    const blob = invoke<ArrayBuffer>(
      "read_workspace_image_bytes",
      { workspacePath }
    ).then(
      bytes => new Blob([bytes], { type: mime })
    );
    await writeImageBlobToClipboard(blob);
  },

  async listenWorkspaceChanges(handler) {
    return listen<{ rootPath: string }>("workspace-changed", event =>
      handler(event.payload.rootPath)
    );
  },

  async closeWindow() {
    await invoke("close_active_window");
  },

  async quitApp() {
    await invoke("quit_app");
  },

  async exportHtml(fileName, html) {
    const target = await save({
      title: "Export HTML",
      defaultPath: fileName,
      filters: [{ name: "HTML", extensions: ["html"] }]
    });
    if (!target) return;
    await invoke("write_export_file", { path: target, contents: html });
  },

  async printDocument() {
    await invoke("print_active_window");
  }
};
