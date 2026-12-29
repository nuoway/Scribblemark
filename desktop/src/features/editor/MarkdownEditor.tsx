import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef
} from "react";
import { Extension } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { Markdown } from "@tiptap/markdown";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  isSupportedImageFile,
  resolveWorkspaceImagePath
} from "../../lib/imageAssets";
import { platform } from "../../platform";
import { AssetImage } from "./AssetImage";

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

const focusPluginKey = new PluginKey("scribblemarkFocusDecoration");
const focusState = { enabled: false };
const EXTERNAL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp)$/i;

function resolveDisplayImageSource(
  source: string,
  documentRelativePath: string
): string {
  if (!source) return "";
  if (/^(data:|blob:)/i.test(source)) return source;
  if (EXTERNAL_SCHEME.test(source) || source.startsWith("/")) return "";

  const workspacePath = resolveWorkspaceImagePath(
    documentRelativePath,
    source
  );
  if (!workspacePath) return "";
  return platform.resolveImageUrl(workspacePath);
}

const FocusDecoration = Extension.create({
  name: "scribblemarkFocusDecoration",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: focusPluginKey,
        props: {
          decorations(state) {
            if (!focusState.enabled) return null;
            const { $from } = state.selection;
            const position = $from.depth > 0 ? $from.before(1) : 0;
            const node =
              state.doc.nodeAt(position) ?? state.doc.firstChild;
            if (!node) return null;
            return DecorationSet.create(state.doc, [
              Decoration.node(position, position + node.nodeSize, {
                class: "is-focus-block"
              })
            ]);
          }
        }
      })
    ];
  }
});

export interface MarkdownEditorHandle {
  getHTML: () => string;
  getMarkdown: () => string;
  scrollToHeading: (index: number) => void;
  focus: () => void;
  undo: () => void;
  redo: () => void;
  toggleBold: () => void;
  toggleItalic: () => void;
  toggleUnderline: () => void;
  toggleStrike: () => void;
  toggleInlineCode: () => void;
  setLink: (href: string) => void;
  clearFormatting: () => void;
  setHeading: (level: HeadingLevel) => void;
  setParagraph: () => void;
  toggleBulletList: () => void;
  toggleOrderedList: () => void;
  toggleTaskList: () => void;
  toggleBlockquote: () => void;
  toggleCodeBlock: () => void;
  insertTable: () => void;
  insertHorizontalRule: () => void;
  insertImage: (source: string, alt?: string) => void;
}

interface MarkdownEditorProps {
  path: string;
  documentRelativePath: string;
  content: string;
  placeholder: string;
  focusMode: boolean;
  typewriterMode: boolean;
  onChange: (markdown: string) => void;
  reportError: (message: string) => void;
}

