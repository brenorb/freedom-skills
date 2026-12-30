"""Keep install examples aligned with the reviewed module and catalog."""

from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[2]


def test_pinned_local_install():
    skill = (ROOT / "skills/nihao/SKILL.md").read_text(encoding="utf-8")
    card = yaml.safe_load((ROOT / "site/catalog/skills/nihao.yaml").read_text(encoding="utf-8"))
    release = card["version_source"]["tool"]
    build = skill.split("## Build and verify")[1].split("## Identity setup")[0]
    assert f"go install github.com/dergigi/nihao@v{release}" in build
    assert "GOTOOLCHAIN=local go version" in build
    assert "1.25" in build and "1.25" in card["needs"]
    assert "go env -w" not in build
    assert "@latest" not in skill
    assert "--bot" not in build
