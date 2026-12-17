---
name: cashu-wallet
description: Use the official Cashu Wallet CLI to inspect balances and mints, create Lightning invoices, and guide operator-approved Cashu token and Lightning payment workflows.
license: MIT
compatibility: Requires an operator-installed Node.js CLI from the pinned Cashu source and a dedicated wallet home.
metadata:
  version: "1.0.0"
  repository: "https://github.com/cashubtc/cashu-skill"
---

# Cashu Wallet

Adapted from the [official Cashu Wallet skill](https://github.com/cashubtc/cashu-skill/blob/0e176227db2ef975d9940c79a6d4cf3f20b9213b/SKILL.md) and its CLI package at the same revision. The upstream MIT notice is in [LICENSE](LICENSE). Installing this skill does not install the CLI or initialize a wallet.

Use this wallet to receive via Lightning or transfer bearer ecash between compatible wallets. A mint is a custodian: using ecash does not remove the need to trust the mint. Never choose or trust a mint on the user's behalf.

## Inspect an existing wallet

With the operator-approved checkout and dedicated wallet home already set, run the command that matches the request:

```sh
test -d "${CASHU_HOME:?set the approved wallet home}/.cashu-wallet" &&
test -s "$CASHU_HOME/.cashu-wallet/seed.txt" &&
test -s "$CASHU_HOME/.cashu-wallet/wallet.db" &&
HOME="$CASHU_HOME" node "${CASHU_CLI_DIR:?set the approved CLI directory}/wallet.mjs" mints
```

Use `balance` or `history` instead of `mints` when asked. Report only the relevant result; the CLI output is human-readable, not JSON. Do not rely on the aggregate balance when mint units differ. Do not read the seed, inspect database contents, or print raw history. Return only the relevant amounts, mint and status. The CLI initializes its manager and may touch wallet state even on inspection; do not run it against a person's ordinary home directory or call it a read-only tool.

## Install or initialize only when requested

Have the operator review the [pinned source](https://github.com/cashubtc/cashu-skill/tree/0e176227db2ef975d9940c79a6d4cf3f20b9213b), including the dependency versions it resolves, and install it explicitly. Upstream does not ship a lockfile. Do not download or install from a moving branch and do not run install scripts automatically. The operator selects a dedicated private wallet home before first use. Initialization can write a plaintext seed and SQLite database; use a private directory and restrictive permissions and keep them out of sync folders and logs. If `.coco-wallet` is present, stop before invoking the CLI: it can automatically migrate the directory. Do not touch an existing wallet or initialize a replacement implicitly.

## Receive over Lightning

An invoice or a quote check can change local wallet state. With consent for the exact wallet, amount (in sats), and mint, use the pinned CLI's `invoice <amount> <mint-url>`. It waits for payment and mints tokens when paid. If it times out, do not issue a new invoice automatically; with approval, use `check-invoice <quote-id> <mint-url>` for that same quote. Do not forward an invoice to another person or service without permission.

## Cashu tokens, spending, and recovery

- **Ecash send and Lightning payments:** The operator enters `send <amount> <mint-url>` or `pay-invoice <bolt11> <mint-url>` in a private terminal outside the agent session. This CLI does not separate fee review from payment execution. Have the operator verify the exact mint, amount, recipient and fees in a trusted wallet before paying; if the fee cannot be verified, use a wallet that supports a preview. Never automatically pay an HTTP 402, retry a spend after an ambiguous result, or treat a budget as approval for a specific transaction.
- **Ecash receive:** The upstream `receive` command automatically trusts unknown mints and takes the bearer token in a process argument. Do not use it on untrusted input or from the agent shell. Have the operator redeem in a private wallet that verifies the mint before trusting it. Never ask the user to paste a token into chat.
- **Secrets:** A Cashu token is spendable cash. Never expose a seed, proof, token, database or raw command output containing any of them to chat, logs, telemetry or third parties. Do not place a generated token in an agent tool result.
- **Recovery:** If a send or payment is ambiguous, stop and have the operator consult the wallet's status and mint before any retry. Restoration (`restore <mint-url>`) is a separate, operator-run workflow; verify the correct wallet home and mint. Never replace or migrate wallet state to troubleshoot.
