---
name: model-toolkit-reap-pruning
description: Build deterministic MoE expert keep lists from domain-specific observations, compare global, balanced and massmax criteria, or export tensor-only Cerebras observation states.
license: MIT
metadata:
  compatibility: "Python 3.10+ and NumPy; PyTorch only for observer-state export."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "reap-pruning"
---

# REAP expert keep plans

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
uv run --with 'numpy>=1.26,<3' python "$SKILL_DIR/scripts/reap-pruning/plan.py" --observations runs/domains.npz --keep 192 --criterion massmax --output runs/keep192.json
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+ and NumPy; PyTorch only for observer-state export.

Use finite nonnegative raw summed mass, with positive coverage in every domain/layer. A keep plan does not alter weights. Applying arbitrary plans to packed formats needs architecture-specific surgery. Keep torch.load(weights_only=True) when exporting observer states.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/reap-pruning) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
