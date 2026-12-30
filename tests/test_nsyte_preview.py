from pathlib import Path
import hashlib
import json
import runpy
import subprocess
from unittest.mock import patch

import pytest

api = runpy.run_path(str(Path(__file__).parents[1] / "skills/nsyte-ci/verify_preview.py"))


@pytest.mark.parametrize("value", ["", "p-", "preview-deadbeef", "DEADBEEF", "deadbeef0"])
def test_name(value):
    assert api["preview"]("deadbeef") == "p-deadbeef"
    with pytest.raises(ValueError):
        api["preview"](value)


def test_relay(tmp_path):
    file = tmp_path / "index.html"
    file.write_bytes(b"page")
    author, eid = "a" * 64, "e" * 64
    name = "p-deadbeef"
    args = (name, "wss://relay.example", author, eid, file)
    path = ["path", "/index.html", hashlib.sha256(b"page").hexdigest()]
    event = dict(kind=35128, pubkey=author, id=eid, tags=[["d", name], path])
    with patch("subprocess.run") as run:
        run.return_value.stdout = json.dumps(event)
        api["verify"](*args)
        assert run.call_args_list[0].args[0][-1] == args[1]
        assert run.call_args_list[1].args[0] == ["nak", "verify"]
        for bad in [dict(kind=15128), dict(id=author), dict(pubkey=eid),
                    dict(tags=[["d", name]]), dict(tags=[["d", name], path, path]),
                    dict(tags=[["d", name], ["path", "/index.html", eid]])]:
            run.return_value.stdout = json.dumps({**event, **bad})
            with pytest.raises(ValueError):
                api["verify"](*args)
        for raw in ["", (json.dumps(event) + "\n") * 2]:
            run.return_value.stdout = raw
            with pytest.raises(ValueError):
                api["verify"](*args)
        run.side_effect = subprocess.TimeoutExpired("nak", 15)
        with pytest.raises(subprocess.TimeoutExpired):
            api["verify"](*args)


def test_documented_manifest_id():
    guide = (Path(__file__).parents[1] / "skills/nsyte-ci/SKILL.md").read_text()
    line = next(l for l in guide.splitlines() if l.startswith('manifest_id="$(printf'))
    digest = "b" * 64
    result = subprocess.run(["bash", "-c", line + '\necho "$manifest_id"'],
                            env={"deploy_output": "Event ID: " + digest, "PATH": "/usr/bin:/bin"},
                            text=True, capture_output=True, check=True)
    assert result.stdout.strip() == digest
    assert 'skip_secrets_scan: "false"' in guide
    assert 'preview-${CI_COMMIT_SHORT_SHA}' not in guide
