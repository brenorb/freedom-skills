# DeepSWE

Runs Datacurve's original software engineering tasks using **Pier**, the harness recommended by DeepSWE. This is the DeepSWE checkout found in the earlier benchmark workspace.

```bash
DEEP_SWE_DIR="$(python "$SKILL_DIR/scripts/fetch_upstream.py" deep-swe)"
PIER_DIR="$(python "$SKILL_DIR/scripts/fetch_upstream.py" pier)"
pip install -e "$PIER_DIR"
pier run --help
export OPENAI_API_KEY='your-key'
python "$SKILL_DIR/scripts/deep-swe/run.py" --model openai/your-model \
  --limit 1 --jobs-dir runs/deepswe-smoke --dry-run
```

Remove `--dry-run` after configuring Docker or your Pier sandbox provider. Remove `--limit` for the full pinned task set. `--seed` fixes subset selection. Extra Pier flags go after `--`; provider credentials remain environment variables. See the [official instructions](https://github.com/datacurve-ai/deep-swe) for agent network access and separate verifier environments. Use a Pier version supporting those verifiers; the pinned source is recorded in [upstreams.json](../scripts/upstreams.json).

Keep `verifier/reward.json`, `ctrf.json`, test stdout, full run logs, trajectories and every failed attempt. A failed environment setup is not a failed software solution. Dataset and upstream project licenses remain with their owners; this toolkit fetches rather than republishes task code.

**Test status:** launcher dry-run tested; no new DeepSWE score claimed.
