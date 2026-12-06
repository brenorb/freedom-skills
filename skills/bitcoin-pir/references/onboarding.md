# Onboarding

Use this only when the default wrapper flow fails or when you need to explain setup.

## What the wrapper does

- Clones `https://github.com/Bitcoin-PIR/Bitcoin-PIR.git` into `~/.cache/freedom-skills/bitcoin-pir-upstream` if it is missing.
- Validates the root `Cargo.toml` and the native example at `crates/sdk/client/examples/fetch_addresses.rs` (current layout) or `pir-sdk-client/examples/fetch_addresses.rs` (legacy layout), on both the first clone and later cached runs.
- Runs Cargo package `pir-sdk-client`, example `fetch_addresses`, from the workspace root. This example uses DPF, not OnionPIR or Direct ORAM; its two server URLs are compiled into the example.
- Reuses a valid existing checkout without fetching, checking out another revision, or changing its files. An invalid existing directory produces an error and is left untouched; pass a different `--upstream-dir` or repair it yourself.
- Parses the example output into JSON.
- Rejects incomplete or inconsistent output instead of converting a missing result into a not-found response. A false Merkle-verification flag is retained for the caller to interpret.

## Requirements

- `git`
- `cargo` with the toolchain selected by upstream's `rust-toolchain.toml` and its native build dependencies
- Network access to GitHub and the public Bitcoin PIR servers

## First-run cost

- Initial clone: moderate
- Initial Rust build: depends on the selected upstream revision, toolchain and machine
- Later runs are much faster because Cargo reuses the existing build artifacts
- Each clone or Cargo invocation defaults to a 600-second timeout. Use `--timeout SECONDS` when deliberately allowing a longer build or a shorter provider test; timeout is an error, never an empty-result claim.

## Known-good manual check

```bash
python3 scripts/query_addresses.py 1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb
```

Run from the installed skill directory, or use the script's absolute path. For an existing checkout, add `--upstream-dir /absolute/path/to/Bitcoin-PIR`.

Historical native result on 2026-06-11 (not a current availability claim):

- `synced_height`: `948454`
- address `1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb`
- one UTXO: `951fb4c4c3d1dbb502c7cd0e7efcdd1ec371fed5fedfbcd3b443ad57b95bb43d:373`
- amount: `1600 sats`

## Compatibility provenance

The current workspace layout, Cargo package/example names and console-output format were reviewed at upstream [`d7ae98ffbac41981236246f8e7fcdd4ef10c574d`](https://github.com/Bitcoin-PIR/Bitcoin-PIR/tree/d7ae98ffbac41981236246f8e7fcdd4ef10c574d) on 2026-12-06. The restructure moved the example under `crates/sdk/client/`; the Cargo invocation remains `cargo run --release -p pir-sdk-client --example fetch_addresses`.

Compatibility tests use local current/legacy checkout fixtures and output fixtures derived from that example's print format. They cover the first clone, cache reuse and user-supplied checkouts without querying PIR servers. New clones follow upstream's default branch; the reviewed SHA records the evidence, not a version pin. Existing checkouts are never silently upgraded. See [providers.md](providers.md) for separately scoped native DPF and browser OnionPIR live evidence.

## Current limitations

- This workflow is address-only.
- It does not do standalone `txid`, outpoint, or transaction-history lookups.
- The upstream example is hard-wired to the public demo servers, so this skill is currently for the public deployment path rather than arbitrary local server URLs.
- The example calls DPF `connect`, `fetch_catalog` and `sync`; it does not install authenticated database roots or verify operator identity pins. A true `merkle_verified` value establishes consistency with the root returned by those servers, not an independently authenticated Bitcoin chain state. The production browser app has additional trust checks; do not attribute them to the wrapper.

## Failure handling

- Distinguish build/setup failures from provider failures; neither is an empty-address result.
- If either DPF endpoint is down or advertises an incompatible generation, stop and report it. Do not patch URLs to the ORAM endpoint: that endpoint serves a different protocol.
- A public provider can limit free requests or require credits. Report that requirement; payment is a separate, explicitly authorized action.
- For an explicitly chosen browser alternative, open the app and select OnionPIR or Direct ORAM. Report that the backend changed, its trust assumptions and the actual verification outcome.
