# Freedom Skills

![Freedom Skills helps turn complex freedom technologies into practical workflows](assets/07-freedom-skills-helps.png)

Freedom Skills is an open library of reusable skills, hooks, and MCP integrations that help AI agents work with Bitcoin, Nostr, privacy tools, and other freedom technologies.

Browse the skills, with examples of what to ask, at **[freedomskills.dev](https://freedomskills.dev)**.

There are many free and open-source freedom technologies, but using them often means learning a new interface, terminology, setup process, and set of security assumptions for every tool.

Freedom Skills packages that knowledge into reusable, agent-ready workflows. Install a skill in a compatible agent and it can recognize when the skill applies, follow the documented workflow, use the relevant tools, and surface important caveats.

The goal is to make freedom technologies as convenient to use as mainstream apps, without making convenience depend on centralized, data-extracting services.

![From raw tools to tested skills, guided use, safer action, and sensitive workflows](assets/00-raw-tools-to-human-rights.png)

Freedom technologies can help people communicate, transact, preserve information, and coordinate with greater autonomy. By making these tools easier for agents to understand and operate, Freedom Skills aims to reduce the practical barriers that keep them out of reach for developers, researchers, and people working in sensitive contexts.

## What is an Agent Skill?

An Agent Skill is a portable package of instructions and resources that gives an AI agent specialized knowledge for a specific task.

At minimum, a skill contains a `SKILL.md` file. It can also include scripts, references, templates, and other resources. Compatible agents discover skills from their metadata and load the detailed instructions only when they are relevant.

Freedom Skills follows the open [Agent Skills standard](https://agentskills.io).

## Available skills

<!-- skills:start -->
<!-- Generated from site/catalog/ by scripts/build_site_data.py. Edit those cards, not this. -->

### Communication and coordination

| Skill | What it enables |
|---|---|
| [`bitchat`](skills/bitchat/) | BitChat Bluetooth mesh, direct messages, daemon receiving, geohash channels, and location-scoped messaging. |
| [`nostr-cli`](skills/nostr-cli/) | Nostr account setup, relay management, profiles, posts, replies, DMs, follows, and long-form publishing. |
| [`nihao`](skills/nihao/) | Nostr identity setup and health checks, with optional Cashu wallet configuration. |
| [`signal-cli`](skills/signal-cli/) | Private Signal messages and attachments, account and contact inspection, group workflows, setup, and troubleshooting. |

### Money and payments

| Skill | What it enables |
|---|---|
| [`btcdeb`](skills/btcdeb/) | Write, compile, execute, and debug Bitcoin Script with btcdeb, btcc, and experimental Taproot tools. |
| [`mdk-agent-wallet`](skills/mdk-agent-wallet/) | Self-custodial agent wallets for Lightning payments, balances, payment history, and L402 access. |
| [`mdk-l402-api`](skills/mdk-l402-api/) | Paid Next.js or Express APIs using HTTP 402 and Money Dev Kit Lightning payment flows. |
| [`mdk-mcp`](skills/mdk-mcp/) | Connections between coding agents and Money Dev Kit MCP servers. |
| [`mdk-nextjs-checkout`](skills/mdk-nextjs-checkout/) | Money Dev Kit Lightning checkout in Next.js App Router applications. |
| [`mdk-replit-checkout`](skills/mdk-replit-checkout/) | Money Dev Kit Lightning checkout in Replit Vite, React, and Express applications. |
| [`bitcoin-pir`](skills/bitcoin-pir/) | Private Bitcoin address UTXO lookups with dataset height, Merkle status, and public-provider availability guidance. |

### Privacy, safety, and resilience

| Skill | What it enables |
|---|---|
| [`rampart-hook-configurator`](skills/rampart-hook-configurator/) | Install, configure, tune, and verify the paired Rampart hooks for reducing sensitive-data exposure in agent workflows. |
| [`security-audit`](skills/security-audit/) | Cloudflare’s multi-phase codebase security audits with independent verification, coverage tracking, and structured findings. |
| [`skillspector`](skills/skillspector/) | Security scans for individual skills or skill repositories before installation. |
| [`timelock-sh`](skills/timelock-sh/) | Time-locking, inspecting, and decrypting files with `timelock.sh`. |

### Sharing, publishing, and preservation

| Skill | What it enables |
|---|---|
| [`hosted-nowhere`](skills/hosted-nowhere/) | Create and operate Nowhere pages through one app router, with CLI and browser workflows; includes deprecated Store guidance. |
| [`p2p-transfer-filepizza`](skills/p2p-transfer-filepizza/) | Sharing local files through temporary peer-to-peer links with FilePizza. |
| [`croc`](skills/croc/) | Encrypted live file and folder transfers between two computers using a one-time code. |
| [`wayback-archive`](skills/wayback-archive/) | Archiving webpages, checking snapshots, creating stable citation links, and batch archiving URLs. |
| [`opentimestamps`](skills/opentimestamps/) | Timestamping files with OpenTimestamps, creating and upgrading `.ots` proofs, and verifying that a file was attested in Bitcoin. |
| [`blossom-cli`](skills/blossom-cli/) | Uploading, downloading, verifying, mirroring, and recovering files across Blossom servers. |
| [`nsyte`](skills/nsyte/) | Deploying, inspecting, updating, and removing static websites (nsites) on Nostr relays and Blossom servers. |
| [`nsyte-ci`](skills/nsyte-ci/) | Deploying nsites from GitHub Actions, GitLab CI, or other pipelines with revocable credentials and pinned nsyte releases. |

### Research and media

| Skill | What it enables |
|---|---|
| [`domain-intel`](skills/domain-intel/) | Passive domain reconnaissance, including subdomains, SSL certificates, WHOIS, DNS, and availability checks. |
| [`fast-transcript`](skills/fast-transcript/) | Transcribe and inspect audio and video with the local `fscript` CLI, including local files and supported remote URLs. |
| [`sayit`](skills/sayit/) | Live spoken agent updates and hands-free narration with local Say It text-to-speech on Apple silicon Macs. |

### Product and developer workflows

| Skill | What it enables |
|---|---|
| [`mo-ux-vibedesign-btc`](skills/mo-ux-vibedesign-btc/) | Senior Bitcoin UX reviews covering interviews, copy, flows, wireframes, mockups, and benchmarks. |
| [`inference-optimisation`](skills/inference-optimisation/) | Tune local LLM serving speed, speculative decoding, prefill, KV cache, and startup with controlled experiments and stability checks. |
| [`nix`](skills/nix/) | Run packages without installing, search nixpkgs, write and debug flakes and dev shells, and build NixOS or Home Manager changes before applying them with approval. |
| [`napplet-make`](skills/napplet-make/) | **Entrypoint** for creating a complete napplet end to end from one prompt using the other skills. |
| [`simplicityhl-simplex`](skills/simplicityhl-simplex/) | Write, debug, audit, build, and test SimplicityHL contracts for Liquid with Simplex 0.3.0, modules, the standard library, and an execution fixture. |
| [`napplet-design`](skills/napplet-design/) | Plan safe, conformant sandboxed Nostr napplets before implementation. |
| [`napplet-ui`](skills/napplet-ui/) | Design applet interfaces that work from compact widgets to full panes. |
| [`napplet-build`](skills/napplet-build/) | Implement napplets with NAP boundaries, OUTBOX-first events, and single-file builds. |
| [`napplet-sdk`](skills/napplet-sdk/) | Reference current `@napplet/sdk` calls, domains, and optional capability handling. |
| [`napplet-interop`](skills/napplet-interop/) | Implement NAP-INC and NAP-INTENT handoff, delivery, and archetype metadata. |
| [`napplet-port`](skills/napplet-port/) | Map an existing Nostr app into napplet boundaries for migration. |
| [`napplet-migrate`](skills/napplet-migrate/) | Migrate legacy manifests and deployment projects to current artifact-hash metadata. |
| [`napplet-icon`](skills/napplet-icon/) | Design or generate a napplet icon and identity artwork. |
| [`napplet-test`](skills/napplet-test/) | Run conformance, UI, and safety checks before shipping a napplet. |
| [`dgx-spark-fleet`](skills/dgx-spark-fleet/) | Set up, serve, monitor and troubleshoot local models on one to four DGX Sparks. |
| [`model-toolkit-calibration`](skills/model-toolkit-calibration/) | Validate calibration corpus identity, domain counts and expected expert route coverage. |
| [`model-toolkit-deep-swe`](skills/model-toolkit-deep-swe/) | Evaluate long software engineering tasks using official DeepSWE tasks and Pier verifiers. |
| [`model-toolkit-evidence`](skills/model-toolkit-evidence/) | Seal or verify evaluation artifact directories with deterministic SHA-256 manifests. |
| [`model-toolkit-exl3-quantization`](skills/model-toolkit-exl3-quantization/) | Convert supported checkpoints to EXL3, resume conversions and validate selective MoE campaigns. |
| [`model-toolkit-gpqa-diamond`](skills/model-toolkit-gpqa-diamond/) | Evaluate science reasoning with shuffled GPQA Diamond choices and complete request evidence. |
| [`model-toolkit-kl-divergence`](skills/model-toolkit-kl-divergence/) | Measure model fidelity changes using aligned full-vocabulary logits and forward KL divergence. |
| [`model-toolkit-lm-evaluation`](skills/model-toolkit-lm-evaluation/) | Run named reasoning, knowledge and instruction-following benchmarks with EleutherAI lm-eval. |
| [`model-toolkit-reap-observation`](skills/model-toolkit-reap-observation/) | Collect expert routing and activation statistics with pinned Cerebras REAP. |
| [`model-toolkit-reap-pruning`](skills/model-toolkit-reap-pruning/) | Build deterministic global, balanced or massmax expert keep plans from domain observations. |
| [`model-toolkit-runtime-checks`](skills/model-toolkit-runtime-checks/) | Check model identity, real completions, structured JSON output and current runtime logs. |
| [`model-toolkit-scicode`](skills/model-toolkit-scicode/) | Evaluate scientific code generation through official SciCode executable tests. |
| [`model-toolkit-terminal-bench`](skills/model-toolkit-terminal-bench/) | Evaluate coding models with Harbor and Terminal-Bench, retaining attempts and verifier evidence. |
| [`model-toolkit-throughput`](skills/model-toolkit-throughput/) | Compare model throughput and time to first token from exact committed-token traces. |

<!-- skills:end -->

The Napplet guidance is adapted from [`napplet/web`](https://github.com/napplet/web/tree/6c4dafd20142cade5a51ae049beecfef7c8f7c2e/skills)
at upstream commit `6c4dafd20142cade5a51ae049beecfef7c8f7c2e` (CLI `0.13.0`,
SDK `0.30.0`). Each canonical skill records its source and license in
frontmatter. Freedom Skills uses its own `0.2.0` version and retains project
metadata. Do not use unmerged upstream proposal APIs as implementation
dependencies.

## Connectors

Connectors link an agent runtime you already run to an external service. They are maintained upstream, so each folder holds only a prompt that sets one up.

<!-- connectors:start -->
| Connector | What it enables |
|---|---|
| [`whitenoise`](connectors/whitenoise/) | Chat with Hermes, OpenClaw, Claude Code, Codex, OpenCode, Pi or Goose from White Noise over end-to-end encrypted Marmot groups. |
<!-- connectors:end -->

## Hooks

The repository also includes a portable [Rampart pre-send and post-send hook pair](hooks/rampart-pre-send/).

The pre-send hook redacts selected personal information before a request reaches a model. The post-send hook restores placeholders in the model's reply. The pair supports raw text and JSON payloads, shared session state, configurable labels, and fail-open or fail-closed behavior.

Read the [hook documentation](hooks/rampart-pre-send/README.md) for details.

## Evaluation evidence

See [benchmarks](benchmarks/README.md) for public eval definitions, per-model results, optimization decisions, evidence access and deterministic checks. [btcdeb results](benchmarks/btcdeb/README.md) distinguish the successful Luna experiments from the negative Haiku/Qwen GEPA study. Raw workspaces and evaluation answers are excluded from benchmark runtime packages.

## Community and contributing

Freedom Skills is an open-source community project. Anyone can propose a new skill for a freedom technology, improve an existing workflow, add scripts or references, write tests, or report issues.

Contributions are made through pull requests. A useful contribution should explain the workflow, its intended users, prerequisites, safety assumptions, and any relevant tests or examples.

The website provides an [llms.txt index](https://freedomskills.dev/llms.txt) following
[llmstxt.org](https://llmstxt.org/), with catalog summaries grouped by category and short
links resolved against the declared repository base URL.
[llms-full.txt](https://freedomskills.dev/llms-full.txt) combines the freshly generated README,
skill instructions, connector prompts, hook documentation, and supporting Markdown within
each package. Hooks are discovered from `hooks/*/README.md`; categories and descriptions
come from the website catalog. Each expanded document retains its source URL.
`uv run --with pyyaml python scripts/build_site_data.py` regenerates both files from
the same sources as the website and README. The Pages workflow runs this command before
every deployment, and `--check` rejects either missing or stale file in CI. Edit the source
skills and catalog cards; never edit `site/llms.txt` or `site/llms-full.txt` by hand.
