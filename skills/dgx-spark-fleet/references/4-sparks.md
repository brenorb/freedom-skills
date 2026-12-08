# Four Sparks

Prefer NVIDIA's [switch topology](https://build.nvidia.com/spark/multi-sparks-through-switch)
when the selected deployment supports it. Connect each node to the switch, check
negotiated link speeds and use the current playbook's configuration for the two
logical interfaces. Keep management traffic on its own Ethernet/Wi-Fi path.
Apply the SSH, configuration backup and recoverable Netplan procedure from
[two Sparks](2-sparks.md). Run the switch-topology NCCL test using management IPs.

A four-node switchless ring is a separate, experimental deployment. Follow a
recipe that explicitly supports that fabric, such as
[SparkRing](https://github.com/MiaAI-Lab/sparkring), and pin its commit and transport
dependencies. Do not treat a direct-link or switch recipe as ring-compatible.

For a large model, check TP4 support and per-node memory before downloading or
starting workers. Alternatively run four independent one-node models or two TP2
pairs when that better fits the user's concurrency and isolation requirements.
Measure the actual workload and power requirements; aggregate memory, bandwidth
and vendor performance figures do not predict end-to-end speed by themselves.
