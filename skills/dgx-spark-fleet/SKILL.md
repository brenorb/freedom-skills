---
name: dgx-spark-fleet
description: Set up, serve models on, monitor and troubleshoot one to four NVIDIA DGX Sparks, including QSFP links, NCCL tests and model recipes matched to the fleet topology.
license: MIT
metadata:
  compatibility: "NVIDIA DGX Spark GB10 running DGX OS; SSH from Linux, macOS or Windows. Multi-node recipes require the documented QSFP fabric and Linux tools."
  version: "0.1.0"
  author: "0xSero"
  repository: "https://github.com/0xSero/dgx-spark-fleet"
  upstream-commit: "cae95bd0df457da512e8f8e26c38f967fca3e236"
  upstream-path: "skills/dgx-spark-fleet"
  tags: "dgx-spark, gb10, local-ai, nccl"
---

# DGX Spark fleet

Start with the requested action: for a running endpoint, query its model list; for
a serving failure, inspect the current container log. Set `MODEL_BASE_URL` and
`SPARK_HOST` from the user's endpoint and SSH configuration.

```bash
curl --fail --silent --show-error "$MODEL_BASE_URL/models"
ssh "$SPARK_HOST" nvidia-smi
```

Use the known fleet size and read the matching reference. Ask for the size only if
it is missing and changes the action. New fleets need the initial setup sections
in [one Spark](references/1-spark.md) before multi-node setup.

| Fleet | Reference |
| --- | --- |
| One | [First boot, serving and monitoring](references/1-spark.md) |
| Two | [Direct link and NCCL](references/2-sparks.md) |
| Three | [Three-node ring](references/3-sparks.md) |
| Four | [Switch or experimental ring](references/4-sparks.md) |

Read [model selection](references/models.md) for a new deployment and
[troubleshooting](references/troubleshooting.md) for failures. Recipe links are
starting points: verify current architecture support, immutable model/image
revisions and requirements before selecting one. Do not reuse a historical
speed claim as a measurement of this fleet.

One Spark has 128 GB shared CPU/GPU memory; usable capacity depends on the OS,
model, KV cache and other processes. Cluster memory is distributed, not one
shared GPU allocation. TP3 requires model dimensions that split into three.

Keep management networking separate from the model fabric. Substitute discovered
interface names and user-chosen non-conflicting subnets in network templates.
For network changes, retain a backup and use a recoverable apply procedure before
committing it. Restrict model APIs to loopback, authenticated trusted networks or
an SSH tunnel; local inference is private only when inputs remain on trusted
hosts. Do not stop unrelated containers or reboot machines for a diagnostic task.

Adapted from [0xSero/dgx-spark-fleet](https://github.com/0xSero/dgx-spark-fleet/tree/cae95bd0df457da512e8f8e26c38f967fca3e236/skills/dgx-spark-fleet), under the [MIT license](LICENSE).
