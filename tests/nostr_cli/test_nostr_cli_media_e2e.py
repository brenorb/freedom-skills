"""End-to-end tests for posting images and video with the nostr-cli skill.

The media workflow in skills/nostr-cli/SKILL.md hands uploads to the blossom-cli
skill. These tests run the documented upload command (`uvx blossom-cli`) against
a local Blossom server, then run the documented `nostr post` command with the
real `nostr` binary in `--dry-run` mode and check the signed event it prints.

Nothing is published: `--dry-run` signs without contacting relays, and every
account lives in a temporary HOME.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
NOSTR_SKILL = ROOT / "skills" / "nostr-cli" / "SKILL.md"
BLOSSOM_SKILL = ROOT / "skills" / "blossom-cli" / "SKILL.md"
MEDIA_SECTION = "Images and video"

sys.path.insert(0, str(ROOT / "tests" / "blossom_cli"))
from blossom_server import BlossomTestServer  # noqa: E402

NOSTR = os.environ.get("NOSTR_BIN") or shutil.which("nostr")

needs_tools = pytest.mark.skipif(
    NOSTR is None or shutil.which("uvx") is None,
    reason="needs the nostr binary (or NOSTR_BIN) and uvx",
)

# Minimal file headers so blossom-cli sends a real content type.
PNG_HEADER = bytes.fromhex("89504e470d0a1a0a0000000d49484452")
MP4_HEADER = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"


# --- SKILL.md extraction ------------------------------------------------------


def sections(skill: Path) -> dict[str, str]:
    """Map each `## Heading` to its body text."""
    result: dict[str, str] = {}
    current = ""
    for part in re.split(r"(?m)^(## .+)$", skill.read_text()):
        if part.startswith("## "):
            current = part[3:].strip()
        else:
            result[current] = result.get(current, "") + part
    return result


def bash_commands(skill: Path, section: str) -> list[str]:
    """Return the commands in a section's bash blocks, with line continuations joined."""
    blocks = re.findall(r"```bash\n(.*?)```", sections(skill)[section], flags=re.S)
    return [line.strip() for block in blocks for line in block.replace("\\\n", " ").splitlines() if line.strip()]


def media_post_command(account: str) -> str:
    commands = bash_commands(NOSTR_SKILL, MEDIA_SECTION)
    assert len(commands) == 1, commands
    return commands[0].replace("--account bot-account", f'--account "{account}"')


def blossom_upload_command() -> str:
    commands = [c for c in bash_commands(BLOSSOM_SKILL, "Upload") if " upload " in f" {c} "]
    assert len(commands) == 1, commands
    return commands[0].replace('"/absolute/path/to/file"', '"$INPUT_FILE"')


# --- Static checks ----------------------------------------------------------


def test_media_section_delegates_uploads_to_blossom_skill() -> None:
    body = sections(NOSTR_SKILL)[MEDIA_SECTION]
    assert "`blossom-cli` skill" in body
    assert BLOSSOM_SKILL.exists()
    # The upload itself is the blossom skill's job; nostr-cli must not grow its own upload command.
    assert "blossom-cli" not in "\n".join(bash_commands(NOSTR_SKILL, MEDIA_SECTION))


def test_media_post_is_a_dry_run_with_explicit_account_and_imeta() -> None:
    command = media_post_command("bot")
    assert command.startswith("nostr post ")
    assert "--dry-run" in command and "--json" in command and "--account" in command
    assert "imeta=" in command
    for field in ("url $MEDIA_URL", "m $MEDIA_TYPE", "x $MEDIA_SHA256", "size $MEDIA_SIZE"):
        assert field in command


def test_description_and_defaults_point_to_blossom() -> None:
    text = NOSTR_SKILL.read_text()
    frontmatter = text.split("---", 2)[1]
    assert "blossom-cli" in frontmatter
    assert "blossom-cli" in sections(NOSTR_SKILL)["Defaults"]


# --- Fixtures -----------------------------------------------------------------


