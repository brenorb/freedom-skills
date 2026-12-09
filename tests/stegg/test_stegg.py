"""Real CLI compatibility checks; fixtures never use private user data."""
from __future__ import annotations

import hashlib
import json
import os
import shlex
from pathlib import Path
import subprocess
import sysconfig

from PIL import Image
import pytest

CLI = str(Path(sysconfig.get_path('scripts')) / 'stegg')
SOURCE_CLI = os.environ.get('STEGG_SOURCE_CLI')


def run(*args, cli=CLI):
    return subprocess.run([cli, *map(str, args)], capture_output=True, text=True, timeout=30)


def ok(result):
    assert result.returncode == 0, result.stdout + result.stderr
    return result


@pytest.fixture
def inputs(tmp_path):
    carrier = tmp_path / 'carrier.png'
    Image.new('RGBA', (128, 128), (137, 179, 211, 255)).save(carrier)
    payload = tmp_path / 'payload.bin'
    return carrier, payload


@pytest.mark.parametrize('strategy', ['interleaved', 'sequential'])
@pytest.mark.parametrize(('channels', 'bits'), [('RGB', 1), ('RGB', 2), ('RGBA', 1)])
@pytest.mark.parametrize('data', [
    'Olá, recuperação UTF-8!\n'.encode(),
    bytes(range(256)) * 4,
    hashlib.shake_256(b'stegg public fixture').digest(2048),
], ids=['utf8', 'compressible-binary', 'incompressible-binary'])
def test_advertised_roundtrips(inputs, tmp_path, strategy, channels, bits, data):
    carrier, payload = inputs
    payload.write_bytes(data)
    original = carrier.read_bytes()
    stego, recovered = tmp_path / 'stego.png', tmp_path / 'recovered.bin'
    ok(run('encode-cmd', '-i', carrier, '-f', payload, '-o', stego,
           '-s', strategy, '-c', channels, '-b', bits, '-q'))
    decode_options = [] if strategy == 'interleaved' else [
        '--no-auto', '-s', strategy, '-c', channels, '-b', bits,
    ]
    ok(run('decode-cmd', '-i', stego, '-o', recovered, *decode_options, '-q'))
    assert recovered.read_bytes() == data
    assert carrier.read_bytes() == original
    assert payload.read_bytes() == data


def test_short_text_demo(inputs, tmp_path):
    carrier, _ = inputs
    stego, recovered = tmp_path / 'demo.png', tmp_path / 'demo.txt'
    ok(run('encode-cmd', '-i', carrier, '-t', 'hello from stegg', '-o', stego,
           '-s', 'interleaved', '-q'))
    ok(run('decode-cmd', '-i', stego, '-o', recovered, '-q'))
    assert recovered.read_bytes() == b'hello from stegg'


def test_archive_payload(inputs, tmp_path):
    carrier, _ = inputs
    documents = tmp_path / 'documents'
    documents.mkdir()
    (documents / 'report.txt').write_text('A public demo report.\n')
    (documents / 'notes.txt').write_text('A public demo note.\n')
    archive = tmp_path / 'bundle.tar'
    # Use the documented system tar recipe; its padded archive needs a larger carrier.
    ok(subprocess.run(['tar', '-cf', str(archive), '-C', str(documents),
                       'report.txt', 'notes.txt'], capture_output=True, text=True, timeout=30))
    Image.new('RGB', (512, 512), (137, 179, 211)).save(carrier)
    stego, recovered = tmp_path / 'bundle.png', tmp_path / 'recovered.tar'
    ok(run('encode-cmd', '-i', carrier, '-f', archive, '-o', stego,
           '-s', 'interleaved', '-q'))
    ok(run('decode-cmd', '-i', stego, '-o', recovered, '-q'))
    assert recovered.read_bytes() == archive.read_bytes()


def test_corrupt_payload_is_rejected_with_originals_intact(inputs, tmp_path):
    carrier, payload = inputs
    data = hashlib.shake_256(b'CRC test').digest(512)
    payload.write_bytes(data)
    original = carrier.read_bytes()
    stego, recovered = tmp_path / 'damaged.png', tmp_path / 'recovered.bin'
    ok(run('encode-cmd', '-i', carrier, '-f', payload, '-o', stego,
           '-s', 'interleaved', '--no-compress', '-q'))
    with Image.open(stego) as img:
        # RGB/1: first 256 bits are the header; this changes payload bits after it.
        pixel = img.getpixel((100, 0))
        img.putpixel((100, 0), tuple(channel ^ 1 for channel in pixel[:3]) + pixel[3:])
        img.save(stego)
    result = run('decode-cmd', '-i', stego, '-o', recovered, '-q')
    assert result.returncode != 0
    assert 'checksum' in (result.stdout + result.stderr).lower()
    assert not recovered.exists()
    assert carrier.read_bytes() == original
    assert payload.read_bytes() == data


