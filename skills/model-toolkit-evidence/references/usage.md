# Evidence sealing

Create or verify a deterministic SHA-256 inventory using the script extracted from the EXL3 runtime/Terminal-Bench evidence skill:

```bash
python "$SKILL_DIR/scripts/evidence/seal_evidence.py" runs/finished-job
python "$SKILL_DIR/scripts/evidence/seal_evidence.py" runs/finished-job --verify
```

Stop writers before sealing. `SHA256SUMS` lists every file except the root manifest itself. Verification fails for changed, missing, or extra files; symlinks are rejected. Nested files named `SHA256SUMS` are included. File names containing newlines are rejected.

Seal commands, model/runtime/dataset identities, sampling, task sets, complete attempts, verifier outputs, server logs and summaries. Retain interrupted/failed evidence separately. A matching digest proves bytes have not changed, **not** that the run was complete or the science correct.

Before publishing, produce a separate sanitized copy: remove credentials, private host paths and personal traces, and honor gated benchmark licenses. Seal the sanitized copy independently and state what was removed; never silently edit an already sealed result.

**Test status:** round-trip verification, tampering, extra/missing files, symlinks and nested manifests tested locally.
