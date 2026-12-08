# Terminal-Bench

Runs the official Harbor harness. **2.1 is the default**, explicitly selected as `terminal-bench/terminal-bench-2-1`; the old local wrapper's 2.0 default is not carried forward.

## Install

From the toolkit root, in a separate Python environment with Docker available:

```bash
HARBOR_DIR="$(python "$SKILL_DIR/scripts/fetch_upstream.py" harbor)"
pip install -e "$HARBOR_DIR"
harbor run --help
docker info
```

## Run

First validate the harness and verifier with one oracle task:

```bash
python "$SKILL_DIR/scripts/terminal-bench/run.py" --agent oracle --limit 1 --attempts 1 --jobs-dir runs/tb21-oracle
```

Then point the model agent at your endpoint. Use a URL reachable from the **agent container**; `localhost` inside Docker is not the host. Configure any agent-specific endpoint settings supported by your pinned Harbor agent.

```bash
export OPENAI_API_KEY='your-key'
export OPENAI_BASE_URL='http://host.docker.internal:8000/v1'
python "$SKILL_DIR/scripts/terminal-bench/run.py" --model openai/your-model \
  --limit 1 --attempts 1 --jobs-dir runs/tb21-model-smoke
python "$SKILL_DIR/scripts/terminal-bench/run.py" --model openai/your-model \
  --concurrency 1 --attempts 2 --timeout-multiplier 2 \
  --jobs-dir runs/tb21-full
```

Use `--dry-run` to inspect the command. Arguments after `--` pass through to Harbor, for example `-- --registry-path /path/to/registry`. Pin the dataset snapshot/registry as well as the harness. `--dataset` can select another release; scores from different versions are separate evaluations.

## Evidence and scoring

Preserve the entire jobs directory: task config, each attempt, trajectories, verifier rewards and stdout/stderr. Also preserve server logs, exact model revision, runtime settings, hardware and health evidence. Seal the finished tree using the [evidence tool](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/evidence/).

Use a non-scoring pilot to size timeouts; allow at least 25% headroom over measured task needs and ensure an outer watchdog is not shorter than Harbor. Two attempts means retaining both, not choosing the better one. Connection errors, crashed verifiers, OOMs and Docker failures make a run incomplete; never silently count them as model failures or drop them from the denominator. Review agent timeout semantics separately from infrastructure timeouts.

**Test status:** command construction and argument handling tested locally; no full Docker task run in this release. [Harbor](https://github.com/laude-institute/harbor) and [Terminal-Bench](https://www.tbench.ai/) own the harness and dataset.
