---
name: nwc-integrate
description: Set up a project with nostr-core and connect to any NWC-compatible Lightning wallet. Scaffolds connection lifecycle, environment configuration, capability detection, and error handling. Use when integrating Lightning wallet functionality into a JavaScript or TypeScript application.
license: MIT
metadata:
  version: "1.0.0"
  repository: "https://github.com/nostr-core-org/nostr-core"
  upstream_source: "https://github.com/nostr-core-org/nostr-core/tree/a3a36a871bdf983a697f660fdbe64d0e2870cce6/skills/nwc-integrate"
  upstream_sdk_version: "1.0.8"
---

# NWC Wallet Integration with nostr-core

You are helping the user integrate Lightning wallet functionality into their project using **nostr-core**, a vendor-neutral NWC (Nostr Wallet Connect) client implementing the NIP-47 protocol.

## Step 1: Install nostr-core

```bash
npm install --save-exact nostr-core@1.0.8
```

Requirements:
- ESM runtime with a global WebSocket implementation (e.g. Node.js 22+, Bun, Deno, or Cloudflare Workers). The server-side example uses Node.js environment variables; use the runtime’s secret bindings elsewhere.
- ESM only - ensure `"type": "module"` is in `package.json`

## Step 2: Connection String

The user configures the connection from their wallet directly in a local or deployment secret store. For the Node.js scaffold, inject it as `NWC_CONNECTION_STRING` on the server only. Never ask them to paste it into chat or provide it in command-line arguments. Use a distinct least-privilege connection for each application; for the initial check only enable read-only methods such as `get_info` and `get_balance` where supported. Do not connect to a real wallet just to validate the scaffold.

**Format:** `nostr+walletconnect://<walletPubkey>?relay=<relayUrl>&secret=<hexOrNsec>`

Multiple relays are supported — all are parsed and used for redundancy:

`nostr+walletconnect://<pubkey>?relay=wss://r1.com&relay=wss://r2.com&secret=<hex>`

**SECURITY RULES:**
- NEVER log, echo, commit, or display the connection string - it contains a private key
- Do not inspect, echo, or log secret values or raw exceptions that might include URLs. Do not expose this server-side variable in browser code or client bundles.
- Add `.env` to `.gitignore` if using dotenv

## Step 3: Connection Lifecycle

Always follow the connect → operate → close pattern:

```typescript
import { NWC } from 'nostr-core'

const uri = process.env.NWC_CONNECTION_STRING
if (!uri) throw new Error('Configure NWC_CONNECTION_STRING in the server secret store')

const nwc = new NWC(uri, { negotiateEncryption: false })
try {
  await nwc.connect() // Uses the encryption scheme advertised by the wallet
  const info = await nwc.getInfo()
  if (info.methods.includes('get_balance')) {
    const { balance } = await nwc.getBalance()
    console.log(`Balance: ${balance} msats`)
  }
} finally {
  nwc.close()
}
```

The SDK can automatically retry once with a different encryption scheme by default. The
sample disables it so it does not retry a write. Diagnose compatibility using a separate
read-only connection; do not re-enable negotiation on a spending client by default.

**Configuration:**
```typescript
nwc.replyTimeout = 30000   // Default reply timeout in ms (default: 60000; some read methods use 10000)
nwc.publishTimeout = 10000 // Relay publish timeout in ms (default: 5000)
```

## Step 4: Capability Detection

Not all wallets support every NIP-47 method. Always check before calling:

```typescript
const info = await nwc.getInfo()
console.log('Wallet:', info.alias)
console.log('Network:', info.network)
console.log('Methods:', info.methods)
console.log('Notifications:', info.notifications)

// Check before using a method
if (info.methods.includes('pay_invoice')) {
  // Method support only; this is not authorization to pay.
}
```

**Available NIP-47 methods:**
`pay_invoice`, `get_balance`, `make_invoice`, `list_transactions`, `pay_keysend`, `lookup_invoice`, `get_info`, `get_budget`, `sign_message`, `multi_pay_invoice`, `multi_pay_keysend`

