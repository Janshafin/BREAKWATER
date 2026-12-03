// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IBeacon (subset of OpenZeppelin UpgradeableBeacon: IBeacon + Ownable)
/// @notice F4 UPGRADE_PATH reads for class U1 BEACON: `(tokenCodehash, beacon, implementation, beaconOwner)` (§3.2).
/// @dev    STATUS: PROPOSED (M1). P3: not called by the Plan v3 MVP hook (constructor accepts U0 and U2 only).
///         Name clash: OpenZeppelin also ships `IBeacon` (implementation() only). A file that needs both must
///         import one with an alias, e.g. `import {IBeacon as BwBeacon} from ".../external/IBeacon.sol";`.
///         Upstream: OpenZeppelin v5.5.0 = commit fcbae5394ae8ad52d8e580a3477db99814b9d565 (contracts/lib/openzeppelin-contracts):
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/fcbae5394ae8ad52d8e580a3477db99814b9d565/contracts/proxy/beacon/UpgradeableBeacon.sol#L38
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/fcbae5394ae8ad52d8e580a3477db99814b9d565/contracts/access/Ownable.sol#L56
///         OpenZeppelin v4.9.6 = commit dc44c9f1a4c3b10af99492eed84f83ed244203f6 (contracts/lib/openzeppelin-contracts-4.9.6):
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/proxy/beacon/UpgradeableBeacon.sol#L35
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/access/Ownable.sol#L43
interface IBeacon {
    /// @notice Implementation the beacon currently points every beacon proxy at.
    function implementation() external view returns (address);

    /// @notice Beacon owner (Ownable), who can repoint the implementation.
    function owner() external view returns (address);
}
