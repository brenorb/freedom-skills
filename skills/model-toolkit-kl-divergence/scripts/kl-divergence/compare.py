#!/usr/bin/env python3
"""Compare full-vocabulary aligned logits; no top-k/API-logprob approximation."""
import argparse
import json
import re
from pathlib import Path
import sys
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import digest, write_json


def logsoftmax(x):
    x = x.astype(np.float64)
    x -= np.max(x, axis=-1, keepdims=True)
    return x - np.log(np.exp(x).sum(axis=-1, keepdims=True))


def compare(reference, candidate, chunk=128):
    if reference.shape != candidate.shape or reference.ndim != 2 or min(reference.shape) < 1:
        raise ValueError('Expected equal nonempty [positions, full vocabulary] arrays')
    if reference.dtype != np.float32 or candidate.dtype != np.float32:
        raise ValueError('Inputs must be FP32 pre-sampling logits; FP16 historical logprobs are not equivalent')
    if chunk < 1: raise ValueError('chunk must be positive')
    values, agreements = [], []
    for start in range(0, len(reference), chunk):
        r, c = reference[start:start + chunk], candidate[start:start + chunk]
        if not np.isfinite(r).all() or not np.isfinite(c).all(): raise ValueError('Non-finite logits')
        lr, lc = logsoftmax(r), logsoftmax(c)
        values.extend((np.exp(lr) * (lr - lc)).sum(-1).tolist())
        agreements.extend((r.argmax(-1) == c.argmax(-1)).tolist())
    return np.asarray(values), float(np.mean(agreements))


def validate_manifest(path, array_path, array):
    m = json.loads(path.read_text(encoding='utf-8'))
    for key in ['model_id', 'model_revision', 'tokenizer_sha256', 'panel_sha256',
                'positions_sha256', 'logits_sha256', 'vocab_size', 'sequence_lengths', 'capture_dtype']:
        if key not in m: raise ValueError('Missing manifest field: ' + key)
    for key in ['tokenizer_sha256', 'panel_sha256', 'positions_sha256', 'logits_sha256']:
        if not isinstance(m[key], str) or not re.fullmatch('[0-9a-f]{64}', m[key]):
            raise ValueError('Invalid SHA-256: ' + key)
    if not isinstance(m['model_revision'], str) or not re.fullmatch('[0-9a-f]{40}', m['model_revision']):
        raise ValueError('Model revision must be an immutable commit')
    if m['capture_dtype'] != 'float32_logits': raise ValueError('Require full FP32 logits')
    if m['logits_sha256'] != digest(array_path): raise ValueError('Logit file digest mismatch')
    if m['vocab_size'] != array.shape[1]: raise ValueError('Vocabulary size mismatch')
    lengths = m['sequence_lengths']
    if not lengths or any(type(n) is not int or n <= 0 for n in lengths) or sum(lengths) != array.shape[0]:
        raise ValueError('sequence_lengths must account for every scored position')
    return m


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--reference', type=Path, required=True)
    p.add_argument('--candidate', type=Path, required=True)
    p.add_argument('--reference-manifest', type=Path, required=True)
    p.add_argument('--candidate-manifest', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--chunk', type=int, default=128)
    p.add_argument('--bootstrap', type=int, default=2000)
    p.add_argument('--seed', type=int, default=0)
    a = p.parse_args()
    if a.bootstrap < 1: p.error('--bootstrap must be positive')
    r, c = (np.load(path, mmap_mode='r', allow_pickle=False) for path in [a.reference, a.candidate])
    rm = validate_manifest(a.reference_manifest, a.reference, r)
    cm = validate_manifest(a.candidate_manifest, a.candidate, c)
    for key in ['tokenizer_sha256', 'panel_sha256', 'positions_sha256', 'vocab_size', 'sequence_lengths']:
        if rm[key] != cm[key]: raise ValueError('Capture alignment mismatch: ' + key)
    values, agreement = compare(r, c, a.chunk)
    ends = np.cumsum(rm['sequence_lengths']); starts = np.r_[0, ends[:-1]]
    sums = np.array([values[s:e].sum() for s, e in zip(starts, ends)])
    lengths = np.array(rm['sequence_lengths'])
    rng = np.random.default_rng(a.seed)
    boot = []
    for _ in range(a.bootstrap):
        i = rng.integers(0, len(lengths), len(lengths))
        boot.append(sums[i].sum() / lengths[i].sum())
    result = {'metric': 'KL(reference || candidate)', 'units': 'nats', 'mean': float(values.mean()),
              'top1_agreement': agreement, 'positions': len(values), 'sequences': len(lengths),
              'ci95': np.percentile(boot, [2.5, 97.5]).tolist() if len(lengths) > 1 else None,
              'bootstrap_unit': 'whole sequence; token-weighted ratio', 'bootstrap_seed': a.seed,
              'reference': rm, 'candidate': cm}
    write_json(a.output, result)
    print(json.dumps({k: v for k, v in result.items() if k not in ('reference', 'candidate')}, indent=2))


if __name__ == '__main__': main()
