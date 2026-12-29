const EXTERNAL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp"
};

function decodeSegment(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment);
    if (
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function resolveWorkspaceImagePath(
  documentRelativePath: string,
  source: string
): string | null {
  const trimmed = source.trim();
  if (
    !trimmed ||
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    EXTERNAL_SCHEME.test(trimmed)
  ) {
    return null;
  }

  const documentSegments = documentRelativePath
    .split("/")
    .filter(Boolean);
  documentSegments.pop();

  const resolvedSegments = [...documentSegments];
  for (const encoded of trimmed.split("/")) {
    if (!encoded) return null;
    const segment = decodeSegment(encoded);
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (resolvedSegments.length === 0) return null;
      resolvedSegments.pop();
      continue;
    }
    resolvedSegments.push(segment);
  }

  return resolvedSegments.length > 0
    ? resolvedSegments.join("/")
    : null;
}

function encodeImagePathSegment(segment: string): string {
  let encoded = "";
  for (const byte of new TextEncoder().encode(segment)) {
    const isUnreserved =
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5f ||
      byte === 0x7e;
    encoded += isUnreserved
      ? String.fromCharCode(byte)
      : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return encoded;
}

export function relativeWorkspaceImageSource(
  documentRelativePath: string,
  workspacePath: string
): string | null {
  const target = workspacePath.split("/").filter(Boolean);
  if (
    target.length < 3 ||
    target[0] !== "assets" ||
    target[1] !== "images" ||
    target.some(
      segment =>
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        [...segment].some(character => character.charCodeAt(0) < 32)
    )
  ) {
    return null;
  }

  const documentDirectory = documentRelativePath.split("/").filter(Boolean);
  documentDirectory.pop();
  let shared = 0;
  while (
    shared < documentDirectory.length &&
    shared < target.length - 1 &&
    documentDirectory[shared] === target[shared]
  ) {
    shared += 1;
  }
  return [
    ...documentDirectory.slice(shared).map(() => ".."),
    ...target.slice(shared)
  ]
    .map(encodeImagePathSegment)
    .join("/");
}

interface ImageDestination {
  start: number;
  end: number;
  source: string;
}

function isEscaped(value: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && value[cursor] === "\\"; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findImageDestination(
  line: string,
  marker: number
): ImageDestination | null {
  let depth = 0;
  let closingBracket = -1;
  for (let index = marker + 1; index < line.length; index += 1) {
    if (isEscaped(line, index)) continue;
    if (line[index] === "[") {
      depth += 1;
    } else if (line[index] === "]") {
      if (depth === 1) {
        closingBracket = index;
        break;
      }
      if (depth > 0) depth -= 1;
    }
  }
  if (closingBracket < 0 || line[closingBracket + 1] !== "(") return null;

  let cursor = closingBracket + 2;
  while (line[cursor] === " " || line[cursor] === "\t") cursor += 1;

  if (line[cursor] === "<") {
    const start = cursor + 1;
    let end = start;
    while (end < line.length) {
      if (isEscaped(line, end)) {
        end += 2;
        continue;
      }
      if (line[end] === "<") return null;
      if (line[end] === ">") {
        return end > start
          ? { start, end, source: line.slice(start, end) }
          : null;
      }
      end += 1;
    }
    return null;
  }

  const start = cursor;
  let parentheses = 0;
  while (cursor < line.length) {
    if (isEscaped(line, cursor)) {
      cursor += 2;
      continue;
    }
    const character = line[cursor];
    if (character === "(") {
      parentheses += 1;
    } else if (character === ")") {
      if (parentheses === 0) break;
      parentheses -= 1;
    } else if (
      parentheses === 0 &&
      (character === " " || character === "\t")
    ) {
      break;
    }
    cursor += 1;
  }
  return cursor > start
    ? { start, end: cursor, source: line.slice(start, cursor) }
    : null;
}

function findClosingBackticks(
  line: string,
  start: number,
  count: number
): number {
  let cursor = start;
  while (cursor < line.length) {
    if (line[cursor] !== "`") {
      cursor += 1;
      continue;
    }
    let run = 0;
    while (line[cursor + run] === "`") run += 1;
    if (run === count) return cursor + run;
    cursor += run;
  }
  return -1;
}

function rewriteImageDestinations(
  line: string,
  replacer: (source: string) => string | null
): string {
  let output = "";
  let copiedUntil = 0;
  let cursor = 0;
  while (cursor < line.length) {
    if (line[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (line[cursor] === "`") {
      let count = 0;
      while (line[cursor + count] === "`") count += 1;
      const closing = findClosingBackticks(line, cursor + count, count);
      cursor = closing >= 0 ? closing : cursor + count;
      continue;
    }
    if (line[cursor] === "!" && line[cursor + 1] === "[") {
      const destination = findImageDestination(line, cursor);
      if (!destination) {
        cursor += 2;
        continue;
      }
      const replacement = replacer(destination.source);
      if (replacement !== null && replacement !== destination.source) {
        output +=
          line.slice(copiedUntil, destination.start) + replacement;
        copiedUntil = destination.end;
      }
      cursor = destination.end;
      continue;
    }
    cursor += 1;
  }
  return output + line.slice(copiedUntil);
}

export function rewriteMarkdownImageDestinations(
  markdown: string,
  replacer: (source: string) => string | null
): string {
  const lines = markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let fenceCharacter: "`" | "~" | null = null;
  let fenceLength = 0;

  return lines
    .map(line => {
      const content = line.replace(/\r?\n$/, "");
      const trimmed = content.replace(/^ {0,3}/, "");
      const run = trimmed.match(/^(`{3,}|~{3,})/)?.[1];

      if (fenceCharacter) {
        if (
          run?.[0] === fenceCharacter &&
          run.length >= fenceLength &&
          /^\s*$/.test(trimmed.slice(run.length))
        ) {
          fenceCharacter = null;
          fenceLength = 0;
        }
        return line;
      }

      if (run) {
        const character = run[0] as "`" | "~";
        const remainder = trimmed.slice(run.length);
        if (!(character === "`" && remainder.includes("`"))) {
          fenceCharacter = character;
          fenceLength = run.length;
          return line;
        }
      }

      const ending = line.slice(content.length);
      return rewriteImageDestinations(content, replacer) + ending;
    })
    .join("");
}

export function relocateMarkdownImageSources(
  currentDocumentRelativePath: string,
  nextDocumentRelativePath: string,
  markdown: string
): string {
  return rewriteMarkdownImageDestinations(markdown, source => {
    const workspacePath = resolveWorkspaceImagePath(
      currentDocumentRelativePath,
      source
    );
    if (!workspacePath?.startsWith("assets/images/")) return null;
    return relativeWorkspaceImageSource(
      nextDocumentRelativePath,
      workspacePath
    );
  });
}

export function imageFileNameForFile(file: File): string | null {
  const suppliedName = file.name.trim();
  const suppliedExtension = suppliedName.includes(".")
    ? suppliedName.split(".").at(-1)?.toLowerCase() ?? ""
    : "";
  if (IMAGE_EXTENSIONS.has(suppliedExtension)) {
    return suppliedName;
  }

  const inferredExtension = IMAGE_MIME_EXTENSIONS[file.type.toLowerCase()];
  return inferredExtension ? `image.${inferredExtension}` : null;
}

export function isSupportedImageFile(file: File): boolean {
  if (file.type && !file.type.toLowerCase().startsWith("image/")) {
    return false;
  }
  return imageFileNameForFile(file) !== null;
}
