// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IResolverResolve (ENSIP-10 extended resolver)
/// @notice Reads `breakwater.manifest` as `resolve(dnsEncode(name), abi.encodeCall(IENSTextProfile.text, (node, key)))`.
/// @dev    STATUS: PROPOSED (M1). MVP-used (ENS read path).
///         Upstream: https://github.com/ensdomains/ens-contracts/blob/121dc232df06be28e5eabb34ebfc4bc788498c05/contracts/resolvers/profiles/IExtendedResolver.sol#L4-L9
///         (ens-contracts pinned as submodule `contracts/lib/ens-contracts` by contracts-v2 @ 07e55a0).
///         Implemented by the ENSv2 PermissionedResolver base:
///         https://github.com/ensdomains/contracts-v2/blob/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/src/resolver/AbstractRecordResolver.sol#L108-L131
///         There the `bytes32 node` inside `data` is ignored (record keyed by `NameCoder.namehash(name, 0)`), and a
///         `text` query returns `abi.encode(string)`. Upstream parameter names are `(name, data)`; ABI is identical.
// forge-lint: disable-next-item(multi-contract-file) -- encode-only IENSTextProfile is kept beside its only consumer.
interface IResolverResolve {
    /// @notice Resolves profile call `data` for DNS-encoded `dnsName`; returns the profile's ABI-encoded result.
    function resolve(bytes calldata dnsName, bytes calldata data) external view returns (bytes memory);
}

/// @title IENSTextProfile (ENSIP-5 text profile, encode-only)
/// @notice Declared only so the hook can build `abi.encodeCall(IENSTextProfile.text, (node, key))` as `resolve()` data.
///         Never called directly: the deployed PermissionedResolver answers `text` only through `resolve()`.
/// @dev    STATUS: PROPOSED (M1). Addition beyond BUILD_PLAN Step 4 (strike at review if unwanted).
///         Upstream: https://github.com/ensdomains/ens-contracts/blob/121dc232df06be28e5eabb34ebfc4bc788498c05/contracts/resolvers/profiles/ITextResolver.sol#L16-L19
///         dispatched at AbstractRecordResolver.sol#L129-L131 (contracts-v2 @ 07e55a0).
// forge-lint: disable-next-item(multi-contract-file)
interface IENSTextProfile {
    /// @notice Text record `key` of `node` (only ever ABI-encoded into `resolve()` data, never called by the hook).
    function text(bytes32 node, string calldata key) external view returns (string memory);
}
