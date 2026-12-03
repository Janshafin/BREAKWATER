// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IBreakwaterHook} from "../interfaces/IBreakwaterHook.sol";

/// @title BoundedCall
/// @notice Gas-capped, returndata-capped STATICCALL used for every external read Breakwater makes.
/// @dev    Rules (docs/interfaces.md §1 caps, §11 P22; pending assumptions A-B1..A-B3):
///         - the callee gets at most `gasCap` gas, so the caller keeps at least 63/64 of its own gas;
///         - the call is made with an output size of 0, so nothing is copied automatically;
///           `returndatasize` is compared with `maxRet` BEFORE any `returndatacopy`;
///         - `tryRead` never reverts. A codeless target "succeeds" with 0 bytes, so `tryRead` returns
///           `(true, "")` (A-B2);
///         - the strict helpers revert `IBreakwaterHook.FieldUnreadable(fieldId)` and nothing else. They reject
///           an empty return (P22): every ABI-encoded value is at least one word;
///         - `readWord` accepts exactly 32 bytes; `readAddress` requires the upper 96 bits to be zero;
///           `readBool` accepts only 0 or 1.
library BoundedCall {
    /// @notice Bounded STATICCALL that never reverts.
    /// @param  target   Contract to call (may be codeless).
    /// @param  callData ABI-encoded call.
    /// @param  gasCap   Gas forwarded to the callee.
    /// @param  maxRet   Largest accepted returndata size, in bytes.
    /// @return ok       True iff the call succeeded and `returndatasize <= maxRet`.
    /// @return ret      Exactly the returndata when `ok`, else empty.
    function tryRead(address target, bytes memory callData, uint256 gasCap, uint256 maxRet)
        internal
        view
        returns (bool ok, bytes memory ret)
    {
        assembly ("memory-safe") {
            let success := staticcall(gasCap, target, add(callData, 0x20), mload(callData), 0, 0)
            let size := returndatasize()
            ret := 0x60
            if and(success, iszero(gt(size, maxRet))) {
                ok := 1
                ret := mload(0x40)
                mstore(ret, size)
                returndatacopy(add(ret, 0x20), 0, size)
                mstore(0x40, add(add(ret, 0x20), and(add(size, 0x1f), not(0x1f))))
            }
        }
    }

    /// @notice Bounded STATICCALL that never reverts and accepts exactly one 32-byte word.
    /// @return ok   True iff the call succeeded and returned exactly 32 bytes.
    /// @return word The returned word when `ok`, else zero.
    function tryReadWord(address target, bytes memory callData, uint256 gasCap)
        internal
        view
        returns (bool ok, bytes32 word)
    {
        assembly ("memory-safe") {
            let success := staticcall(gasCap, target, add(callData, 0x20), mload(callData), 0, 0)
            if and(success, eq(returndatasize(), 0x20)) {
                returndatacopy(0x00, 0, 0x20) // scratch space
                word := mload(0x00)
                ok := 1
            }
        }
    }

    /// @notice `tryReadWord` with strict address decoding: the upper 96 bits must be zero.
    function tryReadAddress(address target, bytes memory callData, uint256 gasCap)
        internal
        view
        returns (bool ok, address a)
    {
        bytes32 word;
        (ok, word) = tryReadWord(target, callData, gasCap);
        if (ok && (uint256(word) >> 160) != 0) ok = false;
        if (ok) a = address(uint160(uint256(word)));
    }

    /// @notice Strict `tryRead`. Reverts `FieldUnreadable(fieldId)` on failure, on `returndatasize > maxRet`
    ///         and on an empty return (P22).
    function read(address target, bytes memory callData, uint256 gasCap, uint256 maxRet, uint8 fieldId)
        internal
        view
        returns (bytes memory ret)
    {
        bool ok;
        (ok, ret) = tryRead(target, callData, gasCap, maxRet);
        if (!ok || ret.length == 0) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }

    /// @notice Exactly 32 bytes of returndata, else `FieldUnreadable(fieldId)`.
    function readWord(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (bytes32 word)
    {
        bool ok;
        (ok, word) = tryReadWord(target, callData, gasCap);
        if (!ok) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }

    /// @notice `readWord` decoded as `uint256`.
    function readUint(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (uint256)
    {
        return uint256(readWord(target, callData, gasCap, fieldId));
    }

    /// @notice `readWord` whose upper 96 bits must be zero, else `FieldUnreadable(fieldId)`.
    function readAddress(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (address a)
    {
        bool ok;
        (ok, a) = tryReadAddress(target, callData, gasCap);
        if (!ok) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }

    /// @notice `readWord` that must be exactly 0 or 1, else `FieldUnreadable(fieldId)`.
    function readBool(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (bool)
    {
        uint256 w = uint256(readWord(target, callData, gasCap, fieldId));
        if (w > 1) revert IBreakwaterHook.FieldUnreadable(fieldId);
        return w == 1;
    }
}
