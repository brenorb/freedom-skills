#!/usr/bin/env python3
"""Convert trusted Cerebras REAP states (one per domain) into the planner's NPZ schema."""
import argparse
from pathlib import Path
import sys
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import digest, write_json


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--domain', action='append', required=True, help='NAME=trusted-observer.pt; repeat per domain')
    p.add_argument('--metric', choices=['weighted_ean_sum', 'weighted_expert_frequency_sum', 'expert_frequency'],
                   default='weighted_expert_frequency_sum', help='Raw routed mass default; do not substitute conditional means')
    p.add_argument('--output', type=Path, required=True)
    a = p.parse_args()
    import torch
    names, masses, counts, sources = [], [], [], []
    layers = None
    for value in a.domain:
        name, path = value.split('=', 1)
        if name in names: p.error('Duplicate domain')
        # Only restricted tensor-compatible deserialization; never fall back to unsafe pickle.
        state = torch.load(path, map_location='cpu', weights_only=True)
        keys = sorted(state, key=int)
        ids = list(map(int, keys))
        if layers is not None and ids != layers: p.error('Domain layer IDs differ')
        layers = ids
        masses.append(np.stack([state[k][a.metric].detach().numpy() for k in keys]))
        counts.append(np.stack([state[k]['expert_frequency'].detach().numpy() for k in keys]))
        names.append(name); sources.append({'domain': name, 'sha256': digest(path)})
    mass = np.stack(masses)
    if mass.ndim != 3 or not np.isfinite(mass).all() or (mass < 0).any(): p.error('Invalid metric arrays')
    a.output.parent.mkdir(parents=True, exist_ok=True)
    with a.output.open('xb') as f:
        np.savez(f, mass=mass, counts=np.stack(counts).sum(0), layer_ids=np.array(layers), domains=np.array(names))
    write_json(str(a.output) + '.json', {'metric': a.metric, 'sources': sources, 'output_sha256': digest(a.output)})


if __name__ == '__main__': main()
