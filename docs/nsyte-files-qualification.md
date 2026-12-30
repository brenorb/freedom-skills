# Single-file nsite qualification

Review target [nsyte #181](https://github.com/sandwichfarm/nsyte/commit/e07ff01462adc9799eda0e16da640c9f6b99bad1).
The [guide](https://github.com/sandwichfarm/nsyte/blob/e07ff01462adc9799eda0e16da640c9f6b99bad1/skills/nsyte-files/SKILL.md)
and [repository](https://github.com/sandwichfarm/nsyte/blob/e07ff01462adc9799eda0e16da640c9f6b99bad1/LICENSE)
use MIT terms, Copyright 2026 Sandwich Farm LLC. The guide has no upstream
metadata.version. This assessment and the offline approval tests are local.
No upstream skill was imported.

## Release decision

Keep the published nsyte and nsyte-ci workflows intact. The reviewed source
has the new commands with a 0.29.2 version field. That does not make them
available in the 0.29.2 release. Verify the Stable 0.30 archive digest and
repeat this matrix on the actual binary before integrating into the existing
nsyte workflow. Keep the Rust Next preview separate. Preserve upstream
attribution if adapting text and use the verified tool version for the local
adaptation. Do not advertise a standalone skill until this is resolved.

## Boundaries to retain

- The operator separately authorizes creation, publication, each removal
  and any physical blob deletion. Bind the approval to a signing identity,
  exact site, manifest ID, relay and Blossom destinations, and exact paths.
  Never pass a raw secret to the agent. Select a stored signer by public key.
  Abort on missing credentials or an unavailable signer.
- Inspect the effective network set before signing. The reviewed create
  implementation can union explicit relays with user outboxes. File reads
  may also add manifest and user servers. Use a network allowlist or stop
  when any effective destination has not been approved. A relay flag alone
  is insufficient. Recheck the signed head at dispatch.
- Use create only for a verified absent named site. A lookup error at even
  one destination blocks creation. Never deploy a directory to emulate put.
- Empty path arguments mean whole-site deletion upstream. Reject empty,
  relative, ambiguous, directory and root selectors before constructing a
  command. Require a fresh dry-run diff and exact approval before any
  noninteractive removal. Never infer permission from earlier publication.
  Keep all still-referenced hashes, including references from other sites.
  If reference scope is unknown, leave blobs intact.
- Verify the replacement signature, author, name and path-to-hash map on
  every destination. Independently read back the retained bytes and check
  removed hashes at the approved servers. A successful command exit alone
  cannot establish physical removal. Copies can survive elsewhere.

## Local evidence

The source checkout passed 13 upstream tests with 42 steps across
create_command, put_command, delete_paths, blossom-url and bunker_flag.
Use deno test with the corresponding tests/unit files. The local approval
model runs with pytest tests/test_nsyte_files.py. It has no CLI dependency.

A separate Apple Silicon exercise used a private temporary home, encrypted
test storage, a disposable nak bunker and an in-memory nak relay with
Blossom. Network egress was restricted to loopback. From a directory with
no project config, the source CLI completed this sequence.

| Fixture | Observed |
| --- | --- |
| Unknown stored public key without TTY | Failed immediately |
| One healthy relay and one unreachable relay | Create failed and no new manifest appeared |
| Named site, two synthetic files, explicit destinations | Create, put twice, ls and get succeeded, bytes matched |
| Two paths sharing one hash | Removing one left the other readable |
| Distinct hashes with blob removal | Removed hash went from HTTP 200 to 404 and the retained file still matched |
| Empty selector, missing approval or changed scope | Offline policy rejects before calling the mock writer |

These results cover the source revision and disposable services only. Rerun
the tests with the released artifact, nonempty unapproved outbox preferences,
concurrent replacements and multiple servers before changing the runtime pin.
