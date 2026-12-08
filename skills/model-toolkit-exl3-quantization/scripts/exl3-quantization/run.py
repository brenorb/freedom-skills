#!/usr/bin/env python3
"""Drive a pinned stock ExLlamaV3 conversion, with explicit new-run/resume handling."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import ROOT, upstream, launch


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--checkout', type=Path)
    p.add_argument('--input', type=Path)
    p.add_argument('--output', type=Path)
    p.add_argument('--work', type=Path, required=True)
    p.add_argument('--bits', type=float, default=4.0)
    p.add_argument('--devices', default='0')
    p.add_argument('--hq', action='store_true', help='Higher bitrate on selected layers; does NOT mean BF16')
    p.add_argument('--recipe', type=Path, help='Audited per-tensor recipe; overrides stock allocation')
    p.add_argument('--calibration', type=Path, help='Packed safetensors token rows')
    p.add_argument('--resume', action='store_true')
    p.add_argument('--dry-run', action='store_true')
    a = p.parse_args()
    if not 1 <= a.bits <= 8: p.error('--bits must be in [1, 8]')
    repo = (a.checkout or ROOT / '.external/exllamav3').resolve() if a.dry_run else upstream('exllamav3', a.checkout)
    cmd = [sys.executable, str(repo / 'convert.py'), '-w', str(a.work.resolve())]
    if a.resume:
        if any((a.input, a.output, a.recipe, a.calibration, a.hq)):
            p.error('Resume restores original settings; supply only --work, --resume and optional --checkout')
        if not a.dry_run and not a.work.is_dir(): p.error('Resume working directory is missing')
        cmd += ['-r']
    else:
        if not a.input or not a.output: p.error('New conversions require --input and --output')
        paths = [a.input.resolve(), a.output.resolve(), a.work.resolve()]
        if any(x == y or x in y.parents or y in x.parents for i,x in enumerate(paths) for y in paths[i+1:]):
            p.error('Input, output and work directories must be separate, non-nested paths')
        if not a.dry_run:
            if not (a.input / 'config.json').is_file(): p.error('Input must contain config.json')
            for path in [a.output, a.work]:
                if path.exists() and any(path.iterdir()): p.error('Nonempty output/work directory; choose new paths or --resume')
            for path in [a.recipe, a.calibration]:
                if path and not path.is_file(): p.error('Missing recipe/calibration file')
        cmd += ['-i', str(a.input.resolve()), '-o', str(a.output.resolve()), '-b', str(a.bits), '-d', a.devices]
        if a.hq: cmd += ['-hq']
        if a.recipe: cmd += ['-rcp', str(a.recipe.resolve())]
        if a.calibration: cmd += ['-cd', str(a.calibration.resolve())]
    return launch(cmd, cwd=repo, dry_run=a.dry_run)


if __name__ == '__main__': raise SystemExit(main())
