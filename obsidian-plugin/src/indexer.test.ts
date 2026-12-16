import assert from "node:assert/strict";
import { test } from "node:test";

import type { App, CachedMetadata, EventRef, TFile } from "obsidian";

import { installMdxIndexing } from "./indexer.js";

interface FakeFile {
  path: string;
  extension?: string;
}

type FakeListener = (...args: unknown[]) => unknown;

interface FakeEventRef {
  name: string;
  callback: FakeListener;
}

interface FakeVault {
  files: FakeFile[];
  getMarkdownFiles(): FakeFile[];
  getFiles(): FakeFile[];
  on(name: string, callback: FakeListener): EventRef;
  offref(ref: EventRef): void;
  emit(name: string, ...args: unknown[]): void;
}

interface FakeMetadata {
  fileCache: Record<string, { hash?: string }>;
  metadataCache: Record<string, CachedMetadata>;
  computeCalls: Array<{ path: string; extension?: string }>;
  getCacheCalls: string[];
  throwOnPath: string | null;
  computeFileMetadataAsync(file: FakeFile): Promise<void> | void;
  getCache(path: string): CachedMetadata | null;
}

function makeFakeApp(files: FakeFile[]): {
  app: App;
  vault: FakeVault;
  metadata: FakeMetadata;
} {
  const listeners = new Map<string, Set<FakeListener>>();
  const refs = new Set<FakeEventRef>();

  const vault: FakeVault = {
    files,
    getMarkdownFiles() {
      return this.files.filter((file) => file.extension === "md");
    },
    getFiles() {
      return this.files;
    },
    on(name, callback) {
      const ref = { name, callback };
      refs.add(ref);
      const named = listeners.get(name) ?? new Set<FakeListener>();
      named.add(callback);
      listeners.set(name, named);
      return ref as unknown as EventRef;
    },
    offref(ref) {
      const fakeRef = ref as unknown as FakeEventRef;
      listeners.get(fakeRef.name)?.delete(fakeRef.callback);
      refs.delete(fakeRef);
    },
    emit(name, ...args) {
      for (const listener of [...(listeners.get(name) ?? [])]) {
        listener(...args);
      }
    },
  };

  const metadata: FakeMetadata = {
    fileCache: {},
    metadataCache: {},
    computeCalls: [],
    getCacheCalls: [],
    throwOnPath: null,
    computeFileMetadataAsync(file) {
      this.computeCalls.push({ path: file.path, extension: file.extension });
      if (file.path === this.throwOnPath) {
        throw new Error("boom");
      }
      return Promise.resolve();
    },
    getCache(path) {
      this.getCacheCalls.push(path);
      if (path.startsWith("missing/")) return null;
      if (path.endsWith(".md")) return { links: [] };
      return {};
    },
  };

  return {
    app: { vault, metadataCache: metadata } as unknown as App,
    vault,
    metadata,
  };
}

test("test_install_mdx_indexing_merges_mdx_files_and_reindexes_existing", () => {
  const md = { path: "docs/a.md", extension: "md" };
  const mdx = { path: "docs/b.mdx", extension: "mdx" };
  const upper = { path: "docs/C.MDX", extension: "MDX" };
  const other = { path: "docs/image.png", extension: "png" };
  const { app, vault, metadata } = makeFakeApp([md, mdx, upper, other]);

  const cleanup = installMdxIndexing(app);

  assert.deepStrictEqual(
    vault.getMarkdownFiles().map((file) => file.path),
    ["docs/a.md", "docs/b.mdx", "docs/C.MDX"],
  );
  assert.deepStrictEqual(metadata.computeCalls, [
    { path: "docs/b.mdx", extension: "md" },
    { path: "docs/C.MDX", extension: "md" },
  ]);
  assert.strictEqual(mdx.extension, "mdx");
  assert.strictEqual(upper.extension, "MDX");
  cleanup();
});

test("test_install_mdx_indexing_spoofs_extension_and_restores_even_on_throw", () => {
  const { app, metadata } = makeFakeApp([]);
  installMdxIndexing(app);

  const md = { path: "docs/note.md", extension: "md" };
  metadata.computeFileMetadataAsync(md);
  assert.deepStrictEqual(metadata.computeCalls.at(-1), {
    path: "docs/note.md",
    extension: "md",
  });

  const mdx = { path: "docs/throw.mdx", extension: "mdx" };
  metadata.throwOnPath = mdx.path;
  assert.throws(() => metadata.computeFileMetadataAsync(mdx), /boom/);
  assert.strictEqual(mdx.extension, "mdx");
  assert.deepStrictEqual(metadata.computeCalls.at(-1), {
    path: "docs/throw.mdx",
    extension: "md",
  });
});

