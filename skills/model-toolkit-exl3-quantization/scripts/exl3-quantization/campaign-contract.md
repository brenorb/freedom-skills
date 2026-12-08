# Campaign contract

## Purpose

Make the controller fail before expensive GPU work when source, calibration, storage, runtime, or publication assumptions are incomplete.

## Required top-level sections

| Section | Required content |
|---|---|
| `source` | Repository ID, immutable revision, license, architecture, source format, indexed bytes/shards |
| `scope` | Routed layers, experts/layer, quantized projections, retained components |
| `calibration` | Token budget, real-text floor, axes, route floor, natural routing, reports, one-capture reuse |
| `integer_caches` | Integer encodings needed to compose all requested variants |
| `variants` | Exact requested target ladder |
| `fractional_allocation` | Whole allocation unit, lower/upper counts or rule, measured ranking metric |
| `runtime` | Initial TP, graph requirement, delegated formats, forbidden fallbacks, known blockers |
| `infrastructure` | Minimum free bytes, allowed worker counts, GPU class, compute deadline |
| `publication` | Optional destination and visibility, upload gates, requested scheduling order |

## Minimal example

```json
{
  "schema_version": 1,
  "source": {
    "repo_id": "owner/model",
    "revision": "40-character-git-commit",
    "architecture": "ModelForCausalLM",
    "license": "license-id",
    "expert_source_format": "bf16_or_fp8_or_fp4",
    "checkpoint_tensor_bytes": 1,
    "checkpoint_shards": 1
  },
  "scope": {
    "backbone_layers": 1,
    "routed_experts_per_layer": 1,
    "quantized_projections": ["w1", "w2", "w3"],
    "preserve_source_precision": ["attention", "embeddings", "lm_head"]
  },
  "calibration": {
    "tokens": 1048576,
    "minimum_real_text_tokens": 786432,
    "natural_topk_routing": true,
    "forced_expert_activation": false,
    "route_floor": 1024,
    "axes": ["general", "legal", "code_agentic", "reasoning_termination"],
    "required_reports": ["route_counts_by_layer_and_expert", "capture_digest"],
    "reuse_capture_for_all_variants": true
  },
  "integer_caches": [2, 3, 4, 5],
  "variants": ["2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0"],
  "fractional_allocation": {
    "unit": "expert_triplet_w1_w2_w3",
    "priority": "measured_calibration_error_reduction",
    "manifest_required": true
  },
  "runtime": {
    "initial_tensor_parallel_size": 4,
    "cuda_graphs_required": true,
    "expert_parallel": false,
    "initial_mtp": false,
    "forbidden_flags": ["eager execution", "disabled CUDA graphs"],
    "known_blockers": []
  },
  "infrastructure": {
    "minimum_free_bytes": 2199023255552,
    "worker_counts": [4, 8],
    "gpu_class": "H200",
    "compute_deadline_hours": 20
  },
  "publication": {
    "namespace": "owner",
    "suite_repo": "owner/model-EXL3",
    "public": false,
    "gated": true,
    "upload_only_after_manifest_pass": true,
    "auto_start_next_variant": false,
    "incremental_assemble_upload_order": ["3.0", "4.0", "2.5", "3.5", "4.5", "5.0", "2.0"]
  }
}
```

Publication fields describe an optional later release. A valid configuration does not authorize uploads, public visibility or automatic continuation. Keep artifacts local unless the user requests a named destination. Replace the sample infrastructure and tensor policy with the actual campaign requirements.

## Controller invariants

- Acquire a non-blocking campaign lock before changing state.
- Inspect only selected GPUs; never evict unrelated jobs.
- Check persistent free space in bytes, not a human-formatted estimate.
- Record GPU inventory, disk state, tool revisions, and start time.
- Run a watchdog that appends GPU utilization, memory, power, temperature, and disk free space.
- Preserve `FAILED` state and logs on interruption. Do not erase partial caches.
- A resume may trust only checksum-verified capture, chunks, shards, and remote commits.
- When uploads are explicitly requested, upload only a completed, verified variant to the selected destination; otherwise retain local artifacts.
- For an explicitly requested remote release, finalize only after all required remote snapshots pass.

## Time-budget policy

After the first deterministic chunk, calculate measured throughput and ETA. If the complete ladder exceeds the remaining budget, finish the current priority artifact, preserve the shared capture and caches, and exit resumably. This changes scheduling, not the requested end state.
