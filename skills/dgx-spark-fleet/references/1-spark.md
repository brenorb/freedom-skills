# One Spark

For an existing deployment, use its documented start/stop command and current logs.
For first boot, complete NVIDIA's setup wizard and use the DGX Dashboard for updates.
Schedule upgrades and reboots with the user; they are not prerequisites for an unrelated query.

## First setup

Follow [NVIDIA's Spark connection guide](https://build.nvidia.com/spark/connect-to-your-spark).
NVIDIA Sync supports remote access from macOS, Windows and Linux; plain SSH works too.
On the Spark, inspect `nvidia-smi`, `free -g`, `df -h` and `docker info` if setup is uncertain.
Use only the container toolkit and image required by the selected recipe. Docker group
membership grants root-equivalent access; change it only when needed for the chosen setup.
Obtain gated-model credentials through the user's credential store or interactive login,
not an echoed token or a committed `.env` file.

## Serve

Choose a supported recipe using [model selection](models.md). Read its requirements,
pin the source commit and image digest, configure paths and bind address for this host,
download the recorded model revision, then run its documented launch command. LM Studio
is an alternative for interactive local chat: [NVIDIA playbook](https://build.nvidia.com/spark/lm-studio).
The host must have room for weights, startup buffers, KV cache and system memory.

Use the exact served ID from `/models` for a real completion. A successful health
endpoint alone does not prove model correctness. Point clients at the endpoint only
after verifying its address, authentication and intended network exposure. Inside a
container, `localhost` refers to that container, not the host.

## Operate

Use `nvidia-smi`, `docker ps` and `docker logs <container>` for the selected service.
Stop only the identified recipe when freeing memory. Keep its launch command, model
revision, image digest, context limit and representative workload with the results.
Read [two Sparks](2-sparks.md) only when a multi-node workload is requested.
