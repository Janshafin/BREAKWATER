# `test/pending` — tests written before the code (M3/M4)

BUILD_PLAN Step 21 / Plan v3 §J. These tests are the acceptance criteria for M3 and M4, written before the
code they test. They run only in the `pending` Foundry profile:

```sh
cd contracts
FOUNDRY_PROFILE=pending forge build
FOUNDRY_PROFILE=pending forge test
```

**Expected state at M1:**
- everything compiles;
- every test **fails** for the labelled reason below;
- nothing is skipped (`vm.skip` is never used);
- nothing passes.

A test that passes before its milestone is a bug in the test.

Last run (M1, after the review additions CT08–CT10): `Ran 10 test suites: 0 tests passed, 119 failed, 0 skipped (119 total tests)`.
The 119 are 118 named tests plus the invariant suite, which fails once in `setUp()`.

## How the profile compiles without the implementations

- **Libraries** (BoundedCall, UpgradePath, ManifestReader):
  - each suite drives a *harness* through an interface in `harness/I*Harness.sol`;
  - `setUp()` deploys the harness by artifact name with `deployCode("<Name>.sol:<Name>")` inside a try/catch;
  - every test carries the `requiresHarness` modifier, so each test fails on its own with
    `M3: harness artifact '<Name>.sol:<Name>' not found/deployable ...`.
  - Forge words a missing artifact as `vm.getCode: the path out-pending/... is not allowed to be accessed`.
    Once the contract exists it is resolved from the compiler output and that message goes away.
- **Hook:**
  - `utils/BreakwaterFixture.sol` builds everything except the hook:
    - a v4 PoolManager and its test routers;
    - OZ 5.5 AccessControl, Ownable and Pausable tokens, and an OZ 4.9.6 U2 proxy;
    - standalone ENSv2 mocks;
    - the §4 spec and the issuer's manifest.
  - `_deployHook(...)` currently reverts `M3: BreakwaterHook not implemented`.
  - Every scenario (warps, pokes, swaps, exact v4 `WrappedError` reverts, events) is already written.
- **Expected values:**
  - `utils/Ref.sol` re-implements docs/interfaces.md §3 (field hashes, swapHash, tripHash, specHash, manifest,
    namehash, dnsEncode) independently of `src/`.
  - While writing it, a throwaway test (since deleted, because nothing in this profile may pass) checked it byte
    for byte against `packages/fingerprint/vectors.json`:
    - `mvp-ankr-u2-minters`;
    - `mvp-ankr-unsorted-inputs`;
    - `ownable-snapshot-u0`;
    - `mvp-ankr-snapshot`;
    - `namehash("ankr.issuer.eth")`.
  - No hash literal is hard-coded anywhere.

## What M3 must add to turn these on

1. `harness/BoundedCallHarness.sol`: contract `BoundedCallHarness is IBoundedCallHarness`, no constructor
   arguments. Thin external wrappers over `src/lib/BoundedCall.sol`.
2. `harness/UpgradePathHarness.sol`: contract `UpgradePathHarness is IUpgradePathHarness`.
3. `harness/ManifestReaderHarness.sol`: contract `ManifestReaderHarness is IManifestReaderHarness`.
4. The body of `_deployHook` in `utils/BreakwaterFixture.sol`:
   - deploy at `_nextHookAddress()` (its low 14 bits are exactly `beforeInitialize | beforeAddLiquidity | beforeSwap`);
   - use `_deployCodeToBubbling(...)`, so constructor errors reach `HookConstructor.t.sol` unchanged.
     forge-std's `deployCodeTo` replaces them with a generic message.

After M3, the M4 tests keep failing on state-machine behaviour until M4.

### Harness APIs (exact; see the `harness/` files for the NatSpec)

