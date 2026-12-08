---
name: model-toolkit-lm-evaluation
description: Run named reasoning, knowledge and instruction-following benchmarks through EleutherAI lm-evaluation-harness, using explicit task definitions and backend settings.
license: MIT
metadata:
  compatibility: "Python 3.10+ for the wrapper; pinned lm-evaluation-harness and dependencies for the chosen backend."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "lm-evaluation"
---

# Language model evaluation

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/lm-evaluation/run.py" --tasks gsm8k --model hf --model-args "pretrained=$MODEL_ID" --output runs/lm-eval-smoke --limit 2 --dry-run
```

The command previews the actual launcher without downloading dependencies or starting a GPU job. For an authorized run with known dependencies, omit `--dry-run`; retain a user-requested sample limit.

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+ for the wrapper; pinned lm-evaluation-harness and dependencies for the chosen backend.

Select tasks from the installed pinned harness. Record few-shot settings, seeds, templates and output budgets. A chat-only API may not support log-likelihood tasks. Put credentials in environment variables, never --model-args. A subset is a smoke run.

## If an upstream dependency is missing

Fetch only the dependency needed for this action, then install its documented
dependencies in the user's selected environment. The fetcher checks the recorded
commit and rejects tracked modifications; it does not install or execute upstream
code. Keep untrusted artifacts out of those checkouts. Checkouts live in the
platform cache; `MODEL_TOOLKIT_CACHE` overrides its root. Never download into the
installed skill package.

```bash
python3 "$SKILL_DIR/scripts/fetch_upstream.py" lm-evaluation-harness
```

Use credentials from the environment. The selected endpoint receives task inputs; use a user-controlled endpoint for private material. Retain request and verifier failures, and distinguish a smoke run, an incomplete run and a full evaluation.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/lm-evaluation) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
