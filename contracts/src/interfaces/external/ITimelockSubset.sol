// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title ITimelockSubset (subset of OpenZeppelin TimelockController)
/// @notice F4 UPGRADE_PATH reads for class U4 TIMELOCKED: `(tokenCodehash, timelock, minDelay)` (§3.2), `minDelay >= T`.
/// @dev    STATUS: PROPOSED (M1). P3: not called by the Plan v3 MVP hook (constructor accepts U0 and U2 only).
///         Upstream: OpenZeppelin v5.5.0 = commit fcbae5394ae8ad52d8e580a3477db99814b9d565 (contracts/lib/openzeppelin-contracts):
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/fcbae5394ae8ad52d8e580a3477db99814b9d565/contracts/governance/TimelockController.sol#L224
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/fcbae5394ae8ad52d8e580a3477db99814b9d565/contracts/access/AccessControl.sol#L76
///         OpenZeppelin v4.9.6 = commit dc44c9f1a4c3b10af99492eed84f83ed244203f6 (contracts/lib/openzeppelin-contracts-4.9.6):
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/governance/TimelockController.sol#L178
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/access/AccessControl.sol#L85
interface ITimelockSubset {
    /// @notice Minimum delay, in seconds, before a scheduled operation becomes executable.
    function getMinDelay() external view returns (uint256);

    /// @notice True iff `account` holds `role` (e.g. the timelock's proposer/executor/canceller/admin roles).
    function hasRole(bytes32 role, address account) external view returns (bool);
}
