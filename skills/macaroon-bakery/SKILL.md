---
name: macaroon-bakery
description: Help an LND operator prepare and verify a least-privilege macaroon for an agent that only reads explicitly approved node information.
license: MIT
metadata:
  version: "0.1.0"
---

# Scope LND read access

Start with the single RPC the user actually needs. Prefer node status alone; add balances, channels, or payments only if necessary and explicitly authorized. Even read access can disclose financial or peer information.

## Prepare an operator-run plan

1. Confirm the intended node and network and the exact method list. Compare it with `lncli listpermissions` run by the operator on that node. Do not request admin, signing, spending, invoice creation, or node-management access for an agent.
2. Show the methods and intended credential destination. Have the operator mint the credential in their own administrative terminal; do not accept admin macaroon bytes, paths to unrestricted credentials, or remote copies of them. For node status only:

```bash
umask 077
lncli bakemacaroon --save_to="$OUTPUT" --root_key_id="$NEW_ROOT_KEY_ID" --timeout=600 uri:/lnrpc.Lightning/GetInfo
```

`OUTPUT` must be a new file in a private directory and `NEW_ROOT_KEY_ID` must be a dedicated, verified-unused ID selected by the operator. Confirm the flags against installed `lncli bakemacaroon --help`. Do not use the shared/default root key for an isolated credential. Do not expose hex, file contents, or full node output in chat or logs.

3. Before production, use a disposable regtest node: the intended status call succeeds with the restricted credential; unauthorized RPCs return permission denied. For rejection testing, avoid submitting a valid payment even on test systems. Confirm expiry and that the tool uses the restricted credential rather than falling back to a default admin macaroon.
4. Rotate by testing the replacement first. Revocation via `deletemacaroonid` can invalidate every credential sharing that ID, so leave it to the operator only after checking the scope. Do not delete keys to troubleshoot connectivity.

This is original Freedom Skills guidance, not a copy of upstream's skill or helpers. References: [Lightning Labs macaroon documentation](https://docs.lightning.engineering/lightning-network-tools/lnd/macaroons) and [upstream skill](https://github.com/lightninglabs/lightning-agent-tools/blob/a94fcbff33b6ae5a18197908ae7b6f9be1a55592/skills/macaroon-bakery/SKILL.md).
