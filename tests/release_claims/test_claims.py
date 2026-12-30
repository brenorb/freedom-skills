from dataclasses import replace

import pytest
from nostr_sdk import EventBuilder, Keys, Kind, Timestamp

from research.release_claims import Release, catalog, preview

A = Release("https://github.com/example/catalog", "skills/sample", "1" * 40, "1.0")
B = replace(A, revision="2" * 40)


def note(keys, claim, ts=20, withdrawn=False, kind=1):
    builder = EventBuilder(Kind(kind), preview(A, claim, withdrawn=withdrawn))
    return builder.custom_created_at(Timestamp.from_secs(ts)).finalize(keys).as_json()


def test_catalog_is_complete_and_opt_in():
    a, b = Keys.generate(), Keys.generate()
    notes = [note(a, "installed"), note(b, "recommend")]
    assert catalog([A, B], notes, now=30) == {A: [], B: []}
    for key, claim in [(a, "installed"), (b, "recommend")]:
        reviewer = key.public_key().to_hex()
        rows = catalog([A, B], notes, reviewers=[reviewer], now=30)
        assert rows[B] == []
        assert rows[A] == [dict(claim=claim, reviewer=reviewer, version="1.0",
                                revision=A.revision, date="1970-01-01T00:00:20+00:00")]


def test_subject_and_signature_must_match():
    a, b = Keys.generate(), Keys.generate()
    trusted = [a.public_key().to_hex()]
    raw = note(a, "use")
    tampered = [raw.replace("use", "recommend"),
                raw.replace(trusted[0], b.public_key().to_hex())]
    invalid = [r for r in tampered if r != raw]
    assert len(invalid) >= 2
    invalid += ["bad", "{}", note(a, "use", kind=2), note(a, "use", ts=40)]
    assert catalog([A], invalid, reviewers=trusted, now=30)[A] == []
    for other in (B, replace(A, path="skills/other"), replace(A, version="2.0"),
                  replace(A, bundle_sha256="b" * 64)):
        assert not catalog([other], [raw], reviewers=trusted, now=30)[other]
    with pytest.raises(ValueError):
        replace(A, revision="main")


def test_withdrawal_is_scoped_and_order_independent():
    a, b = Keys.generate(), Keys.generate()
    notes = [note(a, "use"), note(a, "recommend"), note(b, "recommend"),
             note(a, "recommend", ts=21, withdrawn=True)]
    trusted = [k.public_key().to_hex() for k in (a, b)]
    rows = catalog([A], reversed(notes + notes), reviewers=trusted, now=30)
    assert sorted((r["claim"], r["reviewer"]) for r in rows[A]) == [
        ("recommend", trusted[1]), ("use", trusted[0])]
