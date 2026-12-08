#!/usr/bin/env python3
"""Fail closed unless a server log proves current graph-mode EXL3 startup."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path


DEFAULT_REQUIRED = [
    r"(?i)exl3",
    r"(?i)(cuda\s*graph|cudagraph)",
    r"(?i)(graph.{0,40}(capture|captur).{0,40}(complete|finished|done)|captur.{0,40}(cuda\s*graph|cudagraph))",
    r"(?i)(application startup complete|uvicorn running|server.{0,20}(ready|started))",
]

DEFAULT_FORBIDDEN = [
    r"(?i)(--enforce-eager|enforce[_ -]?eager\s*[:=]\s*(true|1))",
    r"(?i)(--disable-cuda-graphs|disable[_ -]?cuda[_ -]?graphs?\s*[:=]\s*(true|1))",
    r"(?i)(fall(?:ing)? back|fallback).{0,40}eager",
    r"(?i)traceback \(most recent call last\)",
    r"(?i)(cuda out of memory|torch\.OutOfMemoryError|worker.{0,20}(died|failed))",
    r"(?i)(segmentation fault|fatal error)",
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--require", action="append", default=[])
    parser.add_argument("--forbid", action="append", default=[])
    args = parser.parse_args()

    try:
        log = args.log.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        print(json.dumps({"status": "fail", "errors": [str(exc)]}, indent=2))
        return 2

    errors: list[str] = []
    if args.model not in log:
        errors.append("exact model identifier is absent")

    required = DEFAULT_REQUIRED + args.require
    forbidden = DEFAULT_FORBIDDEN + args.forbid
    for pattern in required:
        if re.search(pattern, log) is None:
            errors.append(f"missing required pattern: {pattern}")
    for pattern in forbidden:
        match = re.search(pattern, log)
        if match is not None:
            excerpt = log[max(0, match.start() - 80) : match.end() + 80].replace("\n", " ")
            errors.append(f"forbidden pattern: {pattern}: {excerpt}")

    result = {
        "status": "pass" if not errors else "fail",
        "log": str(args.log.resolve()),
        "model": args.model,
        "bytes": len(log.encode("utf-8")),
        "required_patterns": len(required),
        "forbidden_patterns": len(forbidden),
        "errors": errors,
    }
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
