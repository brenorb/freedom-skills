# REAP expert keep plans

Create deterministic per-layer expert lists using the criteria compared in the [GLM-5.3 fidelity study](https://huggingface.co/datasets/0xSero/glm-5.3-reap-fidelity-study):

- `global`: sum observed mass across domains.
- `balanced`: normalize each domain's per-layer mass, then average domains equally.
- `massmax`: normalize each domain's per-layer mass, then take the maximum across domains for each expert.

Ties resolve by original expert index. The script preserves the actual layer IDs, including nonzero starts. The input must be **raw summed** mass or activation saliency; a conditional mean cannot stand in for a sum without the matching counts.

## Export observations and plan

Install PyTorch for exporting trusted upstream states. The planner itself only needs NumPy.

```bash
python "$SKILL_DIR/scripts/reap-pruning/export.py" \
  --domain code=data/code-observer.pt --domain prose=data/prose-observer.pt \
  --metric weighted_expert_frequency_sum --output runs/domains.npz
python "$SKILL_DIR/scripts/reap-pruning/plan.py" --observations runs/domains.npz \
  --keep 192 --criterion massmax --output runs/keep192.json
```

`export.py` accepts tensor-only Cerebras state dictionaries keyed by layer ID. It uses restricted `torch.load(weights_only=True)`; custom pickled state classes are unsupported and must be exported to plain tensors by their producing runtime. Never disable the restriction just to load an untrusted artifact.

Alternatively create an NPZ containing:

- `mass`: nonnegative finite `[domains, layers, experts]` raw summed values;
- `layer_ids`: unique `[layers]` integer identifiers;
- optionally `counts`: summed route counts `[layers, experts]` for calibration checks.

All domains/layers must have positive total observations. The output includes the input file digest, criterion, expert counts, and sorted per-layer keep indices.

## Apply the plan

For the cross-tool command below, set `REAP_OBSERVATION_SKILL_DIR` to the installed `model-toolkit-reap-observation` skill directory.

A keep plan **does not change weights**. For upstream REAP's own criterion and supported architectures, observation and pruning can be run together:

```bash
python "$REAP_OBSERVATION_SKILL_DIR/scripts/reap-observation/run.py" --model Qwen/Qwen3-30B-A3B \
  --name release-seed42.pt --batches 1024 --prune-ratio 0.25
```

`--prune-ratio` uses the upstream REAP algorithm, **not** this folder's massmax plan. Applying arbitrary keep lists to packed EXL3/FP4 requires architecture-specific surgery: drop expert tensors, renumber remaining experts, slice matching router rows/biases, update config and tensor manifests, and handle shared experts/MTP explicitly. Existing GLM-5.3 plans and models are linked in the fidelity study; that surgery is not claimed as a generic operation here.

Validate against both original BF16 and pruned BF16 before concluding that a criterion or bit rate preserves quality. Frequency counts alone are not evidence that a rarely routed expert is dispensable.

**Test status:** deterministic selection, domain normalization, malformed dimensions, non-finite inputs and empty coverage tested with synthetic arrays.