```solidity
// IBoundedCallHarness (BUILD_PLAN Step 8): reverts IBreakwaterHook.FieldUnreadable(fieldId)
function read(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet, uint8 fieldId) external view returns (bytes memory);
function readWord(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId) external view returns (bytes32);    // exactly 32 bytes
function readAddress(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId) external view returns (address); // upper 12 bytes zero
function readBool(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId) external view returns (bool);       // word ∈ {0,1}
function readUint(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId) external view returns (uint256);
function tryRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet) external view returns (bool ok, bytes memory ret); // never reverts

// IUpgradePathHarness (BUILD_PLAN Step 9, MVP U0/U2)
function read(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned) external view returns (bytes32 fh4);
function assertReadable(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned) external view; // UnreadableUpgradePath()

// IManifestReaderHarness (BUILD_PLAN Step 11): never reverts
function read(address rootRegistry, string[] calldata labels, bytes calldata dnsName, bytes32 node)
    external view returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash);
```

## Test inventory: id → milestone → spec → current failure

Failure reasons used below:
- **H(X)** = `M3: harness artifact 'X.sol:X' not found/deployable ...`
- **HOOK** = `M3: BreakwaterHook not implemented`
- **HOOK≠E** = `Error != expected error: M3: BreakwaterHook not implemented != E()`
- **SETUP** = the suite's `setUp()` fails with HOOK

### `unit/BoundedCall.t.sol` (M3, BUILD_PLAN Step 8, Plan v3 §J B1–B4, §F.1): all fail with H(BoundedCallHarness)

| Test | Checks |
|---|---|
| `test_M3_B1_loopingGetterRevertsFieldUnreadable` | B1: infinite loop → `FieldUnreadable(4)` |
| `test_M3_B1_callerKeepsAtLeast63of64OfItsGas` | B1: with a 5M budget, the caller loses ≤ 5M/64 |
| `test_M3_B1_tryReadOnLoopKeeps63of64AndDoesNotRevert` | B1 for `tryRead` |
| `test_M3_B2_oneMegabyteReturnRevertsFieldUnreadable` | B2: 1 MB return (3M cap, so the size check fires, not out-of-gas) |
| `test_M3_B2_oversizedReturnIsNotCopied` | B2: no copy before the size check (caller gas ≤ cap + 250k) |
| `test_M3_B2_returnOfMaxRetPlusOneRevertsFieldUnreadable` | B2 boundary: 1025 bytes |
| `test_M3_B2_returnOfExactlyMaxRetIsReturnedVerbatim` | B2 boundary: 1024 bytes |
| `test_M3_B3_revertingGetterRevertsFieldUnreadable` | B3 |
| `testFuzz_M3_B3_revertCarriesTheFieldId` | B3: the error carries every `fieldId` |
| `test_M3_B3_revertDataBombIsBoundedAndNotCopied` | B3: 1 MB of revert data is not copied |
| `test_M3_B4_dirtyAddressBit160RevertsFieldUnreadable` | B4 |
| `test_M3_B4_dirtyAddressTopByteRevertsFieldUnreadable` | B4 |
| `test_M3_B4_cleanAddressDecodes` | B4 control |
| `test_M3_B4_codelessTargetIsFieldUnreadableForAddress` | 0-byte return is rejected |
| `test_M3_B_readReturnsExactlyTheReturndata` | happy path |
| `test_M3_B_readWordRejectsShortAndLongReturns` | exactly 32 bytes |
| `test_M3_B_readUintAndReadBoolDecode` | helpers |
| `test_M3_B_readBoolRejectsNonCanonicalWord` | **assumption A-B1** |
| `test_M3_B_getterThatWritesStateIsFieldUnreadable` | STATICCALL |
| `test_M3_B_gasCapIsTheParameterNotAConstant` | `gasCap` is honoured |
| `test_M3_B_tryReadNeverRevertsOnHostileGetters` | `tryRead` never reverts |
| `test_M3_B_tryReadReturnsDataOnSuccess` | `tryRead` happy path |
| `test_M3_B_tryReadOnCodelessTargetIsOkAndEmpty` | **assumption A-B2** |
| `testFuzz_M3_B_tryReadNeverRevertsAndRespectsMaxRet` | `ok == (size ≤ maxRet)` |

### `unit/UpgradePath.t.sol` (M3, BUILD_PLAN Step 9, docs §3.2, Plan v3 §F.1, real OZ 4.9.6 proxy + ProxyAdmin): all fail with H(UpgradePathHarness)

