import type {
  App,
  CachedMetadata,
  EventRef,
  TAbstractFile,
  TFile,
} from "obsidian";

import { isMdxPath, mergeMarkdownFiles } from "./policy.js";

interface FileCacheEntry {
  hash?: string;
}

interface MetadataCacheInternals {
  computeFileMetadataAsync(file: TFile): unknown;
  getCache(path: string): CachedMetadata | null;
  fileCache?: Record<string, FileCacheEntry>;
  metadataCache?: Record<string, CachedMetadata>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isMdxFile(file: TAbstractFile): file is TFile {
  return (
    isRecord(file) && typeof file.extension === "string" && isMdxPath(file.path)
  );
}

function getMetadataCacheInternals(app: App): MetadataCacheInternals | null {
  const metadataCache = app.metadataCache as unknown as MetadataCacheInternals;
  if (
    typeof metadataCache.computeFileMetadataAsync !== "function" ||
    typeof metadataCache.getCache !== "function" ||
    !isRecord(metadataCache.fileCache) ||
    !isRecord(metadataCache.metadataCache)
  ) {
    return null;
  }
  return metadataCache;
}

export function installMdxIndexing(app: App): () => void {
  const metadataCache = getMetadataCacheInternals(app);
  const vault = app.vault;
  if (
    metadataCache === null ||
    typeof vault.getMarkdownFiles !== "function" ||
    typeof vault.getFiles !== "function" ||
    typeof vault.on !== "function" ||
    typeof vault.offref !== "function"
  ) {
    return () => {};
  }

  const originalGetMarkdownFiles = vault.getMarkdownFiles;
  const originalComputeFileMetadataAsync =
    metadataCache.computeFileMetadataAsync;
  const originalGetCache = metadataCache.getCache;

  const indexFile = (file: TFile): void => {
    try {
      const result = metadataCache.computeFileMetadataAsync(file);
      if (result !== undefined && result !== null) {
        void Promise.resolve(result).catch(() => undefined);
      }
    } catch {
      // Indexing is best effort; Obsidian owns the metadata cache state.
    }
  };

  const indexIfMdx = (file: TAbstractFile): void => {
    if (isMdxFile(file)) indexFile(file);
  };

  vault.getMarkdownFiles = function (): TFile[] {
    return mergeMarkdownFiles(
      originalGetMarkdownFiles.call(vault),
      vault.getFiles(),
    );
  };

  metadataCache.computeFileMetadataAsync = function (file: TFile): unknown {
    if (!isMdxPath(file.path)) {
      return originalComputeFileMetadataAsync.call(metadataCache, file);
    }
    const originalExtension = file.extension;
    file.extension = "md";
    try {
      return originalComputeFileMetadataAsync.call(metadataCache, file);
    } finally {
      file.extension = originalExtension;
    }
  };

  metadataCache.getCache = function (path: string): CachedMetadata | null {
    if (!isMdxPath(path)) {
      return originalGetCache.call(metadataCache, path);
    }
    const fileCache = metadataCache.fileCache;
    const metadata = metadataCache.metadataCache;
    if (fileCache === undefined || metadata === undefined) {
      return originalGetCache.call(metadataCache, path);
    }
    const entry = fileCache[path];
    if (entry === undefined) return null;
    const hash = entry.hash;
    if (typeof hash !== "string" || hash === "") return {};
    return metadata[hash] ?? null;
  };

  const refs: EventRef[] = [
    vault.on("create", indexIfMdx),
    vault.on("modify", indexIfMdx),
    vault.on("rename", indexIfMdx),
  ];

  for (const file of vault.getFiles()) {
    if (isMdxFile(file)) indexFile(file);
  }

  return () => {
    vault.getMarkdownFiles = originalGetMarkdownFiles;
    metadataCache.computeFileMetadataAsync = originalComputeFileMetadataAsync;
    metadataCache.getCache = originalGetCache;
    for (const ref of refs) vault.offref(ref);
  };
}
