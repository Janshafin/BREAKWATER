// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IGlassProxy (token-side, Breakwater-defined)
/// @notice F4 UPGRADE_PATH source for class U3 GLASS: `(tokenCodehash, implementation, upgradeCount)` (§3.2).
/// @dev    STATUS: PROPOSED (M1). Not called by the Plan v3 MVP hook: the MVP constructor accepts only U0 and U2;
///         U3 exists in the encoding so the format never changes (docs/interfaces.md §1).
///         Upstream: none. This is a Breakwater-defined token-side interface (TECHNICAL_ARCHITECTURE §6,
///         "Token-side interfaces"). Selectors checked in contracts/test/m1/InterfaceSelectors.t.sol.
interface IGlassProxy {
    /// @notice Current implementation behind the glass proxy (read through the pinned proxy code).
    function implementation() external view returns (address);

    /// @notice Monotonic upgrade counter; makes a restored (A -> B -> A) implementation detectable.
    function upgradeCount() external view returns (uint256);
}
