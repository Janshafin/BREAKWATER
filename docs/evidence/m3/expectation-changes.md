# M3 expectation changes to pending tests

Pending tests are changed only for the reasons the M3 prompt approves (U2-a/R1; P3; P4/V13; P9; P13; P17/P23; P22).
A failing test outside this list is a hook bug or a new proposal, and is not edited.
Each row: test, old expectation, new expectation, approved reason, evidence of the failure before the change.

## unit/UpgradePath.t.sol

Before-change run: `upgradepath-before-expectation-changes.txt` (9 failed, all listed below). After: `upgradepath-unit.txt` (15/15).

| Test | Old expectation | New expectation | Reason |
|---|---|---|---|
| `test_M3_U0_pinnedCodehashMismatchRevertsControlDrift4` | `ControlDrift(4, pinnedCodehash, liveCodehash)` | `ControlDrift(4, fhU0(pinned), fhU0(live))` | P3 (A-U1): payload is field hashes |
| `test_M3_U0_codeReplacedAfterPinningRevertsControlDrift4` | same, raw codehashes | same, `fhU0` | P3 (A-U1) |
| `test_M3_U2_readMatchesTheSpecTuple` | U2 read returns the §3.2 tuple hash | U2 read reverts `UnreadableUpgradePath()`; ProxyAdmin fixture asserts kept | U2-a (R1, P15) |
| `test_M3_U2_proxyAdminUpgradeChangesF4` | fh4 changes after `ProxyAdmin.upgrade` | read reverts `UnreadableUpgradePath()` before and after; the "codehash unchanged by upgrade" assert is kept (it is why U2 is refused) | U2-a |
| `test_M3_U2_proxyAdminOwnershipTransferChangesF4` | fh4 with new owner | `UnreadableUpgradePath()` | U2-a |
| `test_M3_U2_changeProxyAdminMakesF4Unreadable` | `FieldUnreadable(4)` | `UnreadableUpgradePath()` | U2-a |
| `test_M3_U2_tokenCodehashIsCheckedFirst` | `ControlDrift(4, raw…)` | `UnreadableUpgradePath()` (class is checked first) | U2-a |
| `test_M3_U2_proxyCodeReplacedRevertsControlDrift4` | `ControlDrift(4, raw…)` | `UnreadableUpgradePath()` | U2-a |
| `test_M3_U_assertReadableAcceptsU0AndU2` | U0 and U2 accepted | U0 accepted; U2 reverts `UnreadableUpgradePath()` | U2-a |

Unchanged, but they now pass for a different reason (U2 is refused by class before the check the test names):
`test_M3_U_assertReadableRefusesUupsToken`, the U2 half of `test_M3_U_assertReadableRefusesTokenCodehashMismatch`,
`test_M3_U_assertReadableRefusesProxyAdminCodehashMismatch`,
`test_M3_U_assertReadableRefusesAProxyAdminThatDoesNotAdministerTheToken`.

## unit/ManifestReader.t.sol and harness/IManifestReaderHarness.sol

After: `manifestreader-unit.txt` (27/27). No before-change run exists: the old harness signature cannot be implemented
by a labels-only library, so the interface change came first (P9 is on the approved list).

| Test / file | Old | New | Reason |
|---|---|---|---|
| `IManifestReaderHarness.read` | `(rootRegistry, labels, dnsName, node)` | `(rootRegistry, labels)` | P9 (C5): inputs take `labels` only |
| every `h.read(...)` call (MR11, MR13, `_read`) | four arguments | two arguments | P9 |
| `test_M3_MR14_wrongNodeIsNotOk` | passes a wrong `node` argument | stores the record only under another node; the read must be not-ok | P9: node is derived, so the test proves the derived node is the one asked for |
| `test_M3_MR15_wrongDnsNameIsNotOk` | passes a wrong `dnsName` argument | the resolver requires another DNS name, so the read is not-ok; control with the derived name is ok | P9 |

