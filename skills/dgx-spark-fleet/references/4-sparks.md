# 4 Sparks

Four Sparks: 512 GB and 1,092 GB/s. Do `1-spark.md` sections 1 to 3 on every box, and read `2-sparks.md` once for username and SSH. Two ways to connect.

Source: NVIDIA's [Multi Sparks through Switch](https://build.nvidia.com/spark/multi-sparks-through-switch) and [NCCL](https://build.nvidia.com/spark/nccl) playbooks.

## Option A: a 200 GbE switch (supported, simplest to run)

### Hardware

- A switch with QSFP56 / QSFP56-DD ports that can give each Spark 200 Gb/s. Used by Spark owners: MikroTik [CRS812-8DS-2DQ-2DDQ-RM](https://www.servethehome.com/mikrotik-achieves-400gbe-in-our-mikrotik-crs812-8ds-2dq-2ddq-rm-review-keysight-cyperf-arm-marvell/) (400G ports split to 2x200G) and MikroTik CRS804-4DDQ-hRM. Shopping list: [Exxact's four-Spark guide](https://www.exxactcorp.com/blog/deep-learning/what-you-need-to-build-a-4x-nvidia-dgx-spark-cluster-switch-cabling-power).
- Four QSFP cables, one per Spark, all into the same Spark port (NVIDIA uses the port further from Ethernet).

### Switch

1. Enable the ports and put all four in one bridge (one layer-2 domain).
2. Check the speed on every Spark; auto-negotiation often lands at 100G:

```bash
sudo ethtool enp1s0f1np1 | grep Speed      # want 200000Mb/s
sudo ethtool enP2p1s0f1np1 | grep Speed
```

If it says 100000Mb/s, disable auto-negotiation on the switch port and force 200G (e.g. 200G-baseCR4).

### Addresses, SSH, NCCL test

Run NVIDIA's cluster script (does IPs, SSH and the NCCL test):

```bash
git clone https://github.com/NVIDIA/dgx-spark-playbooks
cd dgx-spark-playbooks/nvidia/multi-sparks-through-switch/assets/spark_cluster_setup
bash spark_cluster_setup.sh -c config/<name>.json --run-setup
```

Or by hand: DHCP from the switch (`dhcp4: true` on `enp1s0f1np1` and `enP2p1s0f1np1` in `/etc/netplan/40-cx7.yaml`), or static IPs with `enp1s0f1np1` on 192.168.100.x/24 and `enP2p1s0f1np1` on 192.168.101.x/24. The two logical interfaces must be on different subnets. Then:

```bash
bash setup.sh <NODE_2_IP> <NODE_3_IP> <NODE_4_IP>
bash launch.sh --topology switch <NODE_1_IP> <NODE_2_IP> <NODE_3_IP> <NODE_4_IP>
```

Keep management and internet on the 10 GbE / Wi-Fi network, not the QSFP fabric.

## Option B: no switch, a four-Spark ring

Each Spark is cabled to its two neighbours; non-neighbours relay through one in between. Saves the switch, harder to run, not an NVIDIA-supported layout.

- [SparkRing](https://github.com/MiaAI-Lab/sparkring): collective transport and vLLM stack for switchless pairs and four-Spark rings (alpha; pin a commit).
- [glm-5.3-flash-4x-dgx-spark-switchless](https://github.com/MiaAI-Lab/glm-5.3-flash-4x-dgx-spark-switchless): working ring with four 0.4 to 0.5 m 100G QSFP28 DACs, `scripts/fabric-setup.sh` for routes, and a patched NCCL 2.30.7.

## Serve

- **DeepSeek-V4.1-Flash, TP4** ([recipe](https://github.com/MiaAI-Lab/DeepSeek-v4.1-Flash-DGX-Sparks)): same steps as `3-sparks.md`, then `./start-tp4.sh`. 1M context.
- **GLM-5.3-Flash NVFP4, TP4**: the switchless recipe above, or adapt its launch to switch IPs.
- **Four models at once instead of one big one**: each Spark can run its own one-Spark recipe, or two pairs can each run a two-Spark recipe. This often beats one TP4 model for a household or team.

## Power

Four Sparks running one model drew about 500 W together in my fleet, so all four plus a switch fit on one 15 A US circuit (1,440 W continuous limit).