## Step 5: Error Handling

Import and handle the typed error hierarchy:

```typescript
import {
  NWC,
  NWCWalletError,
  NWCTimeoutError,
  NWCPublishTimeoutError,
  NWCReplyTimeoutError,
  NWCPublishError,
  NWCConnectionError,
  NWCDecryptionError,
  LightningAddressError,
  FiatConversionError,
} from 'nostr-core'

try {
  await nwc.getInfo() // Read-only probe
} catch (err) {
  if (err instanceof NWCWalletError) {
    // Wallet rejected request - err.code has the reason
    // Common codes: INSUFFICIENT_BALANCE, QUOTA_EXCEEDED, NOT_FOUND, PAYMENT_FAILED
  } else if (err instanceof NWCPublishTimeoutError) {
    // Relay did not acknowledge; a write may still have reached the wallet
  } else if (err instanceof NWCReplyTimeoutError) {
    // Wallet did not respond; a payment result is unknown, not a safe retry
  } else if (err instanceof NWCConnectionError) {
    // Not connected - call nwc.connect() first
  } else if (err instanceof NWCDecryptionError) {
    // Connection string may be invalid or expired
  }
}
```

## Step 6: TypeScript Types

Key types to import for full type safety:

```typescript
import type {
  GetInfoResponse,
  GetBalanceResponse,
  GetBudgetResponse,
  PayResponse,
  Transaction,
  MakeInvoiceRequest,
  PayKeysendRequest,
  LookupInvoiceRequest,
  ListTransactionsRequest,
  ListTransactionsResponse,
  SignMessageResponse,
  Nip47Notification,
} from 'nostr-core'
```

## Complete Scaffold Template

```typescript
import {
  NWC,
  NWCWalletError,
  NWCTimeoutError,
  NWCConnectionError,
  type GetInfoResponse,
} from 'nostr-core'

async function main() {
  const connectionString = process.env.NWC_CONNECTION_STRING
  if (!connectionString) {
    throw new Error('Set NWC_CONNECTION_STRING environment variable')
  }

  const nwc = new NWC(connectionString, { negotiateEncryption: false })

  try {
    await nwc.connect()
    const info: GetInfoResponse = await nwc.getInfo()
    console.log('Wallet capability check completed')

    if (info.methods.includes('get_balance')) {
      const { balance } = await nwc.getBalance()
      console.log(`Balance: ${balance} msats`)
    }

  } catch (err) {
    process.exitCode = 1
    if (err instanceof NWCWalletError) {
      console.error('Wallet rejected the request')
    } else if (err instanceof NWCTimeoutError) {
      console.error('Wallet request timed out')
    } else if (err instanceof NWCConnectionError) {
      console.error('Wallet connection failed')
    } else {
      console.error('Wallet request failed')
    }
  } finally {
    nwc.close()
  }
}

main().catch(() => {
  console.error('Wallet configuration or initialization failed')
  process.exitCode = 1
})
```

## Key Rules

- All amounts are in **millisatoshis** (1 sat = 1,000 msats)
- Always call `connect()` before operations and `close()` when done
- Check `getInfo().methods` to verify wallet support before calling a method
- Connection strings are secrets - never log or display them
- Default reply timeout is 60s - set `nwc.replyTimeout` for custom values
- Keep the default scaffold read-only. An app that adds spending must confirm the exact recipient, amount, and payment request with the user before each payment; capabilities and budget alone are not authorization.
- Where supported, check `getBudget()` before spending. If a publish or reply times out or the outcome is uncertain, do not automatically retry. Reconcile through read-only invoice or transaction lookup, or have the user verify in their wallet. If unresolved, report the uncertainty.
- Test capability rejection, partial-connect cleanup, and ambiguous timeouts with a fake wallet and disposable keys. Do not make a real payment for validation.
