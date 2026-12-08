# Troubleshoot the selected service

| Symptom | Inspect | Response |
| --- | --- | --- |
| Out of memory | GPU processes, `free -g`, container logs, KV/context budget | Stop only an identified stale service with authorization; lower context/concurrency if acceptable. Do not drop host caches or stop every container as a default fix. |
| Unsupported CUDA kernel | Device architecture, image architecture and recipe requirements | Use a compatible pinned runtime; do not assume a generic wheel supports GB10. |
| QSFP link down | `ibdev2netdev`, cable and physical port | Check the cable and documented topology; schedule any reboot explicitly. |
| NCCL hang | SSH prompts, management/fabric routes, HCA selection, firewall | Reproduce the official topology test; retain logs rather than widening firewall rules indiscriminately. |
| Low fabric bandwidth | Negotiated speed and both logical interfaces | Compare the same collective workload and repair only the misconfigured link. |
| Worker cannot find weights | Recipe's rsync/NFS/local-download model | Verify the expected path on each worker without changing unrelated mounts. |
| TP3 fails | Model dimensions and recipe support | Choose a TP3-supported model or use another topology. |
| Slow first request | Compile/graph logs, cache mounts and health | Distinguish startup from sustained serving speed. |
| Slow steady state | Prompt length, sampling, cache, concurrency and other clients | Match the workload before comparing measurements. |

Use `docker logs <container>` for the current instance, `nvidia-smi` for GPU
processes and `ip address`/`ip route` for the selected interfaces. A healthy
endpoint or a log regex is not proof of task accuracy or full-context stability.
Official reference: [NVIDIA DGX Spark playbooks](https://build.nvidia.com/spark).
