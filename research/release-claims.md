# Offline release claims

Pass a list of Release objects, signed JSON notes and an explicit list of
reviewer public keys (hex) to catalog in [release_claims.py](release_claims.py).
Supply the observation time as Unix seconds. The result contains every release,
including those with no highlighted claims. Render the returned claim, full key,
UTC date, version and commit beside the corresponding release.

This experiment accepts [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)
kind 1 notes with empty tags and exactly the JSON produced by preview. The
JSON format is local to this prototype. Match the catalog's exact GitHub URL,
skill path, full commit, version and optional SHA-256 of the complete installable
bundle. Adding a digest changes the subject. A signature attributes a statement
to a key. It proves neither installation nor safety.

Keep installed, use and recommend independent. For each author, subject and
claim use the latest valid note at observation time, breaking ties by lowest
event ID. To retract, sign the same claim with withdrawn set to true at a later
second. A still later active note restores it. This rule affects readers with
the full history. Relays may omit notes or retain old copies indefinitely.

The prototype has no relay, signer, install hook, scoring system or installation
action. Show the exact content and signer for approval before any future signing
flow. Publication to named relays requires a separate decision. Public notes can
reveal the author's installed software.

Run the fixtures with generated identities from the repository root.

    uv run --with nostr-sdk==0.45.2 --with pytest python -m pytest tests/release_claims
