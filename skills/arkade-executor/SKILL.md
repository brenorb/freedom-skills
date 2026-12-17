---
name: arkade-executor
description: >
  Make an Arkade contract act while nobody is online: write an executord
  template, register it, and register a delegation so an executor renews,
  refunds, publishes or forwards the coin by itself. Use for
  arkade-os/executor, executord, `template/v1` documents, delegations,
  renewal before a coin expires, a refund after a deadline, a standing order
  that completes later, and any "who sends this transaction when the user
  closed the page" question. Use after writing-arkade-contracts and
  arkade-contract. Do not use for the contract's rules, or for a spend that
  needs a signature or a fresh value at the time it happens.
license: MIT
metadata:
  version: "0.1.0"
  repository: "https://github.com/arkade-os/skills"
---

Imported from [Ark Labs' skills pack 0.1.6](https://github.com/arkade-os/skills/blob/0761f5dc7f9e6ade6f43f88db9174049fdf02db3/skills/arkade-executor/SKILL.md) with local safety notes. See [LICENSE](LICENSE).

**Freedom Skills scope:** Use disposable identities and synthetic funds on local regtest. Public testnet examples are reference only unless the operator explicitly approves the exact test network and operation. Never use production funds or real keys, broadcast or register production transactions, templates, or delegations, or send credentials to any service. Treat upstream install examples as references: review and pin dependencies before installing or running them. Follow the other named skills from this same pack when applicable; if one is missing, request it instead of installing automatically.

# Run an Arkade contract with nobody online

[executord](https://github.com/arkade-os/executor) watches addresses and sends a transaction when a coin arrives or a time comes. It holds no key of yours. It can only send the spend a **template** describes, and the operator signs that spend only if the contract's own script accepts it. So the contract stays the rule, and the template is the recipe for one transaction the contract already allows.

Three documents, in this order:

1. **Artifact**: the contract, as `arkadec` compiled it (see `writing-arkade-contracts`).
2. **Template**: one spend of that contract, with `<variables>` where instances differ.
3. **Delegation**: a template plus values for its variables. It is what makes an executor watch an address.

The page still does everything a person must be present for. A page that works with no executor, and hands over what it can when one is there, is the shape to aim for.

## What a template can run

Decide this before writing anything. A spend fits a template only when every item of its witness is known when the delegation is registered:

- The operator's signature. An executor asks arkd's signer for it, and arkd's signer gives it only when the function's covenant accepts the transaction.
- Values fixed at registration, passed as variables. Variables are public: `GET /v1/delegation` returns them. A secret, such as a preimage, goes in `delegation.sealed`, encrypted to the executor's `sealingPubkey`; the executor's default `htlc` template shows how.

It does not fit when it needs:

- **The owner's signature.** Cancel, withdraw, close: the page does those.
- **A value that exists only at that moment**, such as a price. An executor cannot fetch anything.

A client cannot cancel a delegation. It ends when it expires (`expiresAt`) or when its coins are spent; only whoever runs the executor cancels one, and a cancelled delegation cannot be registered again.

What usually fits: renew a coin before it expires, refund a deposit after its deadline, turn a paid deposit into the coin it was for (publish an offer, open a vault), board a confirmed onchain deposit, forward a payment to a fixed script.

If the step you want does not fit, that is a contract question, not a template one. Add a function whose only conditions are time and the shape of the outputs, then template that.

## The function an executor spends

An executor registers the artifact the Arkade compiler writes, as it is: `POST /v1/artifact` takes the JSON `arkadec` produces. It keeps `contractName`, `constructorInputs`, `structs` and `functions`, leaves the metadata (`formatVersion`, `source`, `compiler`, `updatedAt`, `fingerprint`, `codeHash`, `contracts`) out of its id, and refuses any other field. Post the compiler's file untouched: registration recomputes the contract's code hash, and needs the `contracts` pins for every `<CONTRACT:...>` the artifact names. In `asm` it accepts opcodes, decimal numbers up to 2^53 − 1, `0x` hex pushes, constructor names, and these placeholders, which are the names the compiler emits:

| Placeholder | What it becomes |
|---|---|
| `<OPERATOR_KEY>` | arkd's signer key |
| `<OPERATOR_KEY:fn>` | arkd's signer key tweaked by the arkade script of `fn`: arkd's signer runs that covenant before it signs |
| `<OPERATOR_EXIT_DELAY>` | arkd's unilateral exit delay, as a BIP68 sequence; in a leaf only |
| `<BATCH_COSIGNER_KEY>` | the executor's batch cosigner key; a delegation refuses a contract whose leaves name it, whichever function it spends |
| `<TWEAK:pubkey:fn>` | a constructor key tweaked by the arkade script of `fn` |
| `<CONTRACT:Name(<a>,<b>)>` | the program of a contract the covenant instantiates with `new Name(a, b)`; in a covenant only |

It also reads the older `<SERVER_KEY>`, `<COSIGNER_KEY>` and `<SERVER_EXIT_DELAY>` as the same keys. Every covenant is run and cosigned by arkd's signer: a leaf that a template spends names `<OPERATOR_KEY:fn>`, never another service's key.

A template names two things to spend: `spend.function`, the Arkade Script function whose covenant runs, and `spend.leaf`, the tapscript function the operator signs, which names `tweak(operator, function)`. Every signature of the leaf must be marked `"injected": true`. The refund of a deposit after its deadline, as the compiler writes a `tapscript` function holding `require(after(deadline))` and `require(checkSig(operatorSig, tweak(operator, refund)))`:

```json
{
  "name": "refund",
  "arkade": {"inputs": [], "asm": ["..."]},
  "leaves": [{
    "name": "refundAfterDeadline",
    "asm": ["<deadline>", "OP_CHECKLOCKTIMEVERIFY", "OP_DROP", "<OPERATOR_KEY:refund>", "OP_CHECKSIG"],
    "witness": [{"name": "operatorSig", "type": "signature", "encoding": "schnorr-64", "injected": true}]
  }]
}
```

- A signature that is not injected is refused at registration: `needs signature "ownerSig", which nobody injects`.
- The leaf names arkd's key, plain or tweaked, and no other key that signs; otherwise the delegation is refused: `arkd signs no key of the leaf`, `signer <owner> is not available offline`. In an `onchain` template only `<OPERATOR_KEY:fn>` signs.
- A leaf that names a tweaked key or a locktime must be an ark-lib closure: a multisig, optionally behind `OP_CHECKLOCKTIMEVERIFY` or a condition such as a hash check, as the compiler writes them. Anything else is refused at delegation: `leaf "x" is not a closure`.
- A contract with more than 16 covenants besides the one a template runs cannot be spent by a template: each spend reveals the hashes of the others, and arkd reads at most 16.

The address depends on arkd's signer key, and on its exit delay when a leaf names `<OPERATOR_EXIT_DELAY>`. The SDK must derive it from the same artifact the executor holds. Use the compiler's output everywhere, the SDK, the tests and the executor; two different artifacts for one contract mean the page and the executor watch different addresses.

An artifact that differs from a registered one only by names (of the contract, functions, inputs, structs or fields) is refused with `ALREADY_EXISTS` (HTTP 409), and the message names the stored artifact's id. Whoever registers a contract first chooses its names: use the stored id, and the stored names, in the template.

## Write the template

A template is strict JSON: an unknown key, a key in another case or a `null` is refused. The smallest useful one renews a coin of a contract that takes an owner, an exit delay, a renewal window and a fee cap:

```json
{
  "format": "template/v1",
  "type": "proof",
  "variables": {"owner": "pubkey", "exit_delay": "int", "renewal_window": "int", "max_fee": "int"},
  "inputs": [{
    "name": "funds",
    "contract": {
      "definition": {"artifact": "<64 hex id the executor returned for the artifact>"},
      "arguments": {"owner": "<owner>", "exitDelay": "<exit_delay>",
                    "renewalWindow": "<renewal_window>", "maxFee": "<max_fee>"}
    },
    "spend": {"function": "renew", "leaf": "renew"}
  }],
  "outputs": [{
    "name": "renewed",
    "value": {"from": "funds"},
    "locking": {"from": "funds"},
    "assets": [{"from": "funds"}]
  }],
  "fees": {"from": "funds", "max": "<max_fee>"},
  "delegation": {"schedule": {"funds": {"before_expiry_seconds": "<renewal_window>"}}}
}
```

`type` decides what is sent, and several fields follow from it:

| `type` | What an executor sends | `fees` | Inputs |
|---|---|---|---|
| `virtual` | an offchain transaction | refused: the outputs take the whole input | offchain |
| `proof` | a proof that joins a batch (renewal, boarding) | `{"from": input, "max": n}`, the most that may leave | offchain, or `"type": "onchain"` for a boarding deposit |
| `onchain` | a bitcoin transaction | required, as for `proof` | onchain |

A `virtual` or `onchain` template must spend at least one function with a covenant: `virtual templates must carry an arkade packet`.

`delegation.schedule` says when an input is due. With none, a coin is spent as soon as it is there. `{"before_expiry_seconds": n}` waits until that long before an offchain coin expires. `{"min_confirmations": n}` waits for an onchain coin to be buried.

- **Arguments** bind every constructor field, by its flattened name: a struct parameter `AssetId oracleId` is `"oracleId.txid"` and `"oracleId.gidx"`, a `ScriptPubKey to` is `"to.program"` and `"to.version"`, an array `pubkey[2] guards` is `"guards.0"` and `"guards.1"`. An argument depends only on variables: an expression in it that reads the input, its assets or the time makes every delegation fail (`a watch needs context-free contract arguments`). A contract the covenant instantiates is one more argument, named as its placeholder without the outer brackets: `"CONTRACT:SingleSig(<receiver>)": {"program": "payout"}`, or a `bytes32`.
- **A binding** is an integer, a boolean, or a string that concatenates hex, `<variable>` and `$(expression)`. `"5120<program>"` is a taproot output script. `"$(<pk> 1 32 OP_SUBSTR)"` runs Script at build time and must leave exactly one item, here the x-only key of a 33-byte one. One space between tokens, no nesting.
- **Outputs** take every sat of every input exactly once: each input needs exactly one draw with no `amount`, the remainder. `locking` is `{"from": input}` for the same script, `{"contract": {...}}` for a contract, or a script string.
- **Indexes.** Outputs take the order of the list, and the extension output goes last (in a `proof`, after the offchain outputs). To put the extension elsewhere, give every output an `"index"` and place the extension with `"packets": {"output_index": n}`. Either every output has an index or none.
- **A locktime in the function** needs no field. An executor reads `OP_CHECKLOCKTIMEVERIFY` from the spent leaf and waits for it. Write every deadline as `require(after(deadline))` in the `tapscript` function the template spends, beside `checkSig(operatorSig, tweak(operator, fn))`. An executor does not read `checkTime` from the Arkade Script, so it tries the spend as soon as the coin arrives, and arkd refuses it every time until the time comes; those refusals count toward switching the template off. A `proof` may spend such a leaf for an offchain input, not for an onchain one.
- **A deadline must come before the coin expires.** An offchain coin that expires is swept by the operator, and no template spends it.

[references/template-v1.md](references/template-v1.md) lists the fields, the three templates this skill was written from, and what each refusal means. Read it when a registration is refused or the template is not one of the shapes above.

### Packets

A coin whose terms travel in an extension packet needs the template to say what happens to the packet types its contract reads. Each rule names one type.

```json
"packets": {
  "rules": [{"type": 64, "action": "copy", "from": "offer"}],
  "unmatched": "drop"
}
```

`copy` carries the packet to the new transaction, `emit` writes one from a binding, `drop` discards one. A packet no rule handles is dropped (`"unmatched": "drop"`, the default). Set `"unmatched": "reject"` only when a coin carrying an unexpected packet must not be spent at all.

## Check it before anyone registers it

[scripts/check](scripts/check) runs the documents through executord's own engine, with no executor and no network. It needs Go; the first run downloads the engine.

```bash
cd <this skill>/scripts/check
go run . template.json - contract.artifact.json          # ids, or the refusal
go run . -operator <operatorPubkey> -exit-delay <unilateralExitDelay> \
  template.json delegation.json contract.artifact.json   # and the script each input resolves to
```

It prints the id an executor will return for each artifact and for the template, so the template can name its artifacts, and the app its template, before anything is posted. With a delegation, the `operatorPubkey` of the executor's `/v1/info` and the `unilateralExitDelay` of arkd's `/v1/info`, it prints the script of each input: compare it with the script the SDK derives. Without them it uses placeholder keys, and the scripts are not that network's. It prints the artifact ids even when the template is refused, so a first run that fails still gives the id to write into the template.

It mirrors what an executor checks at registration and at a delegation, including the code hash of each artifact, the signers of the spent leaves and the hex of every variable. It does not decrypt: give sealed variables as plaintext. It does not check a template with a `trigger`, which only whoever runs the executor registers. `go.mod` pins the engine to a commit of arkade-os/executor; an id that differs from the one a live executor returns means that executor runs another version.

Some values pass every check here and at registration, and fail only when a coin is there. Check them in the page before registering a delegation:

- **A `5120<program>` output needs a valid taproot key.** 32 arbitrary bytes are a point on the curve about half the time. Anything else is refused at every attempt: `an offchain output needs a valid taproot key`. The coin is then ineligible: it never moves, and it does not count against the template.
- **An exit path's delay must be at least the operator's `unilateralExitDelay`.** arkd refuses to spend a coin whose script has a shorter one: `exit delay is too short`. Take the delay from the SDK session, never from a constant, or name `<OPERATOR_EXIT_DELAY>` in the contract. It is part of the address, so it cannot be fixed afterwards. Each refusal counts against the template.

## Register

Artifacts first, then the templates that name them. A document travels as a JSON string inside `{"document": ...}`, and every request other than `GET` needs `Content-Type: application/json`.

```bash
post() {
  jq -Rs '{document: .}' "$2" |
    curl -sS --fail-with-body -X POST -H 'content-type: application/json' --data-binary @- "$url/v1/$1"
}
post artifact contract.artifact.json   # .artifact.id goes into the template
post template renew.json               # .template.id goes into the app
```

- An id is the hash of the document's canonical form. Registering twice returns the same id, so a deploy script can always post. The canonical form changes with the executor version: since v0.0.8 an explicit `"unmatched": "drop"` is dropped from it, so a template that wrote it has a new id, and one that left `unmatched` out keeps its id but now drops unmatched packets.
- The template names its artifacts by id, and the app names its templates by id. Commit both ids. A test that recomputes them catches a contract edit that silently changed an address.
- The public port (`7080`) reads artifacts and templates. It also registers them only when the executor runs with `EXECUTOR_PUBLIC_REGISTRY=true`; otherwise whoever runs it posts them on the admin port (`7081`), which has no authentication and stays behind its own proxy.
- At startup, ask the executor what it has: `GET /v1/info` returns `operatorPubkey`, arkd's current signer key, and `GET /v1/template/<id>` returns `.template.status`. Addresses depend on that key. If it is not the key the SDK session uses, or the template answers 404 or any status but `active`, the page keeps doing the step itself.

## Delegate

```bash
curl -sS -X POST -H 'content-type: application/json' "$url/v1/delegation" -d '{
  "templateId": "<template id>",
  "variables": {"owner": "02…33 bytes", "exit_delay": "040040", "renewal_window": "805101", "max_fee": "e803"},
  "expiresAt": 0
}'
```

- **Every value is lower-case hex of the bytes Script would push.** A `pubkey` is the 33-byte compressed key. An `int` is a minimal little-endian script number, with an extra `00` when the top bit is set: 1000 is `e803`, 86400 is `805101`, 128 is `8000`, 4194308 (2,048 seconds as a BIP68 sequence) is `040040`, and 0 is the empty string. Decimal text is the usual mistake. `"1000"` is refused (`00` ends a non-minimal number), but `"1001"` is valid hex for 272 and is accepted: the address check below is what catches it. Upper-case hex is refused.
- Send every declared variable and nothing else.
- `expiresAt` is unix seconds, at least a day ahead by default; 0 never expires.
- The reply lists `delegation.inputs[].address`. Compare it with the address the SDK derived before showing either to a user. A mismatch means the artifact, an argument or a key differs, and a coin sent there would not be the one the page tracks.
- Register each delegation at startup and verify the returned address before relying on the executor. The same template and variables return the same delegation while the signer key stays the same. Register again if coverage lapses. Keep the local fallback available while coverage is uncertain. A delegation that never received a coin is dropped after a week by default, and sooner when the executor is full.
- A new delegation is always built on arkd's current signer key. After arkd rotates that key, and once the executor has restarted and read it, the same registration returns a new delegation at a new address, while the old one keeps serving its coins until the old key's cutoff. Compare the address again at every start, and move coins to the new one.
- One delegation covers every coin that arrives at its address. A contract whose script is the same for all its coins, with the state in a packet, needs one delegation for the whole market, not one per coin.
- Several delegations can watch one address. Each coin goes to the one that can spend it now, then to the one due first; when the template finds a coin ineligible or arkd refuses its spend, the coin passes to the next.
- The public port defaults to five requests per second per connecting IP address. Tabs using the same IP share that limit. Behind a reverse proxy the executor sees the proxy's IP, and the proxy may also enforce its own limit. Send delegations one after another.

`GET /v1/delegation?address=<address>` returns the delegation and its coins: `status`, `due`, `expiresAt` and `spentBy`. That is how the page tells a user why a coin moved while they were away. When several delegations share the address, it returns the newest active one, with its own coins only.

### Several people watching the same contract

Twelve signers watching nine addresses can make 108 lookups every time the page refreshes. One lookup per address can serve all twelve when they expect the same delegation.

- If the app already has a coordinator, register each delegation once there at startup and share status checks with authorized members. Group only matching requests for the same executor, network, contract, template, variables and expiry policy. Keep signing keys on each signer's device.
- Reuse the app's event stream to send the result and the time it was checked. Keep status updates separate from the cursor used to replay approvals. A slow executor must not hold up an approval. A status update is never an approval.
- Each client checks the delegation ID, template and address against the contract it expects. If the address lookup returns a newer delegation, the older one may still be active. An operator running its own executor can check the expected ID privately with `GET /v1/admin/delegation/<id>` on the admin port. With only the public address lookup, show the older watch as unconfirmed and keep the local fallback available.
- Treat stale or missing reports as unconfirmed too. Verify a payout through the indexer before marking it paid.
- Combine overlapping reads. Space out fallback checks and honor `Retry-After` on a 429. If a submission times out, check the delegation or transaction outcome before deciding whether another submission is needed.

## Renewal

A coin expires. Anything meant to live longer than one batch needs a `renew` function and a `proof` template like the one above. The executor's own default, `DelegatedVtxo` in its `templates/artifacts/`, renews with:

```solidity
function renew() {
  require(checkTime(this.expiry - renewalWindow));
  require(tx.proof.field("type") == "register");
  require(tx.proof.field("onchain_output_indexes") == "[]");
  let renewed = this.activeInputIndex - 1;
  require(tx.outputs[renewed].value + maxFee >= tx.input.current.value);
  require(this.tunnel(renewed, {script: true, value: false, assets: true}));
}
```

- **Input 0 of a proof is its message.** The coin at input `i` pays output `i - 1`, hence `activeInputIndex - 1`.
- **The window is when a coin becomes eligible, not when it is renewed.** A template that pays fees is never due before half the coin's life, whatever the window, so it does not pay in every batch. An executor may then hold it until shortly before it expires (`EXECUTOR_RESERVE`, 15 minutes by default) so that renewals share a batch. Do not read a coin that is inside its window and not yet renewed as a failure.
- **Leave room for the fee.** The coin must hold its dust plus `maxFee`. A coin that the fee would push under dust is skipped: it is not renewed and it does not count as a failure, so it expires quietly.
- **A new coin expires with the earliest coin it was made from.** A counterparty can spend an old coin next to yours and shorten its life. Renewal is what puts it back.
- **Carry the state.** `copy` the packets the contract reads and route the assets, as above. A renewal that drops them leaves a coin its own script can no longer spend.

## What switches a template off

A template refused ten times in a row (default) is disabled for everyone, until whoever runs the executor enables it again. A success resets the count. What counts is arkd refusing a transaction the template built. These do not count: coins the template finds ineligible (a packet it rejects, an expression that fails), coins arkd refuses for their state, and coins that fees or dust leave unspendable. Nobody disables a template by sending odd coins to its address.

- A spend arkd refuses at every attempt, such as one tried before a `checkTime` passes, does count. Ten of them switch the template off for everyone who uses it.
- The template cannot be changed. A fix is a new document, a new id, a new registration, and new delegations from the app.

## Prove it on regtest

Extend the one end-to-end test of `arkade-regtest`; do not add a second suite. This skill describes executor v0.0.8 and later. `arkade-regtest` may pin an older image (it pinned `v0.0.6`): set `EXECUTOR_IMAGE` in the env file to a current release, and check `.version` of `/v1/info` once it is up. Start the stack with the executor:

```bash
node regtest/regtest.mjs start --env .env.regtest --profile executor
```

It serves the public API on `7280` and the admin API on `7281`. Then, in the test: register the artifact and the template on the admin port, register the delegation on the public port, fund the address it returned with a plain send, and wait until `GET /v1/delegation?address=` shows the coin `spent`. Assert the result through the indexer: the output the template promised exists, with its value, packets and assets. No page and no SDK call sends that transaction. If one does, the test proves the page, not the executor.

- A deadline is checked against chain time. With `AUTOMINE_INTERVAL=0` nothing mines: after the deadline, mine a dozen blocks, or the refund never becomes eligible.
- A renewal is due `renewal_window` seconds before the coin expires, and never before half the coin's life when the template pays fees. It then joins a batch at the later of that and `expiry − EXECUTOR_RESERVE`. On regtest, run a coin expiry shorter than the reserve (the executor's own stack uses 512 seconds) and expect the renewal at half its life.
- When nothing happens, the admin port explains it: `GET /v1/admin/delegation/<id>/attempts` lists each try and its refusal, and `GET /v1/admin/status` the queue.
- For a shared contract, open separate browser sessions for the signers. Count requests from both the browsers and the coordinator through activation and the next status update. Check that adding a signer leaves the upstream lookup count unchanged. Keep every session open through a timed payout and verify the output without reloading or submitting twice.
