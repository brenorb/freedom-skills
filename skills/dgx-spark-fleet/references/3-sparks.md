# 3 Sparks

Three Sparks in a ring: 384 GB and 819 GB/s, no switch. Do `1-spark.md` sections 1 to 3 on every box, and read `2-sparks.md` once for the cable, username and SSH steps; they're the same here.

Source: NVIDIA's [Connect Three Sparks](https://build.nvidia.com/spark/connect-three-sparks) and [NCCL](https://build.nvidia.com/spark/nccl) playbooks.

## 1. Cable the ring (3 cables)

Port0 is the QSFP port next to the Ethernet port; Port1 is the one further away.

1. Node1 Port0 to Node2 Port1
2. Node2 Port0 to Node3 Port1
3. Node3 Port0 to Node1 Port1

Then `ibdev2netdev` on every node must show all four interfaces `Up`. Wrong wiring breaks the network config.

## 2. Addresses

Easiest: NVIDIA's cluster script configures IPs, SSH and runs the NCCL test.

```bash
git clone https://github.com/NVIDIA/dgx-spark-playbooks
cd dgx-spark-playbooks/nvidia/multi-sparks-through-switch/assets/spark_cluster_setup
# write config/<name>.json with each node's ip_address, port, user, password (see its README)
bash spark_cluster_setup.sh -c config/<name>.json --run-setup
```

Manual alternative: each node gets all four interfaces on four /24 subnets, and each cable's two ends share a subnet. Node 1 `/etc/netplan/40-cx7.yaml`:

```yaml
network:
  version: 2
  ethernets:
    enp1s0f0np0:   {dhcp4: false, addresses: [192.168.0.1/24]}
    enP2p1s0f0np0: {dhcp4: false, addresses: [192.168.1.1/24]}
    enp1s0f1np1:   {dhcp4: false, addresses: [192.168.2.1/24]}
    enP2p1s0f1np1: {dhcp4: false, addresses: [192.168.3.1/24]}
```

Node 2: `enp1s0f0np0` 192.168.4.1, `enP2p1s0f0np0` 192.168.5.1, `enp1s0f1np1` 192.168.0.2, `enP2p1s0f1np1` 192.168.1.2.
Node 3: `enp1s0f0np0` 192.168.2.2, `enP2p1s0f0np0` 192.168.3.2, `enp1s0f1np1` 192.168.4.2, `enP2p1s0f1np1` 192.168.5.2.
Then `sudo chmod 600 /etc/netplan/40-cx7.yaml && sudo netplan apply` on each, and set up SSH with `discover-sparks` as in `2-sparks.md`.

## 3. Prove it

```bash
bash setup.sh <NODE_2_IP> <NODE_3_IP>
bash launch.sh --topology ring <NODE_1_IP> <NODE_2_IP> <NODE_3_IP>
```

(`setup.sh` and `launch.sh` download as in `2-sparks.md`. `--topology ring` adds `NCCL_IB_SUBNET_AWARE_ROUTING=1` and `NCCL_NET_PLUGIN=none`; custom launches need those too.)

## 4. Serve

- **DeepSeek-V4.1-Flash, native precision** ([recipe](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks)). Needs ~476 GiB free on the head, NFS share of the checkpoint, ~63 GiB NVMe per node for Engram tables.

```bash
cp -n .env.example .env
./start.sh doctor    # ssh, docker, IB, shards, image arch, busy GPU
./start.sh build
./start.sh share     # NFSv4 export + docker volumes on workers
./start.sh pack      # Engram shards to NVMe (~10 min, once)
./start.sh serve     # workers first, then head; API :8888
```

- **GLM-5.3-Flash EXL3 4-bit**: the two-Spark recipe's `./start-tp3.sh`.
- **GLM-5.3 unpruned, 293 GB**: [EXL3 3 bpw](https://huggingface.co/0xSero/GLM-5.3-EXL3-3.0bpw) via ExLlamaV3 tensor split. No measured Spark speed yet.

## 5. Watch out

Tensor parallelism needs the model's attention heads and hidden sizes to split evenly. Many models split by 2 or 4 but not 3. Only run recipes that say "3x" or "TP3".