@pytest.fixture(scope="module")
def blossom_secret() -> str:
    out = subprocess.run(["uvx", "-q", "blossom-cli", "keygen"], capture_output=True, text=True, check=True).stdout
    return dict(line.split(":", 1) for line in out.splitlines() if ":" in line)["Secret key (hex)"].strip()


@pytest.fixture
def nostr_env(tmp_path: Path) -> dict[str, str]:
    """A temporary HOME with one fresh nostr account."""
    env = {**os.environ, "HOME": str(tmp_path / "home"), "NO_COLOR": "1"}
    Path(env["HOME"]).mkdir()
    subprocess.run([NOSTR, "login", "--new"], env=env, stdin=subprocess.DEVNULL, capture_output=True, check=True)
    accounts = json.loads(subprocess.run([NOSTR, "accounts", "--json"], env=env, capture_output=True, text=True, check=True).stdout)
    env["NOSTR_ACCOUNT"] = accounts[0]["npub"]
    # Make the skill's literal `nostr` resolve to the binary under test.
    env["PATH"] = f"{Path(NOSTR).parent}{os.pathsep}{env['PATH']}"
    return env


@pytest.fixture
def blossom():
    with BlossomTestServer() as server:
        yield server


def upload(server: BlossomTestServer, path: Path, secret: str) -> dict:
    result = subprocess.run(
        ["bash", "-c", blossom_upload_command()],
        env={**os.environ, "BLOSSOM_SERVER": server.url, "BLOSSOM_SECRET_KEY": secret, "INPUT_FILE": str(path)},
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr
    descriptor = json.loads(result.stdout)
    assert descriptor["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
    return descriptor


def event_id(event: dict) -> str:
    serialized = json.dumps(
        [0, event["pubkey"], event["created_at"], event["kind"], event["tags"], event["content"]],
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(serialized.encode()).hexdigest()


def dry_run(args: list[str] | str, env: dict[str, str]) -> dict:
    cmd = ["bash", "-c", args] if isinstance(args, str) else [NOSTR, *args]
    result = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    event = json.loads(result.stdout)
    assert event["id"] == event_id(event)
    assert re.fullmatch(r"[0-9a-f]{128}", event["sig"])
    return event


# --- End-to-end ------------------------------------------------------------------


@needs_tools
@pytest.mark.parametrize(
    ("name", "header", "content_type"),
    [("sunset.png", PNG_HEADER, "image/png"), ("clip.mp4", MP4_HEADER, "video/mp4")],
    ids=["image", "video"],
)
def test_skill_posts_uploaded_media_with_imeta(tmp_path, blossom, blossom_secret, nostr_env, name, header, content_type):
    media = tmp_path / name
    media.write_bytes(header + os.urandom(64))
    descriptor = upload(blossom, media, blossom_secret)
    assert descriptor["type"] == content_type
    assert descriptor["sha256"] in blossom.blobs

    env = {
        **nostr_env,
        "MEDIA_URL": descriptor["url"],
        "MEDIA_SHA256": descriptor["sha256"],
        "MEDIA_SIZE": str(descriptor["size"]),
        "MEDIA_TYPE": descriptor["type"],
    }
    event = dry_run(media_post_command(nostr_env["NOSTR_ACCOUNT"]), env)

    assert event["kind"] == 1
    assert descriptor["url"] in event["content"]
    assert event["tags"] == [
        [
            "imeta",
            f"url {descriptor['url']}",
            f"m {content_type}",
            f"x {descriptor['sha256']}",
            f"size {descriptor['size']}",
        ]
    ]


@needs_tools
def test_multiple_media_get_one_imeta_each(tmp_path, blossom, blossom_secret, nostr_env):
    descriptors = []
    for name, header in (("a.png", PNG_HEADER), ("b.mp4", MP4_HEADER)):
        path = tmp_path / name
        path.write_bytes(header + os.urandom(64))
        descriptors.append(upload(blossom, path, blossom_secret))

    args = ["post", "Two files " + " ".join(d["url"] for d in descriptors)]
    for d in descriptors:
        args += ["--tag", f"imeta=url {d['url']};m {d['type']};x {d['sha256']};size {d['size']}"]
    event = dry_run([*args, "--account", nostr_env["NOSTR_ACCOUNT"], "--dry-run", "--json"], nostr_env)

    imeta = [tag for tag in event["tags"] if tag[0] == "imeta"]
    assert [tag[1] for tag in imeta] == [f"url {d['url']}" for d in descriptors]
    assert [tag[3] for tag in imeta] == [f"x {d['sha256']}" for d in descriptors]


@needs_tools
def test_long_form_header_image_uses_uploaded_url(tmp_path, blossom, blossom_secret, nostr_env):
    image = tmp_path / "header.png"
    image.write_bytes(PNG_HEADER + os.urandom(64))
    descriptor = upload(blossom, image, blossom_secret)
    article = tmp_path / "article.md"
    article.write_text("# Hello\n\nBody text.\n")

    event = dry_run(
        ["post", "-f", str(article), "--title", "Hello", "--image", descriptor["url"],
         "--account", nostr_env["NOSTR_ACCOUNT"], "--dry-run", "--json"],
        nostr_env,
    )

    assert event["kind"] == 30023
    assert ["image", descriptor["url"]] in event["tags"]


@needs_tools
@pytest.mark.parametrize(("field", "flag", "expected"), [
    ("date", [], "1704067200"),
    ("published_at", [], "1704067200"),
    ("date", ["--published-at", "2024-01-15"], "1705276800"),
    (None, [], None),
])
def test_article_date(tmp_path, nostr_env, field, flag, expected):
    article = tmp_path / "edição especial.md"
    frontmatter = f"{field}: 1704067200\n" if field else ""
    article.write_text(f"---\ntitle: Fixture\n{frontmatter}---\nArticle body", encoding="utf-8")
    event = dry_run(["post", "-f", str(article), *flag, "--account", nostr_env["NOSTR_ACCOUNT"],
                     "--dry-run", "--json"], nostr_env)
    assert event["kind"] == 30023
    dates = [t[1] for t in event["tags"] if t[0] == "published_at"]
    if expected is None:
        assert len(dates) == 1 and abs(int(dates[0]) - event["created_at"]) <= 1
    else:
        assert dates == [expected]


@needs_tools
def test_date_errors_before_publication(tmp_path, nostr_env):
    article = tmp_path / "invalid.md"
    article.write_text("---\ntitle: Fixture\ndate: invalid\n---\nBody", encoding="utf-8")
    for args in [["-f", str(article)], ["plain note", "--published-at", "2024-01-15"]]:
        result = subprocess.run(
            [NOSTR, "post", *args, "--account", nostr_env["NOSTR_ACCOUNT"], "--dry-run", "--json"],
            capture_output=True, env=nostr_env, text=True, timeout=15,
        )
        assert result.returncode != 0
        assert "publish" in (result.stderr + result.stdout).lower()


@needs_tools
def test_public_feedback_uses_selected_sender(nostr_env):
    sender = nostr_env["NOSTR_ACCOUNT"]
    flags = ["--account", sender, "--dry-run", "--json"]
    original = dry_run(["post", "fixture", *flags], nostr_env)
    subprocess.run([NOSTR, "login", "--new"], env=nostr_env, stdin=subprocess.DEVNULL,
                   capture_output=True, check=True, timeout=15)
    feedback = dry_run(["feedback", "Please add a date preview", *flags], nostr_env)
    assert feedback["pubkey"] == original["pubkey"]
    assert feedback["kind"] == 1
    project = "npub1rxavy4r7n4y4h3gr97teeqnpj7627gxna8kq4439myqwwkt09yhqyuj3mn"
    assert feedback["content"] == f"nostr:{project} Please add a date preview"
    assert ["t", "nostrcli"] in feedback["tags"]
    assert any(t[0] == "p" for t in feedback["tags"])
