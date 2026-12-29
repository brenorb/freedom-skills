# Proposal: Second Bark MCP

Source: [Second's announcement](https://second.tech/blog/bark-mcp-bitcoin-wallet-for-ai-agents/) and [pinned source](https://gitlab.com/ark-bitcoin/labs/bark-mcp/-/tree/8c502e439969b2280814b96957180537476d85eb).

Bark MCP is an experimental interface to the Barkd wallet daemon. Upstream supports stdio and Streamable HTTP, and includes reads, wallet changes, and spending over Ark, Lightning and on-chain, including paid HTTP flows. The seed remains in Barkd; a wallet credential, transaction history, payment preimage or bearer material still needs protection. Upstream's managed example starts a daemon and creates a signet wallet, so it is not a passive setup example.

## Pilot boundaries

Use only a separately initialized disposable signet wallet, no mainnet and no real funds. Start with local stdio and limit the prototype to wallet status and balance; no automatic download, external listener, wallet creation, or paid HTTP calls. Keep any Barkd administrative credential in the operator's environment; verify that the connector's identity cannot access administrative, seed-export or write routes. If scoped backend credentials cannot enforce this separation, use an isolated backend or do not proceed.

Upstream leaves the profile read-only when unset, but agent profiles may allow spending. An agent-supplied confirmation and spend caps do not establish human approval. Later write support would be a separate review requiring a user-controlled per-action approval for the exact amount, destination and fee, as well as independent rate and spend limits. No automatic payment or retry on uncertainty.

Acceptance: inspect tool enumeration and backend calls, require write tools to be absent or blocked, verify the connector cannot read seed or admin data, and check logs for secret leakage. Confirm mainnet is rejected; exercise rejection on disposable state only. No wallet or server was run for this proposal.

## Integration decision deferred

Keep this proposal under docs, not in the installable skill directories or the website catalog. Before either MCP is listed, decide how the repo and site represent a connector: supported clients and transports, pinned source and tested version, permission and data-access badges, setup and removal, and runtime validation status. Display these separately from Agent Skills. Do not provide an install button before the disposable acceptance test passes.
