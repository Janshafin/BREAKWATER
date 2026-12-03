// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @dev LayerZero ULN302 executor config type, `SendUln302.CONFIG_TYPE_EXECUTOR` (T2 `getConfig` configType).
///      https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/messagelib/contracts/uln/uln302/SendUln302.sol#L16
uint32 constant LZ_CONFIG_TYPE_EXECUTOR = 1;

/// @dev LayerZero ULN config type, `SendUln302.CONFIG_TYPE_ULN` == `ReceiveUln302.CONFIG_TYPE_ULN` (T1 configType).
///      https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/messagelib/contracts/uln/uln302/SendUln302.sol#L17
///      https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/messagelib/contracts/uln/uln302/ReceiveUln302.sol#L19-L20
uint32 constant LZ_CONFIG_TYPE_ULN = 2;

/// @title IEndpointV2Subset (subset of LayerZero EndpointV2)
/// @notice Reads for F5 LZ_DELEGATE, F6 LZ_RECEIVE_LIB, T1 LZ_ULN_CONFIG and T2 LZ_EXECUTOR_CONFIG.
/// @dev    STATUS: PROPOSED (M1). P3: not called by the Plan v3 MVP hook (HAS_OAPP fields are masked).
///         Upstream: LayerZero-v2 @ 9c741e7f9790639537b1710a203bcdfd73b0b9ac (`main` HEAD as of 2026-02-27),
///         packages/layerzero-v2/evm/protocol/contracts/:
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/protocol/contracts/EndpointV2.sol#L40
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/protocol/contracts/MessageLibManager.sol#L28-L103
///         (getConfig at #L314-L321)
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/protocol/contracts/interfaces/IMessageLibManager.sol#L12-L69
///         `receiveLibraryTimeout` is a public `mapping(address => mapping(uint32 => Timeout))` with
///         `struct Timeout {address lib; uint256 expiry;}`: the getter's ABI returns the members flat `(address, uint256)`,
///         as IMessageLibManager.sol#L60 declares. The test proves this with a mock using the upstream declaration.
interface IEndpointV2Subset {
    /// @notice Delegate allowed to configure `oapp` (public mapping getter, EndpointV2.sol#L40); F5.
    function delegates(address oapp) external view returns (address);

    /// @notice Effective send library for (sender, dstEid); REVERTS if it is the default and the default is unset.
    function getSendLibrary(address sender, uint32 dstEid) external view returns (address lib);

    /// @notice Effective receive library and whether it is the default; REVERTS if default and the default is unset.
    function getReceiveLibrary(address receiver, uint32 srcEid) external view returns (address lib, bool isDefault);

    /// @notice OApp receive-library grace entry: old `lib` and `expiry` (a BLOCK NUMBER); zeros when unset; F6.
    function receiveLibraryTimeout(address receiver, uint32 srcEid) external view returns (address lib, uint256 expiry);

    /// @notice True iff (sender, dstEid) tracks the endpoint's default send library.
    function isDefaultSendLibrary(address sender, uint32 dstEid) external view returns (bool);

    /// @notice Raw config of `oapp` in `lib` for (eid, configType); REVERTS unless `lib` is registered; T1/T2.
    function getConfig(address oapp, address lib, uint32 eid, uint32 configType)
        external
        view
        returns (bytes memory config);
}
