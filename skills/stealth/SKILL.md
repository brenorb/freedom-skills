---
name: stealth
description: Use when the user wants to audit the privacy of their own Bitcoin wallet, addresses or coins (address reuse, change detection, input merging, dust, consolidation and similar on-chain leaks) with Stealth against their own Bitcoin Core node, through its CLI or HTTP API, and to explain the report's findings, severities and corrections.
compatibility: Requires Stealth's stealth-cli (and stealth-api for HTTP use) built from source with Rust, and RPC access to the user's own Bitcoin Core node with txindex=1. Tested on Linux with Bitcoin Core regtest; the API example and removing the scan wallets also use curl and jq, and the filtered route uses jq.
metadata:
  version: "0.1.0+s1"
  repository: "https://github.com/stealth-bitcoin/stealth"
---

# Stealth

Stealth reads a wallet's history from the user's own Bitcoin Core node and reports the
privacy leaks a chain-analysis firm would see. The scan itself runs on the user's machine
and asks only their node.

When the user has given a descriptor, address or coins and their node's RPC URL, run the
matching scan first, once they have answered the question in
[Where the data goes](#where-the-data-goes). Check the install or the node only if the scan
fails.

Set the node once per shell. Always pass the URL explicitly; never rely on Stealth guessing
a port:

- `BITCOIN_RPC_URL`: `http://127.0.0.1:8332` for a local mainnet node (signet `38332`,
  testnet4 `48332`, regtest `18443`), or the address the user gives.
- `BITCOIN_RPC_COOKIE`: the node's `.cookie` file, in its data directory (`~/.bitcoin` on
  Linux, `~/Library/Application Support/Bitcoin` on macOS; test networks use a subfolder
  such as `signet/`). With `rpcuser`/`rpcpassword` instead, replace `--rpc-cookie` with
  `--rpc-user "$USER_NAME"` and put the password in `STEALTH_RPC_PASS`, never on the
  command line.

## Where the data goes

