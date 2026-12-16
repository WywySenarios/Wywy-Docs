"""Shared environment configuration for Wywy-Docs entrypoints."""

from __future__ import annotations

import os
from pathlib import Path


def resolve_root(cli_root: str | None = None) -> str:
    """Resolve the docs root as ``--root``, env vars, then cwd."""
    if cli_root is not None:
        return cli_root
    return os.environ.get(
        "WYWY_DOCS_DIR",
        os.environ.get("WYWY_ROOT", str(Path.cwd())),
    )
