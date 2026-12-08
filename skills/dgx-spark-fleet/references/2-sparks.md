# Two Sparks: direct QSFP link

Follow NVIDIA's [two-Spark](https://build.nvidia.com/spark/connect-two-sparks) and
[NCCL](https://build.nvidia.com/spark/nccl) playbooks for the installed DGX OS release.
Use a supported QSFP cable and keep management access on Ethernet/Wi-Fi.

1. Read the known topology, then run `ibdev2netdev` on both nodes if link state is
   uncertain. Each physical QSFP port exposes two logical interfaces; use the names
   actually reported rather than assuming the names from another host.
2. Choose non-conflicting private subnets. Both cable ends of each logical link
   need addresses in the same subnet, with the two logical links on different subnets.
3. Back up the existing Netplan configuration. Write only the required interface
   changes; validate with `sudo netplan generate` and use `sudo netplan try` with
   console/management access available. Retain the backup for rollback.
4. Establish SSH using user-selected accounts and keys. Fetch NVIDIA helper scripts
   at a reviewed commit and inspect their effects before running them; do not pipe
   a mutable download into a shell.
5. Run the playbook's NCCL setup and direct-topology test using management IPs.
   Interpret bandwidth in the context of link speed and the exact collective test.
6. Select a TP2 recipe, configure head/worker addresses and model paths, then start
   it using its documented commands. Retain NCCL logs and validate real completions.

Recipe-specific NCCL/HCA variables must match `ibdev2netdev` and the running stack.
Do not copy fixed `NCCL_IB_GID_INDEX`, HCA names or CUDA architecture strings from
another fleet without checking the recipe and current device support.
