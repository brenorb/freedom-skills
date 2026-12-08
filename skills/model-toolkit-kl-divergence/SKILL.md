---
name: model-toolkit-kl-divergence
description: "Full-vocabulary forward KL with aligned capture checks."
license: MIT
metadata:
  version: "0.1.3"
  repository: "https://github.com/0xSero/model-toolkit"
---
# kl-divergence

Use this tool when the user asks to full-vocabulary forward KL with aligned capture checks.

1. Read this folder's [README](references/usage.md) for prerequisites, supported inputs, commands, outputs and limits.
2. Resolve `SKILL_DIR` to this installed skill directory. Run `python "$SKILL_DIR/scripts/kl-divergence/compare.py" --help` from the user's workspace.
3. Use explicit model/runtime/dataset identities, unique output paths, and environment variables for credentials.
4. For external GPU/container work, preview the command where `--dry-run` is supported and run the smallest useful smoke first.
5. Preserve request failures and raw evidence. State whether the result is a smoke, incomplete run, or complete evaluation.
6. A configuration, checksum, or startup pass does not establish model quality. Follow the README's downstream checks.

Run this script from the user's installed environment; do not assume access to the original author's machines. This skill contains no background scheduling or automatic publishing instructions.
