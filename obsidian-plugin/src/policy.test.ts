import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildFormatArgs,
  isMdxPath,
  isSaveShortcut,
  isTrackedDocPath,
  mergeMarkdownFiles,
  resolveCliPath,
  shouldFormatAfterSave,
} from "./policy.js";

const EX_TRACKED_PATHS = [
  "docs/ex-note.mdx",
  "docs/nested/ex-note.mdx",
  "internal/ex-note.mdx",
];
const EX_UNTRACKED_PATHS = [
  "docs/ex-note.md",
  "other/ex-note.mdx",
  "docs-other/ex-note.mdx",
  "ex-note.mdx",
  "docs/ex-note.mdx.bak",
];
const EX_CTRL_S = {
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  key: "s",
};
const EX_META_S = {
  ctrlKey: false,
  metaKey: true,
  shiftKey: false,
  altKey: false,
  key: "s",
};
const EX_CTRL_UPPER_S = {
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  key: "S",
};
const EX_CTRL_SHIFT_S = {
  ctrlKey: true,
  metaKey: false,
  shiftKey: true,
  altKey: false,
  key: "s",
};
const EX_CTRL_ALT_S = {
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: true,
  key: "s",
};
const EX_CTRL_X = {
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  key: "x",
};
const EX_PLAIN_S = {
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  key: "s",
};
const EX_REQUESTED_AT_MS = 1_000;
const EX_FRESH_NOW_MS = 1_500;
const EX_EXPIRED_NOW_MS = 6_001;

test("test_is_tracked_doc_path_returns_true_for_tracked_mdx_paths", () => {
  for (const path of EX_TRACKED_PATHS) {
    assert.strictEqual(isTrackedDocPath(path), true, path);
  }
});

test("test_is_tracked_doc_path_returns_false_for_untracked_paths", () => {
  for (const path of EX_UNTRACKED_PATHS) {
    assert.strictEqual(isTrackedDocPath(path), false, path);
  }
});

test("test_is_save_shortcut_returns_true_for_ctrl_and_meta_s", () => {
  assert.strictEqual(isSaveShortcut(EX_CTRL_S), true);
  assert.strictEqual(isSaveShortcut(EX_META_S), true);
  assert.strictEqual(isSaveShortcut(EX_CTRL_UPPER_S), true);
});

test("test_is_save_shortcut_returns_false_for_non_save_shortcuts", () => {
  assert.strictEqual(isSaveShortcut(EX_CTRL_SHIFT_S), false);
  assert.strictEqual(isSaveShortcut(EX_CTRL_ALT_S), false);
  assert.strictEqual(isSaveShortcut(EX_CTRL_X), false);
  assert.strictEqual(isSaveShortcut(EX_PLAIN_S), false);
});

test("test_should_format_after_save_returns_true_for_fresh_tracked_save", () => {
  assert.strictEqual(
    shouldFormatAfterSave(
      "docs/ex-note.mdx",
      EX_REQUESTED_AT_MS,
      EX_FRESH_NOW_MS,
      new Set(),
    ),
    true,
  );
});

test("test_should_format_after_save_returns_false_without_save_request", () => {
  assert.strictEqual(
    shouldFormatAfterSave(
      "docs/ex-note.mdx",
      undefined,
      EX_FRESH_NOW_MS,
      new Set(),
    ),
    false,
  );
});

test("test_should_format_after_save_returns_false_when_save_request_expired", () => {
  assert.strictEqual(
    shouldFormatAfterSave(
      "docs/ex-note.mdx",
      EX_REQUESTED_AT_MS,
      EX_EXPIRED_NOW_MS,
      new Set(),
    ),
    false,
  );
});

test("test_should_format_after_save_returns_false_when_path_is_formatting", () => {
  assert.strictEqual(
    shouldFormatAfterSave(
      "docs/ex-note.mdx",
      EX_REQUESTED_AT_MS,
      EX_FRESH_NOW_MS,
      new Set(["docs/ex-note.mdx"]),
    ),
    false,
  );
});

test("test_should_format_after_save_returns_false_when_path_is_untracked", () => {
  assert.strictEqual(
    shouldFormatAfterSave(
      "other/ex-note.mdx",
      EX_REQUESTED_AT_MS,
      EX_FRESH_NOW_MS,
      new Set(),
    ),
    false,
  );
});

test("test_build_format_args_returns_root_then_path", () => {
  assert.deepStrictEqual(buildFormatArgs("/ex/vault", "docs/ex-note.mdx"), [
    "--root",
    "/ex/vault",
    "docs/ex-note.mdx",
  ]);
});

test("test_resolve_cli_path_defaults_to_venv_binary_when_blank", () => {
  assert.strictEqual(
    resolveCliPath("/ex/vault", ""),
    "/ex/vault/.venv/bin/wywy-docs-format",
  );
});

test("test_resolve_cli_path_passes_through_absolute_path", () => {
  assert.strictEqual(
    resolveCliPath("/ex/vault", "/ex/bin/wywy-docs-format"),
    "/ex/bin/wywy-docs-format",
  );
});

test("test_resolve_cli_path_joins_relative_path_to_base", () => {
  assert.strictEqual(
    resolveCliPath("/ex/vault", "bin/wywy-docs-format"),
    "/ex/vault/bin/wywy-docs-format",
  );
});

test("test_is_mdx_path_recognizes_mdx_case_insensitively", () => {
  assert.strictEqual(isMdxPath("docs/ex-note.mdx"), true);
  assert.strictEqual(isMdxPath("docs/EX-NOTE.MDX"), true);
  assert.strictEqual(isMdxPath("docs/ex-note.md"), false);
  assert.strictEqual(isMdxPath("docs/ex-note.mdx.bak"), false);
});

test("test_merge_markdown_files_appends_deduped_mdx_paths", () => {
  const md = { path: "docs/a.md" };
  const existingMdx = { path: "docs/b.mdx" };
  const addedMdx = { path: "docs/c.mdx" };
  const other = { path: "docs/image.png" };

  assert.deepStrictEqual(
    mergeMarkdownFiles([md, existingMdx], [md, existingMdx, addedMdx, other]),
    [md, existingMdx, addedMdx],
  );
});
