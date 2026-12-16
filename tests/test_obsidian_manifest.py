"""Schema tests for the Obsidian plugin manifest."""

from __future__ import annotations

import json
from pathlib import Path

import jsonschema  # type: ignore[import-untyped]
import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = PROJECT_ROOT / "obsidian-plugin" / "manifest.json"
SCHEMA_PATH = PROJECT_ROOT / "schemas" / "obsidian-manifest.schema.json"


def test_obsidian_manifest_matches_schema() -> None:
    """The committed plugin manifest conforms to its schema."""
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    jsonschema.validate(instance=manifest, schema=schema)


def test_obsidian_manifest_schema_rejects_empty_manifest() -> None:
    """An empty manifest is rejected by the schema."""
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(instance={}, schema=schema)