| Test | Checks |
|---|---|
| `test_M3_U0_readIsKeccakOfTokenCodehash` | U0 tuple |
| `test_M3_U0_pinnedCodehashMismatchRevertsControlDrift4` | `ControlDrift(4, pinned[0], codehash)` |
| `test_M3_U0_codeReplacedAfterPinningRevertsControlDrift4` | `vm.etch` |
| `test_M3_U2_readMatchesTheSpecTuple` | U2 tuple |
| `test_M3_U2_proxyAdminUpgradeChangesF4` | **`ProxyAdmin.upgrade` changes fh4** (MUST-1.10) |
| `test_M3_U2_proxyAdminOwnershipTransferChangesF4` | owner is part of fh4 |
| `test_M3_U2_changeProxyAdminMakesF4Unreadable` | `FieldUnreadable(4)` (A-U2) |
| `test_M3_U2_tokenCodehashIsCheckedFirst` | the codehash check runs first |
| `test_M3_U2_proxyCodeReplacedRevertsControlDrift4` | `vm.etch` on the proxy |
| `test_M3_U_assertReadableAcceptsU0AndU2` | control |
| `test_M3_U_assertReadableRefusesEveryNonMvpClass` | U1, U3, U4, 5, 255 |
| `test_M3_U_assertReadableRefusesUupsToken` | UUPS refused (Step 9 Done-when) |
| `test_M3_U_assertReadableRefusesTokenCodehashMismatch` | U0 and U2 |
| `test_M3_U_assertReadableRefusesProxyAdminCodehashMismatch` | `pinned[1]` |
| `test_M3_U_assertReadableRefusesAProxyAdminThatDoesNotAdministerTheToken` | foreign ProxyAdmin |

### `unit/ManifestReader.t.sol` (M3, BUILD_PLAN Step 11, docs §3.5, Plan v3 §B.D): all fail with H(ManifestReaderHarness)

| Test | Checks |
|---|---|
| `MR01_validManifestParsesToTheThreeHashes` | a valid 204-character manifest |
| `MR02_leadingZerosAndEveryHexDigitParse` | parsing |
| `MR03_valueWrittenInTheSameBlockIsRead` | **MUST-3** |
| `MR04_resolverNeedingMoreThanGetterGasIsRead` | ENS_GAS (A-MR3) |
| `MR05_expiredParentNameIsNotOk` | expired name (registry returns 0) |
| `MR06_expiredNameIsNotOk` | expired name |
| `MR07_missingResolverIsNotOk` | missing resolver |
| `MR08_resolverRevertIsNotOk` | revert |
| `MR09_offchainLookupIsNotOk` | `OffchainLookup` |
| `MR10_registryRevertIsNotOk` | registry revert |
| `MR11_zeroOrCodelessRootIsNotOk` | zero or codeless root |
| `MR12_poisonedEnsContractsAreNotOk` | `0xfe` code |
| `MR13_loopingResolverIsNotOkAndBounded` | gas bound |
| `MR14_wrongNodeIsNotOk` | node |
| `MR15_wrongDnsNameIsNotOk` | DNS name passed to `resolve` |
| `MR16_emptyRecordIsNotOk` | empty record |
| `MR17_length203IsNotOk` | 203 characters |
| `MR18_length205IsNotOk` | 205 characters |
| `MR19_uppercaseHexIsNotOk` | uppercase hex |
| `MR20_uppercase0XPrefixIsNotOk` | `0X` prefix |
| `MR21_wrongSeparatorOrPrefixIsNotOk` | wrong separator, `bw2`/`Bw1`, missing `0x` |
| `MR22_nonHexDigitIsNotOk` | non-hex digit |
| `testFuzz_M3_MR23_anySingleInvalidCharIsNotOk` | fuzz |
| `MR24_rawPlumbingControlAcceptsTheCanonicalEncoding` | control for MR25 and MR26 |
| `MR25_oversizedReturndataIsNotOk` | **oversized returndata** |
| `MR26_malformedAbiIsNotOk` | **malformed ABI string** (10 blobs) |
| `testFuzz_M3_MR27_neverRevertsOnArbitraryResolverReturndata` | never reverts |

