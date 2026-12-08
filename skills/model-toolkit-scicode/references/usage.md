Resolve `SKILL_DIR` as described in SKILL.md. Setup examples capture each dependency checkout path from the fetcher; checkouts live in the platform cache, not this workspace.

# SciCode

Small launcher around SciCode's **official Inspect evaluator**. It measures scientific code through executable tests, retaining the upstream scorer.

In a disposable evaluation machine/container:

```bash
SCICODE_DIR="$(python3 "$SKILL_DIR/scripts/fetch_upstream.py" scicode)"
pip install -e "${SCICODE_DIR}"
pip install inspect-ai
```

Download `test_data.h5` from the authors' link in the [SciCode README](https://github.com/scicode-bench/SciCode). Follow its numeric/scientific dependency instructions. The Inspect integration lives at `eval/inspect_ai`.

```bash
export OPENAI_API_KEY='your-key'
export OPENAI_BASE_URL='http://your-server:8000/v1'
python3 "$SKILL_DIR/scripts/scicode/run.py" --model openai/your-model \
  --test-data data/test_data.h5 --output runs/scicode-smoke \
  --split validation --limit 1 --dry-run
```

Remove `--dry-run` to run. For the full test split, use `--split test` and omit `--limit`. The default includes background, temperature 1.0, top-p 0.95, and a 64,000-token budget, following the earlier REAP comparison workflow. Use identical settings on both candidates. Report **subproblem** and **fully solved problem** scores separately; they have different denominators.

The launcher runs from the official evaluator's directory and saves Inspect logs beneath your output path. Keep generation traces and verifier artifacts. Generated code is executed by the harness: use the disposable evaluation environment, not a personal workstation with credentials.
