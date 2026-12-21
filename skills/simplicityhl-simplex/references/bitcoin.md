# Bitcoin with Simplex

Run `simplex init p2pk --target bitcoin` for a new example. Keep the generated `simf/p2pk.simf` and replace the placeholder `tests/p2pk_test.rs` with the tests below. For other projects, adapt the crate, program, argument and witness names to the generated bindings.

Use the Simplicity-enabled Bitcoin regtest for local spends. If a project specifies a network in its test configuration, use `BitcoinRegtest` or the project's `BitcoinSignet` (the [Simplicity signet](https://signet.simplicity-lang.org/)). A successful test does not establish support on Bitcoin mainnet.

## Bitcoin transaction fields

Values are satoshis. There are no asset IDs, confidential amounts, issuance or explicit fee outputs. Bind both the intended destination script hash and the value. Check the whole transaction fee separately when the policy requires it.

| Bitcoin jet | Result |
| --- | --- |
| `jet::current_value()` | `u64` |
| `jet::input_value(i)`, `jet::output_value(i)` | `Option<u64>` for a `u32` index |
| `jet::output_script_hash(i)` | `Option<u256>` |
| `jet::total_input_value()`, `jet::total_output_value()`, `jet::fee()` | `u64` |

For example, require output zero and cap the total fee. Call this helper from the branch that enforces the payment, alongside its authorization checks.

```simplicityhl
fn require_payment(dest: u256, sats: u64, max_fee: u64) {
    assert!(jet::eq_256(unwrap(jet::output_script_hash(0)), dest));
    assert!(jet::eq_64(unwrap(jet::output_value(0)), sats));
    assert!(jet::le_64(jet::fee(), max_fee));
}
```

When a contract checks `jet::fee()`, automatic wallet estimation can run it with a placeholder change amount. For a fixed layout, add every output including change yourself. The unallocated input value pays the fee. Use `wallet.finalize_strict_fee(&tx, rate_sat_per_kvb)?`, check the returned fee in satoshis, then use `provider.broadcast_transaction(&signed)?.wait()?` on regtest. Test wrong amounts, changed scripts and excessive fees separately. Verify the confirmed recipient output and spent input.

## Offline tests and fuzzing

The examples use `FinalTransaction` for Simplex 0.4.0. On Simplex 0.4.1, use `DraftTransaction` instead in the import, return type, and constructor; see the [regtest compatibility note](regtest.md#fund-and-spend-on-regtest).

Use `simplex::bitcoin` types and the native test context. The bundled `Spend` fixture uses an Elements environment. In `tests/p2pk_test.rs` for the sample project:

```rust
use simplex::bitcoin::{
    FinalTransaction, FuzzMode, OutPoint, PartialInput, PartialOutput, ProgramInput,
    Scenario, ScriptBuf, TestContext, UnitMode, Utxo,
};
use simplex::transaction::ProgramSignature;
use simplex::{Outcome, Rejection};
use simplex_p2pk::artifacts::p2pk::P2pkProgram;
use simplex_p2pk::artifacts::p2pk::derived_p2pk::{P2pkArguments, P2pkWitness};

fn spend(program: P2pkProgram, script: ScriptBuf) -> FinalTransaction {
    let mut tx = FinalTransaction::new();
    tx.add_program_input(
        PartialInput::new(Utxo::new(OutPoint::null(), script, 10_000)),
        ProgramInput::new(Box::new(program.as_ref().clone()), P2pkWitness::default()),
        Some(ProgramSignature::new("SIGNATURE")),
    );
    tx.add_output(PartialOutput::new(ScriptBuf::from(vec![0x51]), 9_000));
    tx
}

#[simplex::unit]
fn only_owner(ctx: TestContext<UnitMode>) {
    let owner = ctx.get_default_wallet().get_schnorr_public_key().serialize();
    let other = ctx.random_wallet().get_schnorr_public_key().serialize();
    for (public_key, expected) in [
        (owner, Outcome::Accepted),
        (other, Outcome::Rejected(Rejection::Assertion)),
    ] {
        let program = P2pkProgram::new(P2pkArguments { public_key });
        let script = program.get_script_pubkey(ctx.get_network());
        assert_eq!(ctx.run_in(&spend(program, script), 0).unwrap(), expected);
    }
}

#[simplex::fuzz]
fn signed_spends(ctx: TestContext<FuzzMode>) {
    let public_key = ctx.get_default_wallet().get_schnorr_public_key().serialize();
    let program = P2pkProgram::new(P2pkArguments { public_key });
    let mut scenario = Scenario::new(spend(program, ScriptBuf::new()));
    scenario.add::<P2pkProgram>("owner").spends(0)
        .bind_arguments(move |args, _| args.public_key = public_key);
    ctx.engine(scenario).run();
}
```

Run `simplex build`, then `simplex test --unit` and `simplex test --fuzz`. The unit test spends a synthetic output with the default wallet and checks both key choices. The fuzz engine sets the input script for the program registered with `.spends(0)`. The sample output is a test placeholder. For covenants use the real destination and an independent rule over `simplex::bitcoin::FuzzCase`, including missing outputs and incorrect values.

For a confirmed local spend, follow [regtest.md](regtest.md) with the Bitcoin import. Use `bitcoind-simplicity` and `electrs-bitcoin` from the Simplex distribution.
