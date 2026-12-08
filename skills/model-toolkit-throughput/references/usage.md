# Throughput comparison

Analyze exact token-emission events using one shared all-stream window. This implements the earlier **matched-window** skill; it does not estimate tokens from characters, SSE chunks or an engine dashboard.

```bash
python "$SKILL_DIR/scripts/throughput/analyze.py" --trace trace.json --output runs/throughput.json
```

Minimal trace schema (toy timestamps):

```json
{
  "model":"owner/model@commit", "runtime":"engine@commit",
  "content_class":"prose", "cache":"cold", "sampling":{"temperature":0},
  "thinking":false, "isl":128, "osl":3, "idle_verified":true,
  "streams":[
    {"id":"a","request_t":0,"events":[{"t":1,"token_id":42},{"t":2,"token_id":73},{"t":3,"token_id":2}]},
    {"id":"b","request_t":0,"events":[{"t":1.5,"token_id":42},{"t":2.5,"token_id":73},{"t":3.5,"token_id":2}]}
  ]
}
```

Instrument the actual runtime to obtain emitted token IDs, with timestamps in the **same clock domain** for every stream. Set `idle_verified` only after verifying no other clients/jobs on the measured service. The analyzer cannot independently prove exclusivity. Speculative runtimes must log committed target tokens, not proposed/rejected draft tokens.

It measures `(latest first token, earliest last token]`, reports aggregate tok/s, per-stream rates and TTFT, and rejects no-overlap or silent-stream traces. Warm/cold cache, content classes, token budgets, sampling, model/runtime pins, and thinking mode must match across comparisons. Separate short screens, sustained runs, and soaks.

The original report renderer is also included:

```bash
python "$SKILL_DIR/scripts/throughput/render_matrix.py" baseline.json candidate.json
```

Each input needs `c1`, `c2`, `c4` objects with `throughput_tok_s`; optional `cpu_peak_c` and `gpu_peak_c` decorate the table. The renderer does not validate that the measurements used a matched protocol; perform that check first. Attach [quality evidence](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/runtime-checks/) and named task/KL comparisons before promoting a speed improvement.

**Test status:** shared-window math, exact-token requirements, missing overlap and malformed inputs tested locally. No real tok/s result generated for this release.
