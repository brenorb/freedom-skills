"""Check one GitLab preview using only the specified relay."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit


def preview(commit):
    if not re.fullmatch("[0-9a-f]{8}", commit):
        raise ValueError("expected eight lowercase hex digits")
    return "p-" + commit


def verify(name, relay, author, event_id, index):
    url = urlsplit(relay)
    if (not re.fullmatch("p-[0-9a-f]{8}", name) or not url.hostname or url.username
            or url.password or url.fragment or url.scheme not in {"ws", "wss"}
            or any(not re.fullmatch("[0-9a-f]{64}", x) for x in (author, event_id))):
        raise ValueError("invalid preview identity")
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "SYSTEMROOT")}
    output = subprocess.run(
        ["nak", "req", "-k", "35128", "-a", author, "-d", name, relay],
        capture_output=True, text=True, stdin=subprocess.DEVNULL, check=True, timeout=15,
        env=env,
    ).stdout
    event, = [json.loads(line) for line in output.splitlines() if line.strip()]
    subprocess.run(["nak", "verify"], input=json.dumps(event), capture_output=True,
                   text=True, check=True, timeout=5, env=env)
    digest = hashlib.sha256(index.read_bytes()).hexdigest()
    names = [tag for tag in event["tags"] if tag[0] == "d"]
    files = [tag[2] for tag in event["tags"] if tag[:2] == ["path", "/index.html"]]
    if (event["kind"] != 35128 or event["id"] != event_id or event["pubkey"] != author
            or names != [["d", name]] or files != [digest]):
        raise ValueError("manifest does not match")


if __name__ == "__main__":
    try:
        expected = preview(os.environ.get("CI_COMMIT_SHORT_SHA", ""))
        if sys.argv[1:] == ["name"]:
            print(expected)
        elif len(sys.argv) == 7 and sys.argv[1:3] == ["check", expected]:
            verify(*sys.argv[2:6], Path(sys.argv[6]))
        else:
            raise ValueError("invalid command")
    except (ValueError, OSError, subprocess.SubprocessError, TypeError, KeyError, IndexError):
        sys.exit("Preview identity or destination verification failed.")
