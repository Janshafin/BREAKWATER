# Test map: hook states, transitions and rules → the tests that cover them

**Status:** 2026-12-06.

**Sources:**
- `contracts/src/BreakwaterHook.sol` (frozen);
- the test bodies in `contracts/test/`.

Each mapping was checked against the test body, or against the "Checks" column of `contracts/test/pending/README.md`. None was inferred from the test name alone.

**Label:** every test named here is **TESTED (LOCAL)**. All profiles and packages were re-run 2026-12-06 on `main` at `dd4d924` (forge 1.9.0) and every test passed; the outputs are in `docs/evidence/docs-final/2026-12-06-final3-*.txt`. The counts below are from that run (the same counts as the earlier run on branch `d1/keeper-fix` at `8ac3073`). Only the m3 profile and the keeper differ from the earlier runs at `c0ff626` (`docs/evidence/docs-final/`, `docs/evidence/submission-docs/forge-*.txt`): m3 went from 56 to 63 (new file `HookGapClosers.t.sol`, 7 tests) and the keeper from 270 to 272 passed plus 1 skipped. This branch added tests only. It changed no file in `contracts/src/` or `packages/keeper/src/`. The older evidence files keep the older counts; the current ones are `docs/evidence/docs-final/2026-12-06-final3-*.txt`.

**Live demo code version:** the Sepolia live demo (2026-12-06, about 14:38 to 15:53 IST) ran on `main` as of `d3effb7` (inferred from commit times; the evidence does not name the commit). `packages/keeper/src/` is identical from `d3effb7` to `0fd98b1`. The keeper changes in `d1/keeper-fix` came after the demo and are tests only (see "Keeper: known issue" at the end).

