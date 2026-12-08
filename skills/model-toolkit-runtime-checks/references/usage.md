# Runtime checks

Check the exact served model ID and real completions:

```bash
export OPENAI_API_KEY='your-key'
python "$SKILL_DIR/scripts/runtime-checks/smoke.py" --base-url http://localhost:8000/v1 \
  --model your-served-model --output runs/runtime-smoke.json
```

The script checks `/models`, an exact arithmetic answer, and JSON output using `response_format`. Each check records its actual response and pass/fail. Unsupported structured output is reported as failure of that feature; it does not prove the whole model is broken. No provider key is written to output.

Audit graph/runtime log evidence with the script recovered from the EXL3 runtime skill:

```bash
python "$SKILL_DIR/scripts/runtime-checks/assert_graph_runtime.py" --log runs/server.log \
  --model your-served-model
```

Use repeated `--require REGEX` for runtime-specific evidence. Read the script's default patterns and use the **current process's log**, not a stale log from another launch. A regex match does not independently prove a live GPU graph or serving endpoint. A listed model does not prove its weights match your expected checkpoint; preserve source revision and sealed weight manifests too.

These are smoke checks. Full context, vision/video, tool calling, speculative-token correctness, long-run stability, and task quality need their own evidence. Never replace coding/GPQA/KL with a successful health endpoint.

**Test status:** mock API identity/completion/JSON checks and graph-log pattern checks tested locally.
