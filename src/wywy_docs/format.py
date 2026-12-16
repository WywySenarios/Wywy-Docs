"""Console entrypoint for in-place document formatting."""

from __future__ import annotations

import argparse
import sys
from typing import TYPE_CHECKING

from wywy_docs.config import resolve_root
from wywy_docs.documents import format_document
from wywy_docs.errors import DocNotFoundError

if TYPE_CHECKING:
    from collections.abc import Sequence


def main(argv: Sequence[str] | None = None) -> int:
    """Format one document in place from the command line."""
    parser = argparse.ArgumentParser(prog="wywy-docs-format")
    parser.add_argument("path", help="Root-relative path under docs/ or internal/")
    parser.add_argument("--root", help="Wywy-Docs root directory")
    args = parser.parse_args(argv)
    root = resolve_root(args.root)
    try:
        format_document(root, args.path)
    except (DocNotFoundError, ValueError, OSError, RuntimeError) as error:
        sys.stderr.write(f"wywy-docs-format: {error}\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
