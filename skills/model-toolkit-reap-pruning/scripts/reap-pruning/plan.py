#!/usr/bin/env python3
"""Select expert keep lists using the GLM campaign's global/balanced/max-domain criteria."""
import argparse
from pathlib import Path
import sys
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import digest, write_json


def make_plan(mass, layer_ids, keep, criterion):
    if mass.ndim != 3 or min(mass.shape) < 1: raise ValueError('mass must be [domains, layers, experts]')
    if not np.isfinite(mass).all() or (mass < 0).any(): raise ValueError('Mass must be finite and nonnegative')
    if any(type(x) is not int or x < 0 for x in layer_ids) or len(layer_ids) != mass.shape[1] or len(set(layer_ids)) != len(layer_ids): raise ValueError('Invalid layer IDs')
    if not 1 <= keep <= mass.shape[2]: raise ValueError('Invalid keep count')
    totals = mass.sum(-1, keepdims=True)
    if (totals <= 0).any(): raise ValueError('Every domain/layer must have observations')
    normalized = mass / totals
    if criterion == 'global': score = mass.sum(0)
    elif criterion == 'balanced': score = normalized.mean(0)
    elif criterion == 'massmax': score = normalized.max(0)
    else: raise ValueError('Unknown criterion')
    selected = np.argsort(-score, axis=-1, kind='stable')[:, :keep]
    return {'criterion': criterion, 'keep': keep, 'experts_before': mass.shape[2],
            'layers': {str(l): sorted(map(int, e)) for l, e in zip(layer_ids, selected)}}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--observations', type=Path, required=True, help='NPZ with mass [D,L,E] and layer_ids [L]')
    p.add_argument('--keep', type=int, required=True)
    p.add_argument('--criterion', choices=['global', 'balanced', 'massmax'], default='massmax')
    p.add_argument('--output', type=Path, required=True)
    a = p.parse_args()
    with np.load(a.observations, allow_pickle=False) as data:
        result = make_plan(data['mass'], data['layer_ids'].tolist(), a.keep, a.criterion)
    result['observations_sha256'] = digest(a.observations)
    write_json(a.output, result)
    print(f'Wrote keep-{a.keep} {a.criterion} plan; weights have not been changed')


if __name__ == '__main__': main()
