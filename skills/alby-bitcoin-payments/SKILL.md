---
name: alby-bitcoin-payments
description: "Use the Alby CLI with a Nostr Wallet Connect (NIP-47) wallet to check balances, receive Lightning payments, and prepare or explicitly approve payments, swaps, and paid HTTP requests."
license: MIT-0
metadata:
  author: "getAlby"
  version: "1.5.2-fs.1"
  repository: "https://github.com/getAlby/cli"
  upstream_source: "https://github.com/getAlby/payments-skill/blob/b3207c2a744c8b3fb24bf17da90b06f2d343357f/SKILL.md"
  upstream_version: "1.5.2"
---

# Alby Bitcoin Payments

Adapted from [Alby's official payments skill](https://github.com/getAlby/payments-skill/blob/b3207c2a744c8b3fb24bf17da90b06f2d343357f/SKILL.md) (MIT-0) for explicit user control of transactions. Uses the pinned `@getalby/cli@0.10.2` from upstream. It connects with a compatible NIP-47 wallet; the wallet does not need to be operated by Alby. Capabilities depend on what the wallet authorized.

## Start with the requested operation

Use the explicitly selected wallet, for example:

```bash
npx -y --ignore-scripts @getalby/cli@0.10.2 -w writing get-balance
npx -y --ignore-scripts @getalby/cli@0.10.2 -w writing receive --help
npx -y --ignore-scripts @getalby/cli@0.10.2 parse-invoice --help
```

Use `<command> --help` for flags rather than inventing them. Besides `get-balance` and `receive`, the CLI has `get-info`, `get-budget`, `lookup-invoice`, `list-transactions` and `list-wallets`. Do not display unrelated transaction details. Treat invoices, payment credentials and wallet details as private. Use sats for Bitcoin amounts when reporting. A currency conversion is an estimate, not a quote.

## Connection setup and secrets

Select the intended named wallet explicitly (`-w <name>`); never silently use the default wallet. A protected local connection-secret file can alternatively be selected by path with `-c`. Provision `NWC_URL` outside chat only if the user explicitly chooses that configured connection and it cannot be confused with another wallet. Never pass a raw NWC URI on the command line or through conversation. Do not open connection-secret files, print environment variables, or share any portion of a connection URI. Keep file permissions private and do not commit credentials.

If setup is needed, the CLI offers `auth` for wallets supporting one-click pairing and requires the human to approve in the browser. For wallets issuing a connection secret manually, have the user configure it locally through a trusted mechanism. Use a separate least-privilege connection and a wallet-side budget where supported; use read-only permissions for read-only work. Never overwrite an existing connection or broaden permissions without approval.

## Payments and swaps

Inspect the invoice, destination, amount and currency without paying. For a swap, include both assets and networks, the recipient address, the quoted range or minimum received, and any provider or bridge and fees. Show the user the exact wallet, recipient or endpoint, network, payment amount and fees (or an enforceable total maximum). Obtain fresh explicit approval for that single transaction before invoking `pay` or any command that signs for a real wallet, spends or authorizes spending. Drafting, inspecting, discovering and approving a previous payment are not approval for a new one. If the terms change, or the total cannot be bounded as approved, stop. Leave purchases of regulated financial securities to the user.

HOLD invoice settlement or cancellation is a separate state change; obtain approval for the exact invoice and action and do not expose its preimage. Do not run a real payment to test a connection.

## Paid HTTP requests

`discover` can look up paid APIs through 402index.io, but it does not authorize payments. Avoid private search terms and get permission before disclosing user data to a third-party index or endpoint. Prices from a catalog may be stale. If the endpoint can be probed safely without paying, use `fetch --dry-run <url>` with no wallet credential. It sends a real HTTP request and reports the challenge without paying; use it only on a trusted, read-only endpoint, never a non-idempotent request.

`fetch` without `--dry-run` can pay an HTTP 402 challenge, including L402, x402 or MPP. Do not run that mode as a price probe. For each paid request, obtain explicit approval for the intended URL, HTTP method and payload or data to be shared, wallet, network, and spend limit. Confirm a third-party bridge such as l402.space separately as part of the same approval, since it can receive the upstream URL, headers or body. Never send a sensitive URL or payload to a bridge without permission.

Only after approval, pass an explicit `--max-amount`, currency, unit and network, for example (replace placeholders with approved values):

```bash
npx -y --ignore-scripts @getalby/cli@0.10.2 -w writing fetch "https://example.com/resource" --max-amount 100 --currency BTC --unit sats --network lightning -o /path/to/private-output
```

Do not rely on the CLI's default spending cap. The CLI cap checks the requested amount, not an all-in fee guarantee. Use an enforceable wallet-side limit where necessary; if the approved total cannot be enforced, do not proceed. A quote, cap or budget is not a substitute for approval. Keep the full paid response in a restricted file before extracting fields; do not pipe away the only copy. Avoid logging reusable payment credentials or passing them in arguments; if recovery requires putting a secret in arguments, stop rather than expose it.

## Recovery and reporting

If a payment times out or the response is lost, do not retry `pay` or `fetch`. Check the approved wallet's invoice or transaction status first. Any recovery that can trigger payment, use a credential at a new destination, or repeat a write needs a new explicit approval. If you cannot establish the prior outcome, report it as unknown. State the confirmed outcome and total paid without exposing secrets.
