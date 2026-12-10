# GEPA for maintainers

Use the [upstream `gepa-optimize-anything` skill](https://github.com/gepa-ai/gepa/tree/main/.claude/skills/gepa-optimize-anything) when maintaining a Freedom Skill, not as a dependency of the skill being tested. The upstream [installation guide](https://github.com/gepa-ai/gepa/blob/main/docs/docs/guides/agent-skill.md) covers the Claude Code plugin and installing the complete upstream folder in another agent. Review and record the upstream revision before installing it in a dedicated **maintainer** workspace. Do not put it in the student's search path. Nothing in this workflow adds a public catalog entry or runs in CI.

## First prove that the native harness can see the skill

For a small `btcdeb` smoke test, use a disposable OS environment with a compatible `btcdeb` already installed, a fresh Codex profile authenticated through the CLI, and no unrelated skills, plugins, MCP servers, API-key overrides, production data, or wallet credentials. Permit only the network access needed for provider inference; a runtime-only package is not isolation by itself. Record Codex, model, effort, and `btcdeb` versions. These runs make real model requests; agree on the run budget before invoking them. Do not copy credentials into the workspace.

Run the following from a clean Freedom Skills checkout. In each command, the only project skill visible to Codex is the runtime package under `.agents/skills/btcdeb`; eval answers and graders remain outside the student's accessible filesystem. Keep the checkout mounted only for the packaging step, then remove its visibility to the Codex process using the disposable environment's isolation controls.

```sh
set -eu
repo="$PWD"
work="$(mktemp -d)"
for case_id in explicit implicit negative; do
  project="$work/$case_id"
  mkdir -p "$project/.agents/skills"
  git init -q "$project"
  python3 "$repo/benchmarks/harness/package.py" "$repo/skills/btcdeb" \
    "$project/.agents/skills/btcdeb" > "$work/$case_id.package.json"
done
printf 'Smoke workspace: %s\n' "$work"
```

In the isolated execution environment, with `work` set to the path above, run:

```sh
set -eu
run_case() (
  cd "$work/$1"
  codex exec --ephemeral --json --sandbox read-only "$2" > "$work/$1.jsonl"
)
run_case explicit 'Use $btcdeb to run OP_2 OP_3 OP_ADD and report the final stack.'
run_case implicit 'Run the Bitcoin Script OP_2 OP_3 OP_ADD and report the final stack.'
run_case negative 'Explain Taproot at a high level without running tools.'
```

The explicit case is an installation control. For the implicit and negative cases, verify that the exact CLI version exposes a signal for actual skill loading in the test environment. A trace of a successful `btcdeb` command is evidence of tool use, not necessarily skill loading. A missing or unvalidated loading signal is **unknown**, not a negative result. Use completed command events and the observed stack for output quality; do not accept a claimed execution. Treat these public cases as smoke tests, not held-out evidence. Keep traces local and publish only reviewed, sanitized evidence. See [OpenAI's native eval recipe](https://developers.openai.com/blog/eval-skills).

## Add the optimizer only after the smoke works

1. Freeze the baseline skill, model settings, evaluator and search/final splits under a new study. Do not repurpose the historical `btcdeb` study or its sealed final set.
2. Use `SKILL.md` as the candidate text. For each candidate, build the same runtime-only package in a fresh project, replace only the packaged `SKILL.md`, validate it, and start the authenticated target CLI in a fresh session. Do not paste the candidate into the prompt. Run baseline and candidate with identical settings.
3. Return a numeric score and concise, sanitized failure evidence from the evaluator to GEPA. Keep discovery metrics separate from task correctness. Report infrastructure failures separately instead of giving the candidate a misleading score. Treat edited instructions as untrusted and use only synthetic fixtures and least-privilege execution.
4. For the **proposer**, GEPA's [Claude Code CLI example](https://github.com/gepa-ai/gepa/blob/main/docs/docs/guides/claude-cli-as-proposer.md) shows a callable passed as `ReflectionConfig.reflection_lm`. This is separate from the **student** CLI that loads and uses the candidate. Record the auth route for both; an API key can override a subscription, and a cloud proposer receives the candidate and the feedback you return.
5. Inspect the candidate and apply the existing [benchmark promotion rules](README.md#optimization-and-promotion). Record a no-promotion outcome if the held-out comparison does not justify a change. No optimizer output is automatically committed or shipped.

The earlier [btcdeb GEPA study](btcdeb/README.md) measured output quality and did not promote a candidate. This recipe does not claim new model results or improved discovery.
