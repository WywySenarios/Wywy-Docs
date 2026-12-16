"""Tests for the ``wywy-docs-format`` console script."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from typing import TYPE_CHECKING
from unittest.mock import patch

from wywy_docs import format as format_cli
from wywy_docs.indexer import parse_file

if TYPE_CHECKING:
    import pytest

EX_NOW = "2026-01-03T00:00:00"
EX_PUBLISHED = "2026-01-01T00:00:00"
EX_OLD_UPDATED = "2026-01-02T00:00:00"
EX_TITLE = "ex-title"
EX_BODY = "ex-body."
EX_DOC = (
    "---\n"
    f"title: {EX_TITLE}\n"
    f"published: {EX_PUBLISHED}\n"
    f"last_updated: {EX_OLD_UPDATED}\n"
    "---\n"
    f"{EX_BODY}"
)
EX_FAILURE = "ex-failure"
EX_TIMEOUT_SECONDS = 30


def _make_root(tmp_path: Path) -> str:
    """Create the conventional section directories and return the root."""
    for name in ("docs", "internal"):
        (tmp_path / name).mkdir(parents=True, exist_ok=True)
    return str(tmp_path)


def _seed_doc(root: str, rel_path: str) -> str:
    """Write the example document at *rel_path* and return its absolute path."""
    abs_path = str(Path(root, rel_path))
    Path(abs_path).write_text(EX_DOC, encoding="utf-8")
    return abs_path


def _failing_formatter_script() -> str:
    """Build a formatter script that drains stdin and fails with EX_FAILURE."""
    return "\n".join(
        [
            "import sys",
            "sys.stdin.read()",
            f"sys.stderr.write({EX_FAILURE!r})",
            "raise SystemExit(2)",
        ],
    )


def test_cli_formats_document_in_place(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """An existing document is formatted in place with no stdout."""
    root = _make_root(tmp_path)
    abs_path = _seed_doc(root, "docs/ex-cli.mdx")

    with patch("wywy_docs.documents.time.strftime", return_value=EX_NOW):
        return_code = format_cli.main(["docs/ex-cli.mdx", "--root", root])

    captured = capsys.readouterr()
    parsed = parse_file(abs_path, root=root)
    assert return_code == 0
    assert captured.out == ""
    assert parsed["frontmatter"]["published"] == EX_PUBLISHED
    assert parsed["frontmatter"]["last_updated"] == EX_NOW


def test_cli_root_precedence(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The root resolves as --root, WYWY_DOCS_DIR, WYWY_ROOT, then cwd."""
    populated = _make_root(tmp_path / "populated")
    empty = _make_root(tmp_path / "empty")
    _seed_doc(populated, "docs/ex-cli.mdx")
    monkeypatch.setenv("WYWY_DOCS_DIR", populated)
    monkeypatch.setenv("WYWY_ROOT", empty)

    with patch("wywy_docs.documents.time.strftime", return_value=EX_NOW):
        assert format_cli.main(["docs/ex-cli.mdx"]) == 0

        monkeypatch.delenv("WYWY_DOCS_DIR")
        monkeypatch.setenv("WYWY_ROOT", populated)
        assert format_cli.main(["docs/ex-cli.mdx"]) == 0

        monkeypatch.delenv("WYWY_DOCS_DIR", raising=False)
        monkeypatch.delenv("WYWY_ROOT")
        monkeypatch.chdir(populated)
        assert format_cli.main(["docs/ex-cli.mdx"]) == 0

        monkeypatch.setenv("WYWY_DOCS_DIR", empty)
        assert format_cli.main(["docs/ex-cli.mdx", "--root", populated]) == 0


def test_cli_errors_go_to_stderr_without_partial_writes(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Errors print the prefixed message to stderr and leave files untouched."""
    root = _make_root(tmp_path)
    abs_path = _seed_doc(root, "docs/ex-cli.mdx")
    before = parse_file(abs_path, root=root)

    return_code = format_cli.main(["docs/ex-missing.mdx", "--root", root])
    captured = capsys.readouterr()
    assert return_code == 1
    assert captured.out == ""
    assert captured.err == "wywy-docs-format: document not found: docs/ex-missing.mdx\n"

    return_code = format_cli.main(["other/ex.mdx", "--root", root])
    captured = capsys.readouterr()
    assert return_code == 1
    assert captured.out == ""
    assert captured.err == "wywy-docs-format: path must be under docs/ or internal/\n"

    script = _failing_formatter_script()
    with (
        patch(
            "wywy_docs.documents.PRETTIER_COMMAND",
            [sys.executable, "-c", script],
        ),
        patch("wywy_docs.documents.time.strftime", return_value=EX_NOW),
    ):
        return_code = format_cli.main(["docs/ex-cli.mdx", "--root", root])
    captured = capsys.readouterr()
    assert return_code == 1
    assert captured.out == ""
    assert captured.err == "wywy-docs-format: prettier failed: ex-failure\n"
    assert parse_file(abs_path, root=root) == before


def test_installed_console_script_formats_document_end_to_end(
    tmp_path: Path,
) -> None:
    """The installed console script formats a document end to end."""
    script = Path(sys.executable).with_name("wywy-docs-format")
    npx = shutil.which("npx")
    assert npx is not None
    assert script.is_file(), f"console script not installed: {script}"
    root = _make_root(tmp_path)
    abs_path = _seed_doc(root, "docs/ex-script.mdx")

    result = subprocess.run(  # noqa: S603 - test literals only
        [str(script), "docs/ex-script.mdx", "--root", root],
        capture_output=True,
        text=True,
        env={"PATH": str(Path(npx).parent)},
        timeout=EX_TIMEOUT_SECONDS,
        check=False,
    )

    parsed = parse_file(abs_path, root=root)
    assert result.returncode == 0
    assert result.stdout == ""
    assert parsed["frontmatter"]["published"] == EX_PUBLISHED
    # CONVENTION EXCEPTION(time): the installed console script runs in a
    # subprocess and cannot share the in-process patched clock.
    assert parsed["frontmatter"]["last_updated"] != EX_OLD_UPDATED