(All MR names above are prefixed `test_M3_` unless shown.)

### `hook/HookSwapPath.t.sol` (Plan v3 §J S1–S6)

| Test | Milestone | Spec | Fails now with |
|---|---|---|---|
| `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4` | M3 | S1, MUST-1.10, Step 9 | HOOK |
| `test_M3_S2_dotForgedAdminRevertsControlDriftF1` | M3 | S2, Step 15 pass 1 | HOOK |
| `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded` | M4 | S3, Step 12/15 | HOOK |
| `test_M4_S3b_unusedAllowanceIsNotBanked` | M4 | MUST-1.9, Step 12 | HOOK |
| `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed` | M4 | S4, MUST-1.3 | HOOK |
| `test_M4_S5a_flipFlopRestartsTheNoticeClock` | M4 | S5, MUST-1.4 | HOOK |
| `test_M4_S5b_heartbeatLapseRestartsTheNoticeClock` | M4 | S5, Step 21 | HOOK |
| `test_M3_S6_snapshotModeRunsWithEnsAbsent` | M3 | S6, MUST-1.11 | HOOK |
| `test_M4_S6b_snapshotDriftQuarantinesThenExitOnly` | M4 | S6, §F.2 SNAPSHOT | HOOK |

### `hook/HookReopen.t.sol` (Plan v3 §J R1–R6, §C P0): all M4, all fail with HOOK

| Test | Checks |
|---|---|
| `test_M4_R1_pendingFirstSeenBeforeQuarantineRevertsNoEligiblePending` | R1 |
| `test_M4_R2_reopenBeforeTRevertsNoticeNotElapsed` | R2, with a positive control |
| `test_M4_R3_reopenAtQRevertsAndExitOnlyIsAbsorbing` | R3, with a positive control at Q−1 |
| `test_M4_R4_liveDiffersFromPendingRevertsLiveNotPending` | R4, with a positive control |
| `test_M4_R5_noPokeAfterQThenReopenReverts` | R5 |
| `test_M4_R6_reopenResetsF7CheckpointAndLogsSupplies` | R6, also `ManifestNotConfirmed` |

### `hook/HookEnsIsolation.t.sol` (Plan v3 §B Correction D, §J D1–D7): all fail with HOOK

| Test | Milestone | Checks |
|---|---|---|
| `test_M3_D1_resolverRevertsSwapOutputUnchanged` | M3 | D1 |
| `test_M3_D2_malformedRecordSwapOutputUnchanged` | M3 | D2 |
| `test_M3_D3_poisonedEnsActiveSwapsSucceed` | M3 | D3 (`vm.etch 0xfe`) |
| `test_M3_D4_noEnsCallDuringSwaps` | M3 | D4 (`expectCall(…, "", 0)`; X17 verified working in forge 1.9) |
| `test_M4_D5_maturedUnpromotedPendingRevertsPromotionRequired` | M4 | D5 |
| `test_M4_D6_permissionlessPokePromotesAfterEnsReread` | M4 | D6 |
| `test_M4_D7_nextSwapFollowsTheNewActiveState` | M4 | D7 |

### `hook/HookLpExit.t.sol` (Plan v3 §B Correction A, §J A1–A4): all fail with HOOK

| Test | Milestone | Checks |
|---|---|---|
| `test_M4_A1_removalWorksInEveryState` | M4 | A1: ACTIVE, PENDING, QUARANTINED and EXIT_ONLY, plus zero-delta |
| `test_M3_A2_hookNeverCalledDuringRemovalActive` | M3 | A2 |
| `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly` | M4 | A2 |
| `test_M3_A3_pausedTokenClearPathRecoversPairedAsset` | M3 | A3 (A-A3) |
| A4 | — | LP agent `WITHDRAW_FAILED` reporting: a vitest test in the agents package, **not** a Foundry test (not covered here) |

### `hook/HookStateMachine.t.sol` (TA §3, Step 15, Step 21, Plan v3 §F.2): all fail with HOOK

