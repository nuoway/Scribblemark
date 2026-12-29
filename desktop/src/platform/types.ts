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

export interface PlatformAdapter {
  readonly mode: "desktop" | "browser";
  initialize(): Promise<OpenWorkspaceResult | null>;
  openWorkspace(): Promise<OpenWorkspaceResult | null>;
  openWorkspacePath(path: string): Promise<OpenWorkspaceResult | null>;
  openFile(): Promise<OpenWorkspaceResult | null>;
  openFilePath(path: string): Promise<OpenWorkspaceResult | null>;
  readFile(path: string): Promise<string>;
  saveFile(
    path: string,
    content: string,
    expectedContent?: string
  ): Promise<SaveFileResult>;
  createFile(
    name: string,
    content: string
  ): Promise<{ snapshot: OpenWorkspaceResult["snapshot"]; file: FileEntry }>;
  saveAs(
    path: string,
    content: string,
    suggestedName: string
  ): Promise<FileMutationResult | null>;
  renameFile(path: string, name: string): Promise<FileMutationResult>;
  moveFile(
    path: string,
    targetDirectory: string
  ): Promise<FileMutationResult>;
  trashFile(path: string): Promise<WorkspaceSnapshot>;
  listDirectories(): Promise<WorkspaceDirectory[]>;
  fileProperties(path: string): Promise<FileProperties>;
  revealFile(path: string): Promise<void>;
  refreshWorkspace(): Promise<WorkspaceSnapshot>;
  pathExists(paths: string[]): Promise<boolean[]>;
  importImage(documentPath: string): Promise<ImageInsertion | null>;
  importImageFile(
    documentPath: string,
    file: File
  ): Promise<ImageInsertion>;
  resolveImageUrl(workspacePath: string): string;
  revealAsset(workspacePath: string): Promise<void>;
  copyAssetImage(workspacePath: string): Promise<void>;
  listenWorkspaceChanges(
    handler: (rootPath: string) => void
  ): Promise<() => void>;
  closeWindow(): Promise<void>;
  quitApp(): Promise<void>;
  exportHtml(fileName: string, html: string): Promise<void>;
  printDocument(): Promise<void>;
}
