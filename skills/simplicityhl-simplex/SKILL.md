---
name: simplicityhl-simplex
description: Write, debug, test, and audit SimplicityHL contracts with Simplex for Liquid (Elements) and Bitcoin regtest or Simplicity signet. Covers signatures, witnesses, timelocks, covenants, payments, modules, and fuzz tests.
compatibility: Simplex 0.4.0 and smplx-std 0.4.0 for Elements and Bitcoin.
metadata:
  version: "0.4.0+s1"
  repository: "https://github.com/BlockstreamResearch/smplx"
---

# SimplicityHL with Simplex

For a new project run `simplex init NAME --target bitcoin` for Bitcoin or `simplex init NAME --target elements` for Liquid. For an existing project follow `[project].target` in `Simplex.toml` (default `elements`). Resolve a mismatch with the requested chain before changing the project. Bitcoin support covers local regtest and the Simplicity signet. Do not assume mainnet support.

A `.simf` contract is a predicate on the spending transaction. Finishing authorizes the spend and a failed assertion rejects it.

Respect the user's access restrictions. Everything needed offline is here and in the project; do not fetch links in a closed-book task.

| Read | When |
| --- | --- |
| [language.md](references/language.md) | Always, before writing a contract |
| [project.md](references/project.md) | Always: layout, modules, standard library, build |
| [bitcoin.md](references/bitcoin.md) | Bitcoin transaction jets, payments, unit tests and fuzzing |
| [testing.md](references/testing.md) | Elements execution fixture |
| [regtest.md](references/regtest.md) | Funding and spending on a local node; confidential values in tests |
| [fuzz.md](references/fuzz.md) | Elements fuzz example and shared testing strategies |
| [timelocks.md](references/timelocks.md) | Any height, time or delay |
| [jets.md](references/jets.md) | Search it for a name or type; do not read it whole |
| [audit.md](references/audit.md) | Auditing an existing contract instead of writing one |

## Workflow

1. In a new project, replace the sample program and placeholder test with your own. Keep the selected target in `Simplex.toml` and add the build and dependency sections below, then run `simplex install`. For Elements only, add `hex = "0.4"` under `[dev-dependencies]` in `Cargo.toml` and copy [the fixture](assets/contract_test_fixture.rs) to `tests/common/mod.rs`.

   ```toml
   [build]
   unstable_features = ["imports"]

   [dependencies]
   std = { git = "https://github.com/BlockstreamResearch/simplicityhl-std.git" }
   ```
2. List every condition of the request with its exact operands, widths and order. Fixed values are literals, spender values are `witness::NAME`, and only what the request leaves configurable is `param::NAME`. Keys never come from an unchecked witness. Add no check, parameter or restriction the request does not state, and do not "fix" an unusual one; mention it in the report.
3. Write the contract. Reuse standard library helpers that support the selected target. For Bitcoin transaction fields use [Bitcoin jets](references/bitcoin.md). With two or more branches, or more than about 40 lines, keep only `main` in `simf/contract.simf`. Put each branch in `simf/branches/` and shared helpers in `simf/lib/` as `pub fn`.
4. `simplex build`, and fix every diagnostic. Built-in aliases such as `Pubkey` and `Signature` already exist.
5. Test every authorized path and a rejection for every requirement. For Bitcoin run `simplex test --unit` with the native Bitcoin context. For the Elements fixture run `simplex test --no-simplex --show-output`. Run `simplex test --fuzz` for fuzz cases and `simplex test` for local node tests. Confirm that the intended tests ran.
6. Compare the finished source with the list from step 2. Report the target, network, interface, what was executed, and what was not.

Run one Simplex command at a time and wait for it. A running command keeps its build lock.

## Rules that prevent wrong contracts

- `jet::bip_0340_verify((pk, jet::sig_all_hash()), sig)` returns `()` and fails on a bad signature. It is not a boolean. `Pubkey` is the 32-byte x-only key, and hashing a key hashes those 32 bytes.
- "Exactly N signatures": verify every present one and compare the count with equality. An invalid extra signature rejects.
- Mutually exclusive paths are an `Either` (or enum) witness; only the taken branch runs.
- Bind the requested script and amount independently, plus the asset on Elements. Unwrap indexed `Option` results when the output is required.
- A contract cannot see the chain height or a UTXO's age. Locks are lower bounds, so a deadline cannot be enforced.

See [provenance.md](references/provenance.md) for sources. If the project uses another version, follow the project.
