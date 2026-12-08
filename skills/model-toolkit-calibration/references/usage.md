# Calibration checks

Check JSONL identity, row IDs, domain counts, and optional complete per-expert route coverage. The checker does not tokenize text or claim semantic/benchmark contamination detection.

```bash
python "$SKILL_DIR/scripts/calibration/check.py" --corpus data/calibration.jsonl --output runs/corpus-check.json
python "$SKILL_DIR/scripts/calibration/check.py" --corpus data/calibration.jsonl \
  --routes runs/domains.npz --expected-layers 75 --expected-experts 256 \
  --route-floor 1024 --output runs/coverage-check.json
```

Corpus rows need a unique string `id`, `domain` (or `category`), and either `text` or `input_ids`. Token totals count pretokenized rows only. Route NPZ must have `counts[layers, experts]` and unique `layer_ids[layers]`. Supply the actual expected architecture dimensions and a justified route floor; the numeric example is not a universal model specification.

Missing experts, non-finite values or below-floor counts fail with exit code 1. A corpus-only pass leaves coverage explicitly unchecked. A passing aggregate route matrix still does not prove every deployment domain is adequately represented.

Use the [existing calibration dataset](https://huggingface.co/datasets/0xSero/reap-calibration-data-v1) as a traceable source, while auditing the constituent datasets and licenses against your evaluation holdouts. Keep natural routing; forcing experts during capture changes the experiment. Preserve source/model/corpus hashes before any pruning or encoding.

**Test status:** malformed corpus and incomplete route matrices tested locally.
