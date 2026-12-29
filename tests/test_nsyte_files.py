"""Offline approval model for an unreleased workflow. No CLI calls."""
from unittest.mock import Mock

import pytest


def simulate_removal(paths, manifest, approved, current, remove):
    if not paths or len(set(paths)) != len(paths) or approved != (current, tuple(paths)):
        raise ValueError("missing scope or fresh authorization")
    for path in paths:
        if (path not in manifest or not path.startswith("/") or "%" in path
                or "\\\\" in path or any(x in ("", ".", "..") for x in path.split("/")[1:])):
            raise ValueError("expected exact files")
    kept = {p: h for p, h in manifest.items() if p not in paths}
    candidates = {manifest[p] for p in paths} - set(kept.values())
    remove(kept)
    return candidates


SCOPE = ("owner", "fixture", "signed-id", ("wss://relay.invalid",), ("https://blob.invalid",))
MANIFEST = {"/old": "shared", "/keep": "shared", "/extra": "unique"}


@pytest.mark.parametrize("paths", [[], [""], ["/"], ["."], ["old"], ["/old/"],
                                   ["/old", "/old"], ["/missing"], ["/old", "/missing"]])
def test_no_write(paths):
    writer = Mock()
    with pytest.raises(ValueError):
        simulate_removal(paths, MANIFEST, (SCOPE, tuple(paths)), SCOPE, writer)
    writer.assert_not_called()


@pytest.mark.parametrize("approval", [None, (SCOPE, ("/keep",)), (SCOPE[:-1], ("/old",))])
def test_separate_consent(approval):
    writer = Mock()
    with pytest.raises(ValueError):
        simulate_removal(["/old"], MANIFEST, approval, SCOPE, writer)
    writer.assert_not_called()


def test_exact_removal_only():
    writer = Mock()
    paths = ("/old", "/extra")
    assert simulate_removal(paths, MANIFEST, (SCOPE, paths), SCOPE, writer) == {"unique"}
    writer.assert_called_once_with({"/keep": "shared"})
