# Hook stage 2: findings, conflicts and open questions

Branch `d1/hook-core`. Raw output: `docs/evidence/m3/hook-stage2-*.txt`. Stage 1 items are in `hook-stage1-findings.md`.

## Result

| Profile | Baseline (before any edit) | End of stage 1 | End of stage 2 |
|---|---|---|---|
| default (M1) | 53 passed, 0 failed | 53 / 0 | 53 / 0 |
| pending | 66 passed, 53 failed (119) | 93 / 28 (121) | **121 / 0 (121)** |
| m3 | 11 / 0 | 37 / 0 | 52 / 0 |

121 pending tests are the original 119 plus the two new CT02b and CT07b. Hook runtime 19,950 B (limit 24,576); initcode 32,329 B.
`forge fmt --check` is clean on every touched file (`hook-stage2-fmt-check.txt`).

## Conflicts

No conflict between the pasted Plan v3 §F.2 text and `docs/interfaces.md` §11. Both agree on: Q check first, permissionless `poke` that
never reverts on ENS data, F7 exit by `poke` + `reopen` with pending == active, three flags, promotion only in `poke`. Not implemented, as
instructed: promotion inside `beforeSwap`, `trip()`, F8, F9, fee decay (BUILD_PLAN Step 15 still lists them).

## Findings and interpretations (please review)

**HK-3. A heartbeat gap does not restart the notice period while QUARANTINED (needs Jan).**
- In `ACTIVE`/`PENDING`, a gap above P between pokes restarts `firstSeen` (pending test S5b requires it).
- In `QUARANTINED` the hook only refreshes `lastSeen`. Pending tests R2 and R6 force this: after the acknowledgement they let 100 s pass with
  no poke and then call `_heartbeatUntil`, whose first poke comes 250 s after the last one (> P = 150). With a restart, `reopen` at
  `firstSeen + T` fails with `NoticeNotElapsed(250)`. I did not edit R2 or R6 (not on the approved list). First run of stage 2:
  `hook-stage2-pending-run1.txt` (119/121, exactly R2 and R6 red); after the change `hook-stage2-pending-run2.txt` (121/121).
- Cost: the hook can no longer prove that the manifest stayed published for all of `T` during a quarantine if nobody poked. `reopen` still
  re-reads ENS, and still needs `lastSeen` within P of now (interpretation HK-4). Alternatives: (1) keep it (tests green); (2) restart in every
  state and change R2 and R6 to poke at +100 (needs your approval of a test edit). Pinned by `test_HK3_...`.

**HK-4. `reopen` also requires the pending heartbeat to be fresh.** BUILD_PLAN Step 15 and the invariant handler define "matured" as
`now >= firstSeen + T` and `now - lastSeen <= P`. F.2 says only "pending matured". I use the full definition at reopen, and a stale heartbeat
reverts `ManifestNotConfirmed()` (no better error exists in the interface, and I did not add one). Every pending test passes either way.

**HK-5. Grace expiry is checked before the ENS record is used, and without ENS being readable.** Plan: the pending slot cannot be stuck
because a resolver is down. Expiry fires at `now > firstSeen + T + G` (strict) when the pending is not live, and the slot is not re-filled in
that poke (SM02). A live pending is never expired. A poke after a long silence expires a stale pending rather than restarting it.

**HK-6. `Quarantined` for field 7 carries `(cap, level)` (as words), not hashes** (`expected = velocityCap`, `live = the level that tripped`; for an
unreadable supply `live` is the raw word). For an unreadable field 0-2, `expected` is the active field hash and `live` is 0. The interface
documents the two as hashes, so a reader must switch on `field`. No interface change made.

**HK-7. `ManifestPending` is emitted again when a heartbeat gap restarts the clock (ACTIVE/PENDING).** The new notice start is public.

