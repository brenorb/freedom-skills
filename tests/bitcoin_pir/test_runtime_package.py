"""Exercise the installable skill outside the repository working directory."""

import json
from pathlib import Path
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[2]


def test_installed_helper_and_local_references_work_without_repository_context(tmp_path):
    destination = tmp_path / "installed-skill"
    build = subprocess.run(
        [sys.executable, str(ROOT / "benchmarks/harness/package.py"),
         str(ROOT / "skills/bitcoin-pir"), str(destination)],
        capture_output=True, text=True, check=True,
    )
    manifest = json.loads(build.stdout)
    assert "scripts/query_addresses.py" in manifest["files"]
    assert not (destination / "tests").exists()

    for document in destination.rglob("*.md"):
        for target in re.findall(r"\]\(([^)]+)\)", document.read_text()):
            if "://" not in target and not target.startswith("#"):
                assert (document.parent / target.split("#", 1)[0]).is_file(), target

    # Unsupported input must be rejected before cloning or contacting providers.
    result = subprocess.run(
        [sys.executable, str(destination / "scripts/query_addresses.py"),
         "--upstream-dir", str(tmp_path / "must-not-be-created"), "a" * 64],
        cwd=tmp_path, capture_output=True, text=True,
    )
    assert result.returncode == 2
    assert json.loads(result.stdout)["error"] == "unsupported_lookup"
    assert not (tmp_path / "must-not-be-created").exists()
