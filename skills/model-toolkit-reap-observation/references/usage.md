# REAP observation pipeline

Collect expert routing/activation statistics using the **pinned Cerebras REAP implementation**. This is a launcher for the real observer, not an approximate router counter. It defaults to observation-only and a two-batch smoke.

## Setup and run

The pinned upstream requires **Python 3.12+**, its specific CUDA/PyTorch stack, and local third-party dependencies. Use a separate Linux GPU environment:

```bash
REAP_DIR="$(python "$SKILL_DIR/scripts/fetch_upstream.py" reap)"
git -C "$REAP_DIR" submodule update --init --recursive
(cd "$REAP_DIR" && bash scripts/build.sh)
source "$REAP_DIR/.venv/bin/activate"
# Download the model at an explicit immutable revision first (hf CLI or snapshot_download).
# The pinned upstream loader uses local_files_only=True for weights.
CUDA_VISIBLE_DEVICES=0 python "$SKILL_DIR/scripts/reap-observation/run.py" \
  --model Qwen/Qwen3-30B-A3B \
  --dataset theblackcat102/evol-codealpaca-v1 \
  --batches 2 --batch-size 1 --context 2048 \
  --name pilot-seed42.pt --dry-run
```

Remove `--dry-run` only when that model fits the selected hardware and its architecture is supported by the pinned checkout. Upstream may require its model-specific patches and `trust_remote_code`; inspect its model support and installation notes. The generic Transformers path is **not** the specialized GLM-5.3 NVFP4 TP8/EP8 vLLM capture pipeline.

For a larger observation pass choose a **new name**, an explicit corpus/sample budget, and context suitable for the workload:

```bash
CUDA_VISIBLE_DEVICES=0,1 python "$SKILL_DIR/scripts/reap-observation/run.py" \
  --model Qwen/Qwen3-30B-A3B \
  --dataset theblackcat102/evol-codealpaca-v1 \
  --batches 1024 --batch-size 1 --context 2048 \
  --name release-seed42.pt
```

Upstream writes under `${REAP_DIR}/artifacts/<model>/<dataset>/` according to its artifact naming rules. `--batches` means batches **per category**, not a universal sample count. Inspect actual observations and sample totals. Upstream can reuse existing observation files: use unique names for changed input contracts and seal completed outputs. This wrapper does not assert that cache existence proves completeness.

Run one observation pass per domain if you want max-over-domain pruning. Use [export.py](https://github.com/0xSero/model-toolkit/blob/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/reap-pruning/export.py) to combine compatible tensor-only observer states into the planner's explicit domain/layer/expert schema. Record corpus and model revisions alongside those states.

## Existing HF pipeline and artifacts

- [Calibration dataset and methodology](https://huggingface.co/datasets/0xSero/reap-calibration-data-v1).
- [Qwen3.5 layerwise observations](https://huggingface.co/datasets/0xSero/qwen35-reap-layerwise-observations).
- [GLM layerwise observations](https://huggingface.co/datasets/0xSero/glm5-layerwise-reap-observations).
- [GLM-5.3 fidelity study](https://huggingface.co/datasets/0xSero/glm-5.3-reap-fidelity-study): keep criteria and evaluation artifacts.
- [GLM-5.3 observations v1](https://huggingface.co/datasets/0xSero/glm-5.3-reap-observations-v1): its public link required authentication at release inspection; no anonymous-download promise.
- [AMD GLM-5.3 Flash layerwise pipeline](https://github.com/0xSero/glm-5.3-flash-hotaisle): architecture-specific existing work.
- [CerebrasResearch/reap PR #17](https://github.com/CerebrasResearch/reap/pull/17): upstream lineage for earlier layerwise observation work.

The calibration card describes its source composition, including science coverage from MMLU. Do not repeat “zero benchmark contamination” as an independently verified guarantee. Audit overlap against the exact benchmarks you plan to report.

**Test status:** upstream entry point/arguments inspected and launcher dry-run tested. No new full observation pass; architecture compatibility and GPU execution are separate gates.
