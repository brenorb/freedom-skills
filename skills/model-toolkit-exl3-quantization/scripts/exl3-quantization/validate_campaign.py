#!/usr/bin/env python3
"""Validate the fail-closed core of an EXL3 campaign contract."""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from typing import Any


def require(condition: bool, message: str, errors: list[str]) -> None:
    if not condition:
        errors.append(message)


def mapping(value: Any, name: str, errors: list[str]) -> dict[str, Any]:
    require(isinstance(value, dict), f"{name} must be an object", errors)
    return value if isinstance(value, dict) else {}


def positive_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("campaign", type=Path)
    parser.add_argument(
        "--require-infrastructure",
        action="store_true",
        help="Fail when the infrastructure section is absent",
    )
    args = parser.parse_args()

    try:
        data = json.loads(args.campaign.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(json.dumps({"status": "fail", "errors": [str(exc)]}, indent=2))
        return 2

    errors: list[str] = []
    warnings: list[str] = []
    require(data.get("schema_version") == 1, "schema_version must be 1", errors)

    source = mapping(data.get("source"), "source", errors)
    require(
        isinstance(source.get("repo_id"), str) and "/" in source.get("repo_id", ""),
        "source.repo_id must be a Hugging Face repository ID",
        errors,
    )
    revision = source.get("revision")
    require(
        isinstance(revision, str) and re.fullmatch(r"[0-9a-f]{40}", revision) is not None,
        "source.revision must be an immutable 40-character commit",
        errors,
    )
    for key in ("architecture", "license"):
        require(bool(source.get(key)), f"source.{key} is required", errors)
    require(
        bool(source.get("expert_source_format") or source.get("source_format")),
        "source format is required",
        errors,
    )

    scope = mapping(data.get("scope"), "scope", errors)
    require(positive_int(scope.get("backbone_layers")), "scope.backbone_layers must be positive", errors)
    require(
        positive_int(scope.get("routed_experts_per_layer")),
        "scope.routed_experts_per_layer must be positive",
        errors,
    )
    projections = scope.get("quantized_projections")
    require(
        isinstance(projections, list) and projections and len(set(projections)) == len(projections),
        "scope.quantized_projections must be a non-empty unique list",
        errors,
    )
    require(
        isinstance(scope.get("preserve_source_precision"), list),
        "scope.preserve_source_precision must be a list",
        errors,
    )

    calibration = mapping(data.get("calibration"), "calibration", errors)
    tokens = calibration.get("tokens")
    real_tokens = calibration.get("minimum_real_text_tokens", tokens)
    require(positive_int(tokens), "calibration.tokens must be positive", errors)
    require(positive_int(real_tokens), "calibration.minimum_real_text_tokens must be positive", errors)
    if positive_int(tokens) and positive_int(real_tokens):
        require(real_tokens <= tokens, "minimum real-text tokens cannot exceed total tokens", errors)
    require(calibration.get("natural_topk_routing") is True, "natural routing must be required", errors)
    require(calibration.get("forced_expert_activation") is False, "forced expert activation must be false", errors)
    require(
        calibration.get("reuse_capture_for_all_variants") is True,
        "one capture must be reused across variants",
        errors,
    )
    axes = calibration.get("axes")
    require(isinstance(axes, list) and len(set(axes)) >= 2, "calibration.axes needs at least two unique axes", errors)
    reports = calibration.get("required_reports")
    require(
        isinstance(reports, list) and "route_counts_by_layer_and_expert" in reports,
        "complete route-count reporting is required",
        errors,
    )
    route_floor = calibration.get("route_floor", calibration.get("hash_route_floor"))
    require(positive_int(route_floor), "a positive calibration route floor is required", errors)

    variants_raw = data.get("variants")
    variants: list[float] = []
    if isinstance(variants_raw, list):
        try:
            variants = [float(value) for value in variants_raw]
        except (TypeError, ValueError):
            errors.append("variants must be numeric")
    else:
        errors.append("variants must be a list")
    require(bool(variants), "at least one variant is required", errors)
    require(len(variants) == len(set(variants)), "variants must be unique", errors)
    require(all(math.isfinite(v) and v > 0 for v in variants), "variants must be finite and positive", errors)

    integer_raw = data.get("integer_caches")
    integers = set(integer_raw) if isinstance(integer_raw, list) else set()
    require(all(positive_int(v) for v in integers), "integer_caches must contain positive integers", errors)
    for variant in variants:
        if not math.isfinite(variant) or variant <= 0:
            continue
        require(
            math.floor(variant) in integers and math.ceil(variant) in integers,
            f"integer caches do not cover variant {variant:.1f}",
            errors,
        )

    fractional = mapping(data.get("fractional_allocation"), "fractional_allocation", errors)
    require(bool(fractional.get("unit")), "fractional_allocation.unit is required", errors)
    require(
        fractional.get("priority") == "measured_calibration_error_reduction",
        "fractional allocation must use measured calibration error reduction",
        errors,
    )
    require(fractional.get("manifest_required") is True, "fractional allocation manifest is required", errors)

    runtime = mapping(data.get("runtime"), "runtime", errors)
    require(runtime.get("cuda_graphs_required") is True, "CUDA graphs must be required", errors)
    forbidden = " ".join(str(v).lower() for v in runtime.get("forbidden_flags", []))
    require("eager" in forbidden, "runtime must explicitly forbid eager fallback", errors)
    require("cuda" in forbidden and "graph" in forbidden, "runtime must forbid disabled CUDA graphs", errors)

    publication = mapping(data.get("publication"), "publication", errors)
    require(
        publication.get("upload_only_after_manifest_pass") is True,
        "uploads must require a passing manifest",
        errors,
    )
    order_raw = publication.get("incremental_assemble_upload_order")
    try:
        order = [float(value) for value in order_raw]
    except (TypeError, ValueError):
        order = []
    require(set(order) == set(variants), "upload order must contain exactly all variants", errors)

    infrastructure = data.get("infrastructure")
    if infrastructure is None:
        message = "infrastructure section is absent"
        (errors if args.require_infrastructure else warnings).append(message)
    else:
        infrastructure = mapping(infrastructure, "infrastructure", errors)
        require(
            positive_int(infrastructure.get("minimum_free_bytes")),
            "infrastructure.minimum_free_bytes must be positive",
            errors,
        )
        require(
            positive_int(infrastructure.get("compute_deadline_hours")),
            "infrastructure.compute_deadline_hours must be positive",
            errors,
        )

    status = "pass" if not errors else "fail"
    print(json.dumps({"status": status, "errors": errors, "warnings": warnings}, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
