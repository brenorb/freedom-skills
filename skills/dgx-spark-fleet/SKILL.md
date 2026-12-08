---
name: dgx-spark-fleet
description: "Set up and run 1 to 4 NVIDIA DGX Sparks (GB10) for local AI. Covers first boot, linking Sparks (cable, 3-Spark ring, 4-Spark switch or ring), picking and serving the best models per fleet size, monitoring, and fixes. Use when someone owns or is buying DGX Sparks, asks what model to run on N Sparks, or needs to link, serve, or debug them."
license: MIT
metadata:
  version: "0.1.2"
  repository: "https://github.com/0xSero/dgx-spark-fleet"
---
# DGX Spark fleet (1 to 4 Sparks)

## Step 1: find the fleet size, then read ONE file

Ask how many Sparks the user has (or check: `ssh <host> nvidia-smi -L` on each). Then read only the matching file:

| Sparks | Read | What it covers |
|---|---|---|
| 1 | `references/1-spark.md` | first boot, remote access, first model, one-Spark recipes |
| 2 | `references/2-sparks.md` | the cable, linking two, passwordless SSH, NCCL test, two-Spark recipes |
| 3 | `references/3-sparks.md` | three-cable ring, three-Spark recipes |
| 4 | `references/4-sparks.md` | switch or switchless ring, four-Spark recipes |

Every multi-Spark file assumes each Spark already passed the 1-Spark setup. For 2+ Sparks, read `1-spark.md` sections 1 to 3 first if the boxes are new.

## Step 2: shared references, only when needed

- `references/models.md`: the model index. Best model per fleet size, build, size, recipe link, measured speed.
- `references/troubleshooting.md`: fixes for the common failures (won't load, OOM, NCCL hangs, slow link, sm_121 errors).

## Facts to keep straight

- One Spark: GB10 chip, 128 GB shared LPDDR5X (about 120 GB usable for models), 273 GB/s, ConnectX-7 with two QSFP ports (200 Gb/s total), 10 GbE, 240 W power brick, DGX OS (Ubuntu 24.04, arm64). GPU is compute capability 12.1 (`sm_121`).
- Decode speed is bound by memory bandwidth, so pick mixture-of-experts models with few active parameters, 4-bit weights (NVFP4 or EXL3), and a speculative decoder (MTP, DSpark, DFlash2) where the recipe offers one.
- Linking Sparks with tensor parallelism adds memory and bandwidth: 2 = 256 GB / 546 GB/s, 3 = 384 GB / 819 GB/s, 4 = 512 GB / 1,092 GB/s. NVIDIA measured decode at 2.0x on two and 3.7x on four.
- Speeds with speculative decoding depend on the task. Always report tok/s with the task (prose, code, JSON) and the prompt length.

## Rules

- Use the recipe repos linked in the reference files. Don't invent flags, images or model repos; if something isn't covered, say so and check the recipe README.
- Check free memory and disk before loading: `free -g`, `df -h`. One large model per Spark at a time.
- Never put Hugging Face tokens in commands or repos; use a `.env` file.
- The QSFP link needs a QSFP cable. USB-C and the 10 GbE port can't carry multi-Spark inference.
