# Timelocks

A contract sees transaction fields, not the chain. Consensus refuses a transaction whose declared minimum has not been reached. A witness called "current height" proves nothing.

**Absolute.** `jet::check_lock_height(min)` and `jet::check_lock_time(min)` require the effective lock to be at least `min`. `nLockTime` below 500000000 is a height, otherwise a time. The lock is zero, and the check fails, when every input's sequence is final (`0xffffffff`) or the unit is the other one.

**Relative.** Check the current input's own sequence. Version must be at least 2, bit 31 (disable) and bit 22 (time unit) clear for blocks; `parse_sequence` handles both bits. `Duration` counts 512-second units.

```simplicityhl
fn require_block_delay(minimum: Distance) {
    assert!(jet::le_32(2, jet::version()));
    let lock: Either<Distance, Duration> = unwrap(jet::parse_sequence(jet::current_sequence()));
    assert!(jet::le_16(minimum, unwrap_left::<Duration>(lock)));
}
```

The jets `broken_do_not_use_check_lock_distance`, `..._check_lock_duration`, `..._tx_lock_distance` and `..._tx_lock_duration` take the maximum over **all** inputs, so another input can satisfy the delay. Use them only when a specification asks for that aggregate. The unprefixed names do not exist.

**Deadlines do not exist.** A spend valid before a timeout stays valid until another spend wins, and limiting `tx_lock_height()` from above does nothing, since the spender can keep an old locktime. For "cooperate before, refund after", use an `Either`: cooperation without a lock, refund with the lock on that branch only. Say that cooperation remains possible afterwards.
