import type { Copy } from "../i18n";
import type { NativeMenuSpec } from "../platform/nativeMenu";
import type {
  RecentFile,
  RecentWorkspace,
  SaveState,
  Theme
} from "../types";
import { isMacPlatform } from "./platform";

export interface NativeMenuState {
  hasDocument: boolean;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  sidebarVisible: boolean;
  theme: Theme;
  saveState: SaveState;
  recentFiles: RecentFile[];
  recentWorkspaces: RecentWorkspace[];
}

const separator: NativeMenuSpec = { kind: "separator" };
const RECENT_FILE_PREFIX = "file.recentFile:";
const RECENT_WORKSPACE_PREFIX = "file.recentWorkspace:";

function item(
  id: string,
  label: string,
  accelerator?: string,
  enabled = true
): NativeMenuSpec {
  return {
    kind: "normal",
    id,
    label,
    accelerator,
    enabled
  };
}

function check(
  id: string,
  label: string,
  checked: boolean,
  accelerator?: string,
  enabled = true
): NativeMenuSpec {
  return {
    kind: "checkbox",
    id,
    label,
    checked,
    accelerator,
    enabled
  };
}

function predefined(role: string): NativeMenuSpec {
  return { kind: "predefined", role };
}

function submenu(
  label: string,
  children: NativeMenuSpec[]
): NativeMenuSpec {
  return { kind: "submenu", label, children };
}

function recentId(prefix: string, path: string): string {
  return `${prefix}${encodeURIComponent(path)}`;
}

function decodeRecentId(prefix: string, id: string): string | null {
  if (!id.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(id.slice(prefix.length));
  } catch {
    return null;
  }
}

export function decodeRecentFileMenuId(id: string): string | null {
  return decodeRecentId(RECENT_FILE_PREFIX, id);
}

export function decodeRecentWorkspaceMenuId(id: string): string | null {
  return decodeRecentId(RECENT_WORKSPACE_PREFIX, id);
}

function recentFileMenu(copy: Copy, files: RecentFile[]): NativeMenuSpec {
  const seen = new Set<string>();
  const children = files
    .filter(file => {
      if (!file.path || seen.has(file.path)) return false;
      seen.add(file.path);
      return true;
    })
    .slice(0, 20)
    .map(file =>
      item(
        recentId(RECENT_FILE_PREFIX, file.path),
        file.relativePath || file.name
      )
    );

  if (children.length === 0) {
    children.push(
      item("file.recentFiles.empty", copy.noRecentFilesMenu, undefined, false)
    );
  }
  return submenu(copy.recentFiles, children);
}

function recentWorkspaceMenu(
  copy: Copy,
  workspaces: RecentWorkspace[]
): NativeMenuSpec {
  const seen = new Set<string>();
  const children = workspaces
    .filter(workspace => {
      if (!workspace.path || seen.has(workspace.path)) return false;
      seen.add(workspace.path);
      return true;
    })
    .slice(0, 10)
    .map(workspace =>
      item(
        recentId(RECENT_WORKSPACE_PREFIX, workspace.path),
        workspace.name || workspace.path
      )
    );

  if (children.length === 0) {
    children.push(
      item(
        "file.recentWorkspaces.empty",
        copy.noRecentWorkspacesMenu,
        undefined,
        false
      )
    );
  }
  return submenu(copy.recentWorkspaces, children);
}

