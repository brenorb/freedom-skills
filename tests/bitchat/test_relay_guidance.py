from pathlib import Path


def test_rotation_guidance():
    text = (Path(__file__).resolve().parents[2] / "skills/bitchat/SKILL.md").read_text()
    assert "bbf0e3080eb52658202a8e28e9562159609a27a7" in text
    assert "Only relay.primal.net overlaps" in text
    assert "Leave both untouched" in text
    assert "Never retry directly" in " ".join(text.split())
    assert "Never request the state file" in text
