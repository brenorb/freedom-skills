"""Offline catalog projection. Accept only signed notes for exact releases."""

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone

from nostr_sdk import Event, NostrSdkError

FORMAT = "freedom-skills/release-claim/v1"
CLAIMS = ("installed", "use", "recommend")


@dataclass(frozen=True)
class Release:
    repository: str
    path: str
    revision: str
    version: str
    bundle_sha256: str | None = None

    def __post_init__(self):
        if not (re.fullmatch(r"https://github\.com/[A-Za-z0-9-]+/[\w.-]+", self.repository)
                and self.repository.split("/")[-1] not in {".", ".."}
                and re.fullmatch(r"skills/[a-z0-9][a-z0-9-]*", self.path)
                and re.fullmatch("[0-9a-f]{40}", self.revision)
                and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.+_-]*", self.version)
                and (self.bundle_sha256 is None
                     or re.fullmatch("[0-9a-f]{64}", self.bundle_sha256))):
            raise ValueError("Invalid release identity")


def preview(release, claim, *, withdrawn=False):
    """Return the exact note content. No signer or transport is invoked."""
    if claim not in CLAIMS or type(withdrawn) is not bool:
        raise ValueError("Invalid claim")
    return json.dumps(dict(format=FORMAT, release=vars(release), claim=claim,
                           withdrawn=withdrawn), sort_keys=True, separators=(",", ":"))


def catalog(releases, notes=(), *, reviewers=(), now):
    """Project locally supplied Nostr event JSON onto the reader's entire catalog."""
    rows = {release: [] for release in releases}
    if not reviewers:
        return rows
    subjects = {preview(release, claim, withdrawn=withdrawn): (release, claim, withdrawn)
                for release in rows for claim in CLAIMS for withdrawn in (False, True)}
    latest = {}
    for raw in notes:
        try:
            if not isinstance(raw, str) or len(raw) > 8192:
                continue
            event = Event.from_json(raw)
            if not event.verify():
                continue
            # Use only the SDK's verified representation, never unsigned input fields.
            note = json.loads(event.as_json())
            author = note["pubkey"]
            ts = note["created_at"]
            if (author not in reviewers or note["kind"] != 1 or note["tags"]
                    or not 0 <= ts <= now or note["content"] not in subjects):
                continue
            release, claim, withdrawn = subjects[note["content"]]
            date = datetime.fromtimestamp(ts, timezone.utc).isoformat()
        except (NostrSdkError, ValueError, OverflowError, OSError):
            continue
        key = release, author, claim
        order = -ts, note["id"]
        if key not in latest or order < latest[key][0]:
            latest[key] = order, withdrawn, date
    for (release, author, claim), (_, withdrawn, date) in latest.items():
        if not withdrawn:
            rows[release].append(dict(claim=claim, reviewer=author, date=date,
                                      version=release.version, revision=release.revision))
    return rows
