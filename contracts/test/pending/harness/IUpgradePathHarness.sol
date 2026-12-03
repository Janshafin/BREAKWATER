// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IUpgradePathHarness — the exact API the M3 implementer must expose for `src/lib/UpgradePath.sol`
/// @notice Contract to add at M3: `contracts/test/pending/harness/UpgradePathHarness.sol`, contract
///         `UpgradePathHarness` (no constructor arguments). Spec: BUILD_PLAN Step 9, Plan v3 §F.1,
///         docs/interfaces.md §3.2. MVP classes: U0 (0) and U2 (2) only.
interface IUpgradePathHarness {
    /// @notice Live `fh4`.
    ///         Every class first checks `EXTCODEHASH(token) == pinned[0]`, else reverts
    ///         `ControlDrift(4, pinned[0], EXTCODEHASH(token))` (IBreakwaterHook selector).
    ///         U0: `keccak256(abi.encode(tokenCodehash))`.
    ///         U2: checks `EXTCODEHASH(aux) == pinned[1]`, then
    ///         `keccak256(abi.encode(tokenCodehash, aux, ProxyAdmin(aux).getProxyImplementation(token),
    ///                               ProxyAdmin(aux).getProxyAdmin(token), ProxyAdmin(aux).owner()))`.
    ///         Every getter goes through BoundedCall: a failing getter reverts `FieldUnreadable(4)`.
    function read(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned)
        external
        view
        returns (bytes32 fh4);

    /// @notice Deploy-time check (constructor only). Reverts `UnreadableUpgradePath()` for any class other than
    ///         U0/U2, any codehash mismatch (`pinned[0]` vs token; U2: `pinned[1]` vs aux), or any U2 path that cannot
    ///         be read (e.g. a UUPS token, or a proxy not administered by `aux`). Returns normally otherwise.
    function assertReadable(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned) external view;
}
