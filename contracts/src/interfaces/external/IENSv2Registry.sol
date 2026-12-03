// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IENSv2Registry (subset of ENSv2 `IRegistry`)
/// @notice MANAGED-mode registry walk: RootRegistry -> `eth` -> `issuer` via getSubregistry, then getResolver(leaf).
/// @dev    STATUS: PROPOSED (M1). MVP-used (ENS read path).
///         Upstream: https://github.com/ensdomains/contracts-v2/blob/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/src/registry/interfaces/IRegistry.sol#L6-L16
///         (contracts-v2 @ 07e55a0 "Sepolia v2 redeploy (2026-10-01)"). Labels are `string` (not labelhash): VERIFIED.
///         Upstream `getSubregistry` returns `IRegistry`; its ABI type is `address`, so the selector is identical.
///         `IRegistry` ERC-165 id `0x51f67f40` (L6) = getSubregistry ^ getResolver ^ getParent; asserted in the test.
///         `getParent()` is not declared because the hook never calls it.
interface IENSv2Registry {
    /// @notice Registry one level below this one for `label`, or address(0) if none exists.
    function getSubregistry(string calldata label) external view returns (address);

    /// @notice Resolver set on `label` in this registry, or address(0) if none exists.
    function getResolver(string calldata label) external view returns (address);
}
