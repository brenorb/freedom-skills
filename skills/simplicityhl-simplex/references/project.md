# Project, modules and standard library

Use `simplex init NAME --target bitcoin` for Bitcoin or `simplex init NAME --target elements` for Liquid. Keep the corresponding `target = "bitcoin"` or `target = "elements"` in the `[project]` section of `Simplex.toml`. Omitting it selects Elements. Rebuild bindings after a target change.

In Simplex 0.4.0, enable `"imports"` in `[build].unstable_features` for modules and standard library imports. Add `"enums"` or `"raw_hash"` to the same list if the contract uses those features. The fixture enables all features internally, so also run `simplex build` to check the project settings.

`simplex init NAME` creates the crate `simplex_NAME`, with `pub mod artifacts;` already in `src/lib.rs`. If the crates.io lookup fails, create a Rust 2024 library named `simplex_NAME` with that same `src/lib.rs`, create `simf/` and `tests/`, and set `smplx-std = "=0.4.0"` under `[dependencies]` for Simplex 0.4.0. Set the target explicitly in `Simplex.toml` and use the testing workflow for that chain. Offline builds need cached dependencies.

`simplex build` compiles every file that has a `fn main`, and writes `src/artifacts/CONTRACT.rs` and `metadata.json`. It exits nonzero on any error. Errors from `build` have no line numbers; the test fixture reports the same error with file, line and column. A file without `main` is a module and gets no artifact. `IO error: No such file or directory` means no file has a `main`.

A generated binding for `simf/vault.simf` is `simplex_NAME::artifacts::vault::VaultProgram`, with `VaultArguments` and `VaultWitness` in `artifacts::vault::derived_vault`. Fields are the lowercase parameter and witness names: `u256` is `[u8; 32]`, `Signature` is `[u8; 64]`, integers, `bool`, tuples, `Option` and `simplex::either::Either` map directly. `VaultProgram::SOURCE` is the flattened source, imports included.

## Split the contract into modules

One file for a single short policy. Otherwise split by responsibility, so each part can be read, reused and tested alone, and `contract.simf` only reads witnesses and dispatches:

```text
simf/contract.simf        main only: read witnesses, pick the branch, call it
simf/branches/refund.simf one file per spending path
simf/lib/auth.simf        shared helpers by topic: auth, outputs, math, hashing
```

```simplicityhl
// simf/lib/auth.simf
pub fn check_owner(sig: Signature) { jet::bip_0340_verify((param::OWNER, jet::sig_all_hash()), sig) }
```

```simplicityhl
// simf/contract.simf
use crate::lib::auth::check_owner;
fn main() { check_owner(witness::SIGNATURE) }
```

- The import path is the file path under `simf/`: `use crate::lib::auth::{check_owner, other as alias};`. There are no glob imports and no `mod` files. Two imports with the same name need an alias.
- Only `pub fn` and `pub type` can be imported. An enum can be declared only in a file of the program itself, never in a dependency; if a shared file with an enum is rejected, use `Either`.
- `param::` works in modules. `witness::` works only in `main`: bind it there and pass it.
- Several programs in one project (`simf/deposit.simf`, `simf/withdraw.simf`) share `simf/lib/`. Never copy a helper between them.
- On Bitcoin, test a helper through a mock main with [native unit tests](bitcoin.md). On Elements use the fixture: `Spend::new("use crate::lib::math::f; fn main() { assert!(jet::eq_64(f(2), 4)); }").accepts()`.

## Standard library

Use shared math, conversion, assertions and boolean logic on both targets. The UTXO asset and confidential amount helpers below are specific to Elements. For Bitcoin use [value and fee jets](bitcoin.md). Set it up as in step 1 of the workflow, and do not rewrite what it has. Names follow patterns, for every width N:

| Import from | Functions |
| --- | --- |
| `std::lib::uN::math` | `add_N sub_N mul_N div_N` (panic on overflow), `checked_...` (`Option`), `gt_N ge_N`; u128 and u256 also `..._carry ..._borrow ..._wide div_mod_...` |
| `std::lib::u128::comparison` (also u256) | `is_zero_128 lt_128 le_128 gt_128 ge_128` |
| `std::lib::uN::convert` | `uN_to_uM`, `safe_uN_to_uM` (panics if too large), `split_uN_into_uM` |
| `std::lib::uN::mul_div` | Multiply then divide without intermediate overflow |
| `std::lib::asserts` | `assert_eq_N(a, b)`, `assert_eq_bool`, `assert_none_N(option)` |
| `std::lib::binary` | `not and or xor` on `bool` |
| `std::lib::utxo::getters::amount` (also `asset_id`, `asset_id_with_amount`) | `get_explicit_input_amount(i) get_explicit_output_amount(i) get_explicit_current_amount()`, and `..._confidential_...` |
| `std::lib::utxo::getters::script_hash` | `get_input_script_hash(i) get_output_script_hash(i)` |
| `std::lib::utxo::asserts::{amount, asset_id, asset_id_with_amount}` | Assert instead of read |
| `std::lib::op_return` | `is_output_op_return(i)`, `assert_output_is_op_return(i)` |

Import what the pattern says and build. If a name is missing, look it up.

Add `tag = "..."` with the newest release (`git ls-remote --tags URL`) when the contract will be deployed, because the library's code is part of the address.

Names change between releases; the installed copy is always right:

- `deps/simplicityhl-std-*/docs/stdlib.json` lists every function with its types and panics. Search it for a type such as `u128, u128` or a word such as `amount`; do not read it whole.
- `deps/simplicityhl-std-*/simf/lib/` has the sources. The import path is the file path: `simf/lib/u128/comparison.simf` is `use std::lib::u128::comparison::le_128;`.
- Online, for the newest release: <https://docs.simplicity-lang.org/documentation/stdlib/>, or as JSON <https://raw.githubusercontent.com/BlockstreamResearch/simplicityhl-std/master/docs/stdlib.json>.

Use raw jets where the request needs wrapping or another exact behavior.

If the library cannot be installed, say so and write the helper in `simf/lib/`.
