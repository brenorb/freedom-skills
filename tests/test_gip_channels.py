"""Validate v3 argv without contacting peers."""
from pathlib import Path
import shutil
import subprocess
import tempfile

SKILL = Path(__file__).resolve().parents[1] / "skills/gip-transport"


def test_fixed_version_examples():
    for path in SKILL.rglob("*.md"):
        for line in path.read_text().splitlines():
            assert not line.startswith(("git clone ", "git fetch ", "git push ", "gip seed", "command -v bare"))
    doc = (SKILL / "SKILL.md").read_text()
    assert "gip --no-updates seed" in doc
    assert "GIP_NO_UPDATES=1 git fetch origin" in doc


def test_runtime_discovery():
    with tempfile.TemporaryDirectory() as d:
        env = {"HOME": d, "PATH": d, "GIP_NO_UPDATES": "1"}
        for name in ("gip", "git-remote-git+pear"):
            path = Path(d) / name
            path.write_text("#!/usr/bin/env node\n")
            path.chmod(0o700)
            assert shutil.which(name, path=d)
            assert subprocess.run([name, "--version"], env=env).returncode != 0
        stub = Path(d) / "node"
        stub.write_text('#!/bin/sh\nshift\ncase "$GIP_NO_UPDATES:$*" in\n'
                        '"1:--version") echo "gip v3.0.0";;\n'
                        '"1:--no-updates list --json") echo "[]";;\n'
                        '*) exit 2;; esac\n')
        stub.chmod(0o700)
        for channel in ("npm", "standalone"):
            if channel == "standalone":
                stub.rename(Path(d) / "runtime")
                (Path(d) / "gip").write_text('#!/bin/sh\nexec "$HOME/runtime" "$0" "$@"\n')
            assert shutil.which("bare", path=d) is None
            for args, expected in [(["--version"], "gip v3.0.0"),
                                   (["--no-updates", "list", "--json"], "[]")]:
                assert subprocess.check_output(["gip", *args], env=env, text=True).strip() == expected
