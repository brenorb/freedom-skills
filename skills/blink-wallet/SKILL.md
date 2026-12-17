---
name: blink-wallet
description: Inspect Blink Bitcoin and USD wallet balances, check Lightning invoices, and prepare operator-approved invoice or payment workflows with the official Blink CLI.
license: MIT
compatibility: Requires operator-installed Blink CLI 3.0.5 and Node.js 22.4 or newer.
metadata:
  version: "3.0.5"
  repository: "https://github.com/blinkbitcoin/blink-skills"
---

# Blink Wallet

Adapted from the [official Blink skill](https://github.com/blinkbitcoin/blink-skills/blob/fb355757d1f36fb918bfc223fb164623b93bcab3/blink/SKILL.md). This import packages a narrowed workflow, not the upstream CLI or scripts. The original [license](LICENSE) and [notice](NOTICE) are preserved. Blink custodial wallets are distinct from Spark, which is out of scope here.

## Check balances and invoices

Use the operator-installed CLI from the pinned upstream checkout. Bind an approved environment and wallet first; never fall back to production. For testing, use `https://api.staging.blink.sv/graphql` and a staging-only Read key. Production is `https://api.blink.sv/graphql` and requires explicit operator selection. Reject any other endpoint for an authenticated request.

Use a Read key supplied privately by the operator's local secret manager, not in chat, shell arguments, or a pasted command. Do not read, print, or copy the key. If you cannot safely isolate the approved credentials from other keys and prevent them from entering logs or model context, stop and let the operator run the command.

- Balance: `blink balance`. Report BTC in sats and Stablesats in USD cents; do not sum unlike units.
- Existing invoice: `blink check-invoice <payment-hash>`. Use the exact hash in the approved account and report the status. Treat hashes and full transaction logs as private.
- For an invoice to receive funds, confirm the environment, receiving wallet, amount, unit and any memo first. Only then use the BTC invoice command from the pinned upstream guide with a separate Read + Receive key, never a Write key. Share invoice data only with the approved recipient and channel.

## Prepare, do not execute, a payment

Show the operator the recipient, invoice or payment address, exact amount and unit, funding wallet, network, and maximum fee. If anything changes, the earlier approval is invalid. The operator reviews and signs or submits the exact payment personally in Blink; never load a Write key into this agent session. A spending cap, a saved address, an HTTP 402 response, or an earlier payment does not count as permission. If the result is uncertain, verify its status before considering any retry.

Do not execute swaps, Spark commands, or L402 auto-pay. Do not install the upstream CLI, modify budget policy, access seed phrases, or move funds as part of inspection. Share only the minimum result needed by the user.