- Stays local: the scan, the chain data (only from the user's node), and the report file
  if it is written to disk and not read back into the chat.
- Seen by the model provider, unless the model runs locally (a filtered session hides only
  some values, see [Filtered sessions](#filtered-sessions)): anything the user pastes into
  the chat (an xpub reveals every address of the wallet, past and future) and every command
  output the agent reads, including the report with its addresses and txids.

Before the first scan, and before you read a wallet file, a descriptor or a report, ask the
user whether their model may see the wallet data, unless they already said. Anything
already pasted into an unfiltered session has reached the provider; a later choice cannot
undo that.

- The model is trusted, or it is a local model: go on as usual.
- The user wants the data filtered: the session must already run through the
  [Key Redactor](https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md)
  gateway in `--mode filter` with `--mask32`, set up for
  [Codex CLI](https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md#codex-cli-over-http-responses),
  [Claude Code](https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md#claude-code-over-anthropic-messages)
  or [Oh My Pi](https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md#oh-my-pi-over-http-responses).
  You cannot switch the filter on from inside a session. If the check in
  [Filtered sessions](#filtered-sessions) shows this one is not filtered, or filtered
  without `--mask32`, stop before reading anything, point the user to that setup and ask
  them to come back in a session started through it.
- The user wants filtering on a client the hook does not support, or nothing in the chat at
  all: offer the file-only route, which keeps the key and the report out of it. The user
  writes the descriptor into a file (a JSON array, `["wpkh(xpub.../<0;1>/*)"]`); the agent
  runs the key check of [Privacy rules](#privacy-rules), then the block below, without
  opening the file. The report and any error (Stealth quotes a malformed descriptor in its
  error) go to files the agent does not read; the agent tells the user only the exit code.
  On `exit 2` the user reads `stealth-error.txt`; otherwise they open `stealth-report.json`
  and share only what they choose. Or give the user this skill's commands to run themselves.

```bash
stealth-cli scan --descriptors "/absolute/path/to/descriptors.json" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json \
  > stealth-report.json 2> stealth-error.txt; echo "exit $?"
```

## Filtered sessions

Key Redactor filters the text of every request it routes to the model, this file
included. Look at two samples as they reach you: the BIP173 example address
`bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4` and the 32-byte hex
`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`. This shows that text
reaching you is filtered, not that the hook catches every value.

- Both are `CPRV_…_END` placeholders: filtered with `--mask32`; go on.
- Only the address is: filtered without `--mask32`; stop if the user wants the data filtered.
- Neither is: not filtered; stop if the user wants the data filtered.

In a filtered session:

- Values reach you as placeholders; the same exact value gets the same one in a session.
  Never ask the user to paste an original to check it.
- Copy each placeholder as it reached you into this skill's commands, single-quoted when you
  set a variable: `DESCRIPTOR='wpkh([CPRV_…_END/84h/0h/0h]CPRV_…_END/<0;1>/*)'`. Then run the
  key check of [Privacy rules](#privacy-rules) and the scan block with `> stealth-report.json`
  added: the report (with the original values) goes to that file, never into the chat. By
  default the hook restores placeholders only in shell commands, so write a `--descriptors`
  or `--utxos` file through the shell too (a heredoc). A placeholder in any other tool (file
  editing, search, a sub-agent prompt) makes the gateway refuse the reply, and the turn fails.
- The hook holds at most 8,192 values per session, and every value you read counts; past
  that the gateway refuses every later request. Count the findings first (the first line
  prints no value), then read only the worst few. The first line starts with the summary:
  how many findings and warnings, and whether the result is `clean` or `analyzed_nothing`;
  it prints nothing, or `null` and an error, if the scan failed. For warnings, put
  `.warnings` in place of `.findings` in the second line:

```bash
jq -c '.summary, ([.findings[] | {type, severity}] | group_by(.) | map(.[0] + {count: length}))' stealth-report.json
jq -c '.findings | sort_by({CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3}[.severity]) | .[:5][]' stealth-report.json
```

Your replies keep the placeholders. For a result the user can read, write your summary to a
file through the shell, where the hook restores them, and tell the user to open it and
`stealth-report.json`. Read back into the chat, they show placeholders again.

```bash
cat > stealth-summary.txt <<'EOF'
HIGH ADDRESS_REUSE: CPRV_…_END received more than once. Use a new address for every payment.
EOF
```

What the model still sees: exact amounts, derivation paths and descriptor shape, finding
types, severities and description text, timing and counts. It also sees a key or address
the hook did not recognize: it replaces an address, extended key or WIF key only when its
checksum holds, so one with a typo or cut short arrives as typed. If a key or address
reaches you readable, tell the user it has reached the provider.
Without `--mask32` the model also sees any txid the hook has not already recognized in the
session (under a `txid` field, for example): in the JSON report, fields whose names end in
`_txid` or `_txids`, such as `funding_txid` and `conflicted_txids`; in the text form,
`TX <txid>` in finding descriptions. The client can keep the original values in its own UI,
history and logs. The hook's tests cover typed input, a shell read of a file and a failing
command's output on Codex CLI, Claude Code and Oh My Pi; other routes are unverified. See
[Boundaries and limitations](https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md#boundaries-and-limitations).

## Scan with the CLI

A wallet, from its descriptor or bare xpub/zpub. A multipath descriptor (`/<0;1>/*`)
covers receive and change but needs Bitcoin Core 29.0 or later; below that, pass the bare
xpub/zpub or one `/0/*` and one `/1/*` descriptor in a `--descriptors` file. A bare zpub
gets both chains; a bare xpub, whose script type is ambiguous, is scanned as every common
one:

```bash
stealth-cli scan --descriptor "$DESCRIPTOR" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json
```

One address, wrapped as `addr(...)` (a bare address is rejected):

```bash
stealth-cli scan --descriptor "addr($ADDRESS)" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json
```

Several addresses or descriptors: a JSON array such as `["addr(bc1q...)", "addr(bc1p...)"]`
in a file:

```bash
stealth-cli scan --descriptors "/absolute/path/to/descriptors.json" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json
```

Specific coins, with no wallet rescan: a JSON array of `{"txid": "...", "vout": 0}`:

```bash
stealth-cli scan --utxos "/absolute/path/to/utxos.json" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json
```

Exit codes: `0` scan done with nothing to report, `1` scan done with findings or warnings
(not a failure: read the report), `2` error (message on stderr).

A descriptor scan imports into a watch-only wallet on the node, rescans the chain and
unloads the wallet afterwards. Every scan leaves that wallet on the node's disk; see
[Remove the scan wallets](#remove-the-scan-wallets). A UTXO scan needs no rescan.

If the history holds more than 5,000 transactions the scan stops with the count. Loading it
puts a heavy load on the node, so ask the user before scanning again with `--no-limits` or
`--max-txs <N>`.

Do not add `--cache-wallet` unless the user asks for faster repeat scans: it keeps a
`_stealth_cache_<hash>` wallet holding the xpub on the node for reuse.

## Long scans

On mainnet a descriptor rescan takes minutes with `blockfilterindex=1` and can take hours
without it (Stealth's own estimate). Tell the user before starting one, and never let it be
killed: a killed scan leaves its wallet loaded and the node rescanning, and a second try
starts a second rescan beside the first. Run it in the background (or give it to the user
for their own terminal); on the file-only route of [Where the data goes](#where-the-data-goes),
use the `--descriptors` file in place of `--descriptor`:

```bash
nohup stealth-cli scan --descriptor "$DESCRIPTOR" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format json \
  > stealth-report.json 2> stealth-error.txt &
echo $! > stealth-scan.pid
```

Check it from time to time:

```bash
if kill -0 "$(cat stealth-scan.pid)" 2>/dev/null; then echo running
elif test -s stealth-report.json; then echo done
elif test -s stealth-error.txt; then echo failed
else echo interrupted; fi
```

- `running`: wait and check again.
- `done`: the report in `stealth-report.json` is complete.
- `failed`: the scan stopped with an error in `stealth-error.txt` (on the file-only
  route, the user reads it).
- `interrupted`: the scan was killed before writing anything. Its wallet is probably still
  loaded and rescanning: run the unload block of
  [Remove the scan wallets](#remove-the-scan-wallets) before scanning again.

## Scan through the API

For a program or a UI that talks HTTP, start the API in the background, bound to
localhost. Its process id goes to `stealth-api.pid` in the current directory:

```bash
STEALTH_API_BIND=127.0.0.1:20899 STEALTH_RPC_URL="$BITCOIN_RPC_URL" STEALTH_RPC_COOKIE="$BITCOIN_RPC_COOKIE" \
  nohup stealth-api > stealth-api.log 2>&1 &
echo $! > stealth-api.pid
```

Then send a scan; the body takes `descriptor`, `descriptors` or `utxos`, and the answer is
the same JSON report as the CLI's:

```bash
jq -n --arg descriptor "$DESCRIPTOR" '{descriptor: $descriptor}' \
  | curl -s --fail-with-body http://127.0.0.1:20899/api/wallet/scan \
      -H 'content-type: application/json' --data-binary @-
```

A `400` is bad input; a `422` with `error.code` `history_too_large` is the
5,000-transaction limit (send `"no_limits": true` only with the user's agreement). When
done, stop the API from the same directory:

```bash
kill "$(cat stealth-api.pid)"
```

## Read the report

For a person, the text form lists findings worst first:

```bash
stealth-cli scan --descriptor "$DESCRIPTOR" \
  --rpc-url "$BITCOIN_RPC_URL" --rpc-cookie "$BITCOIN_RPC_COOKIE" --format text
```

In the JSON report:

- `findings` are confirmed leaks; `warnings` are weaker signals (dormant coins, coins from
  a known risky source, partly guessable input-output links). Each has a `type` (such as
  `ADDRESS_REUSE`, `CIOH`, `CHANGE_DETECTION`, `DUST`, `CONSOLIDATION`), a `severity`, a
  `description` and `details` naming the addresses or txids involved.
- `severity`: `LOW`, `MEDIUM`, `HIGH` or `CRITICAL`; explain the worst first.
- `correction`: what to do about it. Only the JSON form carries it; relay it with the
  finding, worst first.
- `summary.clean` true means transactions were analyzed and nothing was found.
  `summary.analyzed_nothing` true is not a clean result: the input has no on-chain history,
  the activity is off-chain (Lightning), or the node is behind the tip.
- `stats.addresses_without_history` above 0 (UTXO scans): the node could not serve those
  addresses' history, so their results cover only the listed coins.
- `stats.conflicted_txids`, `mempool_conflicted_txids`, `abandoned_txids`,
  `unavailable_txids`, `orphaned_txids`: transactions left out of the analysis, and why.
  Mention them; a left-out transaction may still have been seen by the network.

Stealth covers the on-chain footprint only. Say so when the user asks about Lightning
payments or anything off-chain.

## Remove the scan wallets

Each scan without `--cache-wallet` leaves a `_stealth_scan_<time>_<pid>_<n>` folder in the
node's wallet directory, unloaded but on disk: its `wallet.dat` holds the scanned
descriptors (with the xpub) or addresses. Anyone who can read the node's disk can see what
was scanned. Set `BITCOIN_WALLET_DIR` to that directory (`wallets` inside the data
directory, for example `~/.bitcoin/wallets`; test networks use `signet/wallets` and the
like) and list them:

```bash
ls -d "$BITCOIN_WALLET_DIR"/_stealth_scan_*
```

Tell the user what is there. Before removing anything, make sure no scan of theirs is
still running, then unload any scan wallet the node still has loaded (a killed scan leaves
one loaded and rescanning; this stops the rescan too). With `rpcuser`, replace the
`--user` value with `"$USER_NAME:$STEALTH_RPC_PASS"`:

```bash
rpc() { curl -s --user "$(cat "$BITCOIN_RPC_COOKIE")" "$BITCOIN_RPC_URL$1" \
  --data-binary "{\"jsonrpc\":\"1.0\",\"id\":0,\"method\":\"$2\",\"params\":${3:-[]}}"; }
for wallet in $(rpc "" listwallets | jq -r '.result[] | select(startswith("_stealth_scan_"))'); do
  rpc "/wallet/$wallet" abortrescan | jq -c '.error'
  rpc "" unloadwallet "[\"$wallet\"]" | jq -c '.error'
done
```

It prints two lines per wallet, `null` when the call worked; anything else is the node's
error (for example a rescan that has not stopped yet: run the block again).

Then, with the user's agreement, remove them; this touches only Stealth's scan wallets,
never the user's own:

```bash
rm -r "$BITCOIN_WALLET_DIR"/_stealth_scan_*
```

A `_stealth_cache_<hash>` wallet from `--cache-wallet` is removed the same way, only when
the user asks (use `_stealth_cache_` in both blocks).

## Node requirements

- Bitcoin Core 26 or later (28+ recommended, 29.0+ for multipath descriptors),
  `server=1`, not pruned.
- Set `txindex=1` and check that `getindexinfo` reports a synced transaction
  index. A confirmed wallet payment may otherwise stop the scan with
  `error: the node cannot serve this history: ... synced -txindex ...`.
  Check pruning with `getblockchaininfo`. A pruned node needs a complete
  local chain before it can serve this history. Ask before rebuilding.
- On a fully indexed node, check a pasted outpoint for a typo when the
  transaction is missing. If a wallet lists the confirmed transaction and
  the node cannot retrieve it, investigate the node and wallet indexes.
  Never interpret missing history as a clean result. At the pinned revision
  these failures use CLI exit 2 and HTTP 502 with `error.code` set to
  `scan_failed`. Inspect the message locally to distinguish causes.
- Small coinbase payouts can still yield high-severity dust. The equivalent
  ordinary fan-out can be critical. A mined unsigned version above the
  signed 32-bit limit can be scanned. Check the report even on success.
- `blockfilterindex=1` for descriptor scans in minutes instead of hours.

## Install

Build both binaries from the Stealth repository with a Rust toolchain:

```bash
cargo install --git https://github.com/stealth-bitcoin/stealth --rev 14d3c10b3b96cac8718f153aa34a2e261b10f991 stealth-cli stealth-api
```

`stealth-cli --help` lists every flag.

## Privacy rules

- Chain data comes only from the user's own node. Never look up the user's addresses,
  txids or xpub on a block explorer, mempool.space, an Electrum server or any other outside
  service, not even to check a finding.
- Never send descriptors, xpubs, addresses or the report to a third party, and follow
  [Where the data goes](#where-the-data-goes) for what the model provider sees. Do not
  repeat an xpub in replies or write it into files the user did not ask for.
- A remote node is acceptable only when it is the user's own, reached over a private link
  (SSH tunnel, Tor, VPN); its operator sees every address scanned.
- Never ask for a private key (xprv, tprv, zprv, a WIF key, a seed). If you can read one in
  the user's input, even inside a descriptor, do not run the scan: Stealth refuses a bare
  private extended key but passes one inside a descriptor to the node. Tell the user the key
  is now exposed to this chat and its model provider, that the wallet should be treated as
  compromised, and ask for the public form (xpub, zpub, or the descriptor with public keys).
- When you cannot see the key (a placeholder, or a file you do not open), run this check
  before any scan, on what you scan: `DESCRIPTOR` as printed, in the command that sets it;
  for an address, replace both `"$DESCRIPTOR"` with `"$ADDRESS"`, set in that command; for
  a file, replace both `<<< "$DESCRIPTOR"` with `< "/absolute/path/to/descriptors.json"`
  (the `--descriptors` or `--utxos` file). It finds extended private keys and WIF keys, not
  a seed. Scan only on `public`. On `private`, do not scan: tell the user the key did not
  reach the model provider (a filtered client may still keep it) and ask for the public
  form. On `unread` it read nothing or `grep` failed: fix the variable, the path or `grep`.

```bash
if ! grep -q '[^[:space:]]' <<< "$DESCRIPTOR"; then echo unread
else grep -Eq '(^|[^0-9A-Za-z#])([A-Za-z]prv|[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}([^0-9A-Za-z]|$))' \
  <<< "$DESCRIPTOR" && echo private || case $? in 1) echo public ;; *) echo unread ;; esac; fi
```
