"""Exercise rqbit 9.1.0 against a synthetic torrent over loopback only."""

import hashlib
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time


def bencode(value):
    if isinstance(value, int):
        return f"i{value}e".encode()
    if isinstance(value, bytes):
        return str(len(value)).encode() + b":" + value
    if isinstance(value, list):
        return b"l" + b"".join(map(bencode, value)) + b"e"
    if isinstance(value, dict):
        return b"d" + b"".join(bencode(k) + bencode(value[k]) for k in sorted(value)) + b"e"
    raise TypeError(type(value))


def make_fixture(root):
    piece_len = 16384
    paths = ["Album Á/01 intro.txt", "Album Á/02 outro.txt", "Other/01 intro.txt"]
    blobs = [bytes([65 + i]) * piece_len for i in range(len(paths))]
    info = {
        b"files": [
            {b"length": len(blob), b"path": [part.encode() for part in path.split("/")]}
            for path, blob in zip(paths, blobs)
        ],
        b"name": b"Fixture",
        b"piece length": piece_len,
        b"pieces": b"".join(hashlib.sha1(blob).digest() for blob in blobs),
    }
    src = root / "seed files"
    for path, blob in zip(paths, blobs):
        f = src / "Fixture" / path
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(blob)
    torrent = root / "synthetic pack.torrent"
    torrent.write_bytes(bencode({b"info": info}))
    magnet = "magnet:?xt=urn:btih:" + hashlib.sha1(bencode(info)).hexdigest()
    return torrent, magnet, src, dict(zip(paths, blobs))


def run(executable, root):
    # Ignore local rqbit overrides and set an isolated application home.
    env = {k: v for k, v in os.environ.items() if not k.startswith("RQBIT_") and k != "RUST_LOG"}
    env.update(HOME=str(root), XDG_CONFIG_HOME=str(root), NO_COLOR="1")
    common = [
        executable, "-v", "info", "--disable-upnp-port-forward", "--disable-dht",
        "--disable-trackers",
    ]

    def invoke(args, timeout=20):
        return subprocess.run(
            common + args, env=env, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", timeout=timeout, check=True,
        ).stdout

    torrent, magnet, src, files = make_fixture(root)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    dest = root / "fresh output"
    dest.mkdir()
    switch = ["download", "--disable-http-api", "--output-folder", str(dest),
              "--initial-peers", f"127.0.0.1:{port}"]
    with (root / "seed.log").open("w+", encoding="utf-8") as log:
        # Only the synthetic seed side opens its own preexisting fixture files.
        seed = subprocess.Popen(
            common + ["--listen-ip", "127.0.0.1", "--listen-port", str(port),
                      "download", "--disable-http-api", "--overwrite",
                      "--output-folder", str(src), "--", str(torrent)],
            env=env, cwd=root, stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            until = time.monotonic() + 8
            while True:
                if seed.poll() is not None or time.monotonic() > until:
                    log.seek(0)
                    raise AssertionError(f"Seeder failed to listen: {log.read()}")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                        break
                except OSError:
                    time.sleep(0.05)

            def rows(result):
                assert "error adding" not in result, result
                lines = [line for line in result.splitlines() if re.search(r'File .*size ', line)]
                assert len(lines) == len(files), result
                return lines

            preview = rows(invoke(switch + ["--list", "--", magnet]))
            assert all("will skip" not in line for line in preview), preview
            assert not list(dest.rglob("*")), list(dest.rglob("*"))
            bad = invoke(switch + ["--list", "--filename-re", r"^missing$", "--", str(torrent)])
            assert "error adding" in bad and not re.search(r'File .*size ', bad), bad
            assert not list(dest.rglob("*")), list(dest.rglob("*"))
            for selector, expected in (
                (r"^Album Á[/\\]01 intro\.txt$", {"Album Á/01 intro.txt"}),
                (r"^Album Á[/\\].*\.txt$", {"Album Á/01 intro.txt", "Album Á/02 outro.txt"}),
            ):
                chosen = rows(invoke(switch + ["--list", "--filename-re", selector, "--", magnet]))
                assert {p for p in files if any(
                    p in line and "will skip" not in line for line in chosen
                )} == expected, chosen
                result = invoke(switch + ["--exit-on-finish", "--filename-re", selector, "--", magnet])
                assert "All downloads completed" in result, result
                actual = {x.relative_to(dest / "Fixture").as_posix(): x.read_bytes()
                          for x in dest.rglob("*") if x.is_file()}
                selected = {p: data for p, data in files.items() if p in expected}
                assert {p: b for p, b in actual.items() if b} == selected, sorted(actual)
                assert actual.keys() <= files.keys(), sorted(actual)
                shutil.rmtree(dest)
                dest.mkdir()
            print("PASS: magnet metadata, single-file selection, album selection, byte checks, exit")
        finally:
            seed.terminate()
            try:
                seed.wait(timeout=5)
            except subprocess.TimeoutExpired:
                seed.kill()
                seed.wait()


if __name__ == "__main__":
    executable = shutil.which(sys.argv[1] if len(sys.argv) == 2 else "rqbit")
    if not executable:
        raise SystemExit("Pass the path to the rqbit 9.1.0 CLI.")
    with tempfile.TemporaryDirectory(prefix="rqbit-e2e-") as tmp:
        run(str(Path(executable).resolve()), Path(tmp))
