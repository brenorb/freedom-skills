"""Dry-run contracts for nostr-cli v1.8.7; no real accounts or public relays."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

import pytest

NOSTR = os.environ.get("NOSTR_BIN") or shutil.which("nostr")
pytestmark = pytest.mark.skipif(NOSTR is None, reason="needs nostr or NOSTR_BIN")


@pytest.fixture
def cli(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    env = {"HOME": str(home), "PATH": os.environ["PATH"], "TZ": "UTC", "NO_COLOR": "1",
           "NO_PROXY": "127.0.0.1"}

    def run(*args, error=None):
        result = subprocess.run([NOSTR, *args], env=env, cwd=tmp_path,
                                stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=15)
        if error:
            assert result.returncode != 0 and error in result.stderr
            return None
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout) if "--json" in args else None

    run("login", "--new")
    accounts = home / ".nostr" / "accounts"
    first = next(accounts.iterdir()).name
    run("login", "--new")
    second = next(p.name for p in accounts.iterdir() if p.name != first)
    # Even if a command queries a relay, it can only reach loopback.
    for path in accounts.iterdir():
        (path / "relays.json").write_text('["ws://127.0.0.1:9"]')
    return run, first, second


def article(tmp_path, key=None, value=None):
    date = f'{key}: "{value}"\n' if key else ""
    path = tmp_path / "article.md"
    path.write_text(f"---\ntitle: Test\n{date}---\nSynthetic article.\n")
    return str(path)


def date_tag(event):
    assert event["kind"] == 30023
    return int(next(tag[1] for tag in event["tags"] if tag[0] == "published_at"))


def timestamp(date):
    return int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp())


@pytest.mark.parametrize(("key", "flag", "expected"), [
    ("published_at", None, "2026-01-10"),
    ("date", None, "2026-01-10"),
    ("published_at", "2026-01-15", "2026-01-15"),
])
def test_publication_date_precedence(cli, tmp_path, key, flag, expected):
    run, first, _ = cli
    args = ["post", "-f", article(tmp_path, key, "2026-01-10"),
            "--account", first, "--dry-run", "--json"]
    if flag:
        args += ["--published-at", flag]
    assert date_tag(run(*args)) == timestamp(expected)


def test_publication_date_defaults_to_now(cli, tmp_path):
    run, first, _ = cli
    start = int(time.time())
    event = run("post", "-f", article(tmp_path), "--account", first, "--dry-run", "--json")
    assert start <= date_tag(event) <= int(time.time())


@pytest.mark.parametrize("from_flag", [False, True])
def test_invalid_publication_date_fails(cli, tmp_path, from_flag):
    run, first, _ = cli
    path = article(tmp_path) if from_flag else article(tmp_path, "date", "bad-date")
    args = ["post", "-f", path, "--account", first, "--dry-run", "--json"]
    if from_flag:
        args += ["--published-at", "bad-date"]
    run(*args, error="invalid published date")


def test_publication_date_rejected_for_short_note(cli):
    run, first, _ = cli
    run("post", "Synthetic", "--published-at", "2026-01-15", "--account", first,
        "--dry-run", "--json", error="only applies to long-form")


def test_public_feedback_uses_selected_sender(cli):
    run, first, second = cli
    expected_sender = run("post", "Synthetic", "--account", first, "--dry-run", "--json")["pubkey"]
    feedback = run("feedback", "Synthetic feedback", "--account", first, "--dry-run", "--json")
    other = run("feedback", "Synthetic feedback", "--account", second, "--dry-run", "--json")
    assert feedback["kind"] == 1
    assert feedback["pubkey"] == expected_sender != other["pubkey"]
    assert ["t", "nostrcli"] in feedback["tags"]
    assert any(tag[0] == "p" and len(tag[1]) == 64 for tag in feedback["tags"])
    assert feedback["content"] == (
        "nostr:npub1rxavy4r7n4y4h3gr97teeqnpj7627gxna8kq4439myqwwkt09yhqyuj3mn Synthetic feedback"
    )