| Test | Milestone | Checks |
|---|---|---|
| `test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending` | M4 | Q → EXIT_ONLY (MUST-1.5) |
| `test_M4_SM02_graceExpiryCancelsPendingAndResumesAdds` | M4 | G expiry, `ManifestCancelled` reason 1 (MUST-1.11) |
| `test_M4_SM03_newManifestReplacesThePendingSlot` | M4 | reason 2 |
| `test_M4_SM04_addsPausedWhilePending` | M4 | `AddsPaused` |
| `test_M4_SM05_addsPausedWhileQuarantined` | M4 | `AddsPaused` |
| `test_M4_SM06_exitOnlyBlocksSwapsAndAdds` | M4 | `PoolExitOnly` |
| `test_M4_SM07_quarantinedBlocksSwapsEvenWhenLiveEqualsActive` | M4 | `PoolQuarantined` |
| `test_M4_SM08_isQuarantinedTrueOnlyForQuarantinedAndExitOnly` | M4 | `isQuarantined()` |
| `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift` | M4 | `Quarantined` event |
| `test_M4_SM10_pokeIsFailFrozenOnBadEns` | M4 | fail-frozen |
| `test_M4_SM11_reopenOutsideQuarantineRevertsNotQuarantined` | M4 | `NotQuarantined` |
| `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines` | M4 | `MAX_ROLE_MEMBERS` |
| `test_M3_SM13_wrongFeeRevertsSpecMismatch` | M3 | `SpecMismatch` (fee 500, `DYNAMIC_FEE_FLAG`) |
| `test_M3_SM14_secondPoolRevertsSpecMismatch` | M3 | `SpecMismatch` (second pool) |
| `test_M3_SM15_poolWithoutTheTokenRevertsSpecMismatch` | M3 | `SpecMismatch` (pool without the token) |
| `test_M3_SM16_permissionBitsAreExactlyTheThreeCoreFlags` | M3 | docs §10 item 6 |

### `hook/HookConstructor.t.sol` (Step 15 pass 1, docs §2 V9, §10 item 9): all M3

| Test | Fails now with |
|---|---|
| `test_M3_CT01_qBelowTPlus2PRevertsInvalidSpec` | HOOK≠InvalidSpec |
| `test_M3_CT02_codehashMismatchRevertsUnreadableUpgradePath` | HOOK≠UnreadableUpgradePath |
| `test_M3_CT03_managedWithoutManifestRevertsManifestMalformed` | HOOK≠ManifestMalformed |
| `test_M3_CT04_managedWithUnparseableManifestRevertsManifestMalformed` | HOOK≠ManifestMalformed |
| `test_M3_CT05_managedWithForeignSpecHashRevertsSpecMismatch` | HOOK≠SpecMismatch |
| `test_M3_CT06_managedWithNonLiveSwapHashRevertsSpecMismatch` | HOOK≠SpecMismatch |
| `test_M3_CT07_managedWithMatchingManifestDeploysActive` | HOOK |
| `test_M3_CT08_zeroNoticeOrHeartbeatRevertsInvalidSpec` | HOOK≠InvalidSpec |
| `test_M3_CT09_u2ZeroAuxRevertsInvalidSpec` | HOOK≠InvalidSpec |
| `test_M3_CT10_zeroTokenPinRevertsInvalidSpec` | HOOK≠InvalidSpec |

### `invariant/BreakwaterInvariants.t.sol` + `invariant/handlers/PoolHandler.sol` (M4, TA §12, Step 21): SETUP

| Invariant | TA §12 item |
|---|---|
| `invariant_M4_I1_removalNeverBlocked` | 1 |
| `invariant_M4_I2_noSwapUnlessLiveMatchesActiveOrMaturedPending` | 2 |
| `invariant_M4_I3_exitOnlyIsAbsorbing` | 3 |
| `invariant_M4_I4_activationNeverBeforeFirstSeenPlusT` | 4 (also: every activation promotes the pending slot) |

The handler drives these actions:
- swap, add and remove (including zero-delta);
- poke and reopen;
- warp (1–400 s);
- manifest writes: active, live, live plus a minter, garbage, empty;
- minter grant and revoke;
- mints up to 2·cap.

