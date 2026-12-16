---
name: add-freedom-skill
description: Use when adding, renaming or removing a skill in this repository's skills/ folder or a connector in connectors/, or changing how one appears on the website or in the README (category, tagline, example prompts, demo, caveats). Writes the skill's catalog card, regenerates the website data and README tables, and runs the link and skill checks.
metadata:
  version: "1.0.5"
  repository: "https://github.com/brenorb/freedom-skills"
---

# Add or change a Freedom Skill

The website, the README skill tables and the skill pages are generated from the cards in `site/catalog/`.
Never put a card or any other website file inside `skills/<slug>/`: `npx skills add` copies the
whole skill folder into the user's agent, so a skill folder holds only what the agent needs.
Never edit `site/content/skills.json`, `skill-details.json`, their `.js` twins, or the README
between `<!-- skills:start -->` and `<!-- skills:end -->` by hand.

## Add a skill

1. Write `skills/<slug>/SKILL.md` (frontmatter `name: <slug>`, a `description`, and a nonempty
   `metadata` mapping with nonempty string keys and values, such as a quoted `version`; workflow
   action-first, as `AGENTS.md` asks). Choose the metadata fields that apply to the skill.
   Choose `metadata.version` using the "Skill versions" rules in `AGENTS.md`. `repository` is optional; omit it
   when no repository exists. Apply the portability rules below to the skill and every
   bundled runtime resource.
2. Create its website card:
   ```bash
   uv run --with pyyaml python scripts/build_site_data.py --new <slug>
   ```
3. Fill in `site/catalog/skills/<slug>.yaml` from the SKILL.md and its references. Invent nothing:
   - `version_source`: record the exact upstream skill version, verified tool version or `independent` as described in `AGENTS.md`.
   - `category`: one id from `site/catalog/categories.yaml` (add a category there only if none fits).
   - `order`: position inside the category; look at the neighbours' values.
   - `name`, `tagline` (≤ 90 characters, says what a person gets), `readme` (the README row).
   - `example_prompt` and `prompts`: short, natural requests a person would really type. Cover distinct
     supported workflows, including inspection, changes, debugging, tests or review where relevant.
     Preserve that diversity when improving wording. Let the task determine the number of examples;
     a request can rely on an attached file or existing context without spelling out every input.
     Use semantic `<q>` markup when quoting a request within explanatory copy. Standalone prompt
     lists and cards display the request directly.
   - `caveats`: the 2–4 most important warnings in SKILL.md. `needs`: prerequisites in one line.
   - `demo`: `prompt`, then `steps` with `kind` (`match`, `run`, `check`, `caveat`, `confirm`),
     `text`, and for `run` a real `cmd` from SKILL.md; the last step is `confirm` with an
     `action` verb (Send, Pay, Publish…). Then `result` in one line.
   - `music`: leave `null` until there is a track.
4. Regenerate everything:
   ```bash
   uv run --with pyyaml python scripts/build_site_data.py
   ```
5. Check:
   ```bash
   python3 scripts/check_site_links.py
   ./scripts/validate_skills_ref.sh skills/<slug>/SKILL.md
   ```
   After staging the skill and card, run `uv run --with pyyaml python scripts/check_skill_metadata.py --staged`.
   The pre-commit hook checks the staged snapshot against `HEAD` and CI checks the PR.
   Review the installable package against the portability checklist below before calling
   it ready; record the environments actually tested in PR validation notes.
6. Commit the skill folder, its card and the regenerated files together.

## Portable runtime packages

Create skills that work across devices and operating systems with their documented prerequisites.
Apply these rules to new local skills and revisions, including instructions, references, scripts,
configuration, examples and bundled assets:

- Resolve resources relative to the installed skill and resolve project inputs from the user's
  chosen workspace. Obtain user directories and cache/config locations from platform APIs or
  documented environment variables, with platform-appropriate fallbacks and explicit overrides.
- Discover executables through the environment or accept a configured executable path. Use the
  available interpreter and shell; document platform variants when the invocation differs.
- Keep filesystem operations portable. Handle path separators, spaces and Unicode; use argument
  arrays for subprocesses and explicit encodings for text protocols. Select binaries and native
  dependencies for the target OS and architecture when those dependencies are necessary.
- Remove the author's usernames, home/worktree paths, device names, installed-tool locations,
  local network addresses, credentials and private service defaults. Use user configuration,
  task inputs or clearly identified public examples instead. Preserve the skill's actual
  project/service requirements and document them explicitly.
- Read the user's configuration and live service responses when location, provider, availability,
  dataset version or pricing matters. Keep runtime instructions procedural; store conversation
  history, dated validation outcomes, captured responses and expected test answers outside the
  installable runtime package.
- Preserve the action-first workflow. Resolve platform differences as part of the requested
  action; use setup checks when that action fails or the environment is genuinely uncertain.

Before delivery, inspect the package as if installed on another person's device, outside this
repository. Check every runtime file for machine-specific assumptions. Test helpers from an
unrelated working directory, with paths containing spaces/Unicode and relevant platform variants.
Use available Windows, macOS and Linux runners for supported platforms. Distinguish native runs
from mocked platform tests, and record untested combinations honestly. If an upstream dependency
supports only some devices or systems, state that limitation and offer a supported alternative
when one exists; do not claim universal compatibility from one workstation's successful run.

## Add a connector

A connector is a prompt that links an agent runtime someone already runs to another service
(for example `connectors/whitenoise/`). It is not a skill and has no SKILL.md.

1. Write `connectors/<slug>/PROMPT.md`: a title, a line saying how to use it, then `---`, then the
   exact text a person pastes into their agent (the site's Copy prompt button copies only that part).
   Add a short `connectors/<slug>/README.md` for humans.
2. Optional card `site/catalog/connectors/<slug>.yaml`: `order`, `name`, `tagline`, `readme` (the README
   row), `works_with` (list of runtimes), `upstream`. Without it, the name comes from the README
   title and the tagline from its first sentence.
3. Run steps 4 and 5 of "Add a skill": the connector appears in the README connectors table and on live pages.

## Change or remove a skill

- For any tracked change inside a skill folder, including references, scripts and assets,
  apply "Skill versions" in `AGENTS.md` in the same commit. Preserve the version for an
  exact upstream copy. For edits on the same tool release, use `+s1`, `+s2`, … or
  `.s1`, `.s2`, … if the release already contains `+` (e.g. `1.2.3+linux.s1`).
  Bump the independent version for a general skill such as this authoring skill.
- Change wording on the site: edit `site/catalog/skills/<slug>.yaml`, then step 4.
- Remove a skill: delete `skills/<slug>/` and `site/catalog/skills/<slug>.yaml`, then step 4. Counts, numbering, category ranges and
  README rows update themselves.
- Rename: move the folder and rename its card in `site/catalog/skills/`, update `name:` in SKILL.md,
  then step 4 and step 5.

## How it stays in sync without you

- With `git config core.hooksPath .githooks`, every commit that touches `skills/` or `site/catalog/` regenerates and
  stages these files, and stops if a card is missing or a link is broken.
- In CI, pull requests fail when generated files are stale or a link points at nothing; pushes to
  `main` regenerate and commit anything that was missed.
- Every push to `main` publishes `site/` to https://freedomskills.dev (`.github/workflows/pages.yml`).
- The website is `site/`. Pages there with `<!--gen:… tpl=…-->` regions are regenerated; to change
  how the skill list looks, edit the `<template>` in that page, never the generated items.
