#!/usr/bin/env python3
"""Check calibration JSONL identity and optional complete routed-expert coverage."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import digest, write_json


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--corpus', type=Path, required=True)
    p.add_argument('--routes', type=Path, help='NPZ: counts [layers, experts], layer_ids [layers]')
    p.add_argument('--expected-layers', type=int)
    p.add_argument('--expected-experts', type=int)
    p.add_argument('--route-floor', type=int, default=1)
    p.add_argument('--output', type=Path, required=True)
    a = p.parse_args()
    errors, domains, ids = [], Counter(), set()
    count = tokens = 0
    for line in a.corpus.read_text(encoding='utf-8').splitlines():
        if not line.strip(): continue
        row = json.loads(line); count += 1
        if not isinstance(row.get('id'), str) or row['id'] in ids: errors.append(f'Row {count}: missing/duplicate string id')
        ids.add(row.get('id'))
        if not row.get('text') and not row.get('input_ids'): errors.append(f'Row {count}: no text/input_ids')
        domains[str(row.get('domain', row.get('category', 'unknown')))] += 1
        tokens += len(row.get('input_ids', []))
    if not count: errors.append('Empty corpus')
    report = {'rows': count, 'pretokenized_tokens': tokens, 'domains': dict(domains), 'corpus_sha256': digest(a.corpus),
              'coverage': 'not_checked', 'contamination': 'not_checked; audit source datasets separately'}
    if a.routes:
        import numpy as np
        if not a.expected_layers or not a.expected_experts or a.route_floor < 1: p.error('Route checks require expected layer/expert counts and positive floor')
        with np.load(a.routes, allow_pickle=False) as data:
            counts, layers = data['counts'], data['layer_ids']
            if counts.shape != (a.expected_layers, a.expected_experts): errors.append('Route matrix shape mismatch')
            if len(layers) != a.expected_layers or len(set(layers.tolist())) != len(layers): errors.append('Layer IDs missing/duplicated')
            if not np.isfinite(counts).all() or (counts < a.route_floor).any(): errors.append('Missing/nonfinite/below-floor expert coverage')
            report['coverage'] = {'route_floor': a.route_floor, 'below_floor': int((counts < a.route_floor).sum()),
                                  'routes_sha256': digest(a.routes)}
    report.update(status='fail' if errors else 'pass', errors=errors)
    write_json(a.output, report); print(json.dumps(report, indent=2))
    return int(bool(errors))


if __name__ == '__main__': raise SystemExit(main())