function imageFilesFromTransfer(
  transfer: DataTransfer | null
): File[] | null {
  if (!transfer) return null;
  const files = Array.from(transfer.files ?? []);
  if (files.length === 0) {
    for (const item of Array.from(transfer.items ?? [])) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  const candidates = files.filter(
    file => file.type.startsWith("image/") || IMAGE_NAME.test(file.name)
  );
  return candidates.length > 0 ? candidates : null;
}

export const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
  {
    path,
    documentRelativePath,
    content,
    placeholder,
    focusMode,
    typewriterMode,
    onChange,
    reportError
  },
  ref
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const loadedPath = useRef<string | null>(null);
  const lastEmitted = useRef<string | null>(null);
  const typewriterModeRef = useRef(typewriterMode);
  const documentRelativePathRef = useRef(documentRelativePath);
  const documentPathRef = useRef(path);
  const exportingImagesRef = useRef(false);
  const changeHandler = useRef(onChange);
  const reportErrorRef = useRef(reportError);
  const insertImageFilesRef = useRef<(files: File[]) => void>(
    () => undefined
  );
  changeHandler.current = onChange;
  reportErrorRef.current = reportError;
  typewriterModeRef.current = typewriterMode;
  documentRelativePathRef.current = documentRelativePath;
  documentPathRef.current = path;

  const assetImage = useMemo(
    () =>
      AssetImage.configure({
        allowBase64: true,
        inline: false,
        resolveSrc(source) {
          if (exportingImagesRef.current) return source;
          return resolveDisplayImageSource(
            source,
            documentRelativePathRef.current
          );
        },
        getDocumentPath: () => documentPathRef.current,
        getDocumentRelativePath: () => documentRelativePathRef.current,
        reportError(message) {
          reportErrorRef.current(message);
        }
      }),
    []
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true
        }
      }),
      Markdown.configure({
        indentation: { style: "space", size: 2 }
      }),
      assetImage,
      TableKit.configure({
        table: { resizable: false }
      }),
      TaskList,
      TaskItem.configure({
        nested: true
      }),
      FocusDecoration,
      Placeholder.configure({
        placeholder,
        emptyEditorClass: "is-editor-empty"
      })
    ],
    content: "",
    contentType: "markdown",
    editorProps: {
      attributes: {
        class: "markdown-editor",
        spellcheck: "true",
        "aria-label": placeholder
      },
      handlePaste(_view, event) {
        const files = imageFilesFromTransfer(event.clipboardData);
        if (!files) return false;
        event.preventDefault();
        insertImageFilesRef.current(files);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false;
        const files = imageFilesFromTransfer(event.dataTransfer);
        if (!files) return false;
        event.preventDefault();
        const coordinates = view.posAtCoords({
          left: event.clientX,
          top: event.clientY
        });
        if (coordinates) {
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.near(view.state.doc.resolve(coordinates.pos))
            )
          );
        }
        insertImageFilesRef.current(files);
        return true;
      }
    },
    onUpdate: ({ editor: currentEditor }) => {
      const markdown = currentEditor.getMarkdown();
      lastEmitted.current = markdown;
      changeHandler.current(markdown);
      if (typewriterModeRef.current) {
        window.setTimeout(scrollCursorToCenter, 20);
      }
    }
  });

  insertImageFilesRef.current = files => {
    if (!editor) return;
    const documentPath = documentPathRef.current;
    void (async () => {
      for (const file of files) {
        if (!isSupportedImageFile(file)) {
          reportErrorRef.current("imageUnsupported");
          continue;
        }
        try {
          const insertion = await platform.importImageFile(
            documentPath,
            file
          );
          if (documentPathRef.current !== documentPath) return;
          editor
            .chain()
            .focus()
            .setImage({
              src: insertion.source,
              alt: insertion.name
            })
            .run();
        } catch (error) {
          reportErrorRef.current(
            error instanceof Error ? error.message : String(error)
          );
        }
      }
    })();
  };

  const scrollCursorToCenter = () => {
    if (!editor || !scrollRef.current) return;
    const coordinates = editor.view.coordsAtPos(editor.state.selection.head);
    const bounds = scrollRef.current.getBoundingClientRect();
    const target = bounds.top + bounds.height * 0.5;
    const delta = coordinates.top - target;
    if (Math.abs(delta) < 48) return;
    scrollRef.current.scrollBy({
      top: delta,
      behavior: "smooth"
    });
  };

  useEffect(() => {
    if (!editor) return;
    if (loadedPath.current !== path) {
      editor.commands.setContent(content, {
        emitUpdate: false,
        contentType: "markdown"
      });
      loadedPath.current = path;
      lastEmitted.current = content;

      const frame = window.requestAnimationFrame(() => {
        editor.commands.focus("start");
      });
      return () => window.cancelAnimationFrame(frame);
    }

    if (
      content !== lastEmitted.current &&
      content !== editor.getMarkdown()
    ) {
      editor.commands.setContent(content, {
        emitUpdate: false,
        contentType: "markdown"
      });
      lastEmitted.current = content;
    }
  }, [content, editor, path]);

  useEffect(() => {
    if (!editor) return;
    focusState.enabled = focusMode;
    editor.view.dispatch(editor.state.tr);
  }, [editor, focusMode]);

  useImperativeHandle(
    ref,
    () => ({
      getHTML() {
        exportingImagesRef.current = true;
        try {
          return editor?.getHTML() ?? "";
        } finally {
          exportingImagesRef.current = false;
        }
      },
      getMarkdown() {
        return editor?.getMarkdown() ?? "";
      },
      scrollToHeading(index) {
        const root = editor?.view.dom;
        const heading = root?.querySelectorAll("h1, h2, h3, h4, h5, h6")[index];
        heading?.scrollIntoView({ behavior: "smooth", block: "start" });
      },
      focus() {
        editor?.commands.focus();
      },
      undo() {
        editor?.chain().focus().undo().run();
      },
      redo() {
        editor?.chain().focus().redo().run();
      },
      toggleBold() {
        editor?.chain().focus().toggleBold().run();
      },
      toggleItalic() {
        editor?.chain().focus().toggleItalic().run();
      },
      toggleUnderline() {
        editor?.chain().focus().toggleUnderline().run();
      },
      toggleStrike() {
        editor?.chain().focus().toggleStrike().run();
      },
      toggleInlineCode() {
        editor?.chain().focus().toggleCode().run();
      },
      setLink(href) {
        if (!href.trim()) {
          editor?.chain().focus().extendMarkRange("link").unsetLink().run();
          return;
        }
        editor
          ?.chain()
          .focus()
          .extendMarkRange("link")
          .setLink({ href: href.trim() })
          .run();
      },
      clearFormatting() {
        editor?.chain().focus().unsetAllMarks().run();
      },
      setHeading(level) {
        editor?.chain().focus().toggleHeading({ level }).run();
      },
      setParagraph() {
        editor?.chain().focus().setParagraph().run();
      },
      toggleBulletList() {
        editor?.chain().focus().toggleBulletList().run();
      },
      toggleOrderedList() {
        editor?.chain().focus().toggleOrderedList().run();
      },
      toggleTaskList() {
        editor?.chain().focus().toggleTaskList().run();
      },
      toggleBlockquote() {
        editor?.chain().focus().toggleBlockquote().run();
      },
      toggleCodeBlock() {
        editor?.chain().focus().toggleCodeBlock().run();
      },
      insertTable() {
        editor
          ?.chain()
          .focus()
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run();
      },
      insertHorizontalRule() {
        editor?.chain().focus().setHorizontalRule().run();
      },
      insertImage(source, alt) {
        editor
          ?.chain()
          .focus()
          .setImage({
            src: source,
            alt: alt || undefined
          })
          .run();
      }
    }),
    [editor]
  );

  return (
    <div
      className={`editor-scroll${focusMode ? " is-focus-mode" : ""}${
        typewriterMode ? " is-typewriter-mode" : ""
      }`}
      ref={scrollRef}
    >
      <div className="editor-paper">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
});
