#!/usr/bin/env python3
"""Use SciCode's official Inspect scorer; do not execute generated code on your desktop."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import ROOT, upstream, launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--checkout', type=Path)
    p.add_argument('--model', required=True)
    p.add_argument('--test-data', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--split', choices=['validation', 'test'], default='validation')
    p.add_argument('--with-background', choices=['true', 'false'], default='true')
    p.add_argument('--limit', type=int)
    p.add_argument('--concurrency', type=int, default=1)
    p.add_argument('--max-tokens', type=int, default=64000)
    p.add_argument('--dry-run', action='store_true')
    a = p.parse_args()
    repo = (a.checkout or ROOT / '.external/scicode').resolve() if a.dry_run else upstream('scicode', a.checkout)
    if not a.dry_run and not a.test_data.is_file(): p.error('Download official test_data.h5 first')
    cmd = ['inspect', 'eval', 'scicode.py', '--model', a.model, '--max-connections', str(a.concurrency),
           '--temperature', '1.0', '--top-p', '0.95', '--max-tokens', str(a.max_tokens),
           '-T', f'split={a.split}', '-T', f'with_background={a.with_background}',
           '-T', f'h5py_file={a.test_data.resolve()}', '-T', f'output_dir={a.output.resolve()}',
           '--log-dir', str(a.output.resolve() / 'logs')]
    if a.limit: cmd += ['--limit', str(a.limit)]
    return launch(cmd, cwd=repo / 'eval/inspect_ai', dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
