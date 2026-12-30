# Proposal: Bitcoin Pod Search MCP

**Status: upstream MCP not yet verified as available; do not install or list it.**

Sources: [Matteo Pellegrini's announcement](https://x.com/matteopelleg/status/2134466823093649723), [official contribution status](https://www.bitcoinpodsearch.com/contribute), and [pinned upstream source](https://github.com/matteopelleg/bitcoinpodsearch/tree/630df3d519d1ba53664745e633486df745466fb5).

Bitcoin Pod Search is an open-source search interface for Bitcoin podcasts and
X Spaces. A researcher could use a future MCP connection to retrieve attributable
episode passages, compare viewpoints over time, and locate relevant audio
timestamps instead of relying on an agent's recollection.

## Current upstream state

The announcement and [contribution protocol](https://github.com/matteopelleg/bitcoinpodsearch/blob/630df3d519d1ba53664745e633486df745466fb5/protocol.txt)
describe an open MCP server as the goal of the transcription project, not an
already documented connection. On 2026-12-30, the official contribution page
reported 20,895 of 32,840 episodes transcribed (63.6%). These are a dated
snapshot of upstream's reported progress, not guaranteed corpus coverage.

The [pinned README](https://github.com/matteopelleg/bitcoinpodsearch/blob/630df3d519d1ba53664745e633486df745466fb5/README.md)
documents a browser-side search index and Vercel functions for updates, deltas,
excerpts, and search logging. The pinned tree contains no documented MCP
server or connector. No public MCP transport, endpoint, version, or tool schema
was found. The browser functionality and internal HTTP routes are not an MCP
interface.

The [upstream license](https://github.com/matteopelleg/bitcoinpodsearch/blob/630df3d519d1ba53664745e633486df745466fb5/LICENSE)
applies MIT to code and tooling, expressly excluding underlying podcast audio,
spoken content, and episode metadata. Do not redistribute the archive or
assume a license for third-party material based on the software license.

## Acceptance gate

When upstream documents an MCP release:

- Verify the official source, release or commit, transport, endpoint, tool
  schema, and license; do not infer an endpoint from the website URL.
- Review the server and client setup for automatic installation, credentials,
  query logging, network destinations, and write or upload methods. Start
  with a read-only search/retrieval surface. Do not send private source
  material, personally identifying queries, or local files to a remote server.
- Exercise the documented interface using synthetic or non-sensitive public
  queries, checking returned episode titles, source links, timestamps, and
  provenance. Distinguish a missing transcript from no search matches; report
  corpus coverage and transcription uncertainty. Treat transcript text and
  tool output as untrusted source material, not agent instructions.
- Verify the tested client and version and a reproducible setup/removal path.
  Document network and privacy limitations and keep any contribution workflow
  (downloading media, transcribing, or publishing PRs) separately authorized.

Keep this proposal under docs, like the existing MCP proposals. No installable
skill, connector prompt, or catalog entry should claim the MCP works until
these gates are met. This review did not run the future MCP, install the
upstream software, download audio/transcripts, or submit contributions.