**ENS:**
- Every MANAGED-mode test runs against the standalone ENS mocks in `contracts/test/pending/mocks/MockENS.sol`, not against a real ENS.
- On Sepolia, one MANAGED hook was deployed and read a real manifest in its constructor. That is MEASURED (SEPOLIA), in `docs/evidence/m6-managed/README.md`.
- Its state transitions then ran live on Sepolia in the MANAGED live demo, 2026-12-06 (`docs/evidence/m7-live-demo/README.md`). Which transitions: gap 6 below.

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
| | | `contracts/test/m3/HookGapClosers.t.sol` (new on `d1/keeper-fix`; closes the gaps T6b, T13a, T14a, T14b and the `HAS_OAPP` / `HAS_CUSTODY` refusal) | 7 |
| | | **m3 total** (56 in `docs/evidence/submission-docs/forge-m3.txt`; 63 with the new file, re-run 2026-12-06 on `main` at `dd4d924`: `docs/evidence/docs-final/2026-12-06-final3-forge-m3.txt`) | **63** |
| integration | `FOUNDRY_PROFILE=integration forge test` | `contracts/test/integration/ReplayDOT.t.sol` | 8 |
| | | `contracts/test/integration/ReplayGALA.t.sol` | 7 |
| | | `contracts/test/integration/ReplayDOTCapDepth.t.sol` | 1 |
| | | **integration total** (`docs/evidence/submission-docs/forge-integration.txt`) | **16** |
| script | `FOUNDRY_PROFILE=script forge build` | `contracts/script/*.s.sol`: build only, no tests; compiled 122 files with solc 0.8.26, exit 0 (`docs/evidence/submission-docs/forge-script-build.txt`) | 0 |
| keeper (TypeScript) | `npm test -w @breakwater/keeper` (repo root) | 11 files in `packages/keeper/test/` | **272 passed, 1 skipped** (273 in all), re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`). Before: 270 in 10 files (`docs/evidence/docs-final/keeper-unit-tests.txt`, at `c0ff626`). New: `rpc-pin.test.ts` (1) and one passing ENS-block test in `loop.test.ts`. The skipped test is the known issue for tx A1-6, see "Keeper: known issue" below |
| keeper anvil e2e (local anvil, not in CI) | `BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper` (needs `anvil` and `forge`) | `packages/keeper/test/e2e/anvil.e2e.test.ts` | **3 passed** of 3, re-run 2026-12-06 at `8ac3073`. Before this branch 2 of 3 failed, because the test looked for log text the keeper no longer prints. Only the log-text matching changed; what is asserted did not. Output: `docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt` (re-run 2026-12-06 on `main` at `dd4d924`) |
| LP exit agent (TypeScript) | `npm test -w @breakwater/lp-exit-agent` (repo root) | 4 files in `packages/lp-exit-agent/test/` | **53** (re-run 2026-12-06 on `main` at `dd4d924`; `docs/evidence/docs-final/2026-12-06-final3-lp-exit-agent-unit-tests.txt`) |
| other packages (TypeScript) | `npm test --workspaces --if-present` (repo root) | fingerprint 8 files, mock-chain 7 files, bw-cli 5 files | **463**, **381**, **203** (re-run 2026-12-06 on `main` at `dd4d924`; `docs/evidence/docs-final/2026-12-06-final3-{fingerprint,mock-chain,bw-cli}-unit-tests.txt`) |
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
| T6b | matured pending, ENS unreadable at `poke` → no promotion (fail-frozen) | | `test_M4_D6_…` (p) asserts that no promotion happens (assumption A-H14). `test_T6b_maturedPendingWithUnreadableEnsLeavesTheWholeStateUntouched` (m3) asserts the rest: state PENDING, active, pending slot, `firstSeen` and `lastSeen` unchanged, no event | covered (closed on `d1/keeper-fix`) |
| T7 | heartbeat P (PENDING) | `poke` refreshes `lastSeen`. A gap above P restarts `firstSeen` | `test_M4_S5b_heartbeatLapseRestartsTheNoticeClock` (p) | covered |
| T7a | heartbeat while QUARANTINED | `poke` refreshes `lastSeen` only, and `firstSeen` stays (HK-3, an accepted limit). `reopen` needs `lastSeen` within P | `test_HK3_quarantinedPokeAfterGapKeepsFirstSeen_reopenNeedsFreshHeartbeat` (m3) | covered |
| T8 | ACTIVE or PENDING → QUARANTINED (drift) | `poke`: live ≠ active and ≠ a matured pending. This includes live == an **immature** pending (A-H4) | `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift` (p); A-H4 is used in `test_M4_R1_…`, `test_M4_A1_…`, `test_M4_SM08_…` (p); `test_F7c_hasEpoch_epochBumpIsDriftOnField0` (m3) | covered |
| T9 | ACTIVE → QUARANTINED (unreadable field) | `poke` with an unreadable field, for example more than 10 role members | `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines` (p); `test_poke_unreadableFieldQuarantinesWithZeroLive` (m3) | covered |
| T10 | ACTIVE → QUARANTINED (F7) | `poke` sees supply growth above the cap, or an unreadable supply | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation`, `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T10a | ACTIVE stays ACTIVE (F7 within the cap) | `poke` commits the bucket | `test_F7_pokeWithinCapKeepsActive` (m3) | covered |
| T11 | QUARANTINED → EXIT_ONLY (Q) | The first `poke` at or after `quarantinedAt + Q`, whatever is pending | `test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending`, `test_M4_R3_reopenAtQRevertsAndExitOnlyIsAbsorbing`, `test_M4_R5_noPokeAfterQThenReopenReverts`, `test_M4_S6b_snapshotDriftQuarantinesThenExitOnly` (p); `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T12 | EXIT_ONLY is absorbing | `poke` does nothing; `reopen` reverts `NotQuarantined` | `test_M4_R3_…` (p); `invariant_M4_I3_exitOnlyIsAbsorbing` (p); `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks` (m3) | covered |
| T13 | QUARANTINED → ACTIVE (`reopen`, drift case) | Order (A-H6): state, Q window, eligibility (`firstSeen > quarantinedAt`), maturity T, live == pending, ENS and heartbeat. On success the F7 checkpoint is re-baselined | `test_M4_R1_…`, `test_M4_R2_…`, `test_M4_R3_…`, `test_M4_R4_…`, `test_M4_R6_reopenResetsF7CheckpointAndLogsSupplies` (p); `test_reopen_checkOrder`, `test_reopen_failureLeavesTheStateUntouched`, `test_HK3_…` (m3) | covered |
| T13a | QUARANTINED → ACTIVE (`reopen` after F7) | The issuer re-confirms: pending == active is accepted (P23 (4)) | `test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation` (m3); `test_T13a_f7QuarantineThenReopenByReconfirmation_withoutHasEpoch` (m3), on a token without `HAS_EPOCH` | covered (closed on `d1/keeper-fix`) |
| T13b | `reopen` outside QUARANTINED | `NotQuarantined` | `test_M4_SM11_reopenOutsideQuarantineRevertsNotQuarantined` (p) | covered |
| T13c | `reopen` in SNAPSHOT | `NoEligiblePending` (A-H7: nothing is ever pending) | `test_M4_S6b_snapshotDriftQuarantinesThenExitOnly` (p) | covered |
| T14 | QUARANTINED, `poke` records a pending manifest | It records and keeps the heartbeat, never promotes, and never moves `quarantinedAt` (A-H5) | fixture `_quarantineThenAcknowledge` (asserts all three), used by `test_HK3_…` (m3) and the R tests (p) | covered |
| T14a | QUARANTINED, grace expiry of the pending slot | The code runs the G check while QUARANTINED too | `test_T14a_quarantinedGraceExpiryCancelsThePendingSlot` (m3): nothing at exactly T + G, `ManifestCancelled(…, 1)` one second later, state and `quarantinedAt` unchanged | covered (closed on `d1/keeper-fix`) |
| T14b | QUARANTINED, ENS names the active manifest (cancel, reason 0) or a third manifest (REPLACED, reason 2) | | `test_T14b_quarantinedEnsBackToActiveCancelsThePending` (reason 0) and `test_T14b_quarantinedEnsThirdManifestReplacesThePending` (reason 2, new pending with `firstSeen` = now) (m3) | covered (closed on `d1/keeper-fix`) |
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
| **Non-MVP field bits refused at deploy** | `HAS_SAFE`: `test_nonMvpFieldMaskBitsAreUnsupportedToken` (m3). `HAS_OAPP`: `test_nonMvpFieldMaskBit_hasOappIsUnsupportedToken`; `HAS_CUSTODY`: `test_nonMvpFieldMaskBit_hasCustodyIsUnsupportedToken` (m3, both with an otherwise valid spec so only the MVP-field-set check can refuse) | covered (closed on `d1/keeper-fix`) |
| **Proxy classes refused at deploy** | `test_M3_CT02b_…`, `test_M3_CT07b_…` (p); `test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec` (m3) | covered |

