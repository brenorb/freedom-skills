# Testing on Elements

For Bitcoin use the [native unit tests](bitcoin.md) instead of this Elements fixture.

The fixture in `tests/common/mod.rs` runs your program in a real transaction environment with real signatures and contains no policy. Its whole interface:

```text
Spend::new(source: &str) -> Spend            source may use crate:: modules and installed dependencies
  .param(name, literal) .witness(name, literal)      setting a name again replaces it
  .tx(Tx)                                    the transaction that executes (default: Tx::default())
  .signed_tx(Tx)                             the one signatures commit to, if different
  .message(|env: &Env| -> [u8; 32])          what @MSGn signs
  .accepts() .rejects()                      assert the outcome
  .run() -> Result<(), Failure { stage, message }>   compilation, arguments, witness, satisfaction, execution
Tx { version: u32 = 2, locktime: u32 = 0, inputs, outputs, index: usize = 0, genesis: [u8; 32], internal_key: &str, edit }
  Tx::sequence(n)  Tx::locktime(n)           one input, the rest default
Input { txid: [u8; 32], vout: u32, sequence: u32 = 0xfffffffe, asset: [u8; 32] = [1; 32], amount: u64 = 100_000, script: Vec<u8> = [0x51], script_sig: Vec<u8>, annex: Option<Vec<u8>>, issuance: Option<u64> }
Output { asset: [u8; 32] = [1; 32], amount: u64 = 99_000, script: Vec<u8> = [0x52] }   Output::fee(amount)    default outputs: one payment, fee 1_000
Env: jet(name) -> Vec<u8>   jet_option(name) -> Option<Vec<u8>>   jet_at(name, i: u32) -> Option<Vec<u8>>
sha256(&[u8]) -> [u8; 32]   pubkey(n: usize) -> String   pubkey_hash(n: usize) -> String
```

In literals, `@PK1`..`@PK8` are the x-only keys of test secrets 1 to 8, `@SIGn` signs `sig_all_hash`, `@MSGn` signs your digest, `@INVALID` is 64 zero bytes. They work inside `Some(...)`, `Left((..., ...))` and arrays. Secret 1 is the generator point `0x79be667e...`; compare a given key or hash with `pubkey(n)` or `pubkey_hash(n)` before assuming anything about it.

```rust
mod common;
use common::{Input, Output, Spend, Tx};

const SOURCE: &str = include_str!("../simf/contract.simf");

fn spend<'a>() -> Spend<'a> {
    Spend::new(SOURCE).param("OWNER", "@PK1").witness("AUTH", "@SIG1")
}

#[test]
fn owner_spends() {
    spend().accepts();
    spend().tx(Tx { locktime: 5, ..Tx::sequence(0) }).accepts();
}

#[test]
fn others_cannot_spend() {
    spend().witness("AUTH", "@SIG2").rejects();
    spend().witness("AUTH", "@INVALID").rejects();
}

#[test]
fn signature_covers_the_outputs() {
    let changed = Tx {
        outputs: vec![Output { amount: 1, ..Default::default() }, Output::fee(98_999)],
        ..Default::default()
    };
    spend().signed_tx(Tx::default()).tx(changed).rejects();
}

#[test]
fn signature_covers_every_input() {
    let more = Tx { inputs: vec![Input::default(), Input { txid: [9; 32], ..Default::default() }], ..Default::default() };
    spend().signed_tx(Tx::default()).tx(more.clone()).rejects();
    spend().tx(more).accepts();
}
```

- `rejects()` passes only if the **program** rejected. A typo, a missing witness or a compile error is reported as such.
- To test what a signature covers, sign one transaction and execute a variant with `signed_tx`, once per field. Expect acceptance for a field the request leaves uncommitted.
- For a fixed literal you cannot satisfy (a hash, someone's key), replace only that literal in a copy of the source: `SOURCE.replace(...)`. With modules, use `ContractProgram::SOURCE`, the flattened source.
- Test helpers alone: `Spend::new("use crate::lib::math::f; fn main() { ... }")`.

Simplex 0.4.0 also provides `simplex test --unit` and `#[simplex::unit]` for testing a library function through a mock Simplicity program with `TestContext<UnitMode>`. Use that path for isolated helper behavior; keep the `Spend` fixture above for full contract acceptance and rejection against a transaction environment.

Cover each authorized path at its exact boundary, one rejection per requirement, and acceptance when something the request does not restrict changes. Never leave an acceptance test ignored: without it the contract is unverified.

## Custom digests

Compute the expected digest independently, from native jets, not with the contract's code:

```rust
use common::{Env, sha256};

fn digest(env: &Env) -> [u8; 32] {
    let mut bytes = env.jet("inputs_hash");
    bytes.extend(env.jet("current_index"));
    match env.jet_option("current_annex_hash") {
        None => bytes.push(0),
        Some(hash) => { bytes.push(1); bytes.extend(hash) }
    }
    bytes.extend(env.jet_at("output_hash", 0).unwrap());
    sha256(&bytes)
}

#[test]
fn custom_signature() {
    Spend::new(SOURCE).witness("SIG", "@MSG1").message(digest).accepts();
}
```

An oracle message needs no environment: `.message(|_| sha256(&report))`.
