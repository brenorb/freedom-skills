# Regtest and confidential values

## Fund and spend on regtest

Use `DraftTransaction` for both targets on [Simplex 0.4.1](https://github.com/BlockstreamResearch/smplx/blob/v0.4.1/CHANGELOG.md#041).
Projects on 0.4.0 use `FinalTransaction`. Keep the CLI and SDK versions aligned.
On `OutdatedCli`, run `simplex test` with the matching CLI in a fresh regtest
project to regenerate configuration. Do not edit the version field by hand.

On Apple silicon, check `file "$(command -v electrs-bitcoin)"` before Bitcoin
regtest. The Darwin arm64 0.4.1 archive includes an x86_64 Bitcoin indexer.
If it reports `Bad CPU type in executable`, use an approved compatible runtime
or a verified native build of that indexer in a project-specific PATH.
The Elements binary `electrs` serves a different target. A startup failure
provides no evidence about whether the contract accepts a spend.

`simplex test` uses a local node and indexer by default. For Elements these are `elementsd` and `electrs`. For Bitcoin they are `bitcoind-simplicity` and `electrs-bitcoin`. Use a fresh regtest configuration for local funding.

Add `anyhow = "1"` to `[dependencies]`. Replace the generated `tests/p2pk_test.rs` with this example for the sample `simf/p2pk.simf`. If it already contains unit tests, save this as `tests/spend.rs` instead. **For Bitcoin, change the first import to `simplex::bitcoin`**, keeping the same four names.

```rust
use simplex::elements::{DraftTransaction, PartialInput, ProgramInput, TestContext};
use simplex::transaction::ProgramSignature;
use simplex_p2pk::artifacts::p2pk::P2pkProgram;
use simplex_p2pk::artifacts::p2pk::derived_p2pk::{P2pkArguments, P2pkWitness};

/// Funds the program locked to `public_key`, then tries to spend it as the default signer.
fn fund_and_spend(context: &TestContext, public_key: [u8; 32]) -> anyhow::Result<()> {
    let signer = context.get_default_wallet();
    let provider = context.get_default_provider();
    let program = P2pkProgram::new(P2pkArguments { public_key });
    let script = program.get_script_pubkey(context.get_network());

    // Fund: pay the program's address and wait for confirmation.
    signer.send(script.clone(), 10_000)?.wait()?;
    let utxos = provider.fetch_scripthash_utxos(&script)?;
    assert_eq!(utxos.len(), 1);

    // Spend: the signer fills witness::SIGNATURE. The remaining value returns to the signer.
    let mut tx = DraftTransaction::new();
    tx.add_program_input(
        PartialInput::new(utxos[0].clone()),
        ProgramInput::new(Box::new(program.as_ref().clone()), P2pkWitness::default()),
        Some(ProgramSignature::new("SIGNATURE")),
    );
    signer.broadcast(&tx)?.wait()?;
    assert!(provider.fetch_scripthash_utxos(&script)?.is_empty());
    Ok(())
}

#[simplex::test]
fn owner_spends(context: TestContext) -> anyhow::Result<()> {
    let owner = context.get_default_wallet().get_schnorr_public_key().serialize();
    fund_and_spend(&context, owner)
}

#[simplex::test]
fn other_key_cannot_spend(context: TestContext) -> anyhow::Result<()> {
    let other = context.random_wallet().get_schnorr_public_key().serialize();
    let error = fund_and_spend(&context, other).expect_err("spend with the wrong key must fail");
    assert!(matches!(
        error.downcast_ref::<simplex::wallet::WalletError>(),
        Some(simplex::wallet::WalletError::Program(
            simplex::program::ProgramError::ProgramExecution { input_index: 0, .. }
        ))
    ), "unexpected failure: {error:?}");
    Ok(())
}
```

- `ProgramSignature::new("SIGNATURE")` names a witness and signs `sig_all_hash`. Inside an `Either`, tuple or array, supply a witness that takes that branch and add `.at_path(["Left", "0"])`. For another digest add `.with_message(...)`. `None::<ProgramSignature>` uses the witness as supplied.
- `signer.estimate(&tx)` gives the fee without broadcasting.
- The wallet checks the program before broadcast. Match the execution error for the intended input. A funding or connection error cannot establish rejection. Confirm a valid spend with `wait()` and check its outputs on the local node.

## Confidential values and proofs (Elements only)

Commitments and proofs only need the right format here. A proof counts only if that output's asset (surjection) or value (range) is confidential, so make it confidential in both transactions to test the proof alone.

```rust
use simplex::simplicityhl::elements::{SurjectionProof, Transaction, confidential};
use simplex::simplicityhl::simplicity::jet::elements::ElementsUtxo;

fn confidential_output(tx: &mut Transaction, _utxos: &mut Vec<ElementsUtxo>) {
    let x = "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
    let point = |prefix: &str| hex::decode(format!("{prefix}{x}")).unwrap();
    tx.output[0].asset = confidential::Asset::from_commitment(&point("0a")).unwrap();
    tx.output[0].value = confidential::Value::from_commitment(&point("08")).unwrap();
    tx.output[0].nonce = confidential::Nonce::from_commitment(&point("02")).unwrap();
    let proof = [vec![1, 0, 1], vec![0x11; 64]].concat();
    tx.output[0].witness.surjection_proof = SurjectionProof::from_slice(&proof).unwrap();
}

#[test]
fn signature_covers_confidential_output_data() {
    let changed = Tx { edit: Some(confidential_output), ..Default::default() };
    spend().signed_tx(Tx::default()).tx(changed.clone()).rejects();
    spend().tx(changed).accepts();
}
```

The sample continues the one in testing.md.
