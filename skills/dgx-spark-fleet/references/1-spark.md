# 1 Spark

## 1. First boot

1. Plug in the 240 W USB-C power brick from the box and connect the 10 GbE port to your router. Stand the Spark on its side with space around the mesh; it runs cooler.
2. Finish the first-boot setup wizard, following the quick-start guide in the box.
3. Update: open the DGX Dashboard (`http://localhost:11000` on the Spark, or through NVIDIA Sync) and install system updates, then reboot. Or: `sudo apt update && sudo apt full-upgrade -y && sudo reboot`.
4. Check the GPU and memory:

```bash
nvidia-smi            # GPU: NVIDIA GB10
free -g               # ~119 GiB total
df -h /               # keep 150+ GB free for models
docker run --rm --gpus all nvidia/cuda:13.0.0-base-ubuntu24.04 nvidia-smi   # GPU works in Docker
```

## 2. Reach it from your laptop

- **NVIDIA Sync** (macOS, Windows, Linux): one-click SSH, DGX Dashboard and playbooks. See [connect-to-your-spark](https://build.nvidia.com/spark/connect-to-your-spark).
- **Plain SSH**: `ssh <user>@<spark-hostname>.local`, then copy a key with `ssh-copy-id`.
- **From outside the house**: Tailscale, per the [Tailscale playbook](https://build.nvidia.com/spark/tailscale).

## 3. Prepare for models

```bash
# Hugging Face token for gated/large downloads, kept out of shell history and repos
mkdir -p ~/.config && echo 'HF_TOKEN=hf_...' > ~/.config/hf.env && chmod 600 ~/.config/hf.env
sudo usermod -aG docker $USER      # then log out and back in
```

Docker and the NVIDIA Container Toolkit ship with DGX OS. Recipes run in containers, so there's nothing else to install.

## 4. First model (15 minutes)

Easiest: LM Studio ([playbook](https://build.nvidia.com/spark/lm-studio)). Download Qwen3.6-35B-A3B and chat. This proves the box works.

## 5. The one-Spark recipes

Pick from `models.md` (1 Spark table). The fastest good default:

```bash
git clone https://github.com/MiaAI-Lab/Unsloth-Qwen3.6-35b-NVFP4-DGX-Spark.git
cd Unsloth-Qwen3.6-35b-NVFP4-DGX-Spark
./start.sh          # stop: ./stop.sh
```

Other one-Spark recipes follow the same shape: clone, `cp .env.sample .env` (or `.env.example`), `./download.sh` if present, `./start.sh`. Read the README's disk and time notes first; Qwen3.8-Flash-Next needs ~130 GiB free and 10 to 12 minutes to start.

All recipes expose an OpenAI-compatible API. Test it:

```bash
curl -s http://<spark>:<port>/v1/models
curl -s http://<spark>:<port>/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"<id from /v1/models>","messages":[{"role":"user","content":"Say hi"}],"max_tokens":32}'
```

Point any agent (opencode, Pi, Claude Code via a proxy, Open WebUI) at `http://<spark>:<port>/v1`.

## 6. Running it day to day

- **One big model at a time.** Stop one recipe before starting another (`./stop.sh`, or `docker ps` then `docker stop <name>`).
- **Many agents at once is the Spark's strength.** Qwen3.6-35B serves 8 users at ~41 tok/s each (317 total).
- **Watch it**: `nvidia-smi`, `free -g`, `docker logs -f <name>`, or [sparkDash](https://github.com/MiaAI-Lab/sparkDash) for a web dashboard across several Sparks.
- **Power**: ~22 to 25 W idle, 60 to 90 W serving (ServeTheHome), 240 W brick limit. About $12 a month flat out at 18 cents per kWh.

## 7. When to add a second Spark

When you want GLM-5.3-Flash at 4 bits, DeepSeek-V4.1-Flash, or much longer context. Read `2-sparks.md`.
