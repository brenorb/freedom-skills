# 2 Sparks

Two Sparks, one cable: 256 GB and 546 GB/s. This is the setup most people should stop at. Do `1-spark.md` sections 1 to 3 on both boxes first.

Source for every command here: NVIDIA's [Connect Two Sparks](https://build.nvidia.com/spark/connect-two-sparks) and [NCCL](https://build.nvidia.com/spark/nccl) playbooks.

## 1. Buy the cable

One short QSFP cable. The link runs at 200 Gb/s with any of these:

- NVIDIA "QSFP Cable 0.4m for DGX Spark" (MPN 930-51986-0000-000), $99.99 on [NVIDIA Marketplace](https://marketplace.nvidia.com/en-us/enterprise/personal-ai-supercomputers/qsfp-cable-0-4m-for-dgx-spark/)
- Amphenol NJAAKK-N911 or Luxshare LMTQF022-SD-R, 0.5 m QSFP112 400G passive DAC
- NVIDIA MCP1650-V00AE30 (200G QSFP56), cheapest

## 2. Same username on both

```bash
whoami   # must match on both Sparks; if not, create the same user on both
```

## 3. Plug in and check the link

Use the same physical QSFP port on both Sparks. Then on each:

```bash
ibdev2netdev
# rocep1s0f1 port 1 ==> enp1s0f1np1 (Up)
# roceP2p1s0f1 port 1 ==> enP2p1s0f1np1 (Up)
```

Each physical port shows as two logical interfaces (`enp1s0f1np1` and `enP2p1s0f1np1` are the same port). Nothing `Up`: reseat the cable, reboot both.

## 4. Give the link addresses (netplan, survives reboot)

Node 1 (node 2 uses `.11` instead of `.10`):

```bash
sudo tee /etc/netplan/40-cx7.yaml > /dev/null <<EOF
network:
  version: 2
  ethernets:
    enp1s0f1np1:
      addresses:
        - 192.168.100.10/24
      dhcp4: no
    enP2p1s0f1np1:
      addresses:
        - 192.168.101.10/24
      dhcp4: no
EOF
sudo chmod 600 /etc/netplan/40-cx7.yaml
sudo netplan apply
```

Use the interface names that showed `Up` in step 3. The two logical interfaces must be on different subnets.

## 5. Passwordless SSH both ways

```bash
curl -fsSLO https://raw.githubusercontent.com/NVIDIA/dgx-spark-playbooks/main/nvidia/connect-two-sparks/assets/discover-sparks
bash ./discover-sparks        # prompts for each node's password once
ssh 192.168.100.11 hostname   # must work with no password, from both sides
```

## 6. Prove the link with NCCL

From node 1, using each node's management IP (the 10 GbE address you SSH to, interface `enP7s7`):

```bash
curl -fsSL https://raw.githubusercontent.com/NVIDIA/dgx-spark-playbooks/refs/heads/main/nvidia/nccl/assets/setup.sh -o setup.sh
curl -fsSL https://raw.githubusercontent.com/NVIDIA/dgx-spark-playbooks/refs/heads/main/nvidia/nccl/assets/launch.sh -o launch.sh
bash setup.sh <NODE_2_IP>                              # builds NCCL 2.30.7 + nccl-tests on both
bash launch.sh --topology direct <NODE_1_IP> <NODE_2_IP>
```

Bus bandwidth should approach the link rate (200 Gb/s is 25 GB/s). Far lower usually means one logical interface has no IP, or the wrong interface is named.

## 7. Serve a model across both

Pick a two-Spark recipe from `models.md`. They share one pattern: settings in `.env` (head IP, worker IP, interface), download on the head, start from the head.

```bash
git clone https://github.com/MiaAI-Lab/GLM-5.3-Flash-EXL3-2x-DGX-Sparks.git
cd GLM-5.3-Flash-EXL3-2x-DGX-Sparks
cp .env.example .env      # set HEAD_IP, WORKER_IP, WORKER_USER
./download.sh
./start.sh                # TP=2; API on the head
```

The recipes set the NCCL environment for you. If you write your own launch, the pieces that matter on Sparks are (from a working fleet; HCA names from `ibdev2netdev`):

```bash
NCCL_NET=IB NCCL_IB_DISABLE=0 NCCL_IB_HCA=rocep1s0f1,roceP2p1s0f1 NCCL_IB_GID_INDEX=3 \
NCCL_IB_ROCE_VERSION_NUM=2 NCCL_SOCKET_IFNAME=enp1s0f1np1 GLOO_SOCKET_IFNAME=enp1s0f1np1 \
TORCH_CUDA_ARCH_LIST=12.1a
# docker: --network host --ipc host --device /dev/infiniband --ulimit memlock=-1:-1 --cap-add IPC_LOCK
```

## 8. Rollback

```bash
sudo rm /etc/netplan/40-cx7.yaml && sudo netplan apply
```
