---
name: bitcoin-pir
description: Query UTXOs for Bitcoin addresses through Bitcoin PIR's native client or browser app, report dataset height and Merkle verification status, and troubleshoot provider connectivity.
metadata:
  version: "0.2.2"
  repository: "https://github.com/Bitcoin-PIR/Bitcoin-PIR"
  homepage: "https://app.bitcoinpir.org/"
---

# Bitcoin PIR

## Query addresses

Run from this skill's directory, or resolve the helper's absolute installed path. On Windows, use `py -3` or the installed Python 3 executable in place of `python3`:

```bash
python3 scripts/query_addresses.py 1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb
```

Replace the example with the requested address; append more addresses for a batch. The wrapper uses upstream's native `fetch_addresses` example with two-server DPF. It clones and builds upstream in the platform's user cache on first use and reuses a valid checkout unchanged. Use `--upstream-dir PATH` for an existing checkout, quoting paths containing spaces. Each clone or Cargo invocation has a 600-second timeout; change it with `--timeout SECONDS` when needed.

## Interpret the response

- Report `synced_height` with the result. When the user needs a current balance, compare that height with a trusted chain tip; if freshness cannot be established, say so.
- Return each `queries[].utxos` entry's `txid`, `vout` and `amount_sats` without losing outpoint details.
- Read `queries[].merkle_verified`. Describe `true` as consistency with the server-provided database root; the native example does not independently authenticate that root against Bitcoin. Report `false` or missing verification explicitly.
- Interpret `found: false` as absence from the queried dataset. Do not infer no historical activity or no current funds.
- Treat `is_whale: true` as an upstream dataset exclusion for an address too large for the normal chunking path, not an empty wallet.

## Handle failures or another backend

- For `unsupported_lookup`, explain that this wrapper accepts addresses, not standalone txids, outpoints, xpubs or transaction-history queries.
- For missing tools, invalid checkouts or build failures, follow [setup and debugging](references/onboarding.md). Preserve existing checkouts rather than replacing or upgrading them silently.
- For connection failures, follow [provider troubleshooting](references/providers.md). Distinguish local DNS or execution-environment restrictions from a remote outage; neither is an empty-address result.
- If the user requests the browser or chooses another backend, open [the public app](https://app.bitcoinpir.org/), select the requested backend, query the addresses and inspect its dataset height and verification results. Explain the selected backend's trust assumptions. Keep a backend change explicit.
- For raw console diagnostics, add `--raw`; keep addresses and returned metadata out of shared logs.

## Privacy and authorization

- Explain DPF's non-collusion assumption when assessing privacy. Verify operator independence if it matters to the user; two endpoints alone do not establish it. See [backend selection](references/providers.md).
- Do not equate PIR record privacy with network anonymity or zero metadata leakage. Consult upstream's leakage model for the selected backend, and account for addresses visible in the agent context and local output.
- Accept Bitcoin addresses only; never request seeds, private keys, secret descriptors or xpubs for this workflow.
- Treat this as a lookup. Do not sign transactions, transfer funds, top up wallets or spend credits without separate authorization for that action.