def test_oversize_payload_is_rejected(inputs, tmp_path):
    carrier, payload = inputs
    data = hashlib.shake_256(b'oversize').digest(20_000)
    payload.write_bytes(data)
    original = carrier.read_bytes()
    output = tmp_path / 'too-big.png'
    result = run('encode-cmd', '-i', carrier, '-f', payload, '-o', output,
                 '-s', 'interleaved', '-q')
    assert result.returncode != 0
    assert not output.exists()
    assert carrier.read_bytes() == original
    assert payload.read_bytes() == data


def test_missing_input_does_not_create_output(tmp_path):
    output = tmp_path / 'recovered.bin'
    assert run('decode-cmd', '-i', tmp_path / 'missing.png', '-o', output, '-q').returncode != 0
    assert not output.exists()


@pytest.fixture
def source():
    if not SOURCE_CLI:
        pytest.skip('Set STEGG_SOURCE_CLI to the separately installed pinned source CLI')

    def invoke(*args):
        result = ok(run(*args, cli=SOURCE_CLI))
        value = json.loads(result.stdout)
        assert 'error' not in value
        return value

    return invoke


def test_source_capacity_and_oversize_rejection(source, inputs, tmp_path):
    carrier, payload = inputs
    cap = source('capacity', carrier, '--channels', 'RGB', '--bits', '1')
    assert cap['usable_bytes'] == (128 * 128 * 3 // 8) - 32
    payload.write_bytes(hashlib.shake_256(b'source oversize').digest(cap['usable_bytes'] + 1))
    original = carrier.read_bytes()
    data = payload.read_bytes()
    output = tmp_path / 'oversize.png'
    result = run('encode', '-i', carrier, '-f', payload, '-o', output, cli=SOURCE_CLI)
    assert result.returncode != 0
    assert 'error' in json.loads(result.stdout)
    assert not output.exists()
    assert carrier.read_bytes() == original
    assert payload.read_bytes() == data


def test_source_detection_and_published_cli_interoperability(source, inputs, tmp_path):
    carrier, payload = inputs
    data = hashlib.shake_256(b'cross-entrypoint fixture').digest(1024)
    payload.write_bytes(data)
    stego, recovered = tmp_path / 'stego.png', tmp_path / 'recovered.bin'
    assert source('detect', carrier)['detected'] is False
    source('encode', '-i', carrier, '-f', payload, '-o', stego,
           '--strategy', 'interleaved', '--channels', 'RGB', '--bits', '1')
    assert source('detect', stego)['detected'] is True
    ok(run('decode-cmd', '-i', stego, '-o', recovered, '-q'))
    assert recovered.read_bytes() == data


def test_source_png_attribution_preserves_pixels(source, inputs, tmp_path):
    carrier, _ = inputs
    original = carrier.read_bytes()
    output = tmp_path / 'attributed.png'
    source('inject-chunk', '-i', carrier, '-o', output,
           '--keyword', 'Attribution', '--text', 'Demo attribution')
    chunks = source('read-chunks', output)
    assert chunks['text']['Attribution'] == 'Demo attribution'
    with Image.open(carrier) as before, Image.open(output) as after:
        assert before.mode == after.mode
        assert before.size == after.size
        assert before.tobytes() == after.tobytes()
    assert carrier.read_bytes() == original


def test_source_missing_input_json_error(source, tmp_path):
    result = run('detect', tmp_path / 'missing.png', cli=SOURCE_CLI)
    assert result.returncode != 0
    assert 'error' in json.loads(result.stdout)


@pytest.mark.parametrize('scenario', ['success', 'missing-payload', 'byte-mismatch'])
def test_documented_success_gate(inputs, tmp_path, scenario):
    carrier, payload = inputs
    if scenario != 'missing-payload':
        payload.write_bytes(b'public success-gate fixture')
    skill = Path(__file__).resolve().parents[2] / 'skills/stegg-steganography/SKILL.md'
    recipe = skill.read_text().split('```bash\n', 1)[1].split('```', 1)[0]
    # Exercise the documented shell gate with the installed pinned CLI, offline.
    recipe = recipe.replace('uvx --from stegg==3.0.0 stegg', shlex.quote(CLI))
    if scenario == 'byte-mismatch':
        # Model a decoder returning the wrong bytes while reporting success.
        recipe = 'cmp() { printf corrupt >> extracted.bin; command cmp "$@"; }\n' + recipe
    original = carrier.read_bytes()
    result = subprocess.run(['bash', '-c', recipe], cwd=tmp_path,
                            capture_output=True, text=True, timeout=30)
    if scenario != 'success':
        assert result.returncode != 0
        assert 'Verification failed' in result.stderr
        assert 'Verified: recovered bytes' not in result.stdout
        if scenario == 'missing-payload':
            assert not (tmp_path / 'extracted.bin').exists()
        else:
            assert (tmp_path / 'extracted.bin').exists()
            assert (tmp_path / 'stego.png').exists()
            assert payload.read_bytes() == b'public success-gate fixture'
    else:
        assert result.returncode == 0, result.stdout + result.stderr
        assert 'Verified: recovered bytes' in result.stdout
        assert (tmp_path / 'extracted.bin').read_bytes() == payload.read_bytes()
    assert carrier.read_bytes() == original
