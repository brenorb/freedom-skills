---
name: model-toolkit-reap-observation
description: Collect MoE expert routing and activation statistics with pinned Cerebras REAP, using explicit model, dataset and sample budgets before pruning.
license: MIT
metadata:
  compatibility: "Python 3.12+, Linux and the supported CUDA/PyTorch stack for REAP; local model weights."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "reap-observation"
---

# REAP expert observation

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/reap-observation/run.py" --model "$MODEL_ID" --dataset "$DATASET_ID" --name pilot.pt --batches 2 --dry-run
```

The command previews the actual launcher without downloading dependencies or starting a GPU job. For an authorized run with known dependencies, omit `--dry-run`; retain a user-requested sample limit.

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.12+, Linux and the supported CUDA/PyTorch stack for REAP; local model weights.

Observation-only is the default. --batches is per category. Use locally downloaded weights at a recorded revision and a unique observation name; cached artifacts do not prove completeness. --prune-ratio also changes weights and belongs only in a requested pruning run.

## If an upstream dependency is missing

Fetch only the dependency needed for this action, then install its documented
dependencies in the user's selected environment. The fetcher checks the recorded
commit and rejects tracked modifications; it does not install or execute upstream
code. Keep untrusted artifacts out of those checkouts. Checkouts live in the
platform cache; `MODEL_TOOLKIT_CACHE` overrides its root. Never download into the
installed skill package.

```bash
python3 "$SKILL_DIR/scripts/fetch_upstream.py" reap
```

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/reap-observation) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