TA §12 item 5 (price band) belongs to the F8 variant and is not covered. Item 6 (pending expiry) is covered by SM02.

## Assumptions for M3 review

Where the spec was ambiguous, these tests take the literal reading. Strike or amend any of these at review, and
change the matching test with it.

**BoundedCall**
- **A-B1.** `readBool` rejects any word other than 0 or 1. Step 8 does not say this; it mirrors the strict address
  decoding of F.1. Test: `test_M3_B_readBoolRejectsNonCanonicalWord`.
- **A-B2.** `tryRead` on a codeless target returns `(true, "")`. Step 8 counts only "call failed" and
  "returndatasize > maxRet" as failures. `readWord`, `readAddress` and the other helpers then reject the 0-byte
  return.
- **A-B3.** The helper signatures take no `maxRet`, because they require exactly 32 bytes.
- **A-B4.** "The caller keeps at least 63/64 of its gas" is tested as: forwarding a 5M budget to a looping getter
  costs the caller at most 5M/64.

**UpgradePath**
- **A-U1.** A codehash mismatch in `UpgradePath.read` reverts `ControlDrift(4, pinned[0], EXTCODEHASH(token))` with
  **raw codehashes** (Step 9: "ControlDrift(F4, pinned, live)"), not field hashes.
- **A-U2.** A ProxyAdmin getter that fails at read time gives `FieldUnreadable(4)`, for example after
  `changeProxyAdmin`. At deploy, any unreadable U2 path gives `UnreadableUpgradePath()`.
- **A-U3.** `assertReadable` takes `pinned[3]`. Step 9 lists only `(class, token, aux)`, but the codehash check
  needs the pins.
- **A-U4.** UUPS refusal is tested only for a UUPS token declared as U2. No rule exists for a UUPS proxy declared as
  U0, because U0 checks only the codehash. **Open question:** should U0 also require empty ERC-1967 slots?
- **A-U5.** A ProxyAdmin codehash mismatch at *read* time (`pinned[1]`) is not tested: Step 9 names no error for
  it.

**ManifestReader**
- **A-MR1.** ENSv2 is modelled as `getSubregistry(string)` and `getResolver(string)` returning addresses (docs Q1,
  VERIFY AT M2). An expired name makes the getter return 0. Labels are leaf-first, and `resolve` must receive the
  DNS-encoded name (the mock checks it).
- **A-MR2.** `resolve(bytes,bytes)` returns ABI `bytes` that wrap `abi.encode(string)` (ENSIP-10), so the reader
  decodes two levels.
- **A-MR3.** `resolve` gets ENS_GAS (120k): a resolver that needs 60k must succeed. A looping resolver may cost the
  caller at most 600k in total.
- **A-MR4.** Returndata larger than MAX_RET is `ok = false`, even when it starts with a valid encoding.

**Hook**
- **A-H1.** `ControlDrift(field, expected, live)` carries the **field hashes** `fh_i`, active and live, of the
  lowest differing field (`firstDiff`). S2 therefore expects F1 even though F2 also changed.
- **A-H2.** `VelocityExceeded(minted, cap)`: `minted` is the full movement since the checkpoint (Step 15 "moved"),
  not the excess.
- **A-H3.** `NoticeNotElapsed(remaining)`, where `remaining = firstSeen + T − now`. It is also used by `reopen()`
  before maturity (R2).
- **A-H4.** `poke` treats live == an *immature* pending manifest as drift, and quarantines (Step 15 poke step 8,
  "otherwise"). Used in R1, A1 and SM08.
- **A-H5.** Pokes while QUARANTINED:
  - record a pending manifest and keep its heartbeat;
  - never move `quarantinedAt` (the fixture asserts this);
  - never promote it. Only `reopen()` leaves QUARANTINED.
- **A-H6.** `reopen()` checks in this order: state, then the Q window, then eligibility (`firstSeen > quarantinedAt`),
  then maturity, then live == pending, then ENS. R5 therefore expects `ReopenWindowClosed` even though the
  heartbeat has also lapsed by then.