## hook/ suites and the fixture (hook stage 1, branch d1/hook-core)

Run before the hook existed: `hook-baseline-pending.txt`. After stage 1: `hook-stage1-pending.txt`
(`hook-stage1-pending-run1.txt` is the first run with the hook, before these edits).

| Test / file | Old | New | Reason |
|---|---|---|---|
| `BreakwaterFixture._deployHook` | reverts "M3: BreakwaterHook not implemented" | deploys `BreakwaterHook(manager, spec, labels)` at `_nextHookAddress()` with `_deployCodeToBubbling` | The fixture's one M3 deliverable. `dnsName` is not passed (P9, C5) |
| `HookConstructor` CT02 | U2 token; wrong pins refused | U0 token; wrong token pin refused, matching pin deploys | U2-a (R1). The U2 refusal moves to the new CT02b |
| `HookConstructor` CT02b (new) | n/a | U2 token refused with correct and with wrong pins | U2-a |
| `HookConstructor` CT07 | U2 token, MANAGED happy path | U0 token, MANAGED happy path | U2-a. The U2 MANAGED refusal is the new CT07b |
| `HookConstructor` CT07b (new) | n/a | U2 MANAGED refused `UnreadableUpgradePath()` | U2-a |
| `HookSwapPath` S1 | atomic `ProxyAdmin.upgrade` + mint + swap reverts `ControlDrift(4, …)` | the ANKR-shaped token is refused at deploy with `UnreadableUpgradePath()` | U2-a. The U0 analogue (code change gives `ControlDrift(4, fhU0, fhU0)`) is `test/m3/HookStage1.t.sol::test_F4_codeChangeRevertsControlDriftWithFieldHashes` |
| `HookStateMachine` SM12 | 8 extra minters (9 members) give `FieldUnreadable(2)` | 9 extra minters (11 members) | P13: the cap is 10 admins + minters in total |

Not edited although red: `invariant_M4_I1_removalNeverBlocked` (finding HK-1 in `hook-stage1-findings.md`).
CT08 (V13) and the other `T`/`P` fixture values needed no edit: the demo values T=300, P=150 pass V13 on chain 31337.

## invariant/ handler and suite (hook stage 2, approved by jan 2026-12-04)

| Test / file | Old | New | Reason |
|---|---|---|---|
| `PoolHandler.removeLiquidity` (feeds `invariant_M4_I1_removalNeverBlocked`) | removes any `l` in `[0, liquidity]`, including a few wei | skips a removal with `0 < l < REMOVAL_FLOOR` (1e12) and counts it; everything else is unchanged, including the `catch` that sets `ghostRemovalBlocked` | The v4 test router `PoolModifyLiquidityTest` asserts a non-zero delta (`:82-86`), and a removal of a few wei returns deltas `(0, 0)`, so the router panics. The hook is not called in that trace. Finding HK-1, approved by jan 2026-12-04 as a harness-only fix |
| `PoolHandler` coverage counters (new, item 5) | none | public counters per action (calls, reverts, dust skips, successful reopens, promotions) and `ghostPendingSeen` / `ghostQuarantinedSeen` | Non-vacuity report for I2-I4 (`hook-stage2-invariant-coverage.txt`) |
| `PoolHandler.scenarioPromotion`, `scenarioReopen` (new, item 5) and `BreakwaterInvariants.setUp` selector list (11 -> 13) | random single actions only | two guided multi-step scenarios with random branches, registered as handler selectors | Without them the first campaign (seed 20261204) showed 0 reopens and 0 promotions, so I4 and the reopen path were never exercised. Assertions of I1-I4 are unchanged |

Checked both ways (output in the stage 2 findings): with `REMOVAL_FLOOR = 0` I1 fails again with the `Panic(1)` trace of HK-1; with the floor
it passes (256 runs, 16,384 calls). The floor does not hide a hook call on a removal (I1 still records any revert), and A2 / A2b assert
`vm.expectCall(hook, "", 0)` on removals.