test("test_install_mdx_indexing_get_cache_resolves_mdx_metadata_by_hash", () => {
  const { app, metadata } = makeFakeApp([]);
  const cached: CachedMetadata = { links: [] };
  metadata.fileCache = {
    "docs/cached.mdx": { hash: "h1" },
    "docs/empty.mdx": { hash: "" },
    "docs/stale.mdx": { hash: "missing" },
  };
  metadata.metadataCache = { h1: cached };
  installMdxIndexing(app);

  assert.strictEqual(metadata.getCache("docs/cached.mdx"), cached);
  assert.deepStrictEqual(metadata.getCache("docs/empty.mdx"), {});
  assert.strictEqual(metadata.getCache("docs/stale.mdx"), null);
  assert.strictEqual(metadata.getCache("docs/absent.mdx"), null);
  assert.deepStrictEqual(metadata.getCache("docs/note.md"), { links: [] });
  assert.deepStrictEqual(metadata.getCacheCalls, ["docs/note.md"]);
});

test("test_install_mdx_indexing_reindexes_on_create_modify_and_rename", () => {
  const { app, vault, metadata } = makeFakeApp([]);
  installMdxIndexing(app);
  metadata.computeCalls.length = 0;

  const created = { path: "docs/created.mdx", extension: "mdx" };
  const modified = { path: "docs/modified.mdx", extension: "mdx" };
  const renamed = { path: "docs/renamed.mdx", extension: "mdx" };
  const md = { path: "docs/note.md", extension: "md" };
  const folder = { path: "docs/folder.mdx" };

  vault.emit("create", created);
  vault.emit("modify", modified);
  vault.emit("rename", renamed, "docs/old.mdx");
  vault.emit("create", md);
  vault.emit("create", folder);

  assert.deepStrictEqual(metadata.computeCalls, [
    { path: "docs/created.mdx", extension: "md" },
    { path: "docs/modified.mdx", extension: "md" },
    { path: "docs/renamed.mdx", extension: "md" },
  ]);
});

test("test_install_mdx_indexing_cleanup_restores_methods_and_unregisters_hooks", () => {
  const md = { path: "docs/a.md", extension: "md" };
  const mdx = { path: "docs/b.mdx", extension: "mdx" };
  const { app, vault, metadata } = makeFakeApp([md, mdx]);
  const originalGetMarkdownFiles = vault.getMarkdownFiles;
  const originalCompute = metadata.computeFileMetadataAsync;
  const originalGetCache = metadata.getCache;

  const cleanup = installMdxIndexing(app);
  cleanup();
  metadata.computeCalls.length = 0;

  assert.strictEqual(vault.getMarkdownFiles, originalGetMarkdownFiles);
  assert.strictEqual(metadata.computeFileMetadataAsync, originalCompute);
  assert.strictEqual(metadata.getCache, originalGetCache);
  assert.deepStrictEqual(
    vault.getMarkdownFiles().map((file) => file.path),
    ["docs/a.md"],
  );

  vault.emit("create", mdx);
  assert.strictEqual(metadata.computeCalls.length, 0);
});

test("test_install_mdx_indexing_noops_when_obsidian_internals_are_missing", () => {
  const md = { path: "docs/a.md", extension: "md" };
  const mdx = { path: "docs/b.mdx", extension: "mdx" };
  const getMarkdownFiles = () => [md];
  const getCache = () => null;
  const app = {
    vault: {
      getMarkdownFiles,
      getFiles: () => [md, mdx],
      on: () => {
        throw new Error("should not register");
      },
      offref: () => undefined,
    },
    metadataCache: { getCache },
  } as unknown as App;

  const cleanup = installMdxIndexing(app);

  assert.strictEqual(app.vault.getMarkdownFiles, getMarkdownFiles);
  assert.deepStrictEqual(
    app.vault.getMarkdownFiles().map((file) => file.path),
    ["docs/a.md"],
  );
  assert.strictEqual(app.metadataCache.getCache, getCache);
  cleanup();
});
