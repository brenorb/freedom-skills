---
name: amber-signing
description: Request and verify a specific Nostr event signature through the official Amber CLI and an existing user-controlled NIP-46 connection. Use for sign-only requests on behalf of a Nostr identity, not publishing, key export, approvals automation, or Bitcoin transaction signing.
license: MIT
metadata:
  version: "0.1.0"
  repository: "https://github.com/greenart7c3/Amber"
  upstream-revision: "c627c4665b005f266b790c783129a518345ea28d"
---

# Sign a Nostr event with Amber

Use the official [Amber CLI](https://github.com/greenart7c3/Amber/blob/c627c4665b005f266b790c783129a518345ea28d/cli/README.md) for NIP-46 from a computer. NIP-55 is an Android app integration, not a desktop CLI. Amber holds the account key and controls approval. The agent never needs the user's nsec, session file, pairing secret or PIN.

1. For the requested action, prepare one unsigned JSON object containing exactly `kind`, `created_at` (an explicit positive Unix timestamp), `tags`, and `content`. Use only an explicit user-approved Amber profile and expected 64-hex account public key. Never infer it from the bunker connection key or fall back to a default profile.
2. Run the bundled guard with Python 3, replacing `<skill-dir>` with this installed skill's directory. Without `--approved-id` this is a local-only preview, and does not start Amber:
   ```sh
   python3 "<skill-dir>/scripts/amber_sign.py" --profile "<profile>" --pubkey "<account-hex>" < unsigned.json
   ```
   Show the user the account, action, exact content, tags (including recipients and references), event kind, timestamp and event ID, in the appropriate private conversation. Ask for approval of this exact event. Do not use concealed or opaque content the user cannot meaningfully review. Do not handle authentication, delegation, deletion, payment, or encrypted messaging through this generic workflow.
3. Only after that explicit approval, use the same input and pass its reviewed event ID:
   ```sh
   python3 "<skill-dir>/scripts/amber_sign.py" --profile "<profile>" --pubkey "<account-hex>" --approved-id "<reviewed-event-id>" < unsigned.json
   ```
   The guard uses `amber get-public-key`, then `amber sign-event -` in that same profile. Amber CLI verifies the NIP-01 event ID and Schnorr signature before returning success; the guard additionally checks the response against the exact authorized account and previewed event. If the CLI refuses, times out or the result does not match, stop. Never silently retry, loosen a grant or switch signer. If the event needs any change, show a fresh preview and ask again.
4. Report the verified signed event ID. Keep signed JSON private by default: anyone with a signed event may be able to publish it. This skill has no publish step. NIP-46 sends an encrypted request to Amber through the configured relay; that is not publication of the signed event.

If Amber CLI is missing or not paired, direct the user to the [official setup](https://github.com/greenart7c3/Amber/blob/c627c4665b005f266b790c783129a518345ea28d/cli/README.md#pairing-once-needs-a-human). Use a dedicated profile with approval per request and least privilege; no broad grants or remembered approvals. The user pairs on their own trusted device, not through an agent-visible URI, terminal transcript or chat. Do not read or export Amber connection storage. Use a protected working directory and avoid shell tracing or putting secrets/event bodies in arguments.
