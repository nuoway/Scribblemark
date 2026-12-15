import { mergeAttributes } from "@tiptap/core";
import Image, {
  type ImageOptions
} from "@tiptap/extension-image";

interface AssetImageOptions extends ImageOptions {
  resolveSrc: (source: string) => string;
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
      resolveSrc: (source: string) => source
    } as AssetImageOptions;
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
