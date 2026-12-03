// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";

/// @title G2BoundedCall: M2 gate G2 SPIKE of `BoundedCall` (NOT production; see gates/README.md)
/// @notice Gas-capped, returndata-capped STATICCALL. Designed API: contracts/test/pending/harness/IBoundedCallHarness.sol.
///         - `tryRead` NEVER reverts: `ok = success && returndatasize <= maxRet`.
///         - The size is checked BEFORE anything is copied (the call writes 0 bytes of output; copying is explicit).
///         - Codeless target: the STATICCALL succeeds with 0 bytes, so `tryRead` returns `(true, "")` (A-B2); the
///           strict helpers then reject the 0-byte return (`read` too, since review fix S-9).
///         - Strict helpers revert `IBreakwaterHook.FieldUnreadable(fieldId)` and nothing else.
library G2BoundedCall {
    /// @notice Bounded STATICCALL that never reverts.
    /// @return ok  True iff the call succeeded and `returndatasize <= maxRet`.
    /// @return ret Exactly `returndatasize` bytes when `ok`, else empty.
    function tryRead(address target, bytes memory callData, uint256 gasCap, uint256 maxRet)
        internal
        view
        returns (bool ok, bytes memory ret)
    {
        assembly ("memory-safe") {
            // out = 0, outsize = 0: nothing is copied automatically, whatever the callee returns.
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

    /// @notice `tryReadWord` with strict address decoding: the upper 12 bytes must be zero.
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

    /// @notice Strict `tryRead`: reverts `FieldUnreadable(fieldId)` on failure or `returndatasize > maxRet`.
    function read(address target, bytes memory callData, uint256 gasCap, uint256 maxRet, uint8 fieldId)
        internal
        view
        returns (bytes memory ret)
    {
        bool ok;
        (ok, ret) = tryRead(target, callData, gasCap, maxRet);
        // Review fix S-9: a codeless target "succeeds" with 0 bytes; the strict helper must reject it, as the header
        // says. Every ABI-encoded return value is at least 32 bytes, so an empty return is never a valid read.
        if (!ok || ret.length == 0) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }

    /// @notice Exactly 32 bytes of returndata, else `FieldUnreadable(fieldId)` (A-B3: no `maxRet` parameter).
    function readWord(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (bytes32 word)
    {
        bool ok;
        (ok, word) = tryReadWord(target, callData, gasCap);
        if (!ok) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }

    /// @notice `readWord` whose upper 12 bytes must be zero, else `FieldUnreadable(fieldId)`.
    function readAddress(address target, bytes memory callData, uint256 gasCap, uint8 fieldId)
        internal
        view
        returns (address a)
    {
        bool ok;
        (ok, a) = tryReadAddress(target, callData, gasCap);
        if (!ok) revert IBreakwaterHook.FieldUnreadable(fieldId);
    }
}
