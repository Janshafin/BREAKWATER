// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IBoundedCallHarness — the exact API the M3 implementer must expose for `src/lib/BoundedCall.sol`
/// @notice Contract to add at M3: `contracts/test/pending/harness/BoundedCallHarness.sol`, contract
///         `BoundedCallHarness` (no constructor arguments), each function a thin external wrapper around the
///         library's internal function of the same name. Spec: BUILD_PLAN Step 8, Plan v3 §F.1, docs/interfaces.md §1.
/// @dev    All reads are STATICCALLs, so every wrapper is `view`. On failure the library reverts with
///         `IBreakwaterHook.FieldUnreadable(uint8 fieldId)` (same selector), never with anything else.
interface IBoundedCallHarness {
    /// @notice `staticcall(gasCap)` in assembly; reverts `FieldUnreadable(fieldId)` if the call failed or
    ///         `returndatasize > maxRet`; otherwise returns exactly `returndatasize` bytes (no automatic copy before
    ///         the size check).
    function read(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet, uint8 fieldId)
        external
        view
        returns (bytes memory);

    /// @notice `read` that additionally requires the returndata to be exactly 32 bytes.
    function readWord(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (bytes32);

    /// @notice `readWord` whose upper 12 bytes must be zero (strict address decoding), else `FieldUnreadable(fieldId)`.
    function readAddress(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (address);

    /// @notice `readWord` decoded as bool; the word must be 0 or 1 (see README "Assumptions for M3 review", A-B1).
    function readBool(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (bool);

    /// @notice `readWord` decoded as uint256.
    function readUint(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (uint256);

    /// @notice The same bounded call, but it NEVER reverts: `ok = false` on failure or `returndatasize > maxRet`.
    function tryRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet)
        external
        view
        returns (bool ok, bytes memory ret);
}
