import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  CommandPalette,
  type CommandItem
} from "./components/CommandPalette";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { EmptyState } from "./components/EmptyState";
import { ErrorToast } from "./components/ErrorToast";
import { ExternalConflictDialog } from "./components/ExternalConflictDialog";
import { FilePropertiesSheet } from "./components/FilePropertiesSheet";
import { FindReplaceBar } from "./components/FindReplaceBar";
import { MoveFileDialog } from "./components/MoveFileDialog";
import { NewFileDialog } from "./components/NewFileDialog";
import { RenameFileDialog } from "./components/RenameFileDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { WordCountDialog } from "./components/WordCountDialog";
import {
  MarkdownEditor,
  type MarkdownEditorHandle
} from "./features/editor/MarkdownEditor";
import { getCopy, type Copy } from "./i18n";
import { buildHtmlDocument } from "./lib/export";
import {
  buildNativeMenu,
  decodeRecentFileMenuId,
  decodeRecentWorkspaceMenuId
} from "./lib/menu";
import {
  extractOutline,
  getWordStats,
  normalizeFileName,
  stripMarkdownExtension
} from "./lib/text";
import { formatShortcut } from "./lib/platform";
import { platform } from "./platform";
import {
  configureNativeMenu,
  listenNativeMenuCommands
} from "./platform/nativeMenu";
import { usePreferencesStore } from "./stores/usePreferencesStore";
import { useUiStore } from "./stores/useUiStore";
import { useWorkspaceStore } from "./stores/useWorkspaceStore";
import type {
  FileProperties,
  SidebarTab,
  WorkspaceDirectory
} from "./types";

const SourceEditor = lazy(
  () => import("./features/editor/SourceEditor")
);

function localizeError(copy: Copy, error: string): string {
  const candidate = copy[error as keyof Copy];
  return typeof candidate === "string" ? candidate : error;
}

