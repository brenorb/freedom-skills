#!/usr/bin/env python3
"""Pass explicit tasks and model configuration to EleutherAI lm-evaluation-harness."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--tasks', required=True)
    p.add_argument('--model', default='hf')
    p.add_argument('--model-args', required=True, help='No credentials here; use environment variables')
    p.add_argument('--output', required=True)
    p.add_argument('--limit', type=int)
    p.add_argument('--batch-size', default='1')
    p.add_argument('--dry-run', action='store_true')
    a, extra = p.parse_known_args()
    if extra[:1] == ['--']: extra = extra[1:]
    cmd = ['lm_eval', 'run', '--model', a.model, '--model_args', a.model_args, '--tasks', a.tasks,
           '--batch_size', a.batch_size, '--output_path', a.output, '--log_samples']
    if a.limit: cmd += ['--limit', str(a.limit)]
    return launch(cmd + extra, dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
