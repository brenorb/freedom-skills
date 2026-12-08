Resolve `SKILL_DIR` as described in SKILL.md. Setup examples capture each dependency checkout path from the fetcher; checkouts live in the platform cache, not this workspace.

# EXL3 quantization

A runnable wrapper around the pinned [ExLlamaV3 converter](https://github.com/turboderp-org/exllamav3), plus the campaign validator extracted from the earlier EXL3 sweep skill.

## Install and convert

On a supported CUDA host, install PyTorch and the compiler stack required by ExLlamaV3, then:

```bash
EXLLAMAV3_DIR="$(python3 "$SKILL_DIR/scripts/fetch_upstream.py" exllamav3)"
pip install -e "${EXLLAMAV3_DIR}"
python3 "$EXLLAMAV3_DIR/convert.py" --help
python3 "$SKILL_DIR/scripts/exl3-quantization/run.py" --input models/source \
  --output models/exl3-4bpw --work runs/exl3-4bpw-work \
  --bits 4 --devices 0 --hq --dry-run
```

Remove `--dry-run` after checking the source architecture, dtype, model license and disk/GPU capacity. New input, output and work paths must be separate and non-nested; existing nonempty destinations are rejected.

Resume an interrupted conversion with its original work directory:

```bash
python3 "$SKILL_DIR/scripts/exl3-quantization/run.py" --work runs/exl3-4bpw-work --resume
```

The source must be a format supported by the pinned converter. BF16/FP16 conversion and FP4-to-EXL3 transcoding have different starting fidelity; a higher output bit rate cannot recover lost source precision. Unsupported architectures and custom rank-sliced runtimes need their own adapters.

## Experts at low bits, sensitive tensors at high precision

`--bits 4` is a budget for the converter's allocation. **`--hq` is not BF16 preservation.** Use an audited per-tensor recipe with `--recipe` when you require exact tensor policies. Check the pinned [recipe documentation](https://github.com/turboderp-org/exllamav3/blob/master/doc/optimize.md), confirm which tensors are preserved by that architecture, and audit the produced tensor metadata.

Do not label a model “experts 4bpw, everything else BF16” from a flag alone. The attention/shared/embedding/head/MTP/vision choices and effective whole-model bits per weight must be measured. [brandonmusic's GLM TR3 release](https://huggingface.co/brandonmusic/GLM-5.2-EXL3-TR3-3.0bpw) is a reference lineage, not a promise that stock conversion recreates its packed runtime format.

## Calibration and sweeps

`--calibration` accepts the converter's packed safetensors token rows (`-cd`). Preserve the pinned converter's natural/random calibration composition when replacing the corpus; the earlier stock budget included 39 random rows out of 250. Check current source before changing it. Measure per-layer/expert coverage with the [calibration tool](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/calibration/).

For supported stock conversions, run each requested bit rate into distinct output/work directories using the same pinned corpus. The wrapper does not claim cross-conversion capture reuse. Selective MoE campaigns can reuse one capture and integer caches, but need the architecture-specific pipeline described in [campaign contract](../scripts/exl3-quantization/campaign-contract.md).

```bash
python3 "$SKILL_DIR/scripts/exl3-quantization/validate_campaign.py" campaign.json --require-infrastructure
```

The validator describes the **selective routed-MoE campaign contract**, not every valid dense stock conversion. It validates configuration, not tensors or completed work. It no longer requires a public/ungated release or automatic publication to make a local campaign valid.

After conversion: verify shard/index structure, retained precision, runtime graph initialization, real generation, KL, and task quality. [Runtime checks](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/runtime-checks/) and [evidence sealing](https://github.com/0xSero/model-toolkit/tree/3ee1d140efff3a3d5129fd207b9ce6eb32df88b0/evidence/) cover parts of that sequence.
