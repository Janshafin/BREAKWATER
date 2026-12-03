# M3 build log

Things found while building, in order. Each entry names its evidence file.

1. **LeakyBucket level truncation for a cap above V14 (found by fuzz, fixed).** `testFuzz_acceptedIncreaseIsRateBounded`
   first ran with `cap` bounded to 1e30, which is above 2^96 (V14). The 96-bit level field then truncated silently
   (a level of 8.4e29 was stored as 4.9e28), and the fuzzer found an accepted increase above the rate bound.
   Deployed hooks were never exposed, because the constructor enforces V14. But a library must not corrupt its state when a
   precondition is broken, so `LeakyBucket.observe` now reverts `InvalidSpec()` for `cap >= 2^96`, and
   `testFuzz_capAtOrAboveTwoPow96IsInvalidSpec` pins that. The test bound now respects V14.
   Evidence: `leakybucket-fuzz.txt` (11/11 after the fix).
