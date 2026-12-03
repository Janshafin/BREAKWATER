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
