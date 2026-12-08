#!/usr/bin/env python3
"""Run the pinned official DeepSWE task set with Pier."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import ROOT, upstream, launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--checkout', type=Path)
    p.add_argument('--model', required=True)
    p.add_argument('--agent', default='mini-swe-agent')
    p.add_argument('--jobs-dir', required=True)
    p.add_argument('--limit', type=int)
    p.add_argument('--seed', type=int, default=0)
    p.add_argument('--dry-run', action='store_true')
    a, extra = p.parse_known_args()
    if extra[:1] == ['--']: extra = extra[1:]
    repo = (a.checkout or ROOT / '.external/deep-swe').resolve() if a.dry_run else upstream('deep-swe', a.checkout)
    cmd = ['pier', 'run', '-p', str(repo / 'tasks'), '--agent', a.agent, '--model', a.model,
           '--jobs-dir', str(Path(a.jobs_dir).resolve()), '--sample-seed', str(a.seed)]
    if a.limit:
        if a.limit < 1: p.error('--limit must be positive')
        cmd += ['--n-tasks', str(a.limit)]
    return launch(cmd + extra, dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
