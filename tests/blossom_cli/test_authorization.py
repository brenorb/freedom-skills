"""Use BLOSSOM_TEST_CLI to select the Rust 0.6.0 executable. No remote requests."""

import hashlib
import json
import os
import secrets
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener
from urllib.error import HTTPError

import pytest

from blossom_server import AuthError, verify_auth


def test_never_advise_replay():
    reference = Path(__file__).resolve().parents[2] / "skills/blossom-cli/references/protocol-and-edge-cases.md"
    text = reference.read_text(encoding="utf-8")
    assert "Reuse a signed event" not in text
    assert "fresh authorization event" in text
    assert "0.5.6.post2" in text
    assert "PUT /mirror | upload | Exact source URL bytes" in text


@pytest.mark.skipif(not os.getenv("BLOSSOM_TEST_CLI"), reason="requires Rust blossom-cli 0.6.0")
def test_fresh_mirror_after_a_rejected_replay(tmp_path):
    binary = str(Path(os.environ["BLOSSOM_TEST_CLI"]).resolve(strict=True))
    source = "https://example.invalid/image?version=2"
    seen = set()
    accepted = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_PUT(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            header = self.headers.get("Authorization", "")
            try:
                event = verify_auth(header, "upload", hashlib.sha256(source.encode()).hexdigest())
            except AuthError:
                self.send_error(401)
                return
            tags = {tag[0]: tag[1] for tag in event["tags"]}
            expected = {
                "method": self.command, "u": origin + self.path, "server": origin,
                "t": "upload", "x": hashlib.sha256(source.encode()).hexdigest(),
            }
            valid = (
                self.path == "/mirror"
                and json.loads(body)["url"] == source and expected.items() <= tags.items()
                and event["created_at"] < int(tags["expiration"]) <= event["created_at"] + 60
                and tags.get("nonce") and tags["nonce"] not in seen and bool(event["sig"])
            )
            if valid:
                seen.add(tags["nonce"])
                accepted.append((header, body))
            self.send_response(200 if valid else 401)
            self.end_headers()
            self.wfile.write(b"{}")

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        origin = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            env = {"BLOSSOM_SECRET_KEY": secrets.token_hex(32), "HOME": str(tmp_path)}
            argv = [binary, "--server", origin, "--no-publish", "mirror", source]

            def mirror():
                result = subprocess.run(argv, env=env, cwd=tmp_path, capture_output=True, timeout=10)
                if result.returncode:
                    pytest.fail("local mirror rejected", pytrace=False)

            mirror()
            header, body = accepted[0]
            replay = Request(origin + "/mirror", data=body, method="PUT", headers={"Authorization": header})
            with pytest.raises(HTTPError) as rejected:
                build_opener(ProxyHandler({})).open(replay, timeout=5)
            assert rejected.value.code == 401
            mirror()
            assert len(seen) == 2
        finally:
            server.shutdown()
            thread.join()
