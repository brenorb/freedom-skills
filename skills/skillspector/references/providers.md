# skillspector providers

Read this file only when the user needs a provider other than the main OpenAI-compatible API or Claude Code examples in `SKILL.md`.

Canonical upstream docs:

- https://github.com/NVIDIA/SkillSpector#configuration
- https://github.com/NVIDIA/SkillSpector#llm-analysis

Confirm the provider and data-sharing choice before any semantic scan.
[Codex CLI is disabled upstream](https://github.com/NVIDIA/SkillSpector/blob/54824463814a0be01360792523ec7245a69190fc/src/skillspector/providers/codex_cli/provider.py).
Report it as unavailable and keep the static results. A CLI login can still
send material to a hosted service. Do not retry with another provider without
approval.

## Main provider families

- `openai`: OpenAI API or any OpenAI-compatible endpoint such as Ollama.
- `claude_cli`: local Claude Code / Claude CLI login session.
- `anthropic`: direct Anthropic API key.
- `anthropic_proxy`: Anthropic-compatible corporate or Vertex-style proxy.
- `bedrock`: AWS Bedrock via SigV4 and boto3 credentials.
- `nv_build`: NVIDIA build.nvidia.com inference key.
- `gemini_cli`: local Gemini CLI login session when supported upstream.

## Examples

Anthropic API:

```bash
export SKILLSPECTOR_PROVIDER=anthropic
# Supply ANTHROPIC_API_KEY through a secure environment.
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector scan ./skills --recursive
```

AWS Bedrock:

```bash
export SKILLSPECTOR_PROVIDER=bedrock
export AWS_REGION=us-west-2
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector scan ./skills --recursive
```

Ollama or another OpenAI-compatible local endpoint:

```bash
export SKILLSPECTOR_PROVIDER=openai
export OPENAI_API_KEY=ollama
export OPENAI_BASE_URL=http://localhost:11434/v1
export SKILLSPECTOR_MODEL=llama3.1:8b
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector scan ./skills --recursive
```

## Notes

- CLI providers do not need an API key; they use the local CLI login session.
- `--no-llm` keeps the scan local except for SkillSpector's OSV dependency lookup.
- If provider details seem stale, defer to the upstream README links above.
