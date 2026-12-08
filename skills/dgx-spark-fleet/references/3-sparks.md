# Three Sparks: ring

Use NVIDIA's [three-Spark](https://build.nvidia.com/spark/connect-three-sparks) and
[NCCL](https://build.nvidia.com/spark/nccl) playbooks. Complete initial setup per node
and the SSH/network precautions in [two Sparks](2-sparks.md).

Cable node 1 port 0 to node 2 port 1, node 2 port 0 to node 3 port 1, and node 3
port 0 to node 1 port 1, after confirming the playbook's physical port labels for
this hardware. Inspect `ibdev2netdev` on every node; the ring needs both ports.
Each directly cabled logical pair needs matching subnet endpoints without overlaps.

For NVIDIA's cluster helper, create the node configuration from its current schema
using actual management addresses, accounts and interface names. Protect any file
containing credentials with owner-only permissions; remove temporary secrets with
the user's normal credential-handling procedure. Pin and inspect helper scripts.
Keep management access available and use the recoverable Netplan procedure.

Run the ring-topology NCCL test before starting a distributed model. Use only a
recipe explicitly supporting TP3; many attention/head dimensions split by two or
four but not three. Derive ring-routing NCCL options from the recipe and installed
NCCL version. Validate each worker's checkpoint access and the head's real output.
