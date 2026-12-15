const EXTERNAL_SCHEME = /^[a-z][a-z\d+.-]*:/i;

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