## Gaps, in one list

1. ~~**T6b (PARTIAL).**~~ Closed on `d1/keeper-fix`: `test_T6b_maturedPendingWithUnreadableEnsLeavesTheWholeStateUntouched`.
2. ~~**T13a (PARTIAL).**~~ Closed: `test_T13a_f7QuarantineThenReopenByReconfirmation_withoutHasEpoch`.
3. ~~**T14a (GAP).**~~ Closed: `test_T14a_quarantinedGraceExpiryCancelsThePendingSlot`.
4. ~~**T14b (GAP).**~~ Closed: `test_T14b_quarantinedEnsBackToActiveCancelsThePending`, `test_T14b_quarantinedEnsThirdManifestReplacesThePending`.
5. ~~**Rule (GAP).**~~ Closed: `test_nonMvpFieldMaskBit_hasOappIsUnsupportedToken`, `test_nonMvpFieldMaskBit_hasCustodyIsUnsupportedToken`.
6. **Sepolia (not a test gap; what ran live).** SNAPSHOT: only deploy → ACTIVE and the swap-path reverts; `poke` and `reopen` were never called on the SNAPSHOT hooks. MANAGED: the live demo of 2026-12-06 (`docs/evidence/m7-live-demo/README.md`) ran, **DEMONSTRATED (SEPOLIA)**:
   - T1 (deploy, M6); T2 HR-2 [`0x42ff35a7…77df`](https://sepolia.etherscan.io/tx/0x42ff35a7d7dc5555ec418db89e7bfb1d82a43b9d7faba5e2daf65d5b2cab77df); T5 grace expiry A1-4 [`0x03c0affb…26b1`](https://sepolia.etherscan.io/tx/0x03c0affbbbdf00cc8cfff01267ae70afd5506aee084d9f4b3371b94e615926b1); T4 cancel after ENS reverted A1-8 [`0x9e9a186e…a041`](https://sepolia.etherscan.io/tx/0x9e9a186e5f0dd8e67cc48d1e407fb7f1003fc2b31fe9c13fd069ea438ef2a041); T7 heartbeat (A1-3); T6 promotion HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144);
   - T8 quarantine on drift A2-2 [`0x11d6520f…1fed`](https://sepolia.etherscan.io/tx/0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed) (by operator error) and I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56) (as planned); T14 a manifest recorded while QUARANTINED A2-5 [`0x856b57d8…3d06`](https://sepolia.etherscan.io/tx/0x856b57d8ce76c79b983d3be6c8aa39205fc0bad388f0a0f11d7bc8c23b8f3d06); T13 reopen A2-6 [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b);
   - the swap path: `ControlDrift` I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28) and `PoolQuarantined` I6a [`0x99431144…1b85`](https://sepolia.etherscan.io/tx/0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85) (status 0; reasons by eth_call replay).
   - Not run on Sepolia: T3, T6a, T6b, T9 to T12 (EXIT_ONLY), T13a to T13c, T14a, T14b, and a live == immature pending swap (`NoticeNotElapsed`). The final state is QUARANTINED as of block 12281732; from QA + 900 s the first `poke` by anyone moves it to EXIT_ONLY (T11), by design.
   - Attempt 1 of the demo missed the grant window; attempt 2 quarantined the pool by an operator error. Both are recorded, not hidden.
   - The agents' local-fork e2e (TESTED (FORK), `docs/evidence/agents-fork/fork-story-transcript.txt`) ran T2/T6 and the drift quarantine too; its transactions are fork-only.

The hook is frozen, so filling these gaps meant adding tests only: the seven new tests are all in `contracts/test/m3/HookGapClosers.t.sol`, and `contracts/src/` is unchanged. Items 1 to 5 are closed there. Item 6 is not a test gap and is unchanged. These tests ran locally against the ENS mocks (TESTED (LOCAL)); none of them ran on Sepolia.

## Keeper: known issue (not fixed in this branch)

Tx A1-6 in `docs/evidence/m7-live-demo/README.md`: the keeper poked on "ENS is back to the active manifest" one block before the issuer's M1 record was mined, so the poke had no effect (harmless). What this branch found:

- The keeper already reads the chain view and ENS at the same block. Every ENS `eth_call` and every chain read carries the evaluated block number. `packages/keeper/test/rpc-pin.test.ts` checks this on the request a real viem client builds, and a loop test shows a record changed in block 11 is not seen at block 10. So no keeper source change fixes it.
- The live log shows a poke "sent" at block 12281431 and "mined in block 12281431" (`HI-keeper.jsonl`). A transaction sent after the keeper read head 12281431 cannot be in block 12281431 on a consistent chain, and the M1 record (A1-7) is in block 12281432. That is consistent with the RPC answering a pinned call from a different or later view than the head it reported. This is not proven; the cause is not established.
- The failing reproduction is `test.skip("KNOWN ISSUE (A1-6) …")` in `packages/keeper/test/loop.test.ts`. It models a node that answers ENS from block + 1. It fails without the skip (the keeper sends the poke). A fix would need block-hash pinning (EIP-1898) or a re-check after sending, which is a redesign, so it is held back.
