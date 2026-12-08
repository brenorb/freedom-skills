---
name: model-toolkit-lm-evaluation
description: "Task-based reasoning/knowledge evaluation through lm-eval."
license: MIT
metadata:
  version: "0.1.3"
  repository: "https://github.com/0xSero/model-toolkit"
---
# lm-evaluation

Use this tool when the user asks to task-based reasoning/knowledge evaluation through lm-eval.

1. Read this folder's [README](references/usage.md) for prerequisites, supported inputs, commands, outputs and limits.
2. Resolve `SKILL_DIR` to this installed skill directory. Run `python "$SKILL_DIR/scripts/lm-evaluation/run.py" --help` from the user's workspace.
3. Use explicit model/runtime/dataset identities, unique output paths, and environment variables for credentials.
4. For external GPU/container work, preview the command where `--dry-run` is supported and run the smallest useful smoke first.
5. Preserve request failures and raw evidence. State whether the result is a smoke, incomplete run, or complete evaluation.
6. A configuration, checksum, or startup pass does not establish model quality. Follow the README's downstream checks.

Run this script from the user's installed environment; do not assume access to the original author's machines. This skill contains no background scheduling or automatic publishing instructions.
