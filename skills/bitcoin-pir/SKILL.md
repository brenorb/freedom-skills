---
name: bitcoin-pir
description: Look up Bitcoin address UTXOs privately with Bitcoin PIR, report the dataset height and verification status, or check public-provider availability. Use the native DPF wrapper or the public browser app; standalone txid, outpoint, xpub, seed and transaction-history lookups are outside this skill.
metadata:
  version: "0.2.0"
  repository: "https://github.com/Bitcoin-PIR/Bitcoin-PIR"
  homepage: "https://app.bitcoinpir.org/"
---

# Bitcoin PIR

Query the published UTXO dataset without revealing the requested address to each PIR server under the selected backend's trust assumptions. Servers must be running: use the public deployment or an explicitly configured alternative. The bundled wrapper uses **DPF with two public servers**; the browser app also offers single-server OnionPIR and Direct ORAM.

## Default workflow

1. For a native lookup, run from this skill's directory, or resolve the script's absolute installed path:

```bash
python3 scripts/query_addresses.py 1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb
```

Pass additional addresses in the same invocation for a batch. First use clones and builds upstream; a valid cached checkout is reused unchanged. Each clone/build/query invocation has a 600-second timeout; use `--timeout SECONDS` for an explicit alternative. For setup failures, read [onboarding](references/onboarding.md).

2. Read the JSON and report:
- `synced_height`: the dataset's block height, not evidence that it matches the chain tip. Describe results as of that height.
- `queries[].merkle_verified`: require `true` before describing a returned result as Merkle-verified. This proves consistency with the database root; the native example does not independently authenticate that root against Bitcoin.
- `queries[].utxos`: preserve each `txid`, `vout` and `amount_sats`.
- `found: false`: absent from the published dataset, not proof that an address never had activity or has no funds now.

3. For a browser request, or an explicitly chosen single-server alternative, open [the public app](https://app.bitcoinpir.org/), select the backend and query the intended addresses. Read its current dataset height and verification result. A website load or WebSocket connection alone does not establish a successful lookup.

4. If a provider is unavailable, report the error and the affected backend. DPF needs both servers; OnionPIR and Direct ORAM each need one. Do not silently switch backends: their trust assumptions differ. Read [providers and privacy](references/providers.md) for deployment, availability, fees and dated test evidence.

5. For console-level debugging, add `--raw`; keep the returned addresses and metadata out of shared logs. `unsupported_lookup` means the wrapper does not accept the requested lookup type.

## Privacy and trust

- DPF assumes two servers do not collude. The documented public pair has one maintainer, so do not describe it as two independent operators.
- OnionPIR uses homomorphic encryption with one server. Direct ORAM relies on an attested AMD SEV-SNP environment. A successful query does not establish that every backend has the same guarantees.
- PIR hides the selected record under its protocol assumptions; it does not promise network anonymity or zero metadata leakage. The project documents approximate per-query UTXO-count leakage for PIR proof traffic.
- Addresses supplied to the agent remain visible in the conversation and local command/output context.

## Boundaries

- Use public addresses only; never request seeds, private keys, secret descriptors or xpubs for this workflow.
- This skill performs lookups, not signing, transfers or wallet recovery. Standalone txid/outpoint and transaction-history queries are unsupported here.
- Free access is provider-dependent. Do not top up a wallet, supply payment credentials or spend credits without the user's specific authorization.
- `is_whale: true` indicates an upstream dataset exclusion for an address too large for the normal chunking path; do not interpret it as an empty wallet.