export default function App() {
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const initialized = useRef(false);
  const runCommandRef = useRef<(id: string) => void>(() => undefined);
  const lastDispatchRef = useRef<{
    id: string;
    source: "router" | "native";
    at: number;
  } | null>(null);
  const [replaceExpanded, setReplaceExpanded] = useState(false);
  const [properties, setProperties] = useState<FileProperties | null>(null);
  const [propertiesLoading, setPropertiesLoading] = useState(false);
  const [propertiesError, setPropertiesError] = useState<string | null>(
    null
  );
  const [moveDirectories, setMoveDirectories] = useState<
    WorkspaceDirectory[]
  >([]);
  const [moveLoading, setMoveLoading] = useState(false);
  const [trashBusy, setTrashBusy] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);

  const {
    sourceMode,
    focusMode,
    typewriterMode,
    overlay,
    setSourceMode,
    toggleFocusMode,
    toggleTypewriterMode,
    openOverlay,
    closeOverlay
  } = useUiStore();

  const {
    rootPath,
    rootName,
    files,
    activePath,
    activeName,
    content,
    saveState,
    externalConflict,
    loading,
    error,
    initialize,
    openWorkspace,
    openFile,
    selectFile,
    updateContent,
    save,
    saveAsActiveFile,
    renameActiveFile,
    moveActiveFile,
    trashActiveFile,
    createFile,
    reportError,
    clearError
  } = useWorkspaceStore();

  const {
    theme,
    language,
    customCss,
    sidebarTab,
    sidebarVisible,
    recentFiles,
    recentWorkspaces,
    setTheme,
    toggleTheme,
    setLanguage,
    toggleLanguage,
    setCustomCss,
    setSidebarTab,
    toggleSidebar,
    addRecentFile,
    addRecentWorkspace,
    removeRecentFile,
    removeRecentWorkspace
  } = usePreferencesStore();

  const copy = getCopy(language);
  const hasDocument = Boolean(activePath);
  const outline = useMemo(() => extractOutline(content), [content]);
  const stats = useMemo(() => getWordStats(content), [content]);
  const activeFile = files.find(file => file.path === activePath);
  const documentPath = activeFile?.relativePath ?? activeName;
  const activeDirectory =
    activeFile?.relativePath.split("/").slice(0, -1).join("/") ?? "";

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (saveState !== "unsaved" || !activePath) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activePath, content, save, saveState]);

  useEffect(() => {
    if (!activePath || !activeName) return;
    addRecentFile({
      path: activePath,
      name: activeName,
      relativePath: activeFile?.relativePath ?? activeName,
      rootName: rootName || copy.demoWorkspace,
      rootPath: rootPath ?? "",
      openedAt: Date.now()
    });
  }, [
    activeFile?.relativePath,
    activeName,
    activePath,
    addRecentFile,
    copy.demoWorkspace,
    rootName,
    rootPath
  ]);

  useEffect(() => {
    if (!rootPath) return;
    addRecentWorkspace({
      path: rootPath,
      name: rootName || copy.demoWorkspace,
      openedAt: Date.now()
    });
  }, [
    addRecentWorkspace,
    copy.demoWorkspace,
    rootName,
    rootPath
  ]);

  useEffect(() => {
    if (platform.mode !== "desktop") return;
    const snapshot = usePreferencesStore.getState();
    const paths = [
      ...snapshot.recentFiles.map(file => file.path),
      ...snapshot.recentWorkspaces.map(workspace => workspace.path)
    ];
    const uniquePaths = [...new Set(paths)];
    if (uniquePaths.length === 0) return;

    let cancelled = false;
    void platform
      .pathExists(uniquePaths)
      .then(exists => {
        if (cancelled) return;
        const available = new Map(
          uniquePaths.map((path, index) => [path, exists[index]])
        );
        const latest = usePreferencesStore.getState();
        latest.recentFiles.forEach(file => {
          if (!available.get(file.path)) {
            latest.removeRecentFile(file.path);
          }
        });
        latest.recentWorkspaces.forEach(workspace => {
          if (!available.get(workspace.path)) {
            latest.removeRecentWorkspace(workspace.path);
          }
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    files,
    recentFiles,
    recentWorkspaces,
    removeRecentFile,
    removeRecentWorkspace
  ]);

  const externalSyncTimerRef = useRef<number | null>(null);
  const externalSyncBusyRef = useRef(false);
  const externalSyncPendingRef = useRef(false);
  const scheduleExternalSyncRef = useRef<() => void>(() => undefined);

  const runExternalSync = useCallback(async () => {
    const snapshot = useWorkspaceStore.getState();
    const path = snapshot.activePath;
    if (!path) {
      await snapshot.refreshWorkspace();
      return;
    }

    let diskContent: string | null = null;
    let readFailed = false;
    try {
      diskContent = await platform.readFile(path);
    } catch {
      readFailed = true;
    }

    const afterRead = useWorkspaceStore.getState();
    if (afterRead.activePath !== path) return;
    const refreshed = await afterRead.refreshWorkspace();
    const latest = useWorkspaceStore.getState();
    if (!refreshed || latest.activePath !== path) return;

    if (readFailed || diskContent === null) {
      if (!latest.files.some(file => file.path === path)) {
        latest.markExternalConflict({
          kind: "deleted",
          path,
          name: latest.activeName,
          diskContent: null,
          detectedAt: Date.now()
        });
      }
      return;
    }

    if (diskContent === latest.savedContent) return;
    if (diskContent === latest.content || latest.saveState === "saved") {
      latest.applyExternalContent(diskContent);
      return;
    }
    if (latest.saveState === "saving") return;

    latest.markExternalConflict({
      kind: "modified",
      path,
      name: latest.activeName,
      diskContent,
      detectedAt: Date.now()
    });
  }, []);

  const scheduleExternalSync = useCallback(() => {
    if (externalSyncTimerRef.current !== null) {
      window.clearTimeout(externalSyncTimerRef.current);
    }
    externalSyncTimerRef.current = window.setTimeout(() => {
      externalSyncTimerRef.current = null;
      if (externalSyncBusyRef.current) {
        externalSyncPendingRef.current = true;
        return;
      }
      externalSyncBusyRef.current = true;
      void runExternalSync().finally(() => {
        externalSyncBusyRef.current = false;
        if (externalSyncPendingRef.current) {
          externalSyncPendingRef.current = false;
          scheduleExternalSyncRef.current();
        }
      });
    }, 320);
  }, [runExternalSync]);

  scheduleExternalSyncRef.current = scheduleExternalSync;

  useEffect(() => {
    if (platform.mode !== "desktop") return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void platform
      .listenWorkspaceChanges(rootPath => {
        const currentRoot = useWorkspaceStore.getState().rootPath;
        if (currentRoot && rootPath !== currentRoot) return;
        scheduleExternalSyncRef.current();
      })
      .then(unlisten => {
        if (cancelled) {
          unlisten();
        } else {
          dispose = unlisten;
        }
      })
      .catch(error => {
        reportError(
          error instanceof Error ? error.message : "watchUnavailable"
        );
      });
    return () => {
      cancelled = true;
      dispose?.();
      if (externalSyncTimerRef.current !== null) {
        window.clearTimeout(externalSyncTimerRef.current);
      }
    };
  }, [reportError]);

  useEffect(() => {
    if (externalConflict) {
      openOverlay("external-conflict");
    }
  }, [externalConflict, openOverlay]);

  useEffect(() => {
    if (overlay !== "find-replace") setReplaceExpanded(false);
  }, [overlay]);

  const openFolder = useCallback(() => {
    void openWorkspace();
  }, [openWorkspace]);

  const openSingleFile = useCallback(() => {
    void openFile();
  }, [openFile]);

  const openRecentWorkspace = useCallback(async (path: string) => {
    await useWorkspaceStore.getState().openWorkspaceAt(path);
  }, []);

  const openRecentFile = useCallback(async (path: string) => {
    await useWorkspaceStore.getState().openFileAt(path);
  }, []);

  const requestNewFile = useCallback(() => {
    if (!rootPath) {
      void openWorkspace();
      return;
    }
    clearError();
    openOverlay("new-file");
  }, [clearError, openOverlay, openWorkspace, rootPath]);

  const openCommands = useCallback(() => {
    openOverlay("command-palette");
  }, [openOverlay]);

  const openQuickOpen = useCallback(() => {
    openOverlay("quick-open");
  }, [openOverlay]);

  const openFind = useCallback(
    (withReplace = false) => {
      if (!hasDocument) return;
      setReplaceExpanded(withReplace);
      openOverlay("find-replace");
    },
    [hasDocument, openOverlay]
  );

  const closeFind = useCallback(() => {
    closeOverlay();
    if (!sourceMode) {
      window.setTimeout(() => editorRef.current?.focus(), 20);
    }
  }, [closeOverlay, sourceMode]);

  const openWordCount = useCallback(() => {
    if (!hasDocument) return;
    openOverlay("word-count");
  }, [hasDocument, openOverlay]);

  const openSettings = useCallback(() => {
    openOverlay("settings");
  }, [openOverlay]);

  const openFileProperties = useCallback(
    async (path?: string) => {
      const targetPath =
        path ?? useWorkspaceStore.getState().activePath;
      if (!targetPath) return;
      clearError();
      setProperties(null);
      setPropertiesError(null);
      setPropertiesLoading(true);
      openOverlay("file-properties");
      try {
        const next = await platform.fileProperties(targetPath);
        setProperties(next);
      } catch (propertiesFailure) {
        setPropertiesError(
          propertiesFailure instanceof Error
            ? propertiesFailure.message
            : copy.propertiesFailed
        );
      } finally {
        setPropertiesLoading(false);
      }
    },
    [clearError, copy.propertiesFailed, openOverlay]
  );

  const closeFileProperties = useCallback(() => {
    closeOverlay();
    if (!sourceMode) {
      window.setTimeout(() => editorRef.current?.focus(), 20);
    }
  }, [closeOverlay, sourceMode]);

  const revealFile = useCallback(
    async (path?: string) => {
      const targetPath =
        path ?? useWorkspaceStore.getState().activePath;
      if (!targetPath) return;
      try {
        await platform.revealFile(targetPath);
      } catch (revealFailure) {
        reportError(
          revealFailure instanceof Error
            ? revealFailure.message
            : "revealFailed"
        );
      }
    },
    [reportError]
  );

  const requestRename = useCallback(() => {
    if (!useWorkspaceStore.getState().activePath) return;
    clearError();
    openOverlay("rename-file");
  }, [clearError, openOverlay]);

  const requestMove = useCallback(() => {
    if (!useWorkspaceStore.getState().activePath) return;
    clearError();
    setMoveDirectories([]);
    setMoveLoading(true);
    openOverlay("move-file");
    void platform
      .listDirectories()
      .then(setMoveDirectories)
      .catch(moveFailure => {
        reportError(
          moveFailure instanceof Error
            ? moveFailure.message
            : "moveTargetInvalid"
        );
      })
      .finally(() => setMoveLoading(false));
  }, [clearError, openOverlay, reportError]);

  const requestTrash = useCallback(() => {
    if (!useWorkspaceStore.getState().activePath) return;
    clearError();
    setTrashBusy(false);
    openOverlay("confirm-trash");
  }, [clearError, openOverlay]);

  const submitRename = useCallback(
    async (name: string) => renameActiveFile(name),
    [renameActiveFile]
  );

  const submitMove = useCallback(
    async (targetDirectory: string) =>
      moveActiveFile(targetDirectory),
    [moveActiveFile]
  );

  const confirmTrash = useCallback(async () => {
    setTrashBusy(true);
    const deleted = await trashActiveFile();
    setTrashBusy(false);
    if (!deleted) return;
    closeOverlay();
    if (!sourceMode) {
      window.setTimeout(() => editorRef.current?.focus(), 30);
    }
  }, [closeOverlay, sourceMode, trashActiveFile]);

  const openFileActions = useCallback(
    async (path: string) => {
      if (useWorkspaceStore.getState().activePath !== path) {
        await selectFile(path);
      }
      if (useWorkspaceStore.getState().activePath === path) {
        await openFileProperties(path);
      }
    },
    [openFileProperties, selectFile]
  );

  const flushBeforeExit = useCallback(async () => {
    let state = useWorkspaceStore.getState();
    if (state.externalConflict) {
      openOverlay("external-conflict");
      return false;
    }
    if (state.saveState === "unsaved") {
      await state.save();
      state = useWorkspaceStore.getState();
    }
    if (state.externalConflict) {
      openOverlay("external-conflict");
      return false;
    }
    for (
      let attempt = 0;
      attempt < 20 && state.saveState === "saving";
      attempt += 1
    ) {
      await new Promise(resolve => window.setTimeout(resolve, 40));
      state = useWorkspaceStore.getState();
    }
    if (state.externalConflict) {
      openOverlay("external-conflict");
      return false;
    }
    return state.saveState !== "error";
  }, [openOverlay]);

  const closeWindow = useCallback(async () => {
    if (!(await flushBeforeExit())) return;
    try {
      await platform.closeWindow();
    } catch (closeFailure) {
      reportError(
        closeFailure instanceof Error
          ? closeFailure.message
          : "close"
      );
    }
  }, [flushBeforeExit, reportError]);

  const quitApplication = useCallback(async () => {
    if (!(await flushBeforeExit())) return;
    try {
      await platform.quitApp();
    } catch (quitFailure) {
      reportError(
        quitFailure instanceof Error ? quitFailure.message : "close"
      );
    }
  }, [flushBeforeExit, reportError]);

  const toggleSource = useCallback(() => {
    if (!hasDocument) return;
    if (sourceMode) {
      setSourceMode(false);
      window.setTimeout(() => editorRef.current?.focus(), 40);
      return;
    }
    setSourceMode(true);
  }, [hasDocument, setSourceMode, sourceMode]);

  const exportHtml = useCallback(async () => {
    if (!activePath || !activeName) return;
    const title = stripMarkdownExtension(activeName);
    const body = editorRef.current?.getHTML() ?? "";
    const html = buildHtmlDocument(title, body, customCss);
    try {
      await platform.exportHtml(`${title || "document"}.html`, html);
    } catch (exportError) {
      reportError(
        exportError instanceof Error
          ? exportError.message
          : copy.exportFailed
      );
    }
  }, [activeName, activePath, copy.exportFailed, customCss, reportError]);

  const exportPdf = useCallback(async () => {
    try {
      await platform.printDocument();
    } catch (printError) {
      reportError(
        printError instanceof Error ? printError.message : copy.exportFailed
      );
    }
  }, [copy.exportFailed, reportError]);

  const saveCurrent = useCallback(() => {
    const state = useWorkspaceStore.getState();
    if (state.externalConflict) {
      openOverlay("external-conflict");
      return;
    }
    void state.save();
  }, [openOverlay]);

  const reloadConflictFromDisk = useCallback(() => {
    if (useWorkspaceStore.getState().resolveConflictWithDisk()) {
      closeOverlay();
    }
  }, [closeOverlay]);

  const keepConflictLocalVersion = useCallback(async () => {
    setConflictBusy(true);
    const resolved = await useWorkspaceStore
      .getState()
      .resolveConflictWithLocal();
    setConflictBusy(false);
    if (resolved) closeOverlay();
  }, [closeOverlay]);

  const saveConflictToNewFile = useCallback(async () => {
    setConflictBusy(true);
    closeOverlay();
    const saved = await useWorkspaceStore
      .getState()
      .saveAsActiveFile();
    setConflictBusy(false);
    if (!saved && useWorkspaceStore.getState().externalConflict) {
      openOverlay("external-conflict");
    }
  }, [closeOverlay, openOverlay]);

  const closeConflictedFile = useCallback(() => {
    useWorkspaceStore.getState().closeActiveFile();
    closeOverlay();
  }, [closeOverlay]);

  const handleCreateFile = useCallback(
    async (name: string) => {
      const fileName = normalizeFileName(name);
      const title = stripMarkdownExtension(fileName) || copy.untitled;
      return createFile(fileName, `# ${title}\n\n`);
    },
    [copy.untitled, createFile]
  );

  const setSidebarPanel = useCallback(
    (tab: SidebarTab) => {
      setSidebarTab(tab);
    },
    [setSidebarTab]
  );

  const insertImage = useCallback(async () => {
    const documentPath = useWorkspaceStore.getState().activePath;
    if (!documentPath) return;
    clearError();
    try {
      const insertion = await platform.importImage(documentPath);
      if (
        !insertion ||
        useWorkspaceStore.getState().activePath !== documentPath
      ) {
        return;
      }
      editorRef.current?.insertImage(insertion.source, insertion.name);
    } catch (imageError) {
      reportError(
        imageError instanceof Error
          ? imageError.message
          : "imageImportFailed"
      );
    }
  }, [clearError, reportError]);

  const runCommand = useCallback(
    (id: string) => {
      if (!hasDocument && id.startsWith("format.")) return;

      const recentFilePath = decodeRecentFileMenuId(id);
      if (recentFilePath) {
        void openRecentFile(recentFilePath);
        return;
      }
      const recentWorkspacePath = decodeRecentWorkspaceMenuId(id);
      if (recentWorkspacePath) {
        void openRecentWorkspace(recentWorkspacePath);
        return;
      }

      switch (id) {
        case "app.commands":
          openCommands();
          break;
        case "app.settings":
          openSettings();
          break;
        case "file.quickOpen":
          openQuickOpen();
          break;
        case "file.openFolder":
          openFolder();
          break;
        case "file.openFile":
          openSingleFile();
          break;
        case "file.new":
          requestNewFile();
          break;
        case "file.save":
          saveCurrent();
          break;
        case "file.saveAs":
          void saveAsActiveFile();
          break;
        case "file.reveal":
          void revealFile();
          break;
        case "file.showInSidebar":
          setSidebarPanel("files");
          closeOverlay();
          break;
        case "file.properties":
          void openFileProperties();
          break;
        case "file.move":
          requestMove();
          break;
        case "file.rename":
          requestRename();
          break;
        case "file.trash":
          requestTrash();
          break;
        case "file.close":
          void closeWindow();
          break;
        case "app.quit":
          void quitApplication();
          break;
        case "app.about":
          openSettings();
          break;
        case "help.about":
          openSettings();
          break;
        case "file.exportHtml":
          void exportHtml();
          break;
        case "file.exportPdf":
          void exportPdf();
          break;
        case "edit.find":
          openFind(false);
          break;
        case "edit.replace":
          openFind(true);
          break;
        case "edit.undo":
          if (!sourceMode) editorRef.current?.undo();
          break;
        case "edit.redo":
          if (!sourceMode) editorRef.current?.redo();
          break;
        case "view.sidebar":
          toggleSidebar();
          break;
        case "view.files":
          setSidebarPanel("files");
          break;
        case "view.outline":
          setSidebarPanel("outline");
          break;
        case "view.documents":
          setSidebarPanel("documents");
          break;
        case "view.search":
          setSidebarPanel("search");
          break;
        case "view.sourceMode":
          toggleSource();
          break;
        case "view.focusMode":
          if (!sourceMode) toggleFocusMode();
          break;
        case "view.typewriterMode":
          if (!sourceMode) toggleTypewriterMode();
          break;
        case "view.wordCount":
          openWordCount();
          break;
        case "theme.toggle":
          toggleTheme();
          break;
        case "theme.light":
          setTheme("light");
          break;
        case "theme.dark":
          setTheme("dark");
          break;
        case "language.toggle":
          toggleLanguage();
          break;
        case "format.bold":
          if (!sourceMode) editorRef.current?.toggleBold();
          break;
        case "format.italic":
          if (!sourceMode) editorRef.current?.toggleItalic();
          break;
        case "format.underline":
          if (!sourceMode) editorRef.current?.toggleUnderline();
          break;
        case "format.strike":
          if (!sourceMode) editorRef.current?.toggleStrike();
          break;
        case "format.inlineCode":
          if (!sourceMode) editorRef.current?.toggleInlineCode();
          break;
        case "format.link": {
          if (sourceMode) break;
          const href = window.prompt(copy.insertLinkTitle, "https://");
          if (href !== null) editorRef.current?.setLink(href);
          break;
        }
        case "format.image":
          if (!sourceMode) void insertImage();
          break;
        case "format.clear":
          if (!sourceMode) editorRef.current?.clearFormatting();
          break;
        case "paragraph.h1":
        case "paragraph.h2":
        case "paragraph.h3":
        case "paragraph.h4":
        case "paragraph.h5":
        case "paragraph.h6": {
          if (sourceMode) break;
          const level = Number(id.at(-1)) as 1 | 2 | 3 | 4 | 5 | 6;
          editorRef.current?.setHeading(level);
          break;
        }
        case "paragraph.body":
          if (!sourceMode) editorRef.current?.setParagraph();
          break;
        case "paragraph.bulletList":
          if (!sourceMode) editorRef.current?.toggleBulletList();
          break;
        case "paragraph.orderedList":
          if (!sourceMode) editorRef.current?.toggleOrderedList();
          break;
        case "paragraph.taskList":
          if (!sourceMode) editorRef.current?.toggleTaskList();
          break;
        case "paragraph.quote":
          if (!sourceMode) editorRef.current?.toggleBlockquote();
          break;
        case "paragraph.codeBlock":
          if (!sourceMode) editorRef.current?.toggleCodeBlock();
          break;
        case "paragraph.table":
          if (!sourceMode) editorRef.current?.insertTable();
          break;
        case "paragraph.hr":
          if (!sourceMode) editorRef.current?.insertHorizontalRule();
          break;
        default:
          break;
      }
    },
    [
      closeOverlay,
      closeWindow,
      copy.insertLinkTitle,
      exportHtml,
      exportPdf,
      hasDocument,
      insertImage,
      openFileProperties,
      openCommands,
      openFind,
      openFolder,
      openQuickOpen,
      openRecentFile,
      openRecentWorkspace,
      openSettings,
      openSingleFile,
      openWordCount,
      quitApplication,
      requestMove,
      requestNewFile,
      requestRename,
      requestTrash,
      revealFile,
      save,
      saveCurrent,
      saveAsActiveFile,
      setSidebarPanel,
      setTheme,
      sourceMode,
      toggleFocusMode,
      toggleLanguage,
      toggleSidebar,
      toggleSource,
      toggleTheme,
      toggleTypewriterMode
    ]
  );

  runCommandRef.current = runCommand;

  const dispatchCommand = useCallback(
    (id: string, source: "router" | "native") => {
      const now = performance.now();
      const previous = lastDispatchRef.current;
      if (
        previous &&
        previous.id === id &&
        previous.source !== source &&
        now - previous.at < 80
      ) {
        return;
      }
      lastDispatchRef.current = { id, source, at: now };
      void runCommandRef.current(id);
    },
    []
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listenNativeMenuCommands(id =>
      dispatchCommand(id, "native")
    )
      .then(dispose => {
        if (cancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(error => {
        reportError(
          error instanceof Error ? error.message : "menuUnavailable"
        );
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [dispatchCommand, reportError]);

  const nativeMenu = useMemo(
    () =>
      buildNativeMenu(copy, {
        hasDocument,
        sourceMode,
        focusMode,
        typewriterMode,
        sidebarVisible,
        theme,
        saveState,
        recentFiles,
        recentWorkspaces
      }),
    [
      copy,
      focusMode,
      hasDocument,
      recentFiles,
      recentWorkspaces,
      saveState,
      sidebarVisible,
      sourceMode,
      theme,
      typewriterMode
    ]
  );

  useEffect(() => {
    if (platform.mode !== "desktop") return;
    void configureNativeMenu(nativeMenu).catch(error => {
      reportError(
        error instanceof Error ? error.message : "menuUnavailable"
      );
    });
  }, [nativeMenu, reportError]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (overlay && overlay !== "find-replace") return;
      if (event.isComposing) return;

      const modifier = event.metaKey || event.ctrlKey;
      const code = event.code;
      const target = event.target as HTMLElement | null;
      const externalTextInput = Boolean(
        target?.closest(
          "input, textarea, select, [contenteditable='true']"
        ) && !target.closest(".markdown-editor")
      );

      const fire = (id: string, editorCommand = false) => {
        event.preventDefault();
        event.stopPropagation();
        if (
          editorCommand &&
          (!hasDocument || sourceMode || externalTextInput)
        ) {
          return;
        }
        dispatchCommand(id, "router");
      };

      if (modifier) {
        if (code === "KeyK" && !event.shiftKey && !event.altKey) {
          fire("app.commands");
          return;
        }
        if (code === "KeyP" && !event.shiftKey && !event.altKey) {
          fire("file.quickOpen");
          return;
        }
        if (code === "KeyS" && !event.altKey) {
          fire(event.shiftKey ? "file.saveAs" : "file.save");
          return;
        }
        if (code === "KeyN" && !event.shiftKey && !event.altKey) {
          fire("file.new");
          return;
        }
        if (code === "KeyO" && !event.altKey) {
          fire(event.shiftKey ? "file.openFolder" : "file.openFile");
          return;
        }
        if (code === "KeyF" && !event.shiftKey) {
          fire(event.altKey ? "edit.replace" : "edit.find");
          return;
        }
        if (
          code === "KeyL" &&
          event.shiftKey &&
          !event.altKey
        ) {
          fire("view.sidebar");
          return;
        }
        if (code === "Slash" && !event.shiftKey && !event.altKey) {
          fire("view.sourceMode");
          return;
        }
        if (
          platform.mode === "desktop" &&
          code === "KeyW" &&
          !event.shiftKey &&
          !event.altKey
        ) {
          fire("file.close");
          return;
        }
        if (
          platform.mode === "desktop" &&
          code === "KeyQ" &&
          !event.shiftKey &&
          !event.altKey
        ) {
          fire("app.quit");
          return;
        }
        if (
          code === "KeyU" &&
          event.shiftKey &&
          !event.altKey
        ) {
          fire("view.wordCount");
          return;
        }
        if (code === "KeyB" && !event.shiftKey && !event.altKey) {
          fire("format.bold", true);
          return;
        }
        if (code === "KeyI" && !event.shiftKey && !event.altKey) {
          fire("format.italic", true);
          return;
        }
        if (
          code === "KeyI" &&
          event.shiftKey &&
          !event.altKey
        ) {
          fire("format.image", true);
          return;
        }
        if (code === "KeyU" && !event.shiftKey && !event.altKey) {
          fire("format.underline", true);
          return;
        }
        if (code === "KeyE" && !event.shiftKey && !event.altKey) {
          fire("format.inlineCode", true);
          return;
        }
        if (code === "KeyL" && !event.shiftKey && !event.altKey) {
          fire("format.link", true);
          return;
        }
        if (code === "Backslash" && !event.shiftKey && !event.altKey) {
          fire("format.clear", true);
          return;
        }
        if (code === "KeyX" && event.altKey && !event.shiftKey) {
          fire("format.strike", true);
          return;
        }
        if (code === "KeyQ" && event.altKey && !event.shiftKey) {
          fire("paragraph.quote", true);
          return;
        }
        if (code === "KeyT" && event.altKey && !event.shiftKey) {
          fire("paragraph.table", true);
          return;
        }
        if (code === "KeyK" && event.shiftKey && !event.altKey) {
          fire("paragraph.codeBlock", true);
          return;
        }
        if (code === "KeyX" && event.shiftKey && !event.altKey) {
          fire("paragraph.taskList", true);
          return;
        }
        if (
          code === "Digit8" &&
          event.shiftKey &&
          !event.altKey
        ) {
          fire("paragraph.bulletList", true);
          return;
        }
        if (
          code === "Digit9" &&
          event.shiftKey &&
          !event.altKey
        ) {
          fire("paragraph.orderedList", true);
          return;
        }
        if (
          /^Digit[0-6]$/.test(code) &&
          !event.shiftKey &&
          !event.altKey
        ) {
          const digit = Number(code.slice(-1));
          fire(
            digit === 0 ? "paragraph.body" : `paragraph.h${digit}`,
            true
          );
          return;
        }
        return;
      }

      if (event.key === "F8" && hasDocument && !sourceMode) {
        fire("view.focusMode");
        return;
      }
      if (event.key === "F9" && hasDocument && !sourceMode) {
        fire("view.typewriterMode");
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () =>
      window.removeEventListener("keydown", handleKeyDown, true);
  }, [dispatchCommand, hasDocument, overlay, sourceMode]);

  const commands = useMemo<CommandItem[]>(() => {
    const editorDisabled = !hasDocument || sourceMode;
    const documentDisabled = !hasDocument;
    const command = (
      id: string,
      label: string,
      icon: CommandItem["icon"],
      options: Partial<
        Pick<
          CommandItem,
          "detail" | "hint" | "keywords" | "quick" | "disabled" | "disabledReason"
        >
      > = {}
    ): CommandItem => ({
      id,
      label,
      icon,
      kind: "command",
      group: copy.commandsGroup,
      action: () => runCommand(id),
      ...options
    });

    const commandItems: CommandItem[] = [
      command("file.quickOpen", copy.quickOpen, "search", {
        hint: formatShortcut(copy.shortcutQuickOpen),
        quick: true
      }),
      command("app.commands", copy.commandPalette, "code", {
        hint: formatShortcut(copy.shortcutCommands),
        quick: true
      }),
      command("file.openFile", copy.openFile, "file"),
      command("file.openFolder", copy.openFolder, "folder"),
      command("file.new", copy.newFile, "plus", {
        hint: formatShortcut(copy.shortcutNew)
      }),
      command("file.save", copy.save, "save", {
        hint: formatShortcut(copy.shortcutSave),
        quick: true,
        disabled: !hasDocument,
        disabledReason: copy.noDocumentTitle
      }),
      command("file.saveAs", copy.saveAs, "save", {
        hint: formatShortcut(copy.shortcutSaveAs),
        disabled: !hasDocument || saveState === "saving",
        disabledReason: copy.noDocumentTitle
      }),
      command("file.reveal", copy.revealInFileManager, "folder", {
        disabled: !hasDocument || platform.mode !== "desktop",
        disabledReason:
          platform.mode !== "desktop"
            ? copy.revealUnavailable
            : copy.noDocumentTitle
      }),
      command("file.properties", copy.fileProperties, "info", {
        quick: true,
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("file.showInSidebar", copy.showInSidebar, "sidebar", {
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("file.move", copy.moveFile, "move", {
        disabled: documentDisabled || saveState === "saving",
        disabledReason: copy.noDocumentTitle
      }),
      command("file.rename", copy.renameFile, "rename", {
        disabled: documentDisabled || saveState === "saving",
        disabledReason: copy.noDocumentTitle
      }),
      command("file.trash", copy.deleteFile, "trash", {
        disabled: documentDisabled || saveState === "saving",
        disabledReason: copy.noDocumentTitle
      }),
      command("edit.find", copy.find, "search", {
        hint: formatShortcut(copy.shortcutFind),
        quick: true,
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("edit.replace", copy.findReplace, "code", {
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("view.sourceMode", copy.toggleSourceMode, "code", {
        hint: formatShortcut(copy.shortcutSource),
        quick: true,
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("view.focusMode", copy.toggleFocusMode, "sun", {
        hint: formatShortcut(copy.shortcutFocus),
        quick: true,
        disabled: documentDisabled || sourceMode,
        disabledReason: documentDisabled
          ? copy.noDocumentTitle
          : copy.sourceMode
      }),
      command("view.typewriterMode", copy.toggleTypewriterMode, "check", {
        hint: formatShortcut(copy.shortcutTypewriter),
        quick: true,
        disabled: documentDisabled || sourceMode,
        disabledReason: documentDisabled
          ? copy.noDocumentTitle
          : copy.sourceMode
      }),
      command("view.wordCount", copy.wordCount, "code", {
        hint: formatShortcut(copy.shortcutWordCount),
        quick: true,
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("view.sidebar", copy.toggleSidebar, "sidebar", {
        hint: formatShortcut(copy.shortcutSidebar)
      }),
      command("view.files", copy.files, "folder", { quick: true }),
      command("view.outline", copy.outline, "code", { quick: true }),
      command("view.documents", copy.documents, "file", { quick: true }),
      command("view.search", copy.search, "search", { quick: true }),
      command("file.exportHtml", copy.exportHtml, "export", {
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("file.exportPdf", copy.exportPdf, "printer", {
        disabled: documentDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h1", copy.headingLevel(1), "code", {
        quick: true,
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h2", copy.headingLevel(2), "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h3", copy.headingLevel(3), "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h4", copy.headingLevel(4), "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h5", copy.headingLevel(5), "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.h6", copy.headingLevel(6), "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.body", copy.paragraphStyle, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.bold", copy.bold, "code", {
        hint: formatShortcut("⌘B"),
        quick: true,
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.italic", copy.italic, "code", {
        hint: formatShortcut("⌘I"),
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.underline", copy.underline, "code", {
        hint: formatShortcut("⌘U"),
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.strike", copy.strikethrough, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.inlineCode", copy.inlineCode, "code", {
        hint: formatShortcut("⌘E"),
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.link", copy.link, "code", {
        hint: formatShortcut("⌘L"),
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.image", copy.insertImage, "file", {
        hint: formatShortcut("⌘⇧I"),
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("format.clear", copy.clearFormatting, "close", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.bulletList", copy.bulletList, "code", {
        quick: true,
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.orderedList", copy.orderedList, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.taskList", copy.taskList, "check", {
        quick: true,
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.quote", copy.blockquote, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.codeBlock", copy.codeBlock, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.table", copy.table, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("paragraph.hr", copy.horizontalRule, "code", {
        disabled: editorDisabled,
        disabledReason: copy.noDocumentTitle
      }),
      command("theme.toggle", copy.appearance, "moon"),
      command("language.toggle", copy.language, "settings"),
      command("app.settings", copy.settings, "settings"),
      command("app.about", copy.aboutApp, "info"),
      command("file.close", copy.closeWindow, "close", {
        hint: formatShortcut("⌘W"),
        disabled: platform.mode !== "desktop",
        disabledReason: copy.desktopOnly
      }),
      command("app.quit", copy.quitApp, "close", {
        hint: formatShortcut("⌘Q"),
        disabled: platform.mode !== "desktop",
        disabledReason: copy.desktopOnly
      })
    ];

    const availableRecent = recentFiles.filter(recent =>
      files.some(file => file.path === recent.path)
    );
    const recentPaths = new Set(availableRecent.map(file => file.path));
    const recentItems: CommandItem[] = availableRecent.map(recent => ({
      id: `recent:${recent.path}`,
      label: recent.name,
      detail: recent.relativePath,
      icon: "file",
      kind: "recent-file",
      group: copy.recentFiles,
      action: () => void selectFile(recent.path)
    }));
    const recentWorkspaceItems: CommandItem[] = recentWorkspaces.map(
      workspace => ({
        id: `recent-workspace:${workspace.path}`,
        label: workspace.name,
        detail: workspace.path,
        icon: "folder",
        kind: "recent-file",
        group: copy.recentWorkspaces,
        action: () => void openRecentWorkspace(workspace.path)
      })
    );
    const workspaceItems: CommandItem[] = files
      .filter(file => !recentPaths.has(file.path))
      .sort((left, right) =>
        left.relativePath.localeCompare(right.relativePath)
      )
      .map(file => ({
        id: `file:${file.path}`,
        label: file.name,
        detail: file.relativePath,
        icon: "file",
        kind: "file",
        group: copy.workspaceFiles,
        action: () => void selectFile(file.path)
      }));

    return [
      ...recentWorkspaceItems,
      ...recentItems,
      ...commandItems,
      ...workspaceItems
    ];
  }, [
    copy,
    files,
    hasDocument,
    openRecentWorkspace,
    recentFiles,
    recentWorkspaces,
    runCommand,
    saveState,
    selectFile,
    sourceMode
  ]);

  const errorMessage = error ? localizeError(copy, error) : null;

  return (
    <div
      className="app-shell"
      data-loading={loading}
      data-source-mode={sourceMode}
    >
      <TopBar
        copy={copy}
        theme={theme}
        language={language}
        workspaceName={rootName}
        activeName={activeName}
        saveState={saveState}
        hasDocument={hasDocument}
        onToggleSidebar={toggleSidebar}
        onOpenFolder={openFolder}
        onNewFile={requestNewFile}
        onSave={saveCurrent}
        onExportHtml={() => void exportHtml()}
        onExportPdf={exportPdf}
        onOpenCommands={openCommands}
        onOpenSettings={openSettings}
        onToggleTheme={toggleTheme}
        onToggleLanguage={toggleLanguage}
      />

      <div
        className={`workspace${sidebarVisible ? "" : " is-sidebar-hidden"}`}
      >
        {sidebarVisible ? (
          <Sidebar
            copy={copy}
            files={files}
            outline={outline}
            activePath={activePath}
            rootName={rootName}
            tab={sidebarTab}
            onSetTab={setSidebarPanel}
            onSelectFile={path => void selectFile(path)}
            onFileActions={path => void openFileActions(path)}
            onScrollToHeading={index =>
              editorRef.current?.scrollToHeading(index)
            }
            onOpenFolder={openFolder}
            onNewFile={requestNewFile}
          />
        ) : null}

        <main className="workbench">
          {hasDocument ? (
            <>
              <div
                className={`editor-surface${
                  sourceMode ? " is-source-hidden" : ""
                }`}
                aria-hidden={sourceMode}
              >
                <MarkdownEditor
                  key={activePath ?? "empty"}
                  ref={editorRef}
                  path={activePath ?? ""}
                  documentRelativePath={activeFile?.relativePath ?? ""}
                  content={content}
                  placeholder={copy.noDocumentBody}
                  focusMode={focusMode}
                  typewriterMode={typewriterMode}
                  onChange={updateContent}
                  reportError={reportError}
                />
              </div>
              {sourceMode ? (
                <Suspense
                  fallback={
                    <div className="source-editor-loading">
                      {copy.loadingSource}
                    </div>
                  }
                >
                  <SourceEditor
                    value={content}
                    ariaLabel={copy.sourceMode}
                    placeholderText={copy.sourcePlaceholder}
                    onChange={updateContent}
                  />
                </Suspense>
              ) : null}
              <FindReplaceBar
                open={overlay === "find-replace"}
                copy={copy}
                content={content}
                showReplace={replaceExpanded}
                onShowReplace={() =>
                  setReplaceExpanded(value => !value)
                }
                onContentChange={updateContent}
                onClose={closeFind}
              />
            </>
          ) : (
            <EmptyState
              copy={copy}
              onOpenFolder={openFolder}
              onOpenFile={openSingleFile}
            />
          )}
        </main>
      </div>

      <StatusBar
        copy={copy}
        path={documentPath}
        saveState={saveState}
        words={stats.words}
        lines={stats.lines}
        mode={platform.mode}
        sourceMode={sourceMode}
        focusMode={focusMode}
        typewriterMode={typewriterMode}
        conflict={Boolean(externalConflict)}
        onOpenConflict={() => openOverlay("external-conflict")}
        onOpenWordCount={openWordCount}
      />

      <CommandPalette
        open={
          overlay === "command-palette" || overlay === "quick-open"
        }
        copy={copy}
        commands={commands}
        mode={
          overlay === "quick-open" ? "quick-open" : "commands"
        }
        onClose={closeOverlay}
      />

      <WordCountDialog
        open={overlay === "word-count"}
        copy={copy}
        stats={stats}
        onClose={closeOverlay}
      />

      <SettingsDialog
        open={overlay === "settings"}
        copy={copy}
        language={language}
        theme={theme}
        customCss={customCss}
        onClose={closeOverlay}
        onSetLanguage={setLanguage}
        onSetTheme={setTheme}
        onSaveCss={setCustomCss}
      />

      <NewFileDialog
        open={overlay === "new-file"}
        copy={copy}
        error={errorMessage}
        onClose={() => {
          closeOverlay();
          clearError();
        }}
        onCreate={handleCreateFile}
      />

      <FilePropertiesSheet
        open={overlay === "file-properties"}
        copy={copy}
        language={language}
        properties={properties}
        loading={propertiesLoading}
        error={
          propertiesError
            ? localizeError(copy, propertiesError)
            : null
        }
        canReveal={platform.mode === "desktop"}
        onClose={closeFileProperties}
        onReveal={() => void revealFile()}
        onShowInSidebar={() => {
          setSidebarPanel("files");
          closeFileProperties();
        }}
        onRename={requestRename}
        onMove={requestMove}
        onTrash={requestTrash}
      />

      <RenameFileDialog
        open={overlay === "rename-file"}
        copy={copy}
        initialName={activeName}
        error={errorMessage}
        onClose={() => {
          closeOverlay();
          clearError();
          if (!sourceMode) {
            window.setTimeout(() => editorRef.current?.focus(), 20);
          }
        }}
        onRename={submitRename}
      />

      <MoveFileDialog
        open={overlay === "move-file"}
        copy={copy}
        directories={moveDirectories}
        currentDirectory={activeDirectory}
        loading={moveLoading}
        error={errorMessage}
        onClose={() => {
          closeOverlay();
          clearError();
        }}
        onMove={submitMove}
      />

      <ConfirmDialog
        open={overlay === "confirm-trash"}
        copy={copy}
        title={copy.trashConfirmTitle}
        body={copy.trashConfirmBody(
          activeFile?.relativePath ?? activeName
        )}
        confirmLabel={copy.moveToTrash}
        busy={trashBusy}
        onClose={() => {
          if (trashBusy) return;
          closeOverlay();
          clearError();
        }}
        onConfirm={() => void confirmTrash()}
      />

      <ExternalConflictDialog
        open={
          overlay === "external-conflict" &&
          Boolean(externalConflict)
        }
        copy={copy}
        conflict={externalConflict}
        busy={conflictBusy}
        onReload={reloadConflictFromDisk}
        onKeepLocal={() => void keepConflictLocalVersion()}
        onSaveAs={() => void saveConflictToNewFile()}
        onCloseFile={closeConflictedFile}
        onDismiss={closeOverlay}
      />

      {errorMessage &&
      overlay !== "new-file" &&
      overlay !== "file-properties" &&
      overlay !== "rename-file" &&
      overlay !== "move-file" ? (
        <ErrorToast message={errorMessage} onDismiss={clearError} />
      ) : null}

      <style id="scribblemark-custom-css">{customCss}</style>
    </div>
  );
}
