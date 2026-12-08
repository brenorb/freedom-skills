---
name: model-toolkit-gpqa-diamond
description: Evaluate a local or OpenAI-compatible model on licensed GPQA Diamond questions with deterministic choice shuffling, strict final-answer parsing and complete request evidence.
license: MIT
metadata:
  compatibility: "Python 3.10+; authorized GPQA Diamond CSV and an OpenAI-compatible endpoint."
  version: "0.1.1"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "gpqa-diamond"
---

# GPQA Diamond evaluation

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/gpqa-diamond/run.py" --csv data/gpqa_diamond.csv --base-url "$MODEL_BASE_URL" --model "$MODEL_ID" --limit 2 --output runs/gpqa-smoke
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+; authorized GPQA Diamond CSV and an OpenAI-compatible endpoint.

Obtain the gated dataset under its terms. Full Diamond requires all 198 rows without --limit. Request errors withhold the score; truncations remain visible. The strict final Answer parser differs from some older protocols. Preserve returned reasoning privately and do not publish gated questions or answers.

Use credentials from the environment. The selected endpoint receives task inputs; use a user-controlled endpoint for private material. Retain request and verifier failures, and distinguish a smoke run, an incomplete run and a full evaluation.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/gpqa-diamond) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
