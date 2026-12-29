import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent
} from "react";
import { createPortal } from "react-dom";
import {
  NodeViewWrapper,
  type NodeViewProps
} from "@tiptap/react";
import { getCopy } from "../../i18n";
import { resolveWorkspaceImagePath } from "../../lib/imageAssets";
import { platform } from "../../platform";
import { usePreferencesStore } from "../../stores/usePreferencesStore";
import type { AssetImageOptions } from "./AssetImage";

interface ContextMenuState {
  x: number;
  y: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("copyPathFailed");
}

export function AssetImageNodeView({
  node,
  selected,
  updateAttributes,
  extension,
  editor,
  getPos
}: NodeViewProps) {
  const options = extension.options as AssetImageOptions;
  const language = usePreferencesStore(state => state.language);
  const copy = getCopy(language);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<
    "image" | "path" | null
  >(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const copiedTimer = useRef<number | null>(null);

  const source =
    typeof node.attrs.src === "string" ? node.attrs.src : "";
  const alt =
    typeof node.attrs.alt === "string" ? node.attrs.alt : "";
  const title =
    typeof node.attrs.title === "string" ? node.attrs.title : undefined;
  const displaySource = options.resolveSrc(source);
  const missing = !displaySource || failedSource === displaySource;
  const workspacePath = resolveWorkspaceImagePath(
    options.getDocumentRelativePath(),
    source
  );

  useEffect(() => {
    setFailedSource(null);
  }, [displaySource]);

  useEffect(() => {
    if (!menu) return;
    const closeOnPointer = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      setMenu(null);
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const close = () => setMenu(null);
    document.addEventListener("pointerdown", closeOnPointer, true);
    document.addEventListener("keydown", closeOnKey, true);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointer, true);
      document.removeEventListener("keydown", closeOnKey, true);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) {
        window.clearTimeout(copiedTimer.current);
      }
    },
    []
  );

  const openMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      const position = getPos();
      if (typeof position === "number") {
        editor.commands.setNodeSelection(position);
      }
    } catch {
    }
    setMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 230)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 190))
    });
  };

  const chooseReplacement = async () => {
    setMenu(null);
    setBusy(true);
    const documentPath = options.getDocumentPath();
    try {
      if (!documentPath) throw new Error("imageImportFailed");
      const insertion = await platform.importImage(documentPath);
      if (!insertion) return;
      updateAttributes({
        src: insertion.source,
        alt: alt || insertion.name
      });
      setFailedSource(null);
      setReloadNonce(value => value + 1);
    } catch (error) {
      options.reportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const revealImage = async () => {
    setMenu(null);
    if (!workspacePath) {
      options.reportError("imagePathInvalid");
      return;
    }
    try {
      await platform.revealAsset(workspacePath);
    } catch (error) {
      options.reportError(errorMessage(error));
    }
  };

  const copyMarkdownPath = async () => {
    setMenu(null);
    try {
      await copyText(source);
      setFeedback("path");
      if (copiedTimer.current !== null) {
        window.clearTimeout(copiedTimer.current);
      }
      copiedTimer.current = window.setTimeout(() => {
        setFeedback(null);
        copiedTimer.current = null;
      }, 1800);
    } catch (error) {
      options.reportError(errorMessage(error));
    }
  };

  const copyImage = async () => {
    setMenu(null);
    if (!workspacePath) {
      options.reportError("imagePathInvalid");
      return;
    }
    try {
      await platform.copyAssetImage(workspacePath);
      setFeedback("image");
      if (copiedTimer.current !== null) {
        window.clearTimeout(copiedTimer.current);
      }
      copiedTimer.current = window.setTimeout(() => {
        setFeedback(null);
        copiedTimer.current = null;
      }, 1800);
    } catch (error) {
      options.reportError(errorMessage(error));
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      className={`asset-image-node${selected ? " is-selected" : ""}${
        missing ? " is-missing" : ""
      }`}
      contentEditable={false}
      data-asset-image-wrapper="true"
      onContextMenu={openMenu}
    >
      <div className="asset-image-frame">
        {missing ? (
          <div className="asset-image-missing" role="status">
            <div className="asset-image-missing-title">
              {copy.imageMissingTitle}
            </div>
            <div className="asset-image-missing-body">
              {copy.imageMissingBody}
            </div>
            <code>{source || "image"}</code>
            <button
              type="button"
              disabled={busy}
              onClick={() => void chooseReplacement()}
            >
              {busy ? copy.relinkingImage : copy.relinkImage}
            </button>
          </div>
        ) : (
          <img
            key={`${displaySource}-${reloadNonce}`}
            src={displaySource}
            alt={alt}
            title={title}
            width={node.attrs.width ?? undefined}
            height={node.attrs.height ?? undefined}
            data-scribblemark-src={source}
            draggable={true}
            onError={() => setFailedSource(displaySource)}
          />
        )}
        {busy && !missing ? (
          <div className="asset-image-busy">{copy.relinkingImage}</div>
        ) : null}
        {feedback ? (
          <div className="asset-image-feedback" role="status">
            {feedback === "image" ? copy.copiedImage : copy.copiedImagePath}
          </div>
        ) : null}
      </div>

      {menu
        ? createPortal(
            <div
              ref={menuRef}
              className="image-context-menu"
              role="menu"
              aria-label={copy.imageActions}
              style={{ left: menu.x, top: menu.y }}
              onContextMenu={event => event.preventDefault()}
            >
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => void chooseReplacement()}
              >
                {missing ? copy.relinkImage : copy.replaceImage}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={platform.mode !== "desktop" || !workspacePath}
                onClick={() => void revealImage()}
              >
                {copy.revealInFileManager}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!workspacePath}
                onClick={() => void copyImage()}
              >
                {copy.copyImage}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void copyMarkdownPath()}
              >
                {copy.copyImagePath}
              </button>
            </div>,
            document.body
          )
        : null}
    </NodeViewWrapper>
  );
}
