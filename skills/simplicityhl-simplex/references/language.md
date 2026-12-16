# SimplicityHL

## Syntax

- Every `let` has a type after the whole pattern: `let (carry, sum): (bool, u8) = jet::add_8(a, b);`. In `match`, the payload carries it: `Some(sig: Signature) => ...`, `Left((a, b): (u8, u8)) => ...`.
- Types: `u1 u2 u4 u8 u16 u32 u64 u128 u256`, `bool`, tuples, `[T; N]`, `List<T, 2^k>` (up to 2^k - 1 elements, `list![...]`), `Option<T>`, `Either<A, B>`, enums. Aliases already defined, never redeclare them: `Pubkey Message Scalar Fe` = `u256`, `Signature` = `[u8; 64]`, `Height Time` = `u32`, `Distance Duration` = `u16`, `Ctx8`, `Point`, `Asset1`, `Amount1`.
- **A hex literal has exactly the type's digits**: `0xff` for `u8`, `0x000003e8` for `u32`, 64 digits for `u256`. Decimal has no such rule, so prefer it. No suffixes.
- None of: operators, `if`, `while`, `for`, indexing, methods, closures, generics, `const`, `assert_eq!`, `return`, recursion. A constant is a function: `fn limit() -> u32 { 1000 }`.
- `match` covers `bool`, `Option`, `Either` and enums, never integers. A non-block arm ends with a comma.
- Define functions before use. A statement that yields a value must be bound: `let _: u32 = jet::version();`. The last expression without `;` is the result.
- `witness::NAME` only in `main`, once per name, with an explicit type. `param::NAME` anywhere.
- `assert!(b)`, `panic!()`, `unwrap(option)`, `is_none::<T>(option)`, `unwrap_left::<RIGHT>(either)`, `unwrap_right::<LEFT>(either)`.

## Casts

`<FROM>::into(x)` reinterprets a value with the same bits, most significant part first. Nothing is implicit.

```simplicityhl
fn split(x: u128) -> (u64, u64) { <u128>::into(x) }                 // (high, low)
fn join(high: u64, low: u64) -> u128 { <(u64, u64)>::into((high, low)) }
fn top_half(digest: u256) -> u128 { let (h, _): (u128, u128) = <u256>::into(digest); h }
fn words(x: u256) -> [u32; 8] { <u256>::into(x) }
fn digits(x: u8) -> [u2; 4] { <u8>::into(x) }
fn widen(i: u4) -> u8 { <(u4, u4)>::into((0, i)) }
```

## Arithmetic

Jets cover 8, 16, 32 and 64 bits. For 128 and 256 bits, checked sums and products, and conversions, use the standard library (project.md). Raw jets return their flags, for when the request wants wrapping or the flag: `add_N` gives `(carry, sum)`, `subtract_N` `(borrow, difference)`. `multiply_64` gives the full `u128`. `div_mod_64(a, b)` gives `(quotient, remainder)`, and `(0, a)` when `b` is zero. Shifts take the amount first: `left_shift_32(4, x)`. `high_N()` and `low_N()` are constants, they do not split a value.

## Loops

```simplicityhl
// array_fold::<f, N>(array, start) and fold::<f, 2^k>(list, start): f(element, accumulator), in order.
fn sum(element: u32, acc: u32) -> u32 { let (_, s): (bool, u32) = jet::add_32(acc, element); s }
// for_while::<f>(start, context): f(accumulator, context, counter). Left stops, Right continues.
fn to_ten(acc: u32, step: u32, i: u4) -> Either<u32, u32> {
    let (_, acc): (bool, u32) = jet::add_32(acc, step);
    match jet::eq_8(<(u4, u4)>::into((0, i)), 9) { true => Left(acc), false => Right(acc), }
}
fn main() {
    assert!(jet::eq_32(array_fold::<sum, 3>([1, 2, 3], 0), 6));
    let list: List<u32, 8> = list![4, 5];
    assert!(jet::eq_32(fold::<sum, 8>(list, 0), 9));
    let done: Either<u32, u32> = for_while::<to_ten>(0, 2);
    assert!(jet::eq_32(unwrap_left::<u32>(done), 20));
}
```

Elements and accumulators can be tuples and arrays. The counter is `u1`, `u2`, `u4`, `u8` or `u16`, so a body runs at most 2 to 65536 times. Build a long specification as one fold per level, from small tested helpers.

## Signatures, hashes and digests

`sha_256_ctx_8_add_N` adds exactly N bytes, big-endian: 1 `u8`, 2 `u16`, 4 `u32`, 8 `u64`, 16 `u128`, 32 `u256`, 64 `[u8; 64]`.

```simplicityhl
fn sha256_32(bytes: u256) -> u256 {
    jet::sha_256_ctx_8_finalize(jet::sha_256_ctx_8_add_32(jet::sha_256_ctx_8_init(), bytes))
}
fn count(pk: Pubkey, signature: Option<Signature>) -> u8 {
    match signature {
        None => 0,
        Some(sig: Signature) => { jet::bip_0340_verify((pk, jet::sig_all_hash()), sig); 1 },
    }
}
fn custom_digest() -> u256 {
    let ctx: Ctx8 = jet::sha_256_ctx_8_init();
    let ctx: Ctx8 = jet::sha_256_ctx_8_add_32(ctx, jet::inputs_hash());
    let ctx: Ctx8 = jet::sha_256_ctx_8_add_4(ctx, jet::current_index());
    let ctx: Ctx8 = jet::annex_hash(ctx, jet::current_annex_hash());    // 00, or 01 || hash
    let ctx: Ctx8 = jet::sha_256_ctx_8_add_32(ctx, unwrap(jet::output_hash(0)));
    jet::sha_256_ctx_8_finalize(ctx)
}
```

Compare a finished digest with its specification item by item: count, order, width, and items that appear twice. Surjection and range proofs enter the output hashes only when that asset or value is confidential.

## Transaction fields on Elements

For Bitcoin read [Bitcoin transaction fields](bitcoin.md). The following asset and confidential amount examples apply only to Elements.

Indexed jets return `Option`, because the index may not exist: `unwrap` to require it. `Asset1` and `Amount1` are `Either<confidential point, explicit value>`. The standard library getters do both and reject missing or confidential values:

```simplicityhl
use std::lib::utxo::getters::asset_id_with_amount::get_explicit_output_asset_id_with_amount;
use std::lib::utxo::getters::script_hash::get_output_script_hash;
use std::lib::asserts::{assert_eq_64, assert_eq_256};
fn pays(index: u32, asset: u256, amount: u64, script_hash: u256) {
    let (a, v): (u256, u64) = get_explicit_output_asset_id_with_amount(index);
    assert_eq_256(a, asset);
    assert_eq_64(v, amount);
    assert_eq_256(get_output_script_hash(index), script_hash)
}
fn main() { }
```

Literals in tests and witness files use the same syntax: `0x` hex, `None`, `Some(...)`, `[a, b]`, `(a, b)`, `Left(...)`.
