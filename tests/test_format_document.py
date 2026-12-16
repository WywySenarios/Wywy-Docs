"""Direct tests for in-place document canonicalization and formatting."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path
from typing import cast
from unittest.mock import MagicMock, patch

import pytest

from wywy_docs.documents import (
    canonicalize_document,
    format_document,
    format_mdx,
)
from wywy_docs.errors import (
    DocNotFoundError,
    InvalidSectionPathError,
    MalformedFrontmatterError,
    PathEscapeError,
)
from wywy_docs.indexer import parse_file

EX_NOW = "2026-01-03T00:00:00"
EX_PUBLISHED = "2026-01-01T00:00:00"
EX_TITLE = "ex-title"
EX_BODY = "ex-body."
EX_SUCCESS = "ex-success"
EX_NEWER = "ex-newer."
EX_DOC = (
    "---\n"
    f"title: {EX_TITLE}\n"
    f"published: {EX_PUBLISHED}\n"
    "last_updated: 2026-01-02T00:00:00\n"
    "---\n"
    f"{EX_BODY}"
)


def _make_root(tmp_path: Path) -> str:
    """Create the conventional section directories and return the root."""
    for name in ("docs", "internal"):
        (tmp_path / name).mkdir(parents=True, exist_ok=True)
    return str(tmp_path)


def _seed_ex_doc(root: str) -> str:
    """Write the example document under ``docs/`` and return its path."""
    abs_path = str(Path(root, "docs", "ex-doc.mdx"))
    Path(abs_path).write_text(EX_DOC, encoding="utf-8")
    return abs_path


def _stdout_formatter_script(output: str) -> str:
    """Build a formatter script that drains stdin and prints *output*."""
    return "\n".join(
        [
            "import sys",
            "sys.stdin.read()",
            f"sys.stdout.write({output!r})",
        ],
    )


def _concurrent_write_formatter_script(new_text: str) -> str:
    """Build a formatter script that overwrites the target then echoes stdin."""
    return "\n".join(
        [
            "import sys",
            "data = sys.stdin.read()",
            "path = sys.argv[sys.argv.index('--stdin-filepath') + 1]",
            "with open(path, 'w', encoding='utf-8') as f:",
            f"    f.write({new_text!r})",
            "sys.stdout.write(data)",
        ],
    )


def test_canonicalize_document_preserves_frontmatter_and_refreshes_last_updated(
    tmp_path: Path,
) -> None:
    """Frontmatter is preserved, dates are managed, and the formatter gets it."""
    root = _make_root(tmp_path)
    abs_path = _seed_ex_doc(root)
    spy = MagicMock(wraps=format_mdx)

    with (
        patch("wywy_docs.documents.time.strftime", return_value=EX_NOW),
        patch("wywy_docs.documents.format_mdx", spy),
    ):
        result = canonicalize_document(EX_DOC, abs_path, root)

    assert spy.call_count == 1
    serialized = cast("str", spy.call_args.args[0])
    for text in (serialized, result):
        parsed = parse_file(abs_path, root=root, raw=text)
        frontmatter = parsed["frontmatter"]
        assert frontmatter["title"] == EX_TITLE
        assert frontmatter["published"] == EX_PUBLISHED
        assert frontmatter["last_updated"] == EX_NOW
        assert parsed["content"] == EX_BODY


def test_canonicalize_document_returns_formatter_stdout_verbatim(
    tmp_path: Path,
) -> None:
    """The formatter's stdout is returned unchanged."""
    root = _make_root(tmp_path)
    abs_path = str(Path(root, "docs", "ex-doc.mdx"))
    script = _stdout_formatter_script(EX_SUCCESS)

    with (
        patch(
            "wywy_docs.documents.PRETTIER_COMMAND",
            [sys.executable, "-c", script],
        ),
        patch("wywy_docs.documents.time.strftime", return_value=EX_NOW),
    ):
        result = canonicalize_document(EX_DOC, abs_path, root)

    assert result == EX_SUCCESS


