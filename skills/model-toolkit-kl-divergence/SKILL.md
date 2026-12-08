---
name: model-toolkit-kl-divergence
description: Capture or compare full-vocabulary teacher-forced logits to measure forward KL divergence and top-token agreement between original, pruned or quantized models.
license: MIT
metadata:
  compatibility: "Python 3.10+ and NumPy for comparison; PyTorch, Transformers, accelerate and safetensors for capture."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "kl-divergence"
---

# Model KL divergence

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
uv run --with 'numpy>=1.26,<3' python "$SKILL_DIR/scripts/kl-divergence/compare.py" --reference runs/reference/logits.npy --reference-manifest runs/reference/manifest.json --candidate runs/candidate/logits.npy --candidate-manifest runs/candidate/manifest.json --output runs/kld.json
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+ and NumPy for comparison; PyTorch, Transformers, accelerate and safetensors for capture.

Both captures need identical tokenizer identity, token panel, positions, vocabulary and sequence lengths. Use FP32 stored logits; storage precision is not compute precision. Chat API top-k logprobs are insufficient. Transformers capture does not support arbitrary packed EXL3 runtimes. KL is not task accuracy.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/kl-divergence) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
