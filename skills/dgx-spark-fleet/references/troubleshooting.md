# Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Model won't load, CUDA out of memory | Another model or container still holds memory; the page cache holds shared memory | `docker ps` and stop old containers; `free -g`; `sudo sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'`; lower `--gpu-memory-utilization` or context length |
| `no kernel image is available`, FP4 "feature not supported", Triton/FlashAttention errors | Generic wheels don't target `sm_121` | Use the recipe's container image; for custom builds set `TORCH_CUDA_ARCH_LIST=12.1a`; kernels for GB10 come from [b12x](https://github.com/local-inference-lab/b12x) (formerly SparkInfer) |
| `ibdev2netdev` shows no `Up` interface | Cable seated badly or not detected | Reseat, reboot both ends; use a QSFP cable, not USB-C |
| "Network unreachable" between Sparks | Netplan not applied or wrong interface names | `ip addr show enp1s0f1np1`; `sudo netplan apply`; names must match `ibdev2netdev` |
| NCCL test or `mpirun` hangs | SSH prompts, wrong management interface, or firewall | `ssh <ip> hostname` must not prompt; `mpirun -np 2 -H <ip1>:1,<ip2>:1 hostname`; all nodes use the same management interface |
| NCCL bandwidth far below 25 GB/s | Only one logical interface has an IP, or switch port at 100G | Give both logical interfaces addresses on different subnets; `sudo ethtool <iface> \| grep Speed` shows 200000Mb/s |
| Multi-Spark launch fails on 3 nodes | Model doesn't split by 3, or ring env missing | Use a TP3 recipe; add `NCCL_IB_SUBNET_AWARE_ROUTING=1 NCCL_NET_PLUGIN=none` |
| Workers can't find the model | Weights only on the head | Recipes either rsync to workers or NFS-share from the head; check which one yours expects |
| Slow first request | CUDA graphs and kernels compile on first start | Wait for `/health`; later starts reuse the cache if the recipe mounts it |
| Speed lower than a README | Different task or prompt length; speculative decoding favours code and JSON | Compare on the same task, prompt size and concurrency |
| Box runs hot | Lying flat in a tight space | Stand it on its side with space around the mesh |

## Useful commands

```bash
nvidia-smi                     # GPU state, processes
free -g ; df -h                # memory and disk
ibdev2netdev                   # which QSFP interfaces are up
docker ps ; docker logs -f <name>
curl -s localhost:<port>/health ; curl -s localhost:<port>/v1/models
```

For a dashboard across all Sparks: [sparkDash](https://github.com/MiaAI-Lab/sparkDash). Official guides: [build.nvidia.com/spark](https://build.nvidia.com/spark).
