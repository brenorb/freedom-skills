# Setup and debugging

Read this when the first lookup fails during setup, checkout validation or compilation.

## Missing tools or build failures

1. Identify the failing command from the wrapper's `runtime_error`: cloning needs Git; building and querying need Cargo and the toolchain selected by upstream's `rust-toolchain.toml`.
2. Follow the upstream build instructions for that toolchain and any native dependencies, within the user's setup authorization. Reuse an available installation rather than installing another copy.
3. If the first build exceeds the wrapper's timeout, rerun with an explicit longer `--timeout SECONDS` after confirming the build is progressing. Keep timeout and compilation errors distinct from lookup results.

## Choose the checkout location

Use the platform's default user cache unless the task provides an existing checkout:

| Platform | Default clone |
| --- | --- |
| Windows | `%LOCALAPPDATA%\freedom-skills\Cache\bitcoin-pir-upstream` |
| macOS | `~/Library/Caches/freedom-skills/bitcoin-pir-upstream` |
| Linux and other Unix systems | `$XDG_CACHE_HOME/freedom-skills/bitcoin-pir-upstream`, or `~/.cache/freedom-skills/bitcoin-pir-upstream` when unset |

On Windows, an unset or invalid `LOCALAPPDATA` falls back to the user's `AppData/Local` directory. On Unix, ignore relative `XDG_CACHE_HOME` values. The helper's `--help` prints its resolved default path.

Pass `--upstream-dir PATH` to reuse any other checkout, including one created by an earlier version; quote paths containing spaces. The helper leaves its existing source files unchanged. Cargo normally stores build artifacts under that checkout's `target` directory unless its own configuration overrides the location.

Use the Python 3 command available in the environment: for example, `python3` on Unix or `py -3` on Windows. This selects the Python wrapper; Git, Rust and upstream's native build dependencies must also be available for the native client.

## Invalid or incompatible checkout

Check for a root `Cargo.toml` and the example in either supported layout:

- `crates/sdk/client/examples/fetch_addresses.rs`
- `pir-sdk-client/examples/fetch_addresses.rs`

If an existing path is unrelated or incomplete, preserve it and select a different directory. New clones follow upstream's default branch. When diagnosing a compatibility problem, record `git rev-parse HEAD` from the actual checkout; update a cached checkout only when requested or authorized.

For an upstream-versus-wrapper failure, inspect the selected example and isolate its invocation from the workspace root:

```bash
cargo run --release -p pir-sdk-client --example fetch_addresses -- 1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb
```

Replace the public example with the authorized address when reproducing the user's issue. Compare console output with the wrapper's parser; report format drift as a compatibility error. Do not reconstruct a missing response from sample data.

## Result validation

The wrapper rejects omitted results, mismatched script hashes, truncated output and inconsistent UTXO counts or totals. Keep the error when validation fails; do not turn it into `found: false` or synthesize a successful JSON response.

The native example checks Merkle consistency during sync. It does not install authenticated database roots or verify operator identity pins. Keep that distinction when explaining verification; do not attribute a browser client's additional checks to the native example.

For connection errors or a requested browser alternative, use [provider troubleshooting](providers.md).

Sources: [upstream repository and build instructions](https://github.com/Bitcoin-PIR/Bitcoin-PIR), [native example](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/crates/sdk/client/examples/fetch_addresses.rs).
