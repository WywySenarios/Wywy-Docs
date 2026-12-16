import { isAbsolute, join } from "node:path";

export const TRACKED_PREFIXES: readonly string[] = ["docs/", "internal/"];
export const SAVE_REQUEST_TTL_MS = 5_000;

export function isMdxPath(path: string): boolean {
  return path.toLowerCase().endsWith(".mdx");
}

export function isTrackedDocPath(path: string): boolean {
  return (
    path.endsWith(".mdx") &&
    TRACKED_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

export function mergeMarkdownFiles<T extends { path: string }>(
  markdownFiles: readonly T[],
  allFiles: readonly T[],
): T[] {
  const merged: T[] = [];
  const seen = new Set<string>();
  for (const file of markdownFiles) {
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    merged.push(file);
  }
  for (const file of allFiles) {
    if (!isMdxPath(file.path) || seen.has(file.path)) continue;
    seen.add(file.path);
    merged.push(file);
  }
  return merged;
}

export interface KeydownLike {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  key: string;
}

export function isSaveShortcut(evt: KeydownLike): boolean {
  return (
    (evt.ctrlKey || evt.metaKey) &&
    !evt.shiftKey &&
    !evt.altKey &&
    evt.key.toLowerCase() === "s"
  );
}

export function isSaveRequestExpired(
  requestedAt: number | undefined,
  now: number,
): boolean {
  if (requestedAt === undefined) return false;
  const elapsed = now - requestedAt;
  return elapsed < 0 || elapsed > SAVE_REQUEST_TTL_MS;
}

export function shouldFormatAfterSave(
  path: string,
  requestedAt: number | undefined,
  now: number,
  formattingPaths: ReadonlySet<string>,
): boolean {
  if (requestedAt === undefined) return false;
  if (isSaveRequestExpired(requestedAt, now)) return false;
  if (formattingPaths.has(path)) return false;
  return isTrackedDocPath(path);
}

export function buildFormatArgs(root: string, path: string): string[] {
  return ["--root", root, path];
}

export function resolveCliPath(basePath: string, configured: string): string {
  const trimmed = configured.trim();
  if (trimmed === "") {
    return join(basePath, ".venv", "bin", "wywy-docs-format");
  }
  if (isAbsolute(trimmed)) return trimmed;
  return join(basePath, trimmed);
}
