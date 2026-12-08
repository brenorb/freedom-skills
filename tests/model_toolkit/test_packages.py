"""Installed-package tests: no GPUs, model downloads, credentials or external APIs."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
PACKAGES = sorted((ROOT / "skills").glob("model-toolkit-*"))
PACKAGES.append(ROOT / "skills/dgx-spark-fleet")


def run(script, *args, cwd, env=None):
    return subprocess.run(
        [sys.executable, str(script), *map(str, args)],
        cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8",
    )


@pytest.mark.parametrize("package", PACKAGES, ids=lambda p: p.name)
def test_installed_bundle_has_local_resources_and_valid_metadata(package, tmp_path):
    installed = tmp_path / "installed skills é" / package.name
    shutil.copytree(package, installed)
    header = yaml.safe_load((installed / "SKILL.md").read_text(encoding="utf-8").split("---", 2)[1])
    assert header["name"] == package.name
    assert header["license"] == "MIT"
    assert isinstance(header["metadata"]["version"], str)
    assert all(isinstance(k, str) and isinstance(v, str) and v for k, v in header["metadata"].items())
    assert re.fullmatch(r"https://github\.com/[^/]+/[^/]+", header["metadata"]["repository"])
    for doc in installed.rglob("*.md"):
        for target in re.findall(r"\[[^\]]*\]\(([^)]+)\)", doc.read_text(encoding="utf-8")):
            if re.match(r"\w+://|#", target):
                continue
            assert (doc.parent / target.split("#")[0]).exists(), (doc, target)
    work = tmp_path / "user workspace 文"
    work.mkdir()
    for script in installed.glob("scripts/**/*.py"):
        if script.name == "common.py":
            continue
        result = run(script, "--help", cwd=work)
        assert result.returncode == 0, result.stderr


def test_dependency_fetch_is_pinned_cached_and_rejects_dirty_checkout(tmp_path):
    installed = tmp_path / "skill é"
    shutil.copytree(ROOT / "skills/model-toolkit-exl3-quantization", installed)
    upstream = tmp_path / "local upstream 文"
    upstream.mkdir()
    subprocess.run(["git", "init", str(upstream)], check=True, capture_output=True)
    (upstream / "identity.txt").write_text("original", encoding="utf-8")
    subprocess.run(["git", "-C", str(upstream), "add", "."], check=True)
    subprocess.run(
        ["git", "-C", str(upstream), "-c", "user.name=Fixture",
         "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false",
         "commit", "-m", "fixture"], check=True, capture_output=True,
    )
    commit = subprocess.check_output(["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True).strip()
    pins = {"exllamav3": {"url": upstream.as_uri(), "commit": commit}}
    (installed / "scripts/upstreams.json").write_text(json.dumps(pins), encoding="utf-8")
    cache = tmp_path / "external cache 文"
    env = dict(os.environ, MODEL_TOOLKIT_CACHE=str(cache), PYTHONIOENCODING="cp1252")
    fetch = installed / "scripts/fetch_upstream.py"
    result = run(fetch, "exllamav3", cwd=tmp_path, env=env)
    assert result.returncode == 0, result.stderr
    checkout = Path(result.stdout.strip())
    assert checkout == cache / ".external/exllamav3"
    assert not (installed / ".external").exists()
    (checkout / "identity.txt").write_text("changed", encoding="utf-8")
    result = run(fetch, "exllamav3", cwd=tmp_path, env=env)
    assert result.returncode != 0
    assert "tracked source modifications" in result.stderr


def test_workspace_paths_survive_dependency_working_directory(tmp_path):
    workspace = tmp_path / "project 文"
    workspace.mkdir()
    cache = tmp_path / "cache é"
    env = dict(os.environ, MODEL_TOOLKIT_CACHE=str(cache))
    deep = ROOT / "skills/model-toolkit-deep-swe/scripts/deep-swe/run.py"
    result = run(deep, "--model", "openai/toy", "--jobs-dir", "results", "--dry-run", cwd=workspace, env=env)
    assert result.returncode == 0, result.stderr
    assert str(workspace / "results") in result.stdout
    model = workspace / "local model"
    model.mkdir()
    reap = ROOT / "skills/model-toolkit-reap-observation/scripts/reap-observation/run.py"
    result = run(reap, "--model", "local model", "--name", "pilot.pt", "--dry-run", cwd=workspace, env=env)
    assert result.returncode == 0, result.stderr
    assert str(model) in result.stdout


def test_utf8_evidence_roundtrip_and_extra_file_detection(tmp_path):
    root = tmp_path / "results é"
    root.mkdir()
    (root / "模型.txt").write_text("source 文", encoding="utf-8")
    script = ROOT / "skills/model-toolkit-evidence/scripts/evidence/seal_evidence.py"
    assert run(script, root, cwd=tmp_path).returncode == 0
    assert run(script, root, "--verify", cwd=tmp_path).returncode == 0
    (root / "unexpected.txt").write_text("extra", encoding="utf-8")
    result = run(script, root, "--verify", cwd=tmp_path)
    assert result.returncode == 1
    assert "extra: unexpected.txt" in result.stdout
