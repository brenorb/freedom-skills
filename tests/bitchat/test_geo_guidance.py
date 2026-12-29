from pathlib import Path


def test_geo_guard_precedes_send():
    text = (Path(__file__).resolve().parents[2] / "skills/bitchat/SKILL.md").read_text()
    section = text.split("## Geohash DMs and location notes")[1].split("bitchat geo dm send")[0]
    assert "4f010634a3c37866cb726c34005245a6ff16226e" in section
    assert "automatic receipts" in section
    assert "Addressed favorites still carry mesh IDs" in section
    assert "Stop if the installed build cannot be verified" in section
