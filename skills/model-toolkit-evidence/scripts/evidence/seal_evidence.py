#!/usr/bin/env python3
"""Create or verify a deterministic SHA-256 inventory for an evidence tree."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path

MANIFEST_NAME = "SHA256SUMS"


def digest(path: Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def inventory(root: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"symlink is not allowed in sealed evidence: {path}")
        if path.is_file() and path != root / MANIFEST_NAME:
            relative = path.relative_to(root).as_posix()
            if "\n" in relative or "\r" in relative:
                raise ValueError("newline in evidence filename")
            result[relative] = digest(path)
    return result


def parse_manifest(path: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line:
            continue
        try:
            value, relative = line.split("  ", 1)
        except ValueError as exc:
            raise ValueError(f"invalid manifest line {line_number}") from exc
        if len(value) != 64 or relative.startswith("/") or ".." in Path(relative).parts:
            raise ValueError(f"invalid manifest line {line_number}")
        int(value, 16)
        if relative in result:
            raise ValueError(f"duplicate manifest path: {relative}")
        result[relative] = value.lower()
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()

    root = args.root.resolve()
    if not root.is_dir():
        print(json.dumps({"status": "fail", "errors": [f"not a directory: {root}"]}, indent=2))
        return 2

    try:
        actual = inventory(root)
        manifest_path = root / MANIFEST_NAME
        if args.verify:
            expected = parse_manifest(manifest_path)
            missing = sorted(set(expected) - set(actual))
            extra = sorted(set(actual) - set(expected))
            mismatched = sorted(path for path in set(actual) & set(expected) if actual[path] != expected[path])
            errors = [
                *[f"missing: {path}" for path in missing],
                *[f"extra: {path}" for path in extra],
                *[f"digest mismatch: {path}" for path in mismatched],
            ]
        else:
            lines = "".join(f"{value}  {path}\n" for path, value in actual.items())
            fd, temporary = tempfile.mkstemp(prefix=".SHA256SUMS.", dir=root)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    handle.write(lines)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(temporary, manifest_path)
            finally:
                if os.path.exists(temporary):
                    os.unlink(temporary)
            errors = []
    except (OSError, ValueError) as exc:
        print(json.dumps({"status": "fail", "errors": [str(exc)]}, indent=2))
        return 2

    result = {
        "status": "pass" if not errors else "fail",
        "mode": "verify" if args.verify else "seal",
        "root": str(root),
        "files": len(actual),
        "errors": errors,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
