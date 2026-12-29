import { create } from "zustand";
import { normalizeFileName } from "../lib/text";
import { platform } from "../platform";
import type {
  ExternalFileConflict,
  FileEntry,
  FileMutationResult,
  OpenWorkspaceResult,
  SaveState,
  WorkspaceSnapshot
} from "../types";

interface WorkspaceStore {
  rootPath: string | null;
  rootName: string;
  files: FileEntry[];
  activePath: string | null;
  activeName: string;
  content: string;
  savedContent: string;
  saveState: SaveState;
  externalConflict: ExternalFileConflict | null;
  loading: boolean;
  error: string | null;
  initialize: () => Promise<void>;
  openWorkspace: () => Promise<void>;
  openWorkspaceAt: (path: string) => Promise<boolean>;
  openFile: () => Promise<void>;
  openFileAt: (path: string) => Promise<boolean>;
  selectFile: (path: string) => Promise<void>;
  updateContent: (content: string) => void;
  save: () => Promise<void>;
  saveAsActiveFile: () => Promise<boolean>;
  renameActiveFile: (name: string) => Promise<boolean>;
  moveActiveFile: (targetDirectory: string) => Promise<boolean>;
  trashActiveFile: () => Promise<boolean>;
  createFile: (name: string, initialContent: string) => Promise<boolean>;
  refreshWorkspace: () => Promise<boolean>;
  applyExternalContent: (content: string) => void;
  markExternalConflict: (conflict: ExternalFileConflict) => void;
  resolveConflictWithDisk: () => boolean;
  resolveConflictWithLocal: () => Promise<boolean>;
  closeActiveFile: () => void;
  reportError: (message: string) => void;
  clearError: () => void;
}

function clean(): Pick<
  WorkspaceStore,
  "rootPath" | "rootName" | "files" | "activePath" | "activeName" | "content" | "savedContent" | "saveState" | "externalConflict"
> {
  return {
    rootPath: null,
    rootName: "",
    files: [],
    activePath: null,
    activeName: "",
    content: "",
    savedContent: "",
    saveState: "saved",
    externalConflict: null
  };
}

