---
name: model-toolkit-evidence
description: Seal or verify a model evaluation artifact directory with a deterministic SHA-256 manifest, detecting changed, missing or extra files before sharing results.
license: MIT
metadata:
  compatibility: "Python 3.10+; a completed artifact directory."
  version: "0.1.1"
  author: "0xSero"
  repository: "https://github.com/0xSero/model-toolkit"
  upstream-commit: "3ee1d140efff3a3d5129fd207b9ce6eb32df88b0"
  upstream-path: "evidence"
---

# Model evaluation evidence

Resolve `SKILL_DIR` to this installed skill's directory. Run from the user's chosen
workspace so relative data and output paths belong to that workspace. Set `MODEL_ID`
and `MODEL_BASE_URL` from the requested model and endpoint when used below.

## Run the requested action

```bash
python3 "$SKILL_DIR/scripts/evidence/seal_evidence.py" runs/finished-job --verify
```

To create a new manifest, omit `--verify`. Use the same directory to verify it later.

Examples use a POSIX shell. On Windows, use python in place of python3,
set shell variables with $SKILL_DIR = "...", and set environment variables with
$env:NAME = "value"; use a supported Linux/CUDA environment for GPU-only upstreams.

Read [usage and input schemas](references/usage.md) for additional modes and output interpretation.

## Requirements and interpretation

Python 3.10+; a completed artifact directory.

Stop writers before sealing. Verification detects changes, not scientific validity or run completeness. Symlinks and newline-containing filenames are rejected. Sanitize a separate copy before publication and seal that copy independently; never edit an already sealed result silently.

Adapted from [0xSero/model-toolkit](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/evidence) at the recorded commit. Bundled code and adapted text retain the [MIT notice](LICENSE).
