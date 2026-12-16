# Jets

This list covers core and Elements jets. For Bitcoin, use the [Bitcoin transaction jets](bitcoin.md) and check the selected target with `simplex build`. The two targets have different value and fee APIs.

## Integer jets by width

`N` is the width in the name, `u2N` twice that. No 128- or 256-bit arithmetic except `eq_256` and `div_mod_128_64`.

```text
add_N(uN, uN) -> (bool, uN)   N = 8, 16, 32, 64
all_N(uN) -> bool   N = 8, 16, 32, 64
and_N(uN, uN) -> uN   N = 1, 8, 16, 32, 64
ch_N(uN, uN, uN) -> uN   N = 1, 8
ch_N(uN, (uN, uN)) -> uN   N = 16, 32, 64
complement_N(uN) -> uN   N = 1, 8, 16, 32, 64
decrement_N(uN) -> (bool, uN)   N = 8, 16, 32, 64
div_mod_N(uN, uN) -> (uN, uN)   N = 8, 16, 32, 64
divide_N(uN, uN) -> uN   N = 8, 16, 32, 64
divides_N(uN, uN) -> bool   N = 8, 16, 32, 64
eq_N(uN, uN) -> bool   N = 1, 8, 16, 32, 64
full_add_N(bool, uN, uN) -> (bool, uN)   N = 8, 16, 32, 64
full_decrement_N(bool, uN) -> (bool, uN)   N = 8, 16, 32, 64
full_increment_N(bool, uN) -> (bool, uN)   N = 8, 16, 32, 64
full_multiply_N(uN, uN, uN, uN) -> u2N   N = 8, 16, 32, 64
full_subtract_N(bool, uN, uN) -> (bool, uN)   N = 8, 16, 32, 64
high_N() -> uN   N = 1, 8, 16, 32, 64
increment_N(uN) -> (bool, uN)   N = 8, 16, 32, 64
is_one_N(uN) -> bool   N = 8, 16, 32, 64
is_zero_N(uN) -> bool   N = 8, 16, 32, 64
le_N(uN, uN) -> bool   N = 8, 16, 32, 64
left_rotate_N(u4, uN) -> uN   N = 8, 16
left_rotate_N(u8, uN) -> uN   N = 32, 64
left_shift_N(u4, uN) -> uN   N = 8, 16
left_shift_N(u8, uN) -> uN   N = 32, 64
left_shift_with_N(u1, u4, uN) -> uN   N = 8, 16
left_shift_with_N(u1, u8, uN) -> uN   N = 32, 64
low_N() -> uN   N = 1, 8, 16, 32, 64
lt_N(uN, uN) -> bool   N = 8, 16, 32, 64
maj_N(uN, uN, uN) -> uN   N = 1, 8
maj_N(uN, (uN, uN)) -> uN   N = 16, 32, 64
max_N(uN, uN) -> uN   N = 8, 16, 32, 64
median_N(uN, uN, uN) -> uN   N = 8, 16, 32, 64
min_N(uN, uN) -> uN   N = 8, 16, 32, 64
modulo_N(uN, uN) -> uN   N = 8, 16, 32, 64
multiply_N(uN, uN) -> u2N   N = 8, 16, 32, 64
negate_N(uN) -> (bool, uN)   N = 8, 16, 32, 64
one_N() -> uN   N = 8, 16, 32, 64
or_N(uN, uN) -> uN   N = 1, 8, 16, 32, 64
right_rotate_N(u4, uN) -> uN   N = 8, 16
right_rotate_N(u8, uN) -> uN   N = 32, 64
right_shift_N(u4, uN) -> uN   N = 8, 16
right_shift_N(u8, uN) -> uN   N = 32, 64
right_shift_with_N(u1, u4, uN) -> uN   N = 8, 16
right_shift_with_N(u1, u8, uN) -> uN   N = 32, 64
some_N(uN) -> bool   N = 1, 8, 16, 32, 64
subtract_N(uN, uN) -> (bool, uN)   N = 8, 16, 32, 64
xor_N(uN, uN) -> uN   N = 1, 8, 16, 32, 64
xor_xor_N(uN, uN, uN) -> uN   N = 1, 8
xor_xor_N(uN, (uN, uN)) -> uN   N = 16, 32, 64
```

Pad, extend and truncate: `NAME_FROM_TO(uFROM) -> uTO`

