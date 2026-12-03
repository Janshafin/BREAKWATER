// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @dev Safe guard slot, keccak256("guard_manager.guard.address"); literal copied from upstream (same in 1.4.1 and 1.5.0).
///      https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/base/GuardManager.sol#L41-L42
///      https://github.com/safe-fndn/safe-smart-account/blob/dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be/contracts/base/GuardManager.sol#L65-L66
bytes32 constant SAFE_GUARD_STORAGE_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;

/// @dev Safe fallback-handler slot, keccak256("fallback_manager.handler.address") (same in 1.4.1 and 1.5.0).
///      https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/base/FallbackManager.sol#L13-L14
///      https://github.com/safe-fndn/safe-smart-account/blob/dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be/contracts/base/FallbackManager.sol#L12-L13
bytes32 constant SAFE_FALLBACK_HANDLER_STORAGE_SLOT =
    0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5;

/// @dev Safe >= 1.5.0 module-guard slot, keccak256("module_manager.module_guard.address"). Safe 1.4.1 has no module
///      guard, so on 1.4.1 this slot is unused and reads zero.
///      https://github.com/safe-fndn/safe-smart-account/blob/dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be/contracts/base/ModuleManager.sol#L64-L65
bytes32 constant SAFE_MODULE_GUARD_STORAGE_SLOT = 0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947;

/// @dev Head/tail sentinel of Safe's owner and module linked lists (`SENTINEL_OWNERS` == `SENTINEL_MODULES`).
///      https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/base/OwnerManager.sol#L17
///      https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/base/ModuleManager.sol#L22
address constant SAFE_SENTINEL = address(0x1);

/// @title ISafeSubset (subset of Safe smart account 1.4.1 / 1.5.0)
/// @notice Reads for F3 SAFE_CONFIG: `(singletonCodehash, owners, threshold, modules, guard, fallbackHandler, moduleGuard)`.
/// @dev    STATUS: PROPOSED (M1). P3: not called by the Plan v3 MVP hook (HAS_SAFE is masked).
///         Upstream: safe-fndn/safe-smart-account (renamed from safe-global/safe-smart-account; GitHub redirects).
///         Tag v1.4.1 = commit bf943f80fec5ac647159d26161446ac5d716a294:
///         https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/proxies/SafeProxy.sol#L8-L10
///         (fallback answers masterCopy() at #L36-L39), base/OwnerManager.sol#L132 + #L148, base/ModuleManager.sol#L144,
///         common/StorageAccessible.sol#L17.
///         Tag v1.5.0 = commit dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be: same signatures at OwnerManager.sol#L120 + #L134,
///         ModuleManager.sol#L203, StorageAccessible.sol#L16, SafeProxy.sol#L10 (fallback #L43-L45).
interface ISafeSubset {
    /// @notice Singleton address, answered by the SafeProxy fallback itself (selector 0xa619486e, never delegated).
    function masterCopy() external view returns (address);

    /// @notice Current owners in linked-list order (not sorted; the hook sorts before hashing).
    function getOwners() external view returns (address[] memory);

    /// @notice Number of owner signatures required.
    function getThreshold() external view returns (uint256);

    /// @notice Up to `pageSize` (> 0) modules after `start` (use SAFE_SENTINEL); `next` == SAFE_SENTINEL when complete.
    function getModulesPaginated(address start, uint256 pageSize)
        external
        view
        returns (address[] memory array, address next);

    /// @notice Raw storage: `offset` = slot, `length` = 32-byte words; e.g. `getStorageAt(uint256(SAFE_GUARD_STORAGE_SLOT), 1)`.
    function getStorageAt(uint256 offset, uint256 length) external view returns (bytes memory);
}
