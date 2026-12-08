# Choose a model and recipe

Start from the user's task, fleet, context length, concurrency, quality needs and
disk/memory budget. Inspect the current [local AI registry](https://github.com/sybil-solutions/local-ai-registry)
for exact hardware evidence and follow the selected recipe's current README.
Record immutable weight revisions, container digests, runtime commits and license
terms. Private or gated artifacts require the user's existing access; a public
recipe does not guarantee an anonymously downloadable model.

Useful recipe entry points, to verify before use:

- [One-Spark DeepSeek recipe](https://github.com/0xSero/deepseek-v4-flash-0731-spark-sparkinfer).
- [One-Spark GLM recipe](https://github.com/0xSero/GLM-5.3-Flash-DGX-Spark).
- [Two-Spark GLM recipe](https://github.com/MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks).
- [Multi-Spark DeepSeek recipe](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks).

These links describe deployment families, not a ranking or a promise of availability.
Check architecture, TP degree, supported quantization and actual free memory. Some
recipes trade expert count or precision for fit; expose those tradeoffs explicitly.

NVFP4 requires a supporting GPU/runtime path. EXL3 requires its native runtime or
an explicit serving-engine integration. GGUF uses a different ecosystem, including
llama.cpp and related applications. Format alone does not establish speed or quality.
Compare real completions, the user's task accuracy, matched context/concurrency
throughput and long-context stability before recommending a deployment.