```text
full_left_shift_A_B(uA, uB) -> (uB, uA)    full_right_shift_A_B(uB, uA) -> (uA, uB)    A = 8, 16, 32, 64; B = 1, 2, 4 ... below A, up to 32
left_extend_  16_32 16_64 1_16 1_32 1_64 1_8 32_64 8_16 8_32 8_64
left_pad_high_  16_32 16_64 1_16 1_32 1_64 1_8 32_64 8_16 8_32 8_64
left_pad_low_  16_32 16_64 1_16 1_32 1_64 1_8 32_64 8_16 8_32 8_64
leftmost_  16_1 16_2 16_4 16_8 32_1 32_16 32_2 32_4 32_8 64_1 64_16 64_2 64_32 64_4 64_8 8_1 8_2 8_4
right_extend_  16_32 16_64 32_64 8_16 8_32 8_64
right_pad_high_  16_32 16_64 1_16 1_32 1_64 1_8 32_64 8_16 8_32 8_64
right_pad_low_  16_32 16_64 1_16 1_32 1_64 1_8 32_64 8_16 8_32 8_64
rightmost_  16_1 16_2 16_4 16_8 32_1 32_16 32_2 32_4 32_8 64_1 64_16 64_2 64_32 64_4 64_8 8_1 8_2 8_4
```

## Transaction, inputs, outputs, issuances

```text
broken_do_not_use_check_lock_distance(Distance) -> ()
broken_do_not_use_check_lock_duration(Duration) -> ()
broken_do_not_use_tx_lock_distance() -> Distance
broken_do_not_use_tx_lock_duration() -> Duration
build_tapbranch(u256, u256) -> u256
build_tapleaf_simplicity(u256) -> u256
build_taptweak(Pubkey, u256) -> u256
calculate_asset(u256) -> ExplicitAsset
calculate_confidential_token(u256) -> ExplicitAsset
calculate_explicit_token(u256) -> ExplicitAsset
calculate_issuance_entropy(Outpoint, u256) -> u256
check_lock_height(Height) -> ()
check_lock_time(Time) -> ()
current_amount() -> (Asset1, Amount1)
current_annex_hash() -> Option<u256>
current_asset() -> Asset1
current_index() -> u32
current_issuance_asset_amount() -> Option<Amount1>
current_issuance_asset_proof() -> u256
current_issuance_token_amount() -> Option<TokenAmount1>
current_issuance_token_proof() -> u256
current_new_issuance_contract() -> Option<u256>
current_pegin() -> Option<u256>
current_prev_outpoint() -> Outpoint
current_reissuance_blinding() -> Option<ExplicitNonce>
current_reissuance_entropy() -> Option<u256>
current_script_hash() -> u256
current_script_sig_hash() -> u256
current_sequence() -> u32
genesis_block_hash() -> u256
input_amount(u32) -> Option<(Asset1, Amount1)>
input_amounts_hash() -> u256
input_annex_hash(u32) -> Option<Option<u256>>
input_annexes_hash() -> u256
input_asset(u32) -> Option<Asset1>
input_hash(u32) -> Option<u256>
input_outpoints_hash() -> u256
input_pegin(u32) -> Option<Option<u256>>
input_prev_outpoint(u32) -> Option<Outpoint>
input_script_hash(u32) -> Option<u256>
input_script_sig_hash(u32) -> Option<u256>
input_script_sigs_hash() -> u256
input_scripts_hash() -> u256
input_sequence(u32) -> Option<u32>
input_sequences_hash() -> u256
input_utxo_hash(u32) -> Option<u256>
input_utxos_hash() -> u256
inputs_hash() -> u256
internal_key() -> Pubkey
issuance(u32) -> Option<Option<bool>>
issuance_asset(u32) -> Option<Option<ExplicitAsset>>
issuance_asset_amount(u32) -> Option<Option<Amount1>>
issuance_asset_amounts_hash() -> u256
issuance_asset_proof(u32) -> Option<u256>
issuance_blinding_entropy_hash() -> u256
issuance_entropy(u32) -> Option<Option<u256>>
issuance_hash(u32) -> Option<u256>
issuance_range_proofs_hash() -> u256
issuance_token(u32) -> Option<Option<ExplicitAsset>>
issuance_token_amount(u32) -> Option<Option<TokenAmount1>>
issuance_token_amounts_hash() -> u256
issuance_token_proof(u32) -> Option<u256>
issuances_hash() -> u256
lbtc_asset() -> u256
lock_time() -> Lock
new_issuance_contract(u32) -> Option<Option<u256>>
num_inputs() -> u32
num_outputs() -> u32
output_amount(u32) -> Option<(Asset1, Amount1)>
output_amounts_hash() -> u256
output_asset(u32) -> Option<Asset1>
output_hash(u32) -> Option<u256>
output_is_fee(u32) -> Option<bool>
output_nonce(u32) -> Option<Option<Nonce>>
output_nonces_hash() -> u256
output_null_datum(u32, u32) -> Option<Option<Either<(u2, u256), Either<u1, u4>>>>
output_range_proof(u32) -> Option<u256>
output_range_proofs_hash() -> u256
output_script_hash(u32) -> Option<u256>
output_scripts_hash() -> u256
output_surjection_proof(u32) -> Option<u256>
output_surjection_proofs_hash() -> u256
outputs_hash() -> u256
parse_lock(u32) -> Either<Height, Time>
parse_sequence(u32) -> Option<Either<Distance, Duration>>
reissuance_blinding(u32) -> Option<Option<ExplicitNonce>>
reissuance_entropy(u32) -> Option<Option<u256>>
script_cmr() -> u256
sig_all_hash() -> u256
tap_env_hash() -> u256
tapdata_init() -> Ctx8
tapleaf_hash() -> u256
tapleaf_version() -> u8
tappath(u8) -> Option<u256>
tappath_hash() -> u256
total_fee(ExplicitAsset) -> ExplicitAmount
transaction_id() -> u256
tx_hash() -> u256
tx_is_final() -> bool
tx_lock_height() -> Height
tx_lock_time() -> Time
version() -> u32
```