function fromResult(result: OpenWorkspaceResult) {
  const active = result.snapshot.files.find(
    file => file.path === result.activePath
  );
  return {
    rootPath: result.snapshot.rootPath,
    rootName: result.snapshot.rootName,
    files: result.snapshot.files,
    activePath: result.activePath,
    activeName: active?.name ?? "",
    content: result.content,
    savedContent: result.content,
    saveState: "saved" as const,
    externalConflict: null
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function fromMutation(
  result: FileMutationResult,
  content: string
) {
  const nextContent = result.content ?? content;
  const active = result.snapshot.files.find(
    file => file.path === result.activePath
  );
  return {
    rootPath: result.snapshot.rootPath,
    rootName: result.snapshot.rootName,
    files: result.snapshot.files,
    activePath: result.activePath,
    activeName: active?.name ?? "",
    content: nextContent,
    savedContent: nextContent,
    saveState: "saved" as const,
    externalConflict: null
  };
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  ...clean(),
  loading: false,
  error: null,

  async initialize() {
    set({ loading: true, error: null });
    try {
      const result = await platform.initialize();
      if (result) set(fromResult(result));
    } catch (error) {
      set({ error: messageOf(error) });
    } finally {
      set({ loading: false });
    }
  },

  async openWorkspace() {
    if (get().externalConflict) return;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved" ||
        get().externalConflict
      ) {
        return;
      }
    }
    set({ loading: true, error: null });
    try {
      const result = await platform.openWorkspace();
      if (result) set(fromResult(result));
    } catch (error) {
      set({ error: messageOf(error) });
    } finally {
      set({ loading: false });
    }
  },

  async openWorkspaceAt(path) {
    if (get().externalConflict) return false;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved" ||
        get().externalConflict
      ) {
        return false;
      }
    }
    set({ loading: true, error: null });
    try {
      const result = await platform.openWorkspacePath(path);
      if (!result) return false;
      set(fromResult(result));
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async openFile() {
    if (get().externalConflict) return;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved" ||
        get().externalConflict
      ) {
        return;
      }
    }
    set({ loading: true, error: null });
    try {
      const result = await platform.openFile();
      if (result) set(fromResult(result));
    } catch (error) {
      set({ error: messageOf(error) });
    } finally {
      set({ loading: false });
    }
  },

  async openFileAt(path) {
    if (get().externalConflict) return false;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved" ||
        get().externalConflict
      ) {
        return false;
      }
    }
    set({ loading: true, error: null });
    try {
      const result = await platform.openFilePath(path);
      if (!result) return false;
      set(fromResult(result));
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async selectFile(path) {
    if (get().activePath === path) return;
    if (get().externalConflict) return;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved" ||
        get().externalConflict
      ) {
        return;
      }
    }

    set({ loading: true, error: null });
    try {
      const content = await platform.readFile(path);
      const file = get().files.find(entry => entry.path === path);
      set({
        activePath: path,
        activeName: file?.name ?? "",
        content,
        savedContent: content,
        saveState: "saved"
      });
    } catch (error) {
      set({ error: messageOf(error) });
    } finally {
      set({ loading: false });
    }
  },

  updateContent(content) {
    if (content === get().content) return;
    set({ content, saveState: "unsaved" });
  },

  async save() {
    const {
      activePath,
      activeName,
      content,
      savedContent,
      saveState,
      externalConflict
    } = get();
    if (externalConflict) return;
    if (!activePath || saveState === "saved" || saveState === "saving") return;

    set({ saveState: "saving", error: null });
    try {
      const result = await platform.saveFile(
        activePath,
        content,
        savedContent
      );
      if (result.status === "externalDeleted") {
        set({
          saveState: "unsaved",
          externalConflict: {
            kind: "deleted",
            path: activePath,
            name: activeName,
            diskContent: null,
            detectedAt: Date.now()
          }
        });
        return;
      }
      if (result.status === "externalModified") {
        if (result.diskContent === content) {
          set({
            savedContent: content,
            saveState: "saved",
            externalConflict: null
          });
          return;
        }
        set({
          saveState: "unsaved",
          externalConflict: {
            kind: "modified",
            path: activePath,
            name: activeName,
            diskContent: result.diskContent,
            detectedAt: Date.now()
          }
        });
        return;
      }
      const currentContent = get().content;
      set({
        savedContent: content,
        saveState: currentContent === content ? "saved" : "unsaved"
      });
    } catch (error) {
      set({ saveState: "error", error: messageOf(error) });
    }
  },

  async saveAsActiveFile() {
    const { activePath, activeName, content } = get();
    if (!activePath) return false;
    set({ error: null, loading: true });
    try {
      const result = await platform.saveAs(
        activePath,
        content,
        activeName
      );
      if (!result) return false;
      set(fromMutation(result, content));
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async renameActiveFile(name) {
    if (get().externalConflict) return false;
    const safeName = normalizeFileName(name);
    if (safeName.includes("/") || safeName.includes("\\")) {
      set({ error: "invalidName" });
      return false;
    }
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved"
      ) {
        return false;
      }
    }
    const { activePath, content } = get();
    if (!activePath) return false;
    set({ error: null, loading: true });
    try {
      const result = await platform.renameFile(activePath, safeName);
      set(fromMutation(result, content));
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async moveActiveFile(targetDirectory) {
    if (get().externalConflict) return false;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved"
      ) {
        return false;
      }
    }
    const { activePath, content } = get();
    if (!activePath) return false;
    set({ error: null, loading: true });
    try {
      const result = await platform.moveFile(
        activePath,
        targetDirectory
      );
      set(fromMutation(result, content));
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async trashActiveFile() {
    if (get().externalConflict) return false;
    if (get().saveState === "unsaved") {
      await get().save();
      if (
        get().saveState === "error" ||
        get().saveState === "unsaved"
      ) {
        return false;
      }
    }
    const { activePath } = get();
    if (!activePath) return false;
    const previousFiles = get().files;
    const deletedIndex = previousFiles.findIndex(
      file => file.path === activePath
    );
    set({ error: null, loading: true });
    try {
      const snapshot = await platform.trashFile(activePath);
      const nextFile =
        snapshot.files[
          Math.min(
            Math.max(deletedIndex, 0),
            Math.max(snapshot.files.length - 1, 0)
          )
        ] ?? null;
      if (!nextFile) {
        set({
          rootPath: snapshot.rootPath,
          rootName: snapshot.rootName,
          files: snapshot.files,
          activePath: null,
          activeName: "",
          content: "",
          savedContent: "",
          saveState: "saved",
          externalConflict: null
        });
        return true;
      }
      const content = await platform.readFile(nextFile.path);
      set({
        rootPath: snapshot.rootPath,
        rootName: snapshot.rootName,
        files: snapshot.files,
        activePath: nextFile.path,
        activeName: nextFile.name,
        content,
        savedContent: content,
        saveState: "saved",
        externalConflict: null
      });
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async createFile(name, initialContent) {
    if (get().externalConflict) return false;
    const safeName = normalizeFileName(name);
    if (safeName.includes("/") || safeName.includes("\\")) {
      set({ error: "invalidName" });
      return false;
    }
    if (get().files.some(file => file.name === safeName)) {
      set({ error: "fileExists" });
      return false;
    }

    set({ loading: true, error: null });
    try {
      const result = await platform.createFile(safeName, initialContent);
      set({
        rootPath: result.snapshot.rootPath,
        rootName: result.snapshot.rootName,
        files: result.snapshot.files,
        activePath: result.file.path,
        activeName: result.file.name,
        content: initialContent,
        savedContent: initialContent,
        saveState: "saved",
        externalConflict: null
      });
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    } finally {
      set({ loading: false });
    }
  },

  async refreshWorkspace() {
    if (!get().rootPath) return false;
    try {
      const snapshot = await platform.refreshWorkspace();
      set({
        files: snapshot.files,
        rootName: snapshot.rootName,
        rootPath: snapshot.rootPath
      });
      return true;
    } catch (error) {
      set({ error: messageOf(error) });
      return false;
    }
  },

  applyExternalContent(content) {
    set({
      content,
      savedContent: content,
      saveState: "saved",
      externalConflict: null
    });
  },

  markExternalConflict(conflict) {
    set({ externalConflict: conflict });
  },

  resolveConflictWithDisk() {
    const conflict = get().externalConflict;
    if (
      !conflict ||
      conflict.kind !== "modified" ||
      conflict.diskContent === null
    ) {
      return false;
    }
    get().applyExternalContent(conflict.diskContent);
    return true;
  },

  async resolveConflictWithLocal() {
    const conflict = get().externalConflict;
    if (!conflict || conflict.kind !== "modified") return false;
    const content = get().content;
    set({ saveState: "saving", error: null });
    try {
      await platform.saveFile(conflict.path, content);
      const currentContent = get().content;
      set({
        savedContent: content,
        saveState:
          currentContent === content ? "saved" : "unsaved",
        externalConflict: null
      });
      return true;
    } catch (error) {
      set({
        saveState: "error",
        error: messageOf(error),
        externalConflict: conflict
      });
      return false;
    }
  },

  closeActiveFile() {
    set({
      activePath: null,
      activeName: "",
      content: "",
      savedContent: "",
      saveState: "saved",
      externalConflict: null
    });
  },

  reportError(message) {
    set({ error: message });
  },

  clearError() {
    set({ error: null });
  }
}));

export function workspaceSnapshotFromStore(
  state: WorkspaceStore
): WorkspaceSnapshot {
  return {
    rootPath: state.rootPath ?? "",
    rootName: state.rootName,
    files: state.files
  };
}
