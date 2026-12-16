---
name: simplicityhl-simplex
description: Write, debug, and audit SimplicityHL contracts and Simplex Elements projects for Liquid, including signatures, witnesses, timelocks, covenants, oracle messages, asset conservation, modules, the standard library, and fuzz tests.
compatibility: Simplex 0.4.0 and smplx-std 0.4.0 for Elements/Liquid.
metadata:
  version: "0.3.1"
  repository: "https://github.com/BlockstreamResearch/smplx"
---

# SimplicityHL with Simplex

Write `.simf` spending conditions for Liquid. A contract is a predicate on the spending transaction: finishing authorizes the spend, a failed assertion rejects it. SimplicityHL looks like Rust but is not: no operators, `if`, loops or methods.

Respect the user's access restrictions. Everything needed offline is here and in the project; do not fetch links in a closed-book task.

| Read | When |
| --- | --- |
| [language.md](references/language.md) | Always, before writing a contract |
| [project.md](references/project.md) | Always: layout, modules, standard library, build |
| [testing.md](references/testing.md) | Writing unit tests |
| [regtest.md](references/regtest.md) | Funding and spending on a local node; confidential values in tests |
| [fuzz.md](references/fuzz.md) | Writing fuzz tests |
| [timelocks.md](references/timelocks.md) | Any height, time or delay |
| [jets.md](references/jets.md) | Search it for a name or type; do not read it whole |
| [audit.md](references/audit.md) | Auditing an existing contract instead of writing one |

## Workflow

1. Run `simplex init NAME --target elements` for a new Liquid project. In the new directory, delete the sample `simf/p2pk.simf` and `tests/p2pk_test.rs`, append `[dev-dependencies]` with `hex = "0.4"` to `Cargo.toml`, copy [the fixture](assets/contract_test_fixture.rs) to `tests/common/mod.rs`, write this `Simplex.toml`, and run `simplex install`:

   ```toml
   [project]
   target = "elements"

   [build]
   unstable_features = ["imports"]

   [dependencies]
   std = { git = "https://github.com/BlockstreamResearch/simplicityhl-std.git" }
   ```
2. List every condition of the request with its exact operands, widths and order. Fixed values are literals, spender values are `witness::NAME`, and only what the request leaves configurable is `param::NAME`. Keys never come from an unchecked witness. Add no check, parameter or restriction the request does not state, and do not "fix" an unusual one; mention it in the report.
3. Write the contract. For every comparison beyond one jet, checked sum or product, conversion, boolean operation, and read of an asset, amount or script, import the standard library function from the table in project.md. Write a helper only when the table has none. With two or more branches, or more than about 40 lines, `simf/contract.simf` holds nothing but `main`: each branch is a `pub fn` in `simf/branches/`, each helper a `pub fn` in `simf/lib/` (project.md). Nothing large is inexpressible: wide arithmetic, bit extraction, hash chains and tree paths are built from casts, limbs and folds.
4. `simplex build`, and fix every diagnostic. Built-in aliases such as `Pubkey` and `Signature` already exist.
5. Test with the fixture; testing.md has its whole interface. Every authorized path needs an executed acceptance and every requirement an executed rejection. Run `simplex test --no-simplex --show-output` and confirm that tests ran.
6. Compare the finished source with the list from step 2, and delete any function the standard library already has. Report the interface, what was executed, and what was not.

Run one Simplex command at a time and wait for it. A running command keeps its build lock.

## Rules that prevent wrong contracts

- `jet::bip_0340_verify((pk, jet::sig_all_hash()), sig)` returns `()` and fails on a bad signature. It is not a boolean. `Pubkey` is the 32-byte x-only key, and hashing a key hashes those 32 bytes.
- "Exactly N signatures": verify every present one and compare the count with equality. An invalid extra signature rejects.
- Mutually exclusive paths are an `Either` (or enum) witness; only the taken branch runs.
- Matching an output's script does not preserve its asset or amount. Bind each one the request names, and unwrap `Option` results.
- A contract cannot see the chain height or a UTXO's age. Locks are lower bounds, so a deadline cannot be enforced.

See [provenance.md](references/provenance.md) for sources. If the project uses another version, follow the project.