export function buildNativeMenu(
  copy: Copy,
  state: NativeMenuState
): NativeMenuSpec[] {
  const mac = isMacPlatform();
  const hasDocument = state.hasDocument;
  const canMutate =
    hasDocument && state.saveState !== "saving";
  const editorCommands = hasDocument && !state.sourceMode;

  const fileMenu = submenu(copy.menuFile, [
    item("file.new", copy.newFile, "CmdOrCtrl+N"),
    item("file.openFile", copy.openFile, "CmdOrCtrl+O"),
    item("file.openFolder", copy.openFolder, "CmdOrCtrl+Shift+O"),
    item("file.quickOpen", copy.quickOpen, "CmdOrCtrl+P"),
    separator,
    recentFileMenu(copy, state.recentFiles),
    recentWorkspaceMenu(copy, state.recentWorkspaces),
    separator,
    item(
      "file.save",
      copy.save,
      "CmdOrCtrl+S",
      hasDocument && state.saveState !== "saving"
    ),
    item("file.saveAs", copy.saveAs, "CmdOrCtrl+Shift+S", canMutate),
    separator,
    item("file.reveal", copy.revealInFileManager, undefined, hasDocument),
    item("file.showInSidebar", copy.showInSidebar, undefined, hasDocument),
    item("file.properties", copy.fileProperties, undefined, hasDocument),
    item("file.move", copy.moveFile, undefined, canMutate),
    item("file.rename", copy.renameFile, undefined, canMutate),
    separator,
    item("file.trash", copy.deleteFile, undefined, canMutate),
    separator,
    item("file.exportHtml", copy.exportHtml, undefined, hasDocument),
    item("file.exportPdf", copy.exportPdf, "CmdOrCtrl+Alt+P", hasDocument),
    separator,
    item("file.close", copy.closeWindow, "CmdOrCtrl+W"),
    ...(!mac
      ? [
          separator,
          item("app.settings", copy.settings, "CmdOrCtrl+,"),
          item("app.about", copy.aboutApp),
          item("app.quit", copy.quitApp, "CmdOrCtrl+Q")
        ]
      : [])
  ]);

  const editMenu = submenu(copy.menuEdit, [
    item("edit.undo", copy.undo, "CmdOrCtrl+Z", editorCommands),
    item("edit.redo", copy.redo, "CmdOrCtrl+Shift+Z", editorCommands),
    separator,
    predefined("cut"),
    predefined("copy"),
    predefined("paste"),
    predefined("selectAll"),
    separator,
    item("edit.find", copy.find, "CmdOrCtrl+F", hasDocument),
    item("edit.replace", copy.findReplace, "CmdOrCtrl+Alt+F", hasDocument)
  ]);

  const paragraphMenu = submenu(copy.menuParagraph, [
    ...[1, 2, 3, 4, 5, 6].map(level =>
      item(
        `paragraph.h${level}`,
        copy.headingLevel(level),
        `CmdOrCtrl+${level}`,
        editorCommands
      )
    ),
    item("paragraph.body", copy.paragraphStyle, "CmdOrCtrl+0", editorCommands),
    separator,
    item(
      "paragraph.bulletList",
      copy.bulletList,
      "CmdOrCtrl+Shift+8",
      editorCommands
    ),
    item(
      "paragraph.orderedList",
      copy.orderedList,
      "CmdOrCtrl+Shift+9",
      editorCommands
    ),
    item(
      "paragraph.taskList",
      copy.taskList,
      "CmdOrCtrl+Shift+X",
      editorCommands
    ),
    item(
      "paragraph.quote",
      copy.blockquote,
      "CmdOrCtrl+Alt+Q",
      editorCommands
    ),
    item(
      "paragraph.codeBlock",
      copy.codeBlock,
      "CmdOrCtrl+Shift+K",
      editorCommands
    ),
    item(
      "paragraph.table",
      copy.table,
      "CmdOrCtrl+Alt+T",
      editorCommands
    ),
    item(
      "paragraph.hr",
      copy.horizontalRule,
      undefined,
      editorCommands
    )
  ]);

  const formatMenu = submenu(copy.menuFormat, [
    item("format.bold", copy.bold, "CmdOrCtrl+B", editorCommands),
    item("format.italic", copy.italic, "CmdOrCtrl+I", editorCommands),
    item("format.underline", copy.underline, "CmdOrCtrl+U", editorCommands),
    item(
      "format.strike",
      copy.strikethrough,
      "CmdOrCtrl+Alt+X",
      editorCommands
    ),
    item(
      "format.inlineCode",
      copy.inlineCode,
      "CmdOrCtrl+E",
      editorCommands
    ),
    item("format.link", copy.link, "CmdOrCtrl+L", editorCommands),
    item(
      "format.image",
      copy.insertImage,
      "CmdOrCtrl+Shift+I",
      editorCommands
    ),
    separator,
    item(
      "format.clear",
      copy.clearFormatting,
      "CmdOrCtrl+\\",
      editorCommands
    )
  ]);

  const viewMenu = submenu(copy.menuView, [
    check(
      "view.sidebar",
      copy.toggleSidebar,
      state.sidebarVisible,
      "CmdOrCtrl+Shift+L"
    ),
    item("view.files", copy.files, "CmdOrCtrl+Shift+3"),
    item("view.outline", copy.outline, "CmdOrCtrl+Shift+1"),
    item("view.documents", copy.documents, "CmdOrCtrl+Shift+2"),
    item("view.search", copy.search, "CmdOrCtrl+Shift+F"),
    separator,
    check(
      "view.sourceMode",
      copy.toggleSourceMode,
      state.sourceMode,
      "CmdOrCtrl+/",
      hasDocument
    ),
    check(
      "view.focusMode",
      copy.toggleFocusMode,
      state.focusMode,
      "F8",
      editorCommands
    ),
    check(
      "view.typewriterMode",
      copy.toggleTypewriterMode,
      state.typewriterMode,
      "F9",
      editorCommands
    ),
    separator,
    item(
      "view.wordCount",
      copy.wordCount,
      "CmdOrCtrl+Shift+U",
      hasDocument
    )
  ]);

  const themeMenu = submenu(copy.menuTheme, [
    check("theme.light", copy.light, state.theme === "light"),
    check("theme.dark", copy.dark, state.theme === "dark"),
    separator,
    item("language.toggle", copy.language)
  ]);

  const helpMenu = submenu(copy.menuHelp, [
    item("help.about", copy.aboutApp)
  ]);

  const menus = [fileMenu, editMenu, paragraphMenu, formatMenu, viewMenu, themeMenu];

  if (mac) {
    menus.unshift(
      submenu(copy.appName, [
        item("app.about", copy.aboutApp),
        separator,
        item("app.settings", copy.settings, "CmdOrCtrl+,"),
        separator,
        predefined("services"),
        separator,
        predefined("hide"),
        predefined("hideOthers"),
        predefined("showAll"),
        separator,
        item("app.quit", copy.quitApp, "CmdOrCtrl+Q")
      ])
    );
    menus.push(
      submenu(copy.menuWindow, [
        predefined("minimize"),
        predefined("maximize"),
        separator,
        predefined("fullscreen")
      ])
    );
  }

  menus.push(helpMenu);
  return menus;
}
