// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title Breakwater variant interfaces (outside the Plan v3 MVP core)
/// @notice TA §6 members that Plan v3 moved out of the core hook. Kept here so nothing from the frozen
///         design is lost; the core `IBreakwaterHook` does not include them and the MVP hook does not implement them.
/// @dev    STATUS: PROPOSED (M1). See docs/interfaces.md §8 and §10 item 5.

/// @notice P3 — LayerZero trip tier (T1–T3). Only a hook built with HAS_OAPP implements this.
interface IBreakwaterTrip {
    /// @notice Permissionless: reads T1–T3 live; promotes a matured pending manifest whose trip hash matches,
    ///         otherwise quarantines on drift. No arguments, no proofs.
    function trip() external;

    /// @notice Live trip-tier field hashes [th1, th2, th3].
    function liveTripFields() external view returns (bytes32[] memory);

    /// @notice Deploy-time refusal: an eid uses the endpoint's default send or receive library.
    error DefaultPathwayNotAllowed(uint32 eid);
}

/// @notice P2 — F8 price band, only in the separate `BreakwaterHookBand` variant (needs afterSwap, own address bits).
interface IBreakwaterBand {
    /// @notice Remaining token-price drop (in ticks) before the band trips.
    function bandHeadroom() external view returns (uint256 ticks);

    /// @notice The token price fell `dropTicks` below the decaying reference, more than `maxTicks`.
    error PriceBandExceeded(uint256 dropTicks, uint256 maxTicks);
}

/// @notice P3 — F9 custody outflow (HAS_CUSTODY).
interface IBreakwaterCustody {
    /// @notice Custody address `index` lost `out` tokens beyond its leaky-bucket allowance `cap`.
    error CustodyOutflowExceeded(uint8 index, uint256 out, uint256 cap);
}
