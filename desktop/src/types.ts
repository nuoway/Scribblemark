export type Language = "en" | "zh";
export type Theme = "dark" | "light";
export type SaveState = "saved" | "unsaved" | "saving" | "error";
export type SidebarTab = "files" | "outline" | "documents" | "search";
export type ExternalConflictKind = "modified" | "deleted";
export type OverlayKind =
  | "command-palette"
  | "quick-open"
  | "find-replace"
  | "word-count"
  | "settings"
  | "new-file"
  | "rename-file"
  | "move-file"
  | "file-properties"
  | "confirm-trash"
  | "external-conflict";

export interface FileEntry {
  path: string;
  name: string;
  relativePath: string;
  modified: number | null;
}

export interface WorkspaceSnapshot {
  rootPath: string;
  rootName: string;
  files: FileEntry[];
}

export interface OpenWorkspaceResult {
  snapshot: WorkspaceSnapshot;
  activePath: string | null;
  content: string;
}

export interface FileMutationResult {
  snapshot: WorkspaceSnapshot;
  activePath: string;
  content?: string;
}

export type SaveFileStatus =
  | "saved"
  | "externalModified"
  | "externalDeleted";

export interface SaveFileResult {
  status: SaveFileStatus;
  diskContent: string | null;
}

export interface WorkspaceDirectory {
  path: string;
  relativePath: string;
}

export interface FileProperties {
  path: string;
  name: string;
  relativePath: string;
  size: number;
  createdAt: number | null;
  modifiedAt: number | null;
  readonly: boolean;
  encoding: string;
  lineCount: number;
}

export interface ImageInsertion {
  source: string;
  workspacePath: string;
  name: string;
}

export interface OutlineItem {
  level: number;
  text: string;
  index: number;
}

export interface RecentFile {
  path: string;
  name: string;
  relativePath: string;
  rootName: string;
  rootPath: string;
  openedAt: number;
}

export interface RecentWorkspace {
  path: string;
  name: string;
  openedAt: number;
}

export interface ExternalFileConflict {
  kind: ExternalConflictKind;
  path: string;
  name: string;
  diskContent: string | null;
  detectedAt: number;
}

export interface WordStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  lines: number;
  paragraphs: number;
  readingMinutes: number;
}
