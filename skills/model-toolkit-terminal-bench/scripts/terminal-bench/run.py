#!/usr/bin/env python3
"""Harbor runner with explicit 2.1 selection and conservative concurrency."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dataset', default='terminal-bench/terminal-bench-2-1')
    p.add_argument('--agent', default='terminus-2')
    p.add_argument('--model')
    p.add_argument('--jobs-dir', required=True)
    p.add_argument('--concurrency', type=int, default=1)
    p.add_argument('--attempts', type=int, default=2)
    p.add_argument('--limit', type=int)
    p.add_argument('--timeout-multiplier', type=float, default=2.0)
    p.add_argument('--dry-run', action='store_true')
    a, extra = p.parse_known_args()
    if extra[:1] == ['--']: extra = extra[1:]
    if a.agent != 'oracle' and not a.model: p.error('--model required except for oracle')
    if min(a.concurrency, a.attempts, a.timeout_multiplier) <= 0: p.error('counts/timeouts must be positive')
    cmd = ['harbor', 'run', '-d', a.dataset, '-a', a.agent, '--jobs-dir', a.jobs_dir,
           '--n-concurrent', str(a.concurrency), '--n-attempts', str(a.attempts), '--timeout-multiplier', str(a.timeout_multiplier)]
    if a.model: cmd += ['-m', a.model]
    if a.limit is not None:
        if a.limit < 1: p.error('--limit must be positive')
        cmd += ['--n-tasks', str(a.limit)]
    return launch(cmd + extra, dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
