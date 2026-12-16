# Fuzz tests

The renewal example uses Elements assets and a fee output. For Bitcoin start with [the Bitcoin scenario](bitcoin.md), use satoshi values and omit asset mutations.

`#[simplex::fuzz]` generates thousands of spends, runs each locally, and compares the result with a rule you write. `simplex test --fuzz` runs only these tests, with no node. It finds what hand-picked cases miss, so write the rule from the specification, not from the contract.

Example contract: the owner may renew into the same script, paying at most `MAX_FEE`.

```simplicityhl
fn main() {
    let sig: Signature = witness::SIGNATURE;
    assert!(jet::eq_256(jet::current_script_hash(), unwrap(jet::output_script_hash(0))));
    let (asset_in, value_in): (Asset1, Amount1) = jet::current_amount();
    let (asset_out, value_out): (Asset1, Amount1) = unwrap(jet::output_amount(0));
    assert!(jet::eq_256(unwrap_right::<Point>(asset_in), unwrap_right::<Point>(asset_out)));
    let (_, fee): (bool, u64) = jet::subtract_64(unwrap_right::<Point>(value_in), unwrap_right::<Point>(value_out));
    assert!(jet::le_64(fee, param::MAX_FEE));
    jet::bip_0340_verify((param::OWNER, jet::sig_all_hash()), sig)
}
```

```rust
use simplex::elements::{
    AssetId, FinalTransaction, FuzzCase, FuzzMode, OutPoint, PartialInput, PartialOutput,
    ProgramInput, Scenario, Script, TestContext, Utxo,
};
use simplex::fuzz::{Expect, Mutations};
use simplex::transaction::ProgramSignature;
use simplex_contract::artifacts::contract::ContractProgram;
use simplex_contract::artifacts::contract::derived_contract::{ContractArguments, ContractWitness};

const MAX_FEE: u64 = 50;

/// A balanced transaction: input 0 is the contract, output 0 its successor, output 1 the fee.
fn scenario(context: &TestContext<FuzzMode>, fee: u64) -> Scenario {
    let owner = context.get_default_wallet().get_schnorr_public_key().serialize();
    let args = move || ContractArguments { owner, max_fee: MAX_FEE };
    let asset = AssetId::from_byte_array([1; 32]);
    let program = ContractProgram::new(args()).as_ref().clone();
    let mut tx = FinalTransaction::new();
    tx.add_program_input(
        PartialInput::new(Utxo::explicit(OutPoint::default(), Script::new(), 1000, asset)),
        ProgramInput::new(Box::new(program), ContractWitness::default()),
        Some(ProgramSignature::new("SIGNATURE")),
    );
    tx.add_output(PartialOutput::new(Script::new(), 1000 - fee, asset));
    tx.add_output(PartialOutput::new(Script::new(), fee, asset));
    let mut scenario = Scenario::new(tx);
    scenario.add::<ContractProgram>("vault").spends(0).locks(0).bind_arguments(move |a, _| *a = args());
    scenario
}

/// The specification, computed from the transaction.
fn rule(case: &FuzzCase<'_>) -> Expect {
    let vault = case.program::<ContractProgram>("vault");
    let i = vault.inputs()[0];
    let paid = case.input_amount(i).checked_sub(case.output_amount(0));
    let ok = case.output_script_hash(0) == vault.script_hash()
        && case.output_asset(0) == case.input_asset(i)
        && paid.is_some_and(|fee| fee <= MAX_FEE);
    if ok { Expect::Accept } else { Expect::Reject }
}

#[simplex::fuzz]
fn renewal_follows_the_rule(context: TestContext<FuzzMode>) {
    context.engine(scenario(&context, 20)).mutations(Mutations::default().layout()).spec(rule).run();
}

#[simplex::fuzz]
fn exact_limit_is_accepted(context: TestContext<FuzzMode>) {
    context.engine(scenario(&context, MAX_FEE)).run();
}

#[simplex::fuzz]
fn one_above_the_limit_is_rejected(context: TestContext<FuzzMode>) {
    context.engine(scenario(&context, MAX_FEE + 1)).spec(|_| Expect::Reject).allow_unspendable().run();
}
```

