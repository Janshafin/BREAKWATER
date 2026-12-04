## What this is

`contracts/src/BreakwaterHook.sol`, the core hook (stage 1 + stage 2). Nothing else: no gas CI, no salt mining, no replay, no deployment, no network call other than git.

- Constructor: V1-V14 and C1-C7 in the stated precedence, U0 only, the opcode walk with the 7702 check (no trailer skipping, P24 option a), 10 role members in total, labels-only ENS name (P9/C5, C6).
- Permissions: `beforeInitialize | beforeAddLiquidity | beforeSwap` only. `beforeSwap` reads only hook storage and token getters (F0 if `HAS_EPOCH`, F1, F2, F4 by EXTCODEHASH, F7 by `LeakyBucket`); no ENS symbol is reachable from any v4 callback.
- `poke()` (Q first, fail-frozen ENS read, single pending slot with heartbeat P and grace G, promotion only here, F7 quarantine) and `reopen()` (all conditions, F7 checkpoint reset). Every event has `address indexed caller` first.
- Exact F2 compare only.

## Test results (real counts, raw output in `docs/evidence/m3/hook-*`)

| Profile | Baseline (main, before any edit) | After stage 1 | After stage 2 |
|---|---|---|---|
| default (M1) | 53 passed, 0 failed | 53 / 0 | 53 / 0 |
| pending | 66 passed, 53 failed (119) | 93 / 28 (121) | **121 / 0 (121)** |
| m3 | 11 / 0 | 37 / 0 | 52 / 0 |

The pending total is 121 because two tests were added (CT02b, CT07b). Hook runtime size: **19,950 B** (limit 24,576; initcode 32,329 B). `forge fmt --check` is clean on every touched file. Secret scan clean before every push.

## Deferred, as instructed

- **P18** (F2 strict-subset compare) and **P19** (per-window sell cap): not implemented. They depend on measured gas and belong to the next task.

## New proposal (not applied; `docs/interfaces.md` is untouched)

- **P25**, in `docs/m2-proposed-interface-changes.md`: the TypeScript `validateSpec` checks V13 against `spec.chainId`, while the hook uses `block.chainid`. Options: (a) document it, (b) optional constructor check C8 `spec.chainId == block.chainid`, (c) pass `block.chainid` to the TS validator. Jan's decision for now: keep `block.chainid` and add no C8. Pinned by `test_V13_floorFollowsBlockChainidNotSpecChainId`.

## Test edits (all in `docs/evidence/m3/expectation-changes.md`)

- Approved list: CT02/CT07 (U0 fixture) with new CT02b/CT07b, S1 (U2 refused at deploy), SM12 (10-member cap), `_deployHook` body.
- **I1 harness fix (approved by Jan 2026-12-04):** `PoolHandler.removeLiquidity` skips removals under a 1e12 liquidity floor. The v4 test router asserts a non-zero delta, a removal of a few wei returns `(0, 0)`, so it panicked with no hook call in the trace. I1 is unchanged otherwise and fails again with the floor at 0 (checked).
- Item 5: guided scenarios and coverage counters in the handler. The first campaign had 0 reopens and 0 promotions (I4 vacuous). Now: PENDING in 92 runs, QUARANTINED 254, EXIT_ONLY 82, 89 successful reopens, 109 promotions (`hook-stage2-invariant-coverage.txt`).

## Judgement calls to review (details: `hook-stage2-findings.md`)

- **HK-3:** a heartbeat gap does not restart `firstSeen` while QUARANTINED, because pending tests R2 and R6 force it (first stage 2 run was 119/121, exactly those two red). This weakens continuity proof during a quarantine. Alternative: restart everywhere and edit R2/R6.
- **HK-4:** `reopen` also requires a fresh pending heartbeat (BUILD_PLAN "matured"), error `ManifestNotConfirmed()`.
- **HK-5:** grace expiry does not wait for ENS to be readable.
- **HK-6:** `Quarantined` for field 7 carries `(cap, level)`, not hashes.
- F0 (`HAS_EPOCH`) is implemented; named tests: `test_F0_*`, `test_F7c_hasEpoch_*`.

## Not covered

Gas, salt mining, replay, the G2-LIVE fork test (out of scope). Plan v3 is not on the author's machine; `beforeSwap` and `poke`/`reopen` follow the §F.2 text pasted by Jan and `docs/interfaces.md` §10/§11 (no conflict found).

## AI log

`docs/AI-USAGE-LOG.md` has an entry for this session (stage 1 and stage 2). **The M2 sessions and the M3-library session are not yet in the log** and need their own entries.