- **A-R3.** In EXIT_ONLY, `reopen()` reverts `NotQuarantined()` ("reopen() outside QUARANTINED").
  - The brief summarised R3 as "ReopenWindowClosed". R3 asserts `ReopenWindowClosed(quarantinedAt + Q)` at the
    deadline while the state is still QUARANTINED, then `NotQuarantined()` after the poke to EXIT_ONLY.
  - If M3 prefers the window check first, swap that one expectation.
- **A-H7.** `reopen()` in SNAPSHOT mode reverts `NoEligiblePending()`, because no manifest is ever pending.
- **A-H8.** Promotion clears the pending slot (D6 asserts it). The tests do not assert that `reopen()` clears it.
- **A-H9.** Grace expiry:
  - the condition is strict: `now > firstSeen + T + G`;
  - heartbeat pokes keep a pending manifest alive up to that point;
  - expiry emits `ManifestCancelled(…, 1)`.

  Replacement emits `ManifestCancelled(old, 2)` and then `ManifestPending(new, …)`, in that order.
- **A-H10.** `beforeInitialize` reverts `SpecMismatch` for:
  - a fee other than 3000, including `DYNAMIC_FEE_FLAG`;
  - a second pool;
  - a pool that does not contain the token.

  `tickSpacing` is not in `specHash`, so the first pool may use any tick spacing.
- **A-H11.** In the constructor:
  - an absent or unparseable manifest gives `ManifestMalformed`;
  - a parseable manifest with the wrong spec or swap hash gives `SpecMismatch`.

  A hook constructor with class U1 is **not** tested: docs §2 says non-MVP classes give `InvalidSpec`, but the
  interface NatSpec says `UnreadableUpgradePath`. This conflict needs a decision.
- **A-H12.** The initial fill of the F7 bucket is unspecified. Tests warp one full window before they rely on
  `allowance == cap`, and S3's negative case holds for any initial fill.
- **A-H13.** More than 10 role members in total (admins + minters, `MAX_ROLE_MEMBERS`, P13) makes a swap revert
  `FieldUnreadable`:
  - more than 10 admins alone gives `FieldUnreadable(1)`: the admin set is read first, with the full limit of 10;
  - otherwise, more minters than the 10 − admins left gives `FieldUnreadable(2)` (SM12);
  - exactly 10 in total is still readable, so a change up to that point is ordinary drift.

  A poke then quarantines the pool (the hook emits `Quarantined(caller, field, active fh, bytes32(0))`). The tests
  do not check the `Quarantined` event payload for an unreadable field.
- **A-H14.** D6 asserts only that there is *no promotion* when ENS is unreadable at poke time. It does not assert
  what state follows.
- **A-H15.** `reopen()`:
  - does not check F7;
  - resets the F7 checkpoint to the live `totalSupply`;
  - emits `Reopened(caller, pendingSwapHash, now, oldCheckpoint, newSupply)`.
- **A-H16.** Events are matched on every topic and all data. `caller` is the `msg.sender` of `poke` or `reopen`.
- **A-H17.** Constructor-check precedence (docs §2, PROPOSED after the M1 review). The pure checks V1–V12 run before any deploy-time read, so CT09 (U2 with `aux = 0`) and CT10 (`pinnedCodehashes[0] = 0`) expect `InvalidSpec`, not `UnreadableUpgradePath`. The codehash-mismatch test CT02 uses non-zero wrong pins, so it is unaffected.
- **A-A3.** The periphery `CLEAR_OR_TAKE` path is reproduced with v4-core primitives (`mocks/Actors.sol`
  `ExitRouter`: modifyLiquidity, take(paired), clear(token)). The periphery PositionManager is not deployed.

## Not covered here

- **A4** (LP-agent reporting): vitest, in the agents package.
- **F0 / `HAS_EPOCH`**: Ref reverts if the bit is set.
- Also not covered:
  - LeakyBucket unit fuzz (Step 12);
  - PriceBand / F8;
  - Tripwire / T1–T3;
  - the reopen fee curve (cut in Plan v3);
  - GasTwin;
  - FingerprintVectors (default profile, M1).
- **Invariant suite:** it fails as one `setUp()` entry, as allowed. Once the hook exists, each invariant reports
  separately.
