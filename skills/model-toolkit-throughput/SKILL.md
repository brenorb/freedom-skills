---
name: model-toolkit-throughput
description: Analyze exact committed-token emission traces to compare local model throughput, per-stream speed and time to first token over a shared concurrency window.
license: MIT
metadata:
  compatibility: "Python 3.10+; exact token IDs and timestamps from the serving runtime."
  version: "0.1.1"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "throughput"
---

# Model throughput analysis

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/throughput/analyze.py" --trace trace.json --output runs/throughput.json
```

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+; exact token IDs and timestamps from the serving runtime.

Use committed target tokens, one clock domain and matched sampling, context, cache and thinking settings. SSE chunks and character counts are not token events. A speedup needs separate quality and stability evidence.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/throughput) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
