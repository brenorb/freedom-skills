# Proposal: Lightning Labs Lightning MCP

Source: [Lightning Agent Tools MCP documentation](https://github.com/lightninglabs/lightning-agent-tools/blob/a94fcbff33b6ae5a18197908ae7b6f9be1a55592/docs/mcp-server.md).

The server offers an LND inspection surface over Lightning Node Connect. Upstream documents 18 tools, including connection management and queries for channels, payments, invoices and node state, but no payment or channel mutations. The encrypted tunnel still relies on a mailbox service for transport; it does not constrain what a connected assistant can see. Node, channel and payment data can be sensitive. A pairing phrase is a credential, not something to put into prompts, config examples, logs or reports.

## Pilot boundaries

Use a disposable regtest node with synthetic payments; do not use production credentials. Require a read-only pairing approved by the operator, not an administrator pairing, and keep it outside agent-visible text. If the client cannot pair without exposing the phrase to model or logs, stop. Start with node status and channel summaries; expose payment and invoice history only with distinct authorization. Keep the local client connection private and verify revocation.

Acceptance: check the advertised tools against an allowlist; confirm read access under the limited pairing, no write tools, no observed state changes, and failure after revocation. Inspect logs and tool traces for pairing material and avoid retaining invoice or payment identifiers. Server and node were not run for this proposal.

## Integration decision deferred

Keep this proposal under docs, not in the installable skill directories or the website catalog. Before either MCP is listed, decide how the repo and site represent a connector: supported clients and transports, pinned source and tested version, permission and data-access badges, setup and removal, and runtime validation status. Display these separately from Agent Skills. Do not provide an install button before the disposable acceptance test passes.
