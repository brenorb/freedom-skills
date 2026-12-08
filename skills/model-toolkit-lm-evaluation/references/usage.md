# Broader reasoning and knowledge evaluations

Use EleutherAI's task registry for named benchmarks rather than treating “intelligence” as one number. This folder provides a thin command wrapper; benchmark definitions and scoring stay upstream.

```bash
LM_EVALUATION_HARNESS_DIR="$(python "$SKILL_DIR/scripts/fetch_upstream.py" lm-evaluation-harness)"
pip install -e "${LM_EVALUATION_HARNESS_DIR}[hf]"
lm_eval --help
lm_eval ls tasks
python "$SKILL_DIR/scripts/lm-evaluation/run.py" --tasks gsm8k \
  --model hf --model-args pretrained=your-org/your-model \
  --limit 2 --output runs/gsm8k-smoke --dry-run
```

Remove `--dry-run` when the required backend and model are installed. Remove `--limit` for the full selected task. Choose exact task names from the pinned harness (for example MMLU, IFEval, GSM8K or TruthfulQA definitions); record task configs, few-shot settings, chat-template usage, model revision, output budget and seeds. Extra flags go after `--`. Never place API keys in `--model-args`; use environment variables.

For API models, follow the upstream [API model guide](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/docs/API_guide.md). Task requirements vary: log-likelihood tasks cannot automatically run against a chat-only endpoint. An API adapter that runs is not proof that it measures the same task protocol.

This replaces no official score definitions. It supplies a reusable entry point for the broad benchmark coverage described by the earlier `ai-benchmarks` skill, while keeping maintained task implementations upstream. The old internal harness had some stub tasks; those are not exported as functioning tools.

**Test status:** wrapper dry-run tested; no new benchmark scores claimed.
