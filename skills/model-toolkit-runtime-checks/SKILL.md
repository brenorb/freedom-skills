---
name: model-toolkit-runtime-checks
description: Check a local or OpenAI-compatible model endpoint for exact model identity, real completions and structured JSON output, or inspect current server logs for graph initialization.
license: MIT
metadata:
  compatibility: "Python 3.10+; a user-selected OpenAI-compatible endpoint or server log."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "runtime-checks"
---

# Model runtime checks

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/runtime-checks/smoke.py" --base-url "$MODEL_BASE_URL" --model "$MODEL_ID" --output runs/runtime-smoke.json
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+; a user-selected OpenAI-compatible endpoint or server log.

A model listing is not weight identity. JSON support failure is a feature failure; a smoke pass does not establish task quality, long-context stability, tool use or live CUDA graph execution. Use logs from the current server process.

Use credentials from the environment. The selected endpoint receives task inputs; use a user-controlled endpoint for private material. Retain request and verifier failures, and distinguish a smoke run, an incomplete run and a full evaluation.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/runtime-checks) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
