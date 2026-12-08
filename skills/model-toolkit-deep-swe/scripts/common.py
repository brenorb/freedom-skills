"""Small shared helpers. No service, database, credentials, or GPU ownership."""
import hashlib
import json
import os
import sys
from pathlib import Path
import shlex
import subprocess
import urllib.request

# Keep subprocess-facing text deterministic, including on Windows with Unicode paths.
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

PACKAGE_ROOT = Path(__file__).resolve().parent


def cache_root():
    override = os.environ.get('MODEL_TOOLKIT_CACHE')
    if override:
        return Path(override).expanduser().resolve()
    if sys.platform == 'win32':
        base = Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData' / 'Local')
    elif sys.platform == 'darwin':
        base = Path.home() / 'Library' / 'Caches'
    else:
        base = Path(os.environ.get('XDG_CACHE_HOME') or Path.home() / '.cache')
    return base / 'freedom-skills' / 'model-toolkit'


ROOT = cache_root()


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b''): h.update(block)
    return h.hexdigest()


def write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x', encoding='utf-8') as f:
        json.dump(data, f, indent=2, allow_nan=False)
        f.write('\n')


def upstream(name, path=None):
    path = Path(path).resolve() if path else ROOT / '.external' / name
    if not path.is_dir():
        raise ValueError(f'Missing upstream; run: python {PACKAGE_ROOT / "fetch_upstream.py"} {name}')
    pin = json.loads((PACKAGE_ROOT / 'upstreams.json').read_text(encoding='utf-8'))[name]
    commit = subprocess.check_output(['git', '-C', str(path), 'rev-parse', 'HEAD'], text=True, encoding='utf-8').strip()
    if commit != pin['commit']:
        raise ValueError(f'{name}: expected {pin["commit"]}, found {commit}')
    if subprocess.check_output(['git', '-C', str(path), 'diff', 'HEAD', '--'], text=True, encoding='utf-8').strip():
        raise ValueError(f'{name}: tracked source modifications must be committed and pinned')
    return path


def launch(cmd, *, dry_run=False, cwd=None, record=None):
    print(shlex.join(map(str, cmd)), flush=True)
    if dry_run: return 0
    if record:
        write_json(record, {'command': list(map(str, cmd)), 'cwd': str(cwd or Path.cwd())})
    return subprocess.call(list(map(str, cmd)), cwd=cwd)


def api(base, route, body=None, timeout=120):
    headers = {'Content-Type': 'application/json'}
    key = os.environ.get('OPENAI_API_KEY', '')
    if key: headers['Authorization'] = 'Bearer ' + key
    request = urllib.request.Request(base.rstrip('/') + '/' + route.lstrip('/'),
        data=None if body is None else json.dumps(body).encode(), headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)
