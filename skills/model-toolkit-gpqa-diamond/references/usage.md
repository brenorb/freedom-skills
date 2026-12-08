# GPQA Diamond

A standalone, standard-library API runner adapted from [0xSero/reap-bench](https://github.com/0xSero/reap-bench). It deterministically shuffles choices, retains full requests/responses, records truncations, and withholds accuracy when any request fails.

## Dataset

Accept the terms of [Idavidrein/gpqa](https://huggingface.co/datasets/Idavidrein/gpqa), authenticate with Hugging Face, and download `gpqa_diamond.csv` into `data/`. Dataset access and licensing remain upstream. Questions and answers are not distributed here.

## Run

```bash
export OPENAI_API_KEY='your-key'
python "$SKILL_DIR/scripts/gpqa-diamond/run.py" --csv data/gpqa_diamond.csv \
  --base-url http://localhost:8000/v1 --model your-model \
  --limit 2 --output runs/gpqa-smoke
python "$SKILL_DIR/scripts/gpqa-diamond/run.py" --csv data/gpqa_diamond.csv \
  --base-url http://localhost:8000/v1 --model your-model \
  --attempts 2 --concurrency 1 --seed 0 \
  --temperature 1 --top-p 0.95 --output runs/gpqa-full
```

Default output tokens are **uncapped by this client**; the server may still impose a limit, which you must record. To reproduce a capped protocol, use `--max-tokens 100000`. `--reasoning-effort` sends the standard API field only when requested; model-specific chat-template controls need an explicit adapter, not an assumed equivalent setting. Timeout defaults to 7,200 seconds per request. Calibrate it on your server.

## Results

- `config.json`: corpus SHA-256, protocol, parser, sampling and settings.
- `attempts.jsonl`: each request and response (including reasoning returned by the API), finish reason, elapsed time, expected and parsed answers.
- `summary.json`: completion state, correct count, accuracy, request errors, truncations and missing answers.

A new output directory is required. Interrupted files remain available for diagnosis; this runner does not automatically resume or silently retry failures. Full evaluation requires 198 rows and no `--limit`; subsets are labeled smoke. Multiple attempts are averaged across **all** attempts. A response without the explicit final `Answer: A/B/C/D` is incorrect under this parser. `length` responses are counted under the configured budget and reported separately. API errors withhold the score and exit nonzero.

This explicit-final-answer parser is stricter than the historical fallback parser, so these results are not silently interchangeable with older runs or vendor leaderboard protocols. Record that distinction. Do not publish gated questions or raw answers without checking the dataset terms.

**Test status:** parsing, request failures, truncation reporting, and a mock-server CLI run tested locally.
