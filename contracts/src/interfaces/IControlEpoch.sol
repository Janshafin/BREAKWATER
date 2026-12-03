// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IControlEpoch (token-side, Breakwater-defined)
/// @notice F0 CONTROL_EPOCH source, read only when `fieldMask & HAS_EPOCH` (docs/interfaces.md §1, §3.1).
/// @dev    STATUS: PROPOSED (M1). MVP-used: optional F0.
///         Upstream: none. This is a Breakwater-defined token-side interface (TECHNICAL_ARCHITECTURE §6,
///         "Token-side interfaces"), implemented by compatible tokens and the replay tokens.
///         Selector checked in contracts/test/m1/InterfaceSelectors.t.sol (`cast sig "controlEpoch()"`).
interface IControlEpoch {
    /// @notice Monotonic counter bumped on every role grant/revoke, setPeer, setDelegate (via the OApp) and upgrade.
    function controlEpoch() external view returns (uint256);
}
