# KL divergence

Measure **KL(reference || candidate)** in nats over the full vocabulary at identical teacher-forced token positions. Lower means closer predictions; it is not a task accuracy score or proof of universal quality.

The historical GLM-5.3 script compared stored FP16 log-probabilities. This implementation uses full FP32 stored logits, FP64 normalization/accumulation, explicit alignment checks, and a sequence-block bootstrap. Do not present these as numerically identical protocols.

## Capture

Install PyTorch for your hardware, then `pip install transformers accelerate safetensors numpy` in the model's runtime environment. The included capture path supports **Transformers-compatible** models, not arbitrary packed EXL3 kernels. EXL3 needs a native full-logit capture adapter; export the schema below from that runtime. Chat API top-k logprobs are not a substitute.

Prepare one frozen JSONL panel, using a single tokenizer for both candidates:

```json
{"id":"example-1","input_ids":[1,42,73,2]}
```

Use real, licensed held-out text tokenized with the reference tokenizer. The toy IDs above describe the schema only. `input_ids` must include at least two tokens. The capture scores positions predicting tokens 1 through N−1; it never compares independently generated continuations.

```bash
python "$SKILL_DIR/scripts/kl-divergence/capture.py" --model owner/reference \
  --revision YOUR_40_CHARACTER_SOURCE_COMMIT --panel data/panel.jsonl \
  --output runs/reference
python "$SKILL_DIR/scripts/kl-divergence/capture.py" --model owner/candidate \
  --revision YOUR_40_CHARACTER_CANDIDATE_COMMIT --panel data/panel.jsonl \
  --output runs/candidate
python "$SKILL_DIR/scripts/kl-divergence/compare.py" \
  --reference runs/reference/logits.npy --reference-manifest runs/reference/manifest.json \
  --candidate runs/candidate/logits.npy --candidate-manifest runs/candidate/manifest.json \
  --output runs/kld.json
```

Source commits are required. For local paths, `--revision` is a provenance declaration: independently seal the weights to substantiate it. `--trust-remote-code` is opt-in for checkpoints requiring custom code. Capture records model compute dtype: converting logits to FP32 for storage does not recreate FP32 model computation.

Memory and disk matter: storage per candidate is **positions × vocabulary × 4 bytes**. At 100,000 positions and 150,000 vocabulary entries, that is 60 GB decimal. Capture materializes one full sequence's logits; reduce panel sequence length for constrained hardware. Comparison memory is controlled by `--chunk` (default 128 positions). Never trim vocabulary to make it fit.

## Native runtime capture contract

Write a NumPy FP32 array `[positions, vocab_size]` and a manifest with:

```json
{
  "model_id": "owner/model",
  "model_revision": "immutable source commit",
  "capture_dtype": "float32_logits",
  "tokenizer_sha256": "digest of the common tokenizer identity",
  "panel_sha256": "digest of the frozen panel file",
  "positions_sha256": "digest of the ordered sequence ids and token ids",
  "logits_sha256": "digest of logits.npy",
  "vocab_size": 150000,
  "sequence_lengths": [2047, 2047]
}
```

The illustrative lengths must be replaced by the exact counts covering every row. Both manifests must match on tokenizer, panel, positions, vocabulary, and lengths. Input digests are recomputed; non-finite values, different shapes and lower-precision files fail.

For a strong study use diverse held-out domains, enough sequences, and repeated captures. The earlier parity specification requested at least 100 sequences / 100,000 scored positions and two complete captures per sample; the comparator deliberately imposes no universal quality threshold. One sequence cannot yield a meaningful sequence-bootstrap interval, so its interval is null.

**Test status:** known-distribution math, identity, alignment and malformed captures tested with synthetic data; GPU capture not executed in this release.