**HK-8. A pending slot older than the quarantine is not eligible**, and after an F7 quarantine the issuer must publish the active manifest
again so that `firstSeen > quarantinedAt` (P23 (4)). Tested by `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation`.

## Invariants are not vacuous (item 5)

`docs/evidence/m3/hook-stage2-invariant-coverage.txt`, written by `test/m3/InvariantCoverage.t.sol` (seed 20261204, 257 afterInvariant calls of depth 64, I1-I4 all green).
The file is rewritten by every run, and the totals differ a little between runs even with the same seed (an earlier run gave 190 ok swaps, 102 reopens,
120 promotions), so read the numbers as orders of magnitude. The pushed file shows:

- calls and reverts per handler: swap 1,236 calls (176 ok, 1,060 reverted by the hook or the pool), addLiquidity 1,258 (1,048 reverted: adds are
  paused outside ACTIVE), removeLiquidity 959 calls / 0 reverts / 687 dust skips, poke 2,187 / 0, reopen 1,359 calls / 1,270 reverts;
- reached: **PENDING in 92 runs, QUARANTINED in 254 runs, EXIT_ONLY in 82 runs, 89 successful reopens, 109 promotions**;
- the first campaign, before the guided scenarios, had 0 reopens and 0 promotions (so I4 was vacuous); see `expectation-changes.md`.

## What is tested for HAS_EPOCH / F7-c (item 3)

- `HookStage1Test.test_F0_epochTokenIsReadAndChangesTheSwapHash`, `test_F0_tokenWithoutTheGetterIsFieldUnreadable0` (constructor and views);
- `HookStage2Test.test_F7c_hasEpoch_epochBumpIsDriftOnField0` (swap `ControlDrift(0, …)` and poke quarantine);
- `HookStage2Test.test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation` (the P23 exit on a HAS_EPOCH pool: `VelocityExceeded` with the
  full movement, poke quarantine with field 7, swaps/adds closed, removal open, re-confirmation, reopen with the checkpoint reset).

## Mutation checks (each reverted afterwards)

| Mutation | Caught by (the only failing tests) |
|---|---|
| F7 quarantine does not accept pending == active | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation` |
| `reopen` does not reset the F7 checkpoint | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation`, pending `test_M4_R6_reopenResetsF7CheckpointAndLogsSupplies` |
| grace expiry only when ENS is readable | `test_poke_graceExpiryFiresEvenWhenEnsIsUnreadable` |
| promotion without ENS confirmation | pending `test_M4_D6_permissionlessPokePromotesAfterEnsReread` |
| handler `REMOVAL_FLOOR = 0` | pending `invariant_M4_I1_removalNeverBlocked` (fails again with the HK-1 panic) |

Tooling note: several times a `forge test` stalled at start-up (0.2 s CPU, no output). `sample` showed it inside `compile_test_abis`, holding the
`cache-m3/solidity-files-cache.json.abi.lock` file next to a half-written `generation-*` folder left by forge processes I had killed. I deleted
only the gitignored `solidity-files-cache.json.abi*` folders in `cache`, `cache-pending` and `cache-m3` and the runs worked again. No source or
network was involved. The runs saved as `hook-stage2-*.txt` were made before the stall.

## Open questions for Jan

1. HK-3: keep "no restart while QUARANTINED" (tests green), or restart everywhere and approve edits to R2 and R6?
2. HK-4: is `ManifestNotConfirmed()` the right error for a stale pending heartbeat at reopen?
3. HK-6: document the field-7 payload (cap, level) in `interfaces.md`, or add a separate event? (A proposal, not applied.)
4. Proposal P25 (V13 chain id): choose (a), (b) or (c).

## Not covered

Gas, salt mining, replay and the G2-LIVE fork test (out of scope). P18 (F2 strict subset) and P19 (per-window sell cap) are deferred: the hook
compares F2 exactly. No fuzz of the full hook state machine beyond the invariant campaign and the `poke` returndata fuzz (1,000 runs).
