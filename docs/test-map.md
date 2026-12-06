# Test map: hook states, transitions and rules → the tests that cover them

**Status:** 2026-12-06.

**Sources:**
- `contracts/src/BreakwaterHook.sol` (frozen);
- the test bodies in `contracts/test/`.

Each mapping was checked against the test body, or against the "Checks" column of `contracts/test/pending/README.md`. None was inferred from the test name alone.

**Label:** every test named here is **TESTED (LOCAL)**. All profiles were re-run on 2026-12-06 on this branch (base `1759ec4`, forge 1.9.0) and every test passed. The counts below are from that run. They equal the earlier saved runs (`docs/evidence/m3/deploy-v2-*.txt`).

**ENS:**
- Every MANAGED-mode test runs against the standalone ENS mocks in `contracts/test/pending/mocks/MockENS.sol`, not against a real ENS.
- On Sepolia, one MANAGED hook was deployed and read a real manifest in its constructor. That is MEASURED (SEPOLIA), in `docs/evidence/m6-managed/README.md`.
- None of that hook's state transitions has run on Sepolia yet.

## Suites and counts (re-run 2026-12-06)

| Profile | Command (from `contracts/`) | Test file | Tests |
|---|---|---|---|
| default | `forge test` | `contracts/test/m1/InterfaceSelectors.t.sol` | 16 |
| | | `contracts/test/m1/FingerprintEncoding.t.sol` | 21 |
| | | `contracts/test/m1/FieldIds.t.sol` | 8 |
| | | `contracts/test/m1/HookFlagsProbe.t.sol` | 3 |
| | | `contracts/test/m1/EncodingGas.t.sol` | 2 |
| | | `contracts/test/m1/HookMinerFeasibility.t.sol` | 2 |
| | | `contracts/test/m1/FingerprintVectors.t.sol` | 1 |
| | | **default total** (`docs/evidence/submission-docs/forge-default.txt`) | **53** |
| pending | `FOUNDRY_PROFILE=pending forge test` | `contracts/test/pending/unit/ManifestReader.t.sol` | 27 |
| | | `contracts/test/pending/unit/BoundedCall.t.sol` | 24 |
| | | `contracts/test/pending/unit/UpgradePath.t.sol` | 15 |
| | | `contracts/test/pending/hook/HookStateMachine.t.sol` | 16 |
| | | `contracts/test/pending/hook/HookConstructor.t.sol` | 12 |
| | | `contracts/test/pending/hook/HookSwapPath.t.sol` | 9 |
| | | `contracts/test/pending/hook/HookEnsIsolation.t.sol` | 7 |
| | | `contracts/test/pending/hook/HookReopen.t.sol` | 6 |
| | | `contracts/test/pending/hook/HookLpExit.t.sol` | 4 |
| | | `contracts/test/pending/invariant/BreakwaterInvariants.t.sol` (forge counts 1; it holds 4 invariants, 256 runs each) | 1 |
| | | **pending total** (`docs/evidence/submission-docs/forge-pending.txt`) | **121** |
| m3 | `FOUNDRY_PROFILE=m3 forge test` | `contracts/test/m3/HookStage1.t.sol` | 27 |
| | | `contracts/test/m3/HookStage2.t.sol` | 12 |
| | | `contracts/test/m3/LeakyBucket.t.sol` | 11 |
| | | `contracts/test/m3/HookGas.t.sol` | 2 |
| | | `contracts/test/m3/HookP18P19Gas.t.sol` | 2 |
| | | `contracts/test/m3/InvariantCoverage.t.sol` (4 invariants) | 1 |
| | | `contracts/test/pending/invariant/BreakwaterInvariants.t.sol` (also run under m3) | 1 |
| | | **m3 total** (`docs/evidence/submission-docs/forge-m3.txt`) | **56** |
| integration | `FOUNDRY_PROFILE=integration forge test` | `contracts/test/integration/ReplayDOT.t.sol` | 8 |
| | | `contracts/test/integration/ReplayGALA.t.sol` | 7 |
| | | `contracts/test/integration/ReplayDOTCapDepth.t.sol` | 1 |
| | | **integration total** (`docs/evidence/submission-docs/forge-integration.txt`) | **16** |
| script | `FOUNDRY_PROFILE=script forge build` | `contracts/script/*.s.sol`: build only, no tests; compiled 122 files with solc 0.8.26, exit 0 (`docs/evidence/submission-docs/forge-script-build.txt`) | 0 |
| keeper (TypeScript) | `npm test -w @breakwater/keeper` (repo root) | 10 files in `packages/keeper/test/` | **270** (`docs/evidence/agents-merged/keeper-unit-tests.txt`, re-run on `main` at `07cc7cc`) |
| LP exit agent (TypeScript) | `npm test -w @breakwater/lp-exit-agent` (repo root) | 4 files in `packages/lp-exit-agent/test/` | **53** (`docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt`, re-run on `main` at `07cc7cc`) |
| agents fork e2e, **TESTED (FORK)**, not in CI | `BW_FORK_E2E=1 npm run test:e2e -w @breakwater/lp-exit-agent` (needs `SEPOLIA_RPC_URL` and anvil; local fork only, nothing sent to Sepolia) | `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts` ("the whole story": keeper and LP exit agent) | 1 (`docs/evidence/agents-fork/fork-story-transcript.txt`) |