def test_canonicalize_document_manages_dates_and_rejects_malformed_header(
    tmp_path: Path,
) -> None:
    """Missing/empty headers gain managed dates; malformed headers fail early."""
    root = _make_root(tmp_path)
    abs_path = str(Path(root, "docs", "ex-doc.mdx"))

    with patch("wywy_docs.documents.time.strftime", return_value=EX_NOW):
        for raw in (EX_BODY, f"---\n---\n{EX_BODY}"):
            result = canonicalize_document(raw, abs_path, root)
            parsed = parse_file(abs_path, root=root, raw=result)
            frontmatter = parsed["frontmatter"]
            assert frontmatter["published"] == EX_NOW
            assert frontmatter["last_updated"] == EX_NOW
            assert parsed["content"] == EX_BODY

    spy = MagicMock(wraps=format_mdx)
    malformed = f"---\ntitle: [unclosed\n---\n{EX_BODY}"
    with (
        patch("wywy_docs.documents.format_mdx", spy),
        pytest.raises(MalformedFrontmatterError),
    ):
        canonicalize_document(malformed, abs_path, root)
    spy.assert_not_called()


def test_format_document_writes_in_place_only_when_changed_and_is_idempotent(
    tmp_path: Path,
) -> None:
    """Formatting rewrites a stale document once; a repeat call is a no-op."""
    root = _make_root(tmp_path)
    abs_path = _seed_ex_doc(root)
    target = Path(abs_path)

    with patch("wywy_docs.documents.time.strftime", return_value=EX_NOW):
        first = format_document(root, "docs/ex-doc.mdx")
        parsed = parse_file(abs_path, root=root)
        mtime_after_first = target.stat().st_mtime_ns
        second = format_document(root, "docs/ex-doc.mdx")

    assert first is True
    assert parsed["frontmatter"]["published"] == EX_PUBLISHED
    assert parsed["frontmatter"]["last_updated"] == EX_NOW
    assert second is False
    assert target.stat().st_mtime_ns == mtime_after_first


def test_format_document_rejects_invalid_paths_before_writing(
    tmp_path: Path,
) -> None:
    """Non-section, traversal, symlink escape, and missing paths are rejected."""
    root = _make_root(tmp_path)

    with pytest.raises(InvalidSectionPathError) as section_ctx:
        format_document(root, "other/ex.mdx")
    assert str(section_ctx.value) == "path must be under docs/ or internal/"

    with pytest.raises(PathEscapeError) as traversal_ctx:
        format_document(root, "docs/../ex.mdx")
    assert str(traversal_ctx.value) == "path traversal ('..') is not allowed"

    with tempfile.TemporaryDirectory() as outside_dir:
        outside = Path(outside_dir)
        link_path = Path(root, "docs", "ex-link")
        link_path.symlink_to(outside)
        try:
            with pytest.raises(PathEscapeError) as link_ctx:
                format_document(root, "docs/ex-link/ex.mdx")
            assert (
                str(link_ctx.value) == "path escapes the allowed directory via symlink"
            )
            assert not (outside / "ex.mdx").exists()
        finally:
            link_path.unlink()

    with pytest.raises(DocNotFoundError) as missing_ctx:
        format_document(root, "docs/ex-missing.mdx")
    assert str(missing_ctx.value) == "document not found: docs/ex-missing.mdx"


def test_format_document_does_not_overwrite_concurrent_write(
    tmp_path: Path,
) -> None:
    """A save during formatting wins; the canonical write is skipped."""
    root = _make_root(tmp_path)
    abs_path = _seed_ex_doc(root)
    script = _concurrent_write_formatter_script(EX_NEWER)

    with (
        patch(
            "wywy_docs.documents.PRETTIER_COMMAND",
            [sys.executable, "-c", script],
        ),
        patch("wywy_docs.documents.time.strftime", return_value=EX_NOW),
    ):
        changed = format_document(root, "docs/ex-doc.mdx")

    assert changed is False
    assert Path(abs_path).read_text(encoding="utf-8") == EX_NEWER
