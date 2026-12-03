// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IOAppPeers (subset of LayerZero OAppCore)
/// @notice T3 LZ_PEER read: `peers(eid)` per eid in `spec.eids`.
/// @dev    STATUS: PROPOSED (M1). P3: not called by the Plan v3 MVP hook (HAS_OAPP fields are masked).
///         Upstream: LayerZero-v2 @ 9c741e7f9790639537b1710a203bcdfd73b0b9ac (`main` HEAD as of 2026-02-27):
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/oapp/contracts/oapp/OAppCore.sol#L17
///         (public mapping `peers`), declared in
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/oapp/contracts/oapp/interfaces/IOAppCore.sol#L38
interface IOAppPeers {
    /// @notice Trusted remote peer for `eid` as bytes32; bytes32(0) when unset.
    function peers(uint32 eid) external view returns (bytes32 peer);
}