The `m3` run rewrites `docs/evidence/m3/hook-stage2-invariant-coverage.txt`. That file was restored with `git checkout --` after this run.

Profiles in the tables below: (p) pending, (m3) m3, (i) integration.

## States

`ACTIVE`, `PENDING`, `QUARANTINED`, `EXIT_ONLY` (`IBreakwaterHook.State`).

| State | Swaps | Adds | Removal | Tests |
|---|---|---|---|---|
| ACTIVE | allowed if live == active and F7 is within the cap | allowed | never calls the hook | `test_M4_SM04_addsPausedWhilePending` (ACTIVE control) (p); `test_M4_A1_removalWorksInEveryState` (p) |
| PENDING | allowed while live == active; live == an immature pending reverts `NoticeNotElapsed`; live == a matured, unpromoted pending reverts `PromotionRequired` | `AddsPaused` | never calls the hook | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed` (p; it also swaps while PENDING), `test_M4_D5_maturedUnpromotedPendingRevertsPromotionRequired` (p), `test_M4_SM04_addsPausedWhilePending` (p), `test_M4_A1_removalWorksInEveryState` (p) |
| QUARANTINED | `PoolQuarantined`, even when live == active again | `AddsPaused` | never calls the hook | `test_M4_SM07_quarantinedBlocksSwapsEvenWhenLiveEqualsActive`, `test_M4_SM05_addsPausedWhileQuarantined`, `test_M4_A1_removalWorksInEveryState` (p) |
| EXIT_ONLY | `PoolExitOnly` | `PoolExitOnly` | never calls the hook | `test_M4_SM06_exitOnlyBlocksSwapsAndAdds`, `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly` (p) |
| `isQuarantined()` | true only for QUARANTINED and EXIT_ONLY | | | `test_M4_SM08_isQuarantinedTrueOnlyForQuarantinedAndExitOnly` (p) |

## Transitions

| # | From → to | Trigger and rule | Test(s) | Status |
|---|---|---|---|---|
| T1 | deploy → ACTIVE (MANAGED) | The constructor reads the ENS manifest; it must name this spec and the live swap hash | `test_M3_CT07_managedWithMatchingManifestDeploysActive` (p) | covered |
| T1a | deploy refused (MANAGED) | Missing or unparseable manifest gives `ManifestMalformed`; a foreign spec or non-live swap hash gives `SpecMismatch` | `test_M3_CT03_…`, `test_M3_CT04_…`, `test_M3_CT05_…`, `test_M3_CT06_…` (p) | covered |
| T1b | deploy → ACTIVE (SNAPSHOT) | No ENS at all | `test_M3_S6_snapshotModeRunsWithEnsAbsent` (p) | covered |
| T2 | ACTIVE → PENDING | `poke` sees a new manifest in ENS: `ManifestPending`, `firstSeen` = now | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed` (p; it asserts the event and the state) | covered |
| T3 | PENDING → PENDING (REPLACED) | A different manifest replaces the slot: `ManifestCancelled(…, 2)` then `ManifestPending`, and the clock restarts | `test_M4_SM03_newManifestReplacesThePendingSlot` (p) | covered |
| T4 | PENDING → ACTIVE (REVERTED_TO_ACTIVE) | ENS goes back to the active manifest: `ManifestCancelled(…, 0)` | `test_M4_S5a_flipFlopRestartsTheNoticeClock` (p) | covered |
| T5 | PENDING → ACTIVE (grace G expiry) | A pending manifest that is not live and is older than `firstSeen + T + G` (strict) is cancelled with reason 1, and adds resume | `test_M4_SM02_graceExpiryCancelsPendingAndResumesAdds` (p); `test_poke_graceExpiryFiresEvenWhenEnsIsUnreadable` (m3) | covered |
| T5a | grace does not expire a live pending | | `test_poke_graceDoesNotExpireAPendingThatIsLive` (m3) | covered |
| T6 | PENDING → ACTIVE (promotion) | `poke`: live == a matured pending **and** ENS still names it in this poke; `ManifestActivated`, and the pending slot is cleared | `test_M4_D6_permissionlessPokePromotesAfterEnsReread` (p); `invariant_M4_I4_activationNeverBeforeFirstSeenPlusT` (p) | covered |
| T6a | after promotion, the old control plane is drift | | `test_M4_D7_nextSwapFollowsTheNewActiveState` (p) | covered |
| T6b | matured pending, ENS unreadable at `poke` → no promotion (fail-frozen) | | `test_M4_D6_…` (p) asserts **only** that no promotion happens (assumption A-H14). The resulting state (PENDING, unchanged) is not asserted | **PARTIAL** |
| T7 | heartbeat P (PENDING) | `poke` refreshes `lastSeen`. A gap above P restarts `firstSeen` | `test_M4_S5b_heartbeatLapseRestartsTheNoticeClock` (p) | covered |
| T7a | heartbeat while QUARANTINED | `poke` refreshes `lastSeen` only, and `firstSeen` stays (HK-3, an accepted limit). `reopen` needs `lastSeen` within P | `test_HK3_quarantinedPokeAfterGapKeepsFirstSeen_reopenNeedsFreshHeartbeat` (m3) | covered |
| T8 | ACTIVE or PENDING → QUARANTINED (drift) | `poke`: live ≠ active and ≠ a matured pending. This includes live == an **immature** pending (A-H4) | `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift` (p); A-H4 is used in `test_M4_R1_…`, `test_M4_A1_…`, `test_M4_SM08_…` (p); `test_F7c_hasEpoch_epochBumpIsDriftOnField0` (m3) | covered |
| T9 | ACTIVE → QUARANTINED (unreadable field) | `poke` with an unreadable field, for example more than 10 role members | `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines` (p); `test_poke_unreadableFieldQuarantinesWithZeroLive` (m3) | covered |
| T10 | ACTIVE → QUARANTINED (F7) | `poke` sees supply growth above the cap, or an unreadable supply | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation`, `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T10a | ACTIVE stays ACTIVE (F7 within the cap) | `poke` commits the bucket | `test_F7_pokeWithinCapKeepsActive` (m3) | covered |
| T11 | QUARANTINED → EXIT_ONLY (Q) | The first `poke` at or after `quarantinedAt + Q`, whatever is pending | `test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending`, `test_M4_R3_reopenAtQRevertsAndExitOnlyIsAbsorbing`, `test_M4_R5_noPokeAfterQThenReopenReverts`, `test_M4_S6b_snapshotDriftQuarantinesThenExitOnly` (p); `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T12 | EXIT_ONLY is absorbing | `poke` does nothing; `reopen` reverts `NotQuarantined` | `test_M4_R3_…` (p); `invariant_M4_I3_exitOnlyIsAbsorbing` (p); `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T13 | QUARANTINED → ACTIVE (`reopen`, drift case) | Order (A-H6): state, Q window, eligibility (`firstSeen > quarantinedAt`), maturity T, live == pending, ENS and heartbeat. On success the F7 checkpoint is re-baselined | `test_M4_R1_…`, `test_M4_R2_…`, `test_M4_R3_…`, `test_M4_R4_…`, `test_M4_R6_reopenResetsF7CheckpointAndLogsSupplies` (p); `test_reopen_checkOrder`, `test_reopen_failureLeavesTheStateUntouched`, `test_HK3_…` (m3) | covered |
| T13a | QUARANTINED → ACTIVE (`reopen` after F7) | The issuer re-confirms: pending == active is accepted (P23 (4)) | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation` (m3) | **PARTIAL:** tested only on a `HAS_EPOCH` token. No test of an F7 reopen without `HAS_EPOCH` was found |
| T13b | `reopen` outside QUARANTINED | `NotQuarantined` | `test_M4_SM11_reopenOutsideQuarantineRevertsNotQuarantined` (p) | covered |
| T13c | `reopen` in SNAPSHOT | `NoEligiblePending` (A-H7: nothing is ever pending) | `test_M4_S6b_snapshotDriftQuarantinesThenExitOnly` (p) | covered |
| T14 | QUARANTINED, `poke` records a pending manifest | It records and keeps the heartbeat, never promotes, and never moves `quarantinedAt` (A-H5) | fixture `_quarantineThenAcknowledge` (asserts all three), used by `test_HK3_…` (m3) and the R tests (p) | covered |
| T14a | QUARANTINED, grace expiry of the pending slot | The code runs the G check while QUARANTINED too | none found | **GAP** |
| T14b | QUARANTINED, ENS names the active manifest (cancel, reason 0) or a third manifest (REPLACED, reason 2) | | none found | **GAP** |
| T15 | swap path, drift | `ControlDrift(field, expected, live)` with field hashes of the lowest differing field | `test_M3_S2_…`, `test_M3_S1_…` (p); `test_F4_codeChangeRevertsControlDriftWithFieldHashes` (m3); `invariant_M4_I2_noSwapUnlessLiveMatchesActiveOrMaturedPending` (p) | covered |

## Rules

| Rule | Test(s) | Status |
|---|---|---|
| **`poke` is permissionless** | `test_M4_D6_…` (`anyone`), `test_F7c_…` (`reopener` for `reopen`) | covered |
| **`poke` never reverts on hostile ENS data and changes nothing** (fail-frozen) | `test_M4_SM10_pokeIsFailFrozenOnBadEns` (p); `testFuzz_pokeNeverRevertsOnArbitraryResolverReturndata` (m3) | covered |
| **ENS is never read in the swap path** | `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `test_M3_D2_malformedRecordSwapOutputUnchanged`, `test_M3_D3_poisonedEnsActiveSwapsSucceed`, `test_M3_D4_noEnsCallDuringSwaps` (p) | covered (mocks) |
| **Notice period T**: a change can't take effect before `firstSeen + T` | `test_M4_S4_…`, `test_M4_S5a_…`, `test_M4_S5b_…`, `test_M4_R2_…`, `invariant_M4_I4_…` (p) | covered (mocks) |
| **LP removal is never blocked** by the hook | `test_M4_A1_…`, `test_M3_A2_…`, `test_M4_A2b_…`, `test_M3_A3_…`, `invariant_M4_I1_removalNeverBlocked` (p); `test_lpExit_stillWorksAfterTheRevertedAttack` (ReplayDOT and ReplayGALA, i); removal in QUARANTINED and EXIT_ONLY also in `test_F7c_…` and `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered. No test named A4. The LP exit agent (`packages/lp-exit-agent/`) is on `main`, and its removal of a position from a QUARANTINED pool is TESTED (FORK) in `fork-story.e2e.test.ts` (step 6 of `docs/evidence/agents-fork/fork-story-transcript.txt`) |
| **F7 is bounded, not blocked**: net supply growth ≤ `velocityCap` per `velocityWindow`, repeatable each window | `test_M4_S3_…`, `test_M4_S3b_unusedAllowanceIsNotBanked` (p); `contracts/test/m3/LeakyBucket.t.sol`: `testFuzz_acceptedIncreaseIsRateBounded`, `testFuzz_freshBucketAcceptsExactlyCapAtAnyTime`, `testFuzz_fullBucketDrainsInOneWindow`, `test_zeroCapRefusesAnyMint` (m3); `contracts/test/integration/ReplayGALA.t.sol` `test_attack_protectedPoolAllowsAMintOfExactlyTheCap`, `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`; `contracts/test/integration/ReplayDOT.t.sol` `test_replay1b_withoutEpochOnlyTheF7CapBoundsIt`; `contracts/test/integration/ReplayDOTCapDepth.t.sol` (i) | covered locally. Not run on Sepolia |
| **F7 swap without supply movement does not write storage** | `test_F7_swapWithoutSupplyMovementDoesNotWriteTheBucket` (m3) | covered |
| **One pool per hook, fee 3000, the pool must hold the token** | `test_M3_SM13_…`, `test_M3_SM14_…`, `test_M3_SM15_…` (p) | covered |
| **Permissions are exactly beforeInitialize, beforeAddLiquidity, beforeSwap** | `test_M3_SM16_permissionBitsAreExactlyTheThreeCoreFlags` (p) | covered |
| **Every event carries the caller** | `test_events_everyHookEventCarriesTheCallerAsIndexedTopic` (m3) | covered |
| **Non-MVP field bits refused at deploy** | `HAS_SAFE`: `test_nonMvpFieldMaskBitsAreUnsupportedToken` (m3). `HAS_OAPP`, `HAS_CUSTODY`: none found | **GAP** for `HAS_OAPP` and `HAS_CUSTODY` |
| **Proxy classes refused at deploy** | `test_M3_CT02b_…`, `test_M3_CT07b_…` (p); `test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec` (m3) | covered |

## Gaps, in one list

1. **T6b (PARTIAL).** The state after a matured pending that ENS did not confirm is not asserted.
2. **T13a (PARTIAL).** An F7 reopen by re-confirmation is tested only on a `HAS_EPOCH` token.
3. **T14a (GAP).** Grace expiry of the pending slot while QUARANTINED.
4. **T14b (GAP).** Cancel-to-active and REPLACED while QUARANTINED.
5. **Rule (GAP).** Constructor refusal of `HAS_OAPP` and `HAS_CUSTODY`.
6. **Sepolia.** No transition other than deploy → ACTIVE has run on Sepolia, in either mode: `poke` and `reopen` were not called there.
   - The MANAGED live demo will cover T2/T6 (step H, an announced change) and T8 or the swap-path revert (step I, an unannounced change).
   - Slots: step H tx *not run yet*; step I tx *not run yet*.
   - On a local Sepolia fork (TESTED (FORK), not Sepolia), the agents' e2e ran T2/T6 (new manifest → PENDING → promotion after T) and the unannounced-drift quarantine (`docs/evidence/agents-fork/fork-story-transcript.txt`). Those fork transactions fill neither slot.

The hook is frozen, so filling these gaps means adding tests only.
