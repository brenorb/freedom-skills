# skillspector commands

Read this file only when the default workflow in `SKILL.md` is not enough.

## Recursive static scan

```bash
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector scan ./skills --recursive --no-llm
```

## Single-skill static scan with JSON output

```bash
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector scan ./skills/signal-cli --no-llm --format json
```

## Optional semantic analysis

Use the approved provider recipe in [the provider reference](providers.md)
only after the user chooses a provider and agrees to the data transfer.
If unavailable, report the missing coverage and stop.

## Generate a baseline for one skill

Review the findings first. Apply a baseline only after explicit acceptance.

```bash
uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
  skillspector baseline ./skills/signal-cli --no-llm -o /tmp/signal-cli-baseline.yaml
```

## CI-friendly per-skill loop with a shared baseline file

```bash
while IFS= read -r skill; do
  uvx --from 'git+https://github.com/NVIDIA/SkillSpector.git@54824463814a0be01360792523ec7245a69190fc' \
    skillspector scan "$skill" --no-llm \
    --baseline .skillspector-baseline.yaml
done < <(find skills -mindepth 1 -maxdepth 1 -type d | sort)
```

Use this loop when you need baseline suppressions to apply consistently in automation.
