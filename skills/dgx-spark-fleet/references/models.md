# Model index

Best models per fleet size, as of September 2026. Speeds are single-user decode, measured on Sparks, with the task named. "Usable" memory is about 120 GB per Spark.

## Pick by fleet size

| Sparks | Best pick | Why |
|---|---|---|
| 1 | Qwen3.6-35B-A3B (NVFP4) | fastest useful model, 95 tok/s, vision, tools |
| 1 | Qwen3.8-Flash-Next (NVFP4) | smartest model that fits one Spark |
| 2 | GLM-5.3-Flash (EXL3 4-bit) | best all-rounder; the setup most people should stop at |
| 3 | DeepSeek-V4.1-Flash (native MXFP4) | best for building apps and games |
| 4 | DeepSeek-V4.1-Flash (native, TP4) | same model, faster, 1M context |

## 1 Spark

| Model | Build | Size | Measured | Recipe |
|---|---|---|---|---|
| Qwen3.6-35B-A3B | NVFP4 + MTP, vLLM | ~24 GB | 95.1 tok/s (short prompt, 500-token answers); 317 total at 8 users | [MiaAI-Lab/Unsloth-Qwen3.6-35b-NVFP4-DGX-Spark](https://github.com/MiaAI-Lab/Unsloth-Qwen3.6-35b-NVFP4-DGX-Spark) |
| Qwen3.8-27B (dense, vision) | NVFP4 + DSpark, SGLang | ~24 GB disk | 51.5 code, 23 chat, 18 essay | [MiaAI-Lab/Qwen3.8-27B-SGLang-DGX-Spark](https://github.com/MiaAI-Lab/Qwen3.8-27B-SGLang-DGX-Spark) |
| Qwen3.8-Flash-Next (180B-A6B) | NVFP4 + MTP, vLLM | 99 GiB | 48.7 prose; 162.9 total at 8 users | [MiaAI-Lab/Qwen3.8-Flash-Next-Single-DGX-Spark](https://github.com/MiaAI-Lab/Qwen3.8-Flash-Next-Single-DGX-Spark) |
| GLM-5.3-Flash (320B-A18B) | EXL3 2.05 bpw, SGLang | 85 GB | 10 to 25 in agent use; 262K context | [0xSero/GLM-5.3-Flash-DGX-Spark](https://github.com/0xSero/GLM-5.3-Flash-DGX-Spark) |
| DeepSeek-V4-Flash (REAP-pruned) | EXL3 3 bpw, SparkInfer/b12x | ~107 GB download | 47 peak, 630 prefill at 320K | [0xSero/deepseek-v4-flash-0731-spark-sparkinfer](https://github.com/0xSero/deepseek-v4-flash-0731-spark-sparkinfer) |

## 2 Sparks

| Model | Build | Size | Measured | Recipe |
|---|---|---|---|---|
| GLM-5.3-Flash | EXL3 4 bpw + DFlash2, vLLM TP2 | ~164 GiB | 27 prose, 65 JSON; 146.5 total at 4 users; 850K context | [MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks](https://github.com/MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks) |
| Qwen3.8-Flash-Next | NVFP4 + MTP3, vLLM TP2 | ~126 GiB per node | 52.1 (greedy, task not stated); up to 1M context | [MiaAI-Lab/Qwen3.8-Flash-Next-Dual-DGX-Sparks](https://github.com/MiaAI-Lab/Qwen3.8-Flash-Next-Dual-DGX-Sparks) |
| DeepSeek-V4.1-Flash | EXL3 2.9 bpw + DSpark, vLLM TP2 | 196 GiB | 38.8 to 43.0 code; 1,138 prefill at 32K; 600K context | [MiaAI-Lab/DeepSeek-v4.1-Flash-EXL3-2x-DGX-Sparks](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-EXL3-2x-DGX-Sparks) |
| GLM-5.3 (753B, pruned to 168 experts) | EXL3 3 bpw, exllamav3 | 197 GB | not measured; KL 0.511 | [0xSero/GLM-5.3-500B-EXL3-3.0bpw](https://huggingface.co/0xSero/GLM-5.3-500B-EXL3-3.0bpw) |

## 3 Sparks

| Model | Build | Size | Measured | Recipe |
|---|---|---|---|---|
| DeepSeek-V4.1-Flash | native MXFP4 experts + FP8, SGLang TP3 + DSpark | 476 GiB on disk, ~305 GiB in memory | 51.0 prose; 85.4 total at 4 users; 256K context | [MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks) |
| GLM-5.3-Flash | EXL3 4 bpw, vLLM TP3 (`start-tp3.sh`) | ~164 GiB | more context headroom than TP2 | [MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks](https://github.com/MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks) |
| GLM-5.3 (unpruned) | EXL3 3 bpw, exllamav3 | 293 GB | not measured; KL 0.089 | [0xSero/GLM-5.3-EXL3-3.0bpw](https://huggingface.co/0xSero/GLM-5.3-EXL3-3.0bpw) |

## 4 Sparks

| Model | Build | Size | Measured | Recipe |
|---|---|---|---|---|
| DeepSeek-V4.1-Flash | native, SGLang TP4 + DSpark | as 3 Sparks | 59 prose, 110 code, 121 JSON (short prompt); 47 at 32K; 134 total at 16 users; 1M context | [MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks) (`start-tp4.sh`) |
| GLM-5.3-Flash | NVFP4 + DFlash2, vLLM TP4 | ~335 GiB loaded | ~45 typical, up to ~100 warm (switchless ring); 112 JSON at 8K prompt on a switch fleet with a private build | [MiaAI-Lab/glm-5.3-flash-4x-dgx-spark-switchless](https://github.com/MiaAI-Lab/glm-5.3-flash-4x-dgx-spark-switchless) |

## Formats in one line each

- **NVFP4**: NVIDIA 4-bit, 16-value blocks with an FP8 scale; the GB10 runs it natively. Best speed per GB.
- **EXL3**: any bit width (2 to 8 bpw), best quality below 4 bits; runs via ExLlamaV3 or the EXL3 vLLM/SGLang overlays in the recipes.
- **GGUF**: llama.cpp / LM Studio / Ollama. Easiest, slower than vLLM for many users.
- Quality check: look for KL divergence (lower is better) and top-1 agreement (higher is better) on the model card. 4-bit is the sweet spot; go lower only to make a bigger model fit.

## Sources

Recipe READMEs above; speed tests in [0xSero/local-ai-registry](https://github.com/0xSero/local-ai-registry); NVIDIA scaling numbers from [NVIDIA's DGX Spark scaling blog](https://developer.nvidia.com/blog/scaling-autonomous-ai-agents-and-workloads-with-nvidia-dgx-spark/).
