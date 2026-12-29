import { mergeAttributes } from "@tiptap/core";
import Image, {
  type ImageOptions
} from "@tiptap/extension-image";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { AssetImageNodeView } from "./AssetImageNodeView";

export interface AssetImageOptions extends ImageOptions {
  resolveSrc: (source: string) => string;
  getDocumentPath: () => string;
  getDocumentRelativePath: () => string;
  reportError: (message: string) => void;
}

export const AssetImage = Image.extend<AssetImageOptions>({
  addOptions() {
    return {
      ...(this.parent?.() ?? {
        inline: false,
        allowBase64: false,
        HTMLAttributes: {},
        resize: false
      }),
      resolveSrc: (source: string) => source,
      getDocumentPath: () => "",
      getDocumentRelativePath: () => "",
      reportError: () => undefined
    } as AssetImageOptions;
  },

  addNodeView() {
    return ReactNodeViewRenderer(AssetImageNodeView);
  },

  parseHTML() {
    return [
      {
        tag: "img[data-scribblemark-src]",
        getAttrs: element => {
          const source = element.getAttribute(
            "data-scribblemark-src"
          );
          if (!source) return false;
          return {
            src: source,
            alt: element.getAttribute("alt"),
            title: element.getAttribute("title"),
            width: element.getAttribute("width"),
            height: element.getAttribute("height")
          };
        }
      },
      ...(this.parent?.() ?? [])
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const source =
      typeof node.attrs.src === "string" ? node.attrs.src : "";
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-scribblemark-src": source,
        src: this.options.resolveSrc(source)
      })
    ];
  }
});
