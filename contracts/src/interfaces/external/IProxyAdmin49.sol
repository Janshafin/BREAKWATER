// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IProxyAdmin49 (subset of OpenZeppelin 4.9.x ProxyAdmin)
/// @notice F4 UPGRADE_PATH reads for class U2 TRANSPARENT_V4:
///         `(tokenCodehash, proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner)` (docs/interfaces.md §3.2).
/// @dev    STATUS: PROPOSED (M1). MVP-used (F4, U2).
///         Upstream: OpenZeppelin v4.9.6 = commit dc44c9f1a4c3b10af99492eed84f83ed244203f6 (vendored at
///         contracts/lib/openzeppelin-contracts-4.9.6, deps.lock):
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/proxy/transparent/ProxyAdmin.sol#L21-L42
///         https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts/access/Ownable.sol#L43
///         Upstream parameter type is `ITransparentUpgradeableProxy`; its ABI type is `address`, so selectors match.
interface IProxyAdmin49 {
    /// @notice `proxy`'s implementation (staticcall `implementation()`); upstream requires this to be `proxy`'s admin.
    function getProxyImplementation(address proxy) external view returns (address);

    /// @notice `proxy`'s admin (staticcall `admin()`); upstream requires this to be `proxy`'s admin.
    function getProxyAdmin(address proxy) external view returns (address);

    /// @notice Owner of this ProxyAdmin (Ownable 4.9.6), who can upgrade every proxy it administers.
    function owner() external view returns (address);
}
