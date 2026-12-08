#!/usr/bin/env python3
"""Fetch a pinned dependency into the platform cache; print its absolute directory."""
import argparse
import json
import subprocess
import sys
from common import PACKAGE_ROOT, ROOT, upstream


def main():
    pins = json.loads((PACKAGE_ROOT / 'upstreams.json').read_text(encoding='utf-8'))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('name', choices=sorted(pins))
    args = parser.parse_args()
    pin = pins[args.name]
    target = ROOT / '.external' / args.name
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['git', 'clone', '--no-checkout', pin['url'], str(target)], check=True, stdout=sys.stderr)
        subprocess.run(['git', '-C', str(target), 'checkout', '--detach', pin['commit']], check=True, stdout=sys.stderr)
    print(upstream(args.name, target))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