## Findings

**unsound**: accepted, but the rule rejects. **liveness**: rejected, but the rule accepts. **lock bypass**: still accepted after a `locks` output is redirected. **authorization bypass**: still accepted with an attacker's or a reused signature. A message about the *setup* is a bug in the test. A run also fails if nothing was ever accepted (unless `.allow_unspendable()`).

## Interface

Scenario builder, after `scenario.add::<P>("name")`. At least one program must spend an input:

| Call | Effect |
| --- | --- |
| `.spends(i)`, `.locks(i)` | The program owns input `i`; output `i` pays its script and must not be redirectable |
| `.locks_unchecked(i)` | Same output, for spends that may legitimately pay elsewhere |
| `.bind_arguments(\|a, case\| ...)`, `.bind_witness(\|w, case\| ...)` | Set generated values. `case.program::<Q>("earlier")` reads a program added before |
| `.requires_witness(\|w, case\| ...)` | The only accepted values. About half the cases get another value and must be rejected. Use it for preimages and similar |
| `.spending_path("PATH", ["Right", "Left"])` | Generate only that `Either` branch; write one test per branch |
| `.recursive(i, \|p\| storage)`, `.storage_capacity(n)` | State-carrying contracts |
| `.random_strategy()`, `.custom_strategy(s)` | Replace the guided generator |

Engine, from `context.engine(scenario)`: `.spec(rule)`, `.mutations(m)`, `.allow_unspendable()`, `.without_auth_check()`, `.without_lock_check()`, `.with_custom_config(c)`, `.run()`. Without `spec`, every spend must be accepted.

`Mutations::none()` or `::default()` (amounts, assets, timelocks), plus `.amounts() .assets() .timelocks() .layout()` (extra and swapped inputs and outputs) and `.everywhere()` (also UTXOs no program owns). Mutations need a transaction balanced per asset.

`FuzzCase`: `input_amount input_asset input_script_hash input_sequence output_amount output_asset output_script_hash (index)`, `lock_height() lock_time()` as the jets read them, `input_index(old) output_index(old)` after reordering, `mutations() transaction() wallet()`. `case.program::<P>(name)`: `arguments() witness() script_hash() inputs() outputs() cmr()`.

Transaction: `tx.add_input(PartialInput, None)` for a plain input, `tx.add_program_input(input, program, None)` for a program with a supplied witness, or pass `Some(ProgramSignature::new("SIGNATURE"))` as the third argument to have the wallet sign, `ProgramSignature::new("PATH").at_path(["Left", "1"])` inside a sum or tuple, `tx.set_locktime(LockTime::from_consensus(n))`, `PartialInput::new(utxo).with_sequence(s)`. Give each input its own `OutPoint { vout: n, ..OutPoint::default() }`. `Script::new()` as an output script is a fee; for a plain destination use `Script::new_op_return(b"name")`, and hash it with `sha256::Hash::hash(script.as_bytes()).to_byte_array()` (`elements::hashes::sha256`).

## Writing tests that catch bugs

- Give the signer only the key the branch needs and `context.random_wallet()` keys for the others, with the keys fixed in `bind_arguments`. Otherwise a missing check on one key goes unnoticed.
- Random values almost never hit an exact boundary. Add one test per boundary: the exact limit, one past it, and each field wrong on its own (script, asset, amount, count, position, branch, key).
- For a hash or key, also test a value that differs only in the first byte and one that differs only in the last.
- For a program that must be at an index, put it at another one and expect rejection.
- Break the contract on purpose, one line at a time, and confirm some test fails. Restore it afterwards.
- `Expect::Any` for every case fails the run. Cases and seed come from `[test.fuzz]` in `Simplex.toml` (`cases`, `seed`). Failures are saved in `fuzz-failures/` and replayed first.