## SHA-256 and hashing helpers

```text
annex_hash(Ctx8, Option<u256>) -> Ctx8
asset_amount_hash(Ctx8, Asset1, Amount1) -> Ctx8
nonce_hash(Ctx8, Option<Nonce>) -> Ctx8
outpoint_hash(Ctx8, Option<u256>, Outpoint) -> Ctx8
sha_256_block(u256, u256, u256) -> u256
sha_256_ctx_8_add_1(Ctx8, u8) -> Ctx8
sha_256_ctx_8_add_128(Ctx8, [u8; 128]) -> Ctx8
sha_256_ctx_8_add_16(Ctx8, u128) -> Ctx8
sha_256_ctx_8_add_2(Ctx8, u16) -> Ctx8
sha_256_ctx_8_add_256(Ctx8, [u8; 256]) -> Ctx8
sha_256_ctx_8_add_32(Ctx8, u256) -> Ctx8
sha_256_ctx_8_add_4(Ctx8, u32) -> Ctx8
sha_256_ctx_8_add_512(Ctx8, [u8; 512]) -> Ctx8
sha_256_ctx_8_add_64(Ctx8, [u8; 64]) -> Ctx8
sha_256_ctx_8_add_8(Ctx8, u64) -> Ctx8
sha_256_ctx_8_add_buffer_511(Ctx8, List<u8, 512>) -> Ctx8
sha_256_ctx_8_finalize(Ctx8) -> u256
sha_256_ctx_8_init() -> Ctx8
sha_256_iv() -> u256
```

## Signatures and secp256k1

```text
bip_0340_verify((Pubkey, Message), Signature) -> ()
decompress(Point) -> Option<Ge>
div_mod_128_64(u128, u64) -> (u64, u64)
eq_256(u256, u256) -> bool
fe_add(Fe, Fe) -> Fe
fe_invert(Fe) -> Fe
fe_is_odd(Fe) -> bool
fe_is_zero(Fe) -> bool
fe_multiply(Fe, Fe) -> Fe
fe_multiply_beta(Fe) -> Fe
fe_negate(Fe) -> Fe
fe_normalize(Fe) -> Fe
fe_square(Fe) -> Fe
fe_square_root(Fe) -> Option<Fe>
ge_is_on_curve(Ge) -> bool
ge_negate(Ge) -> Ge
gej_add(Gej, Gej) -> Gej
gej_double(Gej) -> Gej
gej_equiv(Gej, Gej) -> bool
gej_ge_add(Gej, Ge) -> Gej
gej_ge_add_ex(Gej, Ge) -> (Fe, Gej)
gej_ge_equiv(Gej, Ge) -> bool
gej_infinity() -> Gej
gej_is_infinity(Gej) -> bool
gej_is_on_curve(Gej) -> bool
gej_negate(Gej) -> Gej
gej_normalize(Gej) -> Option<Ge>
gej_rescale(Gej, Fe) -> Gej
gej_x_equiv(Fe, Gej) -> bool
gej_y_is_odd(Gej) -> bool
generate(Scalar) -> Gej
hash_to_curve(u256) -> Ge
linear_combination_1((Scalar, Gej), Scalar) -> Gej
linear_verify_1(((Scalar, Ge), Scalar), Ge) -> ()
point_verify_1(((Scalar, Point), Scalar), Point) -> ()
scalar_add(Scalar, Scalar) -> Scalar
scalar_invert(Scalar) -> Scalar
scalar_is_zero(Scalar) -> bool
scalar_multiply(Scalar, Scalar) -> Scalar
scalar_multiply_lambda(Scalar) -> Scalar
scalar_negate(Scalar) -> Scalar
scalar_normalize(Scalar) -> Scalar
scalar_square(Scalar) -> Scalar
scale(Scalar, Gej) -> Gej
swu(Fe) -> Ge
```
