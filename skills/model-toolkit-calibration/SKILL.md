---
name: model-toolkit-calibration
description: Validate calibration JSONL identity, unique row IDs and domain counts, and check expected per-layer MoE expert route coverage before pruning or quantization.
license: MIT
metadata:
  compatibility: "Python 3.10+ and NumPy; JSONL corpus and optional route-count NPZ."
  version: "0.1.1"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "calibration"
---

# Model calibration checks

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
uv run --with 'numpy>=1.26,<3' python "$SKILL_DIR/scripts/calibration/check.py" --corpus data/calibration.jsonl --output runs/calibration.json
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+ and NumPy; JSONL corpus and optional route-count NPZ.

Choose architecture dimensions and route floor from the target model. Corpus-only checks leave expert coverage unchecked. Structural validity and aggregate coverage do not establish semantic quality, balanced deployment domains or absence of benchmark contamination.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/calibration) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
