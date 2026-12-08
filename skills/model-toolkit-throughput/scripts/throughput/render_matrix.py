#!/usr/bin/env python3
"""Render a matched C1/C2/C4 inference-throughput comparison."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path


LEVELS = ("c1", "c2", "c4")


def load_matrix(path: Path) -> dict[str, dict[str, float]]:
    data = json.loads(path.read_text(encoding='utf-8'))
    for level in LEVELS:
        row = data.get(level)
        if not isinstance(row, dict):
            raise ValueError(f"{path}: missing object {level}")
        value = row.get("throughput_tok_s")
        if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value) or value <= 0:
            raise ValueError(f"{path}: {level}.throughput_tok_s must be positive")
    return data


def thermal(row: dict[str, float], key: str) -> str:
    value = row.get(key)
    return "—" if value is None else f"{value:.3f}".rstrip("0").rstrip(".")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()

    baseline = load_matrix(args.baseline)
    candidate = load_matrix(args.candidate)

    print("| Streams | Original tok/s | Candidate tok/s | Gain | CPU peak C | GPU peak C |")
    print("|---:|---:|---:|---:|---:|---:|")
    for level in LEVELS:
        old = float(baseline[level]["throughput_tok_s"])
        new = float(candidate[level]["throughput_tok_s"])
        gain = (new - old) / old * 100.0
        print(
            f"| {level.upper()} | {old:.4f} | {new:.4f} | {gain:+.2f}% | "
            f"{thermal(candidate[level], 'cpu_peak_c')} | "
            f"{thermal(candidate[level], 'gpu_peak_c')} |"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
