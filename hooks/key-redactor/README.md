# Key Redactor

Key Redactor hides recognized wallet data from the model. In the recommended `watch-only` mode, a local tool can receive a real address while a seed phrase or private key stays hidden behind a placeholder such as `CPRV_…_END`. Later model requests filter tool results and replayed arguments again. Ordinary assistant replies keep the placeholders.

The package runs on Node.js 22 or later using built-in modules. Keep this directory together, including the bundled BIP39 word lists. Stealth and Rampart are optional. The boundary design follows this repository's [Rampart hook pair](../rampart-pre-send/README.md).

The canonical path is `hooks/key-redactor/`. The [old website link](https://freedomskills.dev/entry.html?hook=crypto-privacy) redirects to [Key Redactor](https://freedomskills.dev/entry.html?hook=key-redactor). Existing CLI commands and library imports under `hooks/crypto-privacy/` still work in a full checkout. The gateway keeps the existing `CRYPTO_PRIVACY_*` environment variables.

## Install

Clone the repository if you do not have a checkout yet.

~~~sh
git clone https://github.com/brenorb/freedom-skills.git
cd freedom-skills
~~~

The [Claude Code plugin](#claude-code-plugin) installs without a checkout. For everything else, follow the setup for [Codex CLI](#codex-cli-over-http-responses), [Claude Code](#claude-code-plugin), [Oh My Pi](#oh-my-pi-over-http-responses), or a [standalone integration](#standalone-process-or-library).

## Choose a mode for each session

Choose the mode explicitly. Key Redactor never infers trust from the model name, provider or endpoint.

| Mode | What the model sees | What a configured tool or local reveal receives |
|---|---|---|
| **`--mode watch-only` (recommended)** | Placeholders | Public lookup values such as addresses, public keys and labelled transaction IDs. Recognized secrets and ambiguous values stay masked. |
| `--mode redact` | Placeholders | Only placeholders for detected data, including addresses. Use this for support reports or when tools need no originals. |
| `--mode filter` | Placeholders | Recognized originals, potentially including spending credentials. Use only when the receiving tools can handle those values safely. |
| `--mode trusted` | Original values | Original values. Choose this to pass through requests and replies unchanged. |

For example, suppose the model sees `{"address":"CPRV_A…","mnemonic":"CPRV_B…"}` and copies both placeholders into a tool call. These abbreviated markers illustrate the result for a configured structured tool.

| Mode | Local execution copy |
|---|---|
| `watch-only` | `{"address":"mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn","mnemonic":"CPRV_B…"}` |
| `redact` | `{"address":"CPRV_A…","mnemonic":"CPRV_B…"}` |

The tool can reject a placeholder when it needs a usable credential. The hook never substitutes a dummy key. Both modes also scan literal values supplied directly in tool arguments. The `reveal-local` operation follows the same recovery policy.

### What watch-only can restore

- Public destinations include supported Bitcoin, Silent Payments, Liquid, Ark, Spark and Taproot Assets addresses, payment names and reusable codes. Public keys include SEC keys, extended public keys and Nostr `npub`. A public key or xpub can still disclose wallet activity. Labelled public identifiers, outpoints, BOLT11 invoices and BOLT12 offers can also be restored. For Liquid, a tool can recover an asset ID while asset and value blinders stay masked in both labelled text and structured fields.
- Permanent placeholders cover recognized recovery words, WIF and extended private keys, `nsec` and `ncryptsec`, Nostr Wallet Connect URIs, preimages, blinding secrets, ArkNotes, Cashu tokens and proof fields, Fedimint notes and API secrets. Mixed descriptors keep each component's policy. A descriptor with a masked private key cannot be used as a complete wallet descriptor.
- Keep opaque or ambiguous data masked as a precaution. Examples include PSBT/PSET payloads, LNURL links, BOLT12 requests, invoices and payer proofs, Fedimint invites that may contain credentials, Nostr TLV pointers and unclassified descriptor hex. A masked invite may identify a public federation.
- Both new modes mask standalone 32-byte hex, including unrelated checksums. Public context such as `txid` permits recovery in `watch-only`. A private label takes precedence, and a previously hidden value stays hidden in later turns. The hook cannot infer whether a raw 32-byte value labelled as a transaction ID is actually a private key. With `filter`, use `--mask32` to extend contextual detection to unlabelled hex.

### Make a support report

Run once per report, using separate input and output paths.

~~~sh
node hooks/key-redactor/key-redactor.mjs report --mode redact < wallet.log > support.log
~~~

The command buffers one UTF-8 report (up to 8 MiB each for input and output), then writes the filtered copy. Equal detected values share one marker inside that report. Fresh invocations generate independent markers for raw input. Existing placeholders are preserved. Review the result before sharing. Unsupported formats, amounts, timestamps and other identifying context can remain visible.

## Codex CLI over HTTP Responses

Start a gateway for one conversation. Generate a fresh client token and export it for the gateway and Codex. If the upstream requires a bearer key, supply it separately in `CRYPTO_PRIVACY_UPSTREAM_KEY` in the gateway process's environment. The example uses the OpenAI API endpoint. Substitute the HTTPS Responses endpoint and the bearer key for your chosen provider. For loopback providers the gateway also accepts HTTP at `127.0.0.1`.

From the repository root:

~~~sh
export CRYPTO_PRIVACY_CLIENT_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
CRYPTO_PRIVACY_UPSTREAM_KEY="$OPENAI_API_KEY" \
  node hooks/key-redactor/key-redactor.mjs gateway \
  --mode watch-only --port 3146 --upstream https://api.openai.com/v1/responses &
~~~

The gateway prints its mode and loopback URL once it is ready. Launch local Codex with that URL and a model offered by the upstream:

~~~sh
codex -m "$YOUR_RESPONSES_MODEL" \
  -c 'model_provider="key_redactor"' \
  -c 'model_providers.key_redactor={name="Key Redactor",base_url="http://127.0.0.1:3146/v1",wire_api="responses",env_key="CRYPTO_PRIVACY_CLIENT_TOKEN",requires_openai_auth=false,supports_websockets=false}'
~~~

Use the same provider overrides with `codex exec` for a noninteractive run. Supplying the prompt on stdin keeps its original text out of shell arguments. Persistent provider configuration belongs in Codex user configuration with `supports_websockets=false` for this adapter. Keep the upstream key out of the Codex process. Add the client-token variable to the Codex shell environment exclusions to keep it out of the tools it spawns. Stop the gateway when the conversation is finished and start each new conversation with a separate gateway and client token. Omit `--port` for a free port and use the URL printed at startup. [Codex configuration reference](https://developers.openai.com/codex/config-reference)

Restoration defaults to declared, unnamespaced shell functions `exec_command`, `shell_command`, `Bash`, `bash`, and `write_stdin`. `--restore-tools exec_command,local_wallet:derive_address` replaces that list and enables exact names from the tool catalog. Enable tools whose destinations can receive the original data. Structured argument objects preserve nested keys, values and types. An explicitly enabled custom tool can restore text when its declaration specifies `format.type = "text"`. Grammar-based custom inputs and unlisted tools reject calls containing restorable placeholders. Permanent markers pass through unchanged. Inside recognized shell source fields, restoration is limited to shell atoms made from literal characters. Values with spaces, quotes or shell syntax require structured arguments.

Codex receives restored calls before its ordinary sandbox and approval checks. Tools can log, forward, write, or act on restored data according to their own behavior. Wallet commands should validate restored descriptors locally before using them.

## Claude Code plugin

The plugin uses Claude Code's own hooks, so it works with a Claude subscription or an API key, in the terminal and in the desktop app's Code tab. It needs `node` 22 or later on the `PATH` and Claude Code 2.1.295 or later.

~~~sh
claude plugin marketplace add brenorb/freedom-skills
claude plugin install key-redactor@freedom-skills
~~~

Start a new session afterwards. The mode is `watch-only` unless you choose `redact` with `/plugin configure key-redactor@freedom-skills`. The `filter` and `trusted` modes are not available here.

| Step | What the plugin does |
|---|---|
| You send a message | Claude Code hooks cannot rewrite a prompt. A message with a recognized secret is blocked, and you get a masked copy to send instead. Bare 32-byte hex asks for one confirmation. A typed address or other public identifier goes through with a notice in `watch-only` and is blocked in `redact`. |
| You mention a file with `@` | The file is checked first. If it contains a secret, the message is blocked. Write the path without `@` so Claude reads it through a filtered tool. |
| A tool returns output | Detected values are replaced before Claude sees them. JSON keeps its layout. |
| Claude calls a local tool | In `watch-only`, shell, file and search tools receive public values. In auto mode, Claude Code asks you to approve a call that had a value restored. Edits that would write a permanent placeholder into a file are denied. |
| Claude calls a web or MCP tool | A call with a restorable placeholder is denied, unless its exact name is in the `restore_tools` setting. |
| All tools in a step have finished | The final results are checked once more before the next model request. If a secret is still there, the turn stops. |

The last check matters for **failed commands**, because Claude Code does not let hooks replace an error's text. The turn stops before the secret is sent, but the text stays in the conversation. Rewind to before that step or start a new session. The plugin blocks your next message once as a reminder, and a second message lets Claude see the text. In `watch-only`, public values and unlabelled hex in a failed command's output reach Claude.

These paths have no hook that can filter them, so keep wallet data out of them: images and PDFs, `CLAUDE.md` and memory files, text inserted by slash commands and skills, MCP resources mentioned with `@`, output of commands you run yourself with `!`, and Claude's own replies. Unlike the gateway, the plugin does not mask literal values that Claude writes into a tool call.

Placeholders last for one session, including when you resume it. Their state is stored for up to 90 days in `~/.claude/plugins/data/`, readable only by your user. It contains the session's marker key and the public originals. Secrets are stored as keyed fingerprints, never as text. Claude Code's own transcripts under `~/.claude/projects/` still hold the original tool output. If the hook fails while checking a message or tool call, that step is blocked.

## Claude Code over Anthropic Messages

The gateway is an alternative for `claude --bare` with an Anthropic API key. It filters the complete model request, so it also covers failed commands and typed prompts without blocking them. It rejects the system-role messages that Claude Code 2.1.353 sends without `--bare`. Use the plugin for ordinary sessions.

Start a gateway with `--wire-api anthropic-messages` and pass its printed origin as `ANTHROPIC_BASE_URL`. In the example, `CRYPTO_PRIVACY_CLIENT_TOKEN` is a fresh local token from the same setup as above. The Anthropic API key is supplied to the gateway process alone.

~~~sh
CRYPTO_PRIVACY_UPSTREAM_KEY="$ANTHROPIC_API_KEY" \
  node hooks/key-redactor/key-redactor.mjs gateway \
  --wire-api anthropic-messages --mode watch-only --port 3147 \
  --upstream https://api.anthropic.com/v1/messages &

ANTHROPIC_BASE_URL=http://127.0.0.1:3147 \
ANTHROPIC_API_KEY="$CRYPTO_PRIVACY_CLIENT_TOKEN" \
  claude --bare
~~~

The gateway accepts Anthropic API-key or bearer authentication locally, binds each protected session to the first Claude Code session ID, and supports the textual Messages create route including Claude Code's `?beta=true` form. It holds SSE tool fragments until a complete message arrives and restores configured local inputs before Claude Code applies its permissions. In filter mode it removes Claude Code's billing annotation from system content, since that annotation can contain a prompt fingerprint. The suite verifies the local protocol with synthetic responses. Compatibility with hosted Anthropic billing and features that use separate endpoints remains unverified. `count_tokens`, attachments, provider-executed tools, and server-managed containers are outside the supported route. [Claude Code gateway configuration](https://code.claude.com/docs/en/llm-gateway-connect) · [Anthropic Messages streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)

## Oh My Pi over HTTP Responses

Start a gateway in the mode you choose and use its printed base URL in a custom Oh My Pi (`omp`) provider. Add the following entry to the active agent directory's `models.yml` under `providers`. Set the model ID and limits to match the configured upstream and export the same `CRYPTO_PRIVACY_CLIENT_TOKEN` given to the gateway.

~~~yaml
providers:
  key-redactor:
    baseUrl: http://127.0.0.1:3146/v1
    api: openai-responses
    apiKey: CRYPTO_PRIVACY_CLIENT_TOKEN
    authHeader: true
    models:
      - id: your-model
        name: Your model through the privacy gateway
        contextWindow: 128000
        maxTokens: 8192
~~~

Select it with `omp --model key-redactor/your-model`. Use `--offline --no-title` to restrict auxiliary provider selection and disable automatic titles. Set `retry.modelFallback: false` in the same profile to keep provider failures on the configured route. The verified path uses OMP's built-in `bash` tool with its approval rules. Local JSON events can show original inputs, restored shell arguments, and the shell's output. [Oh My Pi custom providers](https://upd.dev/can1357/oh-my-pi/src/branch/main/docs/providers.md#custom-providers-in-models-yml) · [Oh My Pi settings](https://github.com/can1357/oh-my-pi/blob/main/docs/settings.md#retry-and-fallback)

## Standalone process or library

Use one `stdio` subprocess for both boundaries of a conversation. Send UTF-8 newline-delimited JSON to `node hooks/key-redactor/key-redactor.mjs stdio --mode watch-only`. Read one response line per request. A client can split a line across writes. The worker waits for the full frame before returning a result.

| Request | Meaning |
|---|---|
| `{"op":"redact","value":"…"}` | Filter a complete model-facing string, array or object. |
| `{"op":"restore-tool","value":{"address":"CPRV_…_END"}}` | Restore the structured execution copy. Pass `"syntax":"shell"` for shell source, or `"syntax":"opaque"` to reject restorable placeholders in an opaque grammar. |
| `{"op":"reveal-local","value":"CPRV_…_END"}` | Reveal only recoverable values to the local caller. Filter that text again before sending it to a protected model. |

Success sends `{"ok":true,"value":…}`. A rejected line sends `{"ok":false,"error":"Key Redactor operation rejected"}`. A missing mode, oversized line or truncated final frame stops the worker. Consume stdout privately because restore operations intentionally return originals.

A JavaScript host can import `PrivacySession` from `lib/session.mjs`. Create one instance per conversation with the selected mode, for example `{ mode: "watch-only" }`, call `session.redact(modelPayload)` on each model request, and call `session.restore(toolArguments)` on the local execution copy. A host that starts a new process per event can carry a `watch-only` or `redact` session between them with `session.snapshot()` and the `snapshot` option. For ordinary model replies, use `session.redact(reply)` to catch literal values the model introduced. With a protocol-specific adapter, identify the model-facing content before filtering. Both HTTP adapters filter tool descriptions and JSON Schema `title` and `description` annotations. They preserve tool names and validation rules, and reject requests when a recognized sensitive literal appears in a schema constraint such as `enum` or `const`. A future Stealth integration can use the same library or hold one `stdio` worker open for both boundaries. The original wallet files stay in the local tool's control.

## Custom Elements networks

Both entry points accept repeatable `--elements-network JSON` flags. The same option is available to JavaScript callers as an `elementsNetworks` array. Supply the network's actual parameters. Each field is optional and a Base58 confidential version requires an inner P2PKH or P2SH version from the same profile.

~~~sh
node hooks/key-redactor/key-redactor.mjs stdio --mode watch-only \
  --elements-network '{"witnessHrp":"custom","confidentialHrp":"customq","pubkeyVersion":42,"scriptVersion":43,"confidentialVersion":44,"secretVersion":45}'
~~~

This adds checksummed addresses and WIF for the given network. Extended key versions follow the existing BIP32 and SLIP-132 list. [Elements network parameters](https://github.com/ElementsProject/elements/blob/master/src/kernel/chainparams.cpp)

## Tested formats

| Format | Detection and privacy treatment |
|---|---|
| Bitcoin addresses | Base58Check version and length for P2PKH/P2SH. Bech32 v0 and Bech32m v1–16 with valid witness-program lengths on mainnet, testnet/signet and regtest. Silent Payments checks the `sp` or `tsp` prefix, Bech32m and two compressed points. It covers v0 and the BIP352-compatible framing for versions 1–30. Tests include published mainnet addresses with and without labels, a testnet encoding, and a BIP321 `bitcoin:?sp=…` URI. [BIP13](https://github.com/bitcoin/bips/blob/master/bip-0013.mediawiki), [BIP173](https://github.com/bitcoin/bips/blob/master/bip-0173.mediawiki), [BIP350](https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki), [BIP352](https://github.com/bitcoin/bips/blob/master/bip-0352.mediawiki) |
| Bitcoin public and private keys | Curve-valid compressed and uncompressed SEC keys, context-labelled 32-byte hex including x-only keys, mainnet/testnet WIF, and Bitcoin BIP32 and SLIP-132 extended keys. Encoded private keys require a valid scalar. Extended public keys can reveal wallet derivation and reuse. [Bitcoin Core key encoding](https://github.com/bitcoin/bitcoin/blob/master/src/key_io.cpp), [BIP32](https://github.com/bitcoin/bips/blob/master/bip-0032.mediawiki), [BIP340](https://github.com/bitcoin/bips/blob/master/bip-0340.mediawiki), [SLIP-132](https://github.com/satoshilabs/slips/blob/master/slip-0132.md) |
| Bitcoin descriptors | Masks keys, addresses, raw scripts, hashlocks and origin fingerprints in recognized expressions, and masks the checksum when present. Tested mixed public/private multisig, hardened derivation, multipath, wildcards, Miniscript hashlocks, Taproot trees and Tapscript multisig. Paths, thresholds and tree shape stay visible. The detector can mask components of invalid descriptors. Full grammar, checksum and spend-policy validation belong to the wallet. [BIP380 and descriptor index](https://github.com/bitcoin/bips/blob/master/bip-0380.mediawiki), [Miniscript](https://github.com/bitcoin/bips/blob/master/bip-0379.md), [Taproot descriptors](https://github.com/bitcoin/bips/blob/master/bip-0386.mediawiki), [Multipath](https://github.com/bitcoin/bips/blob/master/bip-0389.mediawiki) |
| Transaction and payment data | Labelled txids, wtxids, outpoints, common explorer paths, contextual block hashes, asset IDs, payment hashes and preimages. Keeps outpoint indices and reuses the same placeholder for known hashes across inputs and outputs. BOLT11 checks the checksum and basic tagged-field layout, including Signet `lntbs`. Textual PSBT/PSET recognition checks Base64 and magic bytes. Signature verification and full PSBT/PSET parsing remain with tools. [BOLT11](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md), [BIP174](https://github.com/bitcoin/bips/blob/master/bip-0174.mediawiki), [PSET](https://github.com/ElementsProject/elements/blob/master/doc/pset.mediawiki) |
| BIP39 recovery phrases | Checks 12, 15, 18, 21 and 24 words against one dictionary and verifies the checksum. Includes all ten published BIP39 word lists and the Russian and Turkish lists from Trezor's reference implementation. Normalizes only for matching. Spaces, tabs, newlines, hyphens, commas, semicolons, slashes, pipes and their supported Unicode equivalents round-trip as originally written. Valid word arrays preserve their JSON shape. Explicit mnemonic, recovery, wallet seed and selected root-secret fields can also protect arbitrary values. [BIP39 word lists](https://github.com/bitcoin/bips/blob/master/bip-0039/bip-0039-wordlists.md), [Trezor word lists](https://github.com/trezor/python-mnemonic/tree/master/src/mnemonic/wordlist), [public test vectors](https://github.com/trezor/python-mnemonic/blob/master/vectors.json) |
| Payment names and reusable codes | BIP47 v1/v2 Base58Check with a point check and BIP351 `pay1…` / `payt1…` Bech32m. BIP353 names with the `₿` symbol and conventional email-style aliases are filtered without DNS or LNURL discovery. This also filters ordinary email addresses of the same shape. [BIP47](https://bips.dev/47/), [BIP351](https://bips.dev/351/), [BIP353](https://bips.dev/353/), [LUD-16](https://github.com/lnurl/luds/blob/luds/16.md) |
| Lightning payment objects and URIs | BOLT12 offers, requests, invoices and payer proofs use ordered BigSize TLV framing and selected required fields. LNURL Bech32 validates the checksum and a decoded HTTP or HTTPS URL. LUD-17 schemes include pay, withdraw, channel and keyauth links. A single percent-decoding pass masks recognized destinations while retaining their exact encoded spelling for tool restoration. Ordinary labels, messages and generic callback URLs remain visible. [BOLT12](https://github.com/lightning/bolts/blob/master/12-offer-encoding.md), [LUD-01](https://github.com/lnurl/luds/blob/luds/01.md), [LUD-17](https://github.com/lnurl/luds/blob/luds/17.md), [BIP321](https://bips.dev/321/) |
| Ark | BOAT1 Bech32m `ark1…` / `tark1…` addresses with Arkade v0 x-only keys or Bark v1 server, policy and delivery framing. ArkNote Base58 bearer strings contain a 32-byte preimage and four-byte value, and the detector masks the whole note. Boarding addresses and VTXO outpoints use ordinary Bitcoin address and identifier recognition. [BOAT1](https://github.com/ark-protocol/boats/blob/master/boat-0001.md), [Arkade ArkNote](https://arkade-os.github.io/ts-sdk/classes/ArkNote.html) |
| Spark and Taproot Assets | Spark Bech32m checks the network prefix, Protobuf framing and compressed identity key, including legacy `sp1…` payloads that share the Silent Payments HRP. Taproot Assets Bech32m checks recognized prefixes, ordered address TLVs, asset ID and public key shapes. A receive address can disclose wallet or asset relationships. [Spark SDK address encoding](https://github.com/buildonspark/spark/blob/main/sdks/js/packages/spark-sdk/src/utils/address.ts), [Taproot Assets network prefixes](https://github.com/lightninglabs/taproot-assets/blob/main/address/params.go), [Taproot Assets address TLVs](https://github.com/lightninglabs/taproot-assets/blob/main/address/records.go) |
| Nostr | Bech32 `npub`, `nsec`, `note`, `nprofile`, `nevent`, `naddr`, `nrelay` and NIP-49 `ncryptsec`. Checks checksums, sizes, relevant curve points and basic TLV layout. Covers hex keys and event IDs in event objects and supported `p`, `e` and `q` tag positions. Recognizes `nostr+walletconnect://` URIs carrying a client scalar. Public keys and pointers are privacy identifiers. NWC credentials can authorize wallet actions. [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md), [NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md), [NIP-47](https://github.com/nostr-protocol/nips/blob/master/47.md), [NIP-49](https://github.com/nostr-protocol/nips/blob/master/49.md) |
| Liquid and Elements | Default Liquid mainnet/testnet and Elements regtest addresses, including confidential Base58Check and Blech32/Blech32m. Custom network parameters use the explicit configuration above. Recognizes `ct` blinding components, SLIP77 masters, labelled blinding keys and factors, and regular descriptor keys. Confidential addresses include blinding public keys and identify destinations. Blinding and view secrets can reveal assets and amounts independently of the wallet's spending key. Redaction also applies to public descriptors. [Network parameters](https://github.com/ElementsProject/elements/blob/master/src/kernel/chainparams.cpp), [Elements address code](https://github.com/ElementsProject/elements/blob/master/src/key_io.cpp), [ELIP150](https://github.com/ElementsProject/ELIPs/blob/main/elip-0150.mediawiki), [SLIP77](https://github.com/satoshilabs/slips/blob/master/slip-0077.md) |
| Cashu | `cashuA` legacy Base64URL JSON and `cashuB` definite-length CBOR, including `cashu:` URIs. Checks basic proof shape and recognized keyset versions. Covers legacy SEC signatures and current compressed BLS signature framing. Decoded proof objects mask the secret, signature, keyset ID and contextual witness, DLEQ and spend-info strings, while keeping their amount fields. A token or proof can carry spending material. Mint verification and spent status stay with the wallet. [NUT-00](https://github.com/cashubtc/nuts/blob/main/00.md), [legacy NUT-00](https://github.com/cashubtc/nuts/blob/main/legacy/00.md), [NUT-02](https://github.com/cashubtc/nuts/blob/main/02.md) |
| Fedimint | Mint v1 out-of-band notes in standard Base64, Base64URL or `fedimint` Base32, and mint v2 prefixed `ECash`. Checks consensus framing and key/field shapes for current note layouts and HTTP or WebSocket guardian URLs. Supports `fed11…` Bech32m and current prefixed Base32 invites. An OOB note contains spending material. An invite identifies the federation and can include a guardian API secret. General federation configuration remains readable, with contextual masking of federation IDs and explicitly identified secrets. [Mint v1](https://docs.rs/fedimint-mint-client/latest/src/fedimint_mint_client/lib.rs.html), [Mint v2 ECash](https://github.com/fedimint/fedimint/blob/master/modules/fedimint-mintv2-client/src/ecash.rs), [invite code](https://github.com/fedimint/fedimint/blob/master/fedimint-core/src/invite_code.rs), [Base32](https://github.com/fedimint/fedimint/blob/master/fedimint-core/src/base32.rs) |

## Boundaries and limitations

| Surface | Covered path |
|---|---|
| Pasted prompts, file results and tool errors | Text carried by a routed Responses or Messages request goes through the filter. The Codex, Claude Code and OMP tests cover direct user input, a shell read of a synthetic wallet file and a nonzero shell exit whose output returns to the model. Other connections are outside this boundary. |
| Model tool calls | The gateway checks complete tool arguments before sending the call to the local client. Replayed arguments and returned text go through filtering again. Provider-hosted tools receive redacted context and have no local restoration path. |
| Streaming and partial data | The gateway buffers the HTTP request and upstream response, then rebuilds SSE from the completed result. Placeholders and values split across provider chunks are handled once the terminal snapshot is available. Incremental display, interrupted completions and values fragmented across independent messages or tool results are unsupported. |
| Other runtime paths | The three filtering modes support textual create calls over HTTP. The Responses adapter sends `store: false`. Images, file/audio inputs, unknown request shapes, server-side conversation references, background mode and compaction routes are rejected. Provider-issued encrypted reasoning or signed thinking can be replayed within the issuing gateway session. The Messages adapter rejects readable signed thinking containing a recognized sensitive value, so it can avoid exposing the value while preserving the integrity of accepted blocks. Codex's native `PreModelRequest` event is diagnostic. Desktop chat, WebSocket, cloud and nested-harness routes remain unverified. [Codex hook contracts](https://developers.openai.com/codex/hooks/), [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create/) |
| Local logs and storage | The gateway avoids logging request bodies, tool arguments, provider errors and mapping values. HTTP errors omit original input. The host can retain original prompts, restored commands and tool output in its UI, history or debug logs. Shell history, OS crash dumps, other hooks and independent tool network traffic stay outside this boundary. |
| Recognition limits | Unsupported forms include unseparated mnemonic text, custom dictionaries, arbitrary encodings, multiply percent-encoded values, unknown token variants or unconfigured network parameters, free-form recovery passphrases, raw wallet backups and binary attachments. A supported-looking string can match a short checksum by coincidence. Exact repeats preserve identity. Alternate encodings, case changes and cryptographically related values can produce distinct placeholders. Amounts, path structure, timing, descriptions and repeated-value patterns can remain visible. |

RGB uses separately versioned invoice, recipient-seal and consignment encodings. Its formats are outside this filter's recognition. Bitcoin addresses and keys embedded as recognizable literals can still be detected by their own format rules. The extension validators check encodings and local structure. Full invoice signatures, Ark VTXO policy and spendability, Taproot Asset proofs and Spark transfer state belong to the wallet. [RGB invoice documentation](https://docs.rgb.info/annexes/invoices), [RGB releases and format changes](https://github.com/RGB-WG/rgb/releases)

A random per-session HMAC key yields the same opaque placeholder for each exact recognized string in one process. The inverse lookup accepts only markers issued by that process. A collision rejects the operation, and capacity checks run before committing new mappings. Other sessions and restarts use fresh keys and maps. Only recoverable entries retain original strings. Permanent entries retain keyed HMAC fingerprints, lengths and policy metadata in memory for repeat detection, without a reverse mapping. The process still handles input in memory and cannot promise secure erasure of JavaScript strings. A gateway in any filtering mode binds to the first accepted Codex thread or Claude Code session ID, even if another thread shares its provider cache key. A bare Responses client without thread or session headers uses the whole process as its conversation scope. [Codex request headers](https://github.com/openai/codex/blob/main/codex-rs/codex-api/src/requests/headers.rs)

Limits are 8 MiB of input, 16 MiB of HTTP output, 8,192 map entries or 16 MiB of distinct input values (permanent placeholders count toward both limits), four simultaneous HTTP requests and a three-minute upstream timeout. In trusted mode the gateway retains the same frame limits and forwards valid request and response bodies as received.

## Verify

~~~sh
npm test --prefix hooks/key-redactor
npm run test:codex --prefix hooks/key-redactor
npm run test:claude --prefix hooks/key-redactor
npm run test:claude-plugin --prefix hooks/key-redactor
npm run test:omp --prefix hooks/key-redactor
~~~

The first command runs format, engine, CLI and HTTP loopback tests. The other commands exercise the installed model clients with loopback stubs. Each client also executes a mixed address, mnemonic and extended private key probe against a local request logger in both `watch-only` and `redact`. The fixtures use a trusted baseline, filtered direct input, split stream fragments, two read-only shell calls, file and failure output in continuation requests, a redacted final reply and rejection of a forged placeholder. The Codex and Claude Code fixtures also reject a second conversation on a bound gateway. `test:claude-plugin` loads the plugin into the installed Claude Code client without `--bare` and checks every request it sends to a loopback stub. All fixtures use public vectors and synthetic inputs.
