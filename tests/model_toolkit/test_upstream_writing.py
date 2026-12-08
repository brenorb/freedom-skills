"""Require upstream writing to stay unchanged except for recorded package paths."""
import hashlib
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
RECORDS = json.loads((Path(__file__).with_name("upstream_writing.json")).read_text(encoding="utf-8"))


def normalized(text):
    return "\n".join(line.rstrip() for line in text.splitlines()).strip() + "\n"


@pytest.mark.parametrize("record", RECORDS, ids=lambda r: r["path"])
def test_upstream_writing_is_preserved(record):
    text = (ROOT / record["path"]).read_text(encoding="utf-8")
    if record["skill_body"]:
        text = text.split("---", 2)[2]
    for substitution in reversed(record["path_substitutions"]):
        assert substitution["packaged"] in text, record["path"]
        text = text.replace(substitution["packaged"], substitution["upstream"])
    actual = hashlib.sha256(normalized(text).encode("utf-8")).hexdigest()
    assert actual == record["upstream_sha256"], (
        f'{record["path"]} differs from {record["source"]} beyond the recorded package paths'
    )
