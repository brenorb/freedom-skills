#!/usr/bin/env python3
"""Run observation-only or pruning using the pinned Cerebras REAP implementation."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import ROOT, upstream, launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--checkout', type=Path)
    p.add_argument('--model', required=True, help='Locally downloaded checkpoint or cached model ID')
    p.add_argument('--dataset', default='theblackcat102/evol-codealpaca-v1')
    p.add_argument('--batches', type=int, default=2, help='Per category; default is a smoke')
    p.add_argument('--batch-size', type=int, default=1)
    p.add_argument('--context', type=int, default=2048)
    p.add_argument('--seed', type=int, default=42)
    p.add_argument('--name', required=True, help='Unique observation filename, e.g. pilot-seed42.pt')
    p.add_argument('--prune-ratio', type=float, help='Also apply upstream REAP pruning; omitted = observe only')
    p.add_argument('--dry-run', action='store_true')
    a = p.parse_args()
    if min(a.batches, a.batch_size, a.context) < 1: p.error('Counts must be positive')
    if a.prune_ratio is not None and not 0 < a.prune_ratio < 1: p.error('Prune ratio must be between 0 and 1')
    if Path(a.name).name != a.name: p.error('--name must be a filename, not a path')
    repo = (a.checkout or ROOT / '.external/reap').resolve() if a.dry_run else upstream('reap', a.checkout)
    model = str(Path(a.model).resolve()) if Path(a.model).exists() else a.model
    cmd = [sys.executable, 'src/reap/prune.py', '--model_name', model,
           '--dataset_name', a.dataset, '--run_observer_only', str(a.prune_ratio is None).lower(),
           '--do_eval', 'false', '--record_pruning_metrics_only', 'true',
           '--batches_per_category', str(a.batches), '--batch_size', str(a.batch_size),
           '--model_max_length', str(a.context), '--seed', str(a.seed), '--output_file_name', a.name]
    if a.prune_ratio is not None: cmd += ['--compression_ratio', str(a.prune_ratio), '--prune_method', 'reap']
    return launch(cmd, cwd=repo, dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
