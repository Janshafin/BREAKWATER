// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IBreakwaterHook} from "../interfaces/IBreakwaterHook.sol";
import {FieldIds} from "./FieldIds.sol";
import {FingerprintEncoding} from "./FingerprintEncoding.sol";

/// @title UpgradePath
/// @notice Field F4 (UPGRADE_PATH) for the MVP: class U0 only (docs/interfaces.md §1, §2 C1/C2, P15).
/// @dev    - `read` (every swap and poke): fh4 = keccak256(abi.encode(EXTCODEHASH(token))). A live codehash other than
///           the pinned one reverts `ControlDrift(4, fh4(pinned), fh4(live))`: the payload is field hashes, never raw
///           codehashes (P3). Any class other than U0 reverts `UnreadableUpgradePath()`.
///         - `assertReadable` (constructor only): class U0, token has code, live codehash == pinned, token is not an
///           EIP-7702 delegation designator, and its runtime code holds no DELEGATECALL (0xf4) or CALLCODE (0xf2)
///           on an instruction boundary. Anything else reverts `UnreadableUpgradePath()`.
///         - The opcode walk skips PUSH data but does not skip the solc metadata trailer, so it may refuse an honest
///           token whose trailer contains 0xf4 or 0xf2 (known limit P24 option (a); README "Known limits").
///           It also refuses some honest tokens that hold an unused DELEGATECALL (for example OZ Multicall).
library UpgradePath {
    /// @dev Bitmap over opcodes: bit 0xf2 (CALLCODE) | bit 0xf4 (DELEGATECALL).
    uint256 internal constant FORBIDDEN_OPCODES = (1 << 0xf2) | (1 << 0xf4);

    /// @dev Length of an EIP-7702 delegation designator `0xef0100 || address`.
    uint256 internal constant DESIGNATOR_LENGTH = 23;

    /// @notice fh4 of the live token for class U0; reverts `ControlDrift(4, …)` when the code changed.
    /// @param  upgradeClass Spec `upgradeClass`; only U0 is readable.
    /// @param  token        The pool's token.
    /// @param  pinned       Spec `pinnedCodehashes`; index 0 is the token codehash.
    /// @return fh4          keccak256(abi.encode(EXTCODEHASH(token))).
    function read(uint8 upgradeClass, address token, address, bytes32[3] memory pinned)
        internal
        view
        returns (bytes32 fh4)
    {
        if (upgradeClass != FieldIds.U0) revert IBreakwaterHook.UnreadableUpgradePath();
        return readU0(token, pinned[0]);
    }

    /// @notice `read` for U0 with the pinned token codehash passed directly (the hook's swap path).
    function readU0(address token, bytes32 pinnedCodehash) internal view returns (bytes32 fh4) {
        bytes32 live = token.codehash;
        fh4 = FingerprintEncoding.hashF4U0(live);
        if (live != pinnedCodehash) {
            revert IBreakwaterHook.ControlDrift(FieldIds.F4, FingerprintEncoding.hashF4U0(pinnedCodehash), fh4);
        }
    }

    /// @notice Deploy-time check (C1, C2). Reverts `UnreadableUpgradePath()` unless the token is a readable U0 token.
    function assertReadable(uint8 upgradeClass, address token, address, bytes32[3] memory pinned) internal view {
        if (upgradeClass != FieldIds.U0) revert IBreakwaterHook.UnreadableUpgradePath();
        if (token.code.length == 0) revert IBreakwaterHook.UnreadableUpgradePath();
        if (token.codehash != pinned[0]) revert IBreakwaterHook.UnreadableUpgradePath();
        if (refusesU0(token)) revert IBreakwaterHook.UnreadableUpgradePath();
    }

    /// @notice True iff `target` is an EIP-7702 delegation designator or its code has DELEGATECALL/CALLCODE on an
    ///         instruction boundary.
    function refusesU0(address target) internal view returns (bool) {
        if (isDelegationDesignator(target)) return true;
        (bool found,) = scan(target);
        return found;
    }

    /// @notice True iff `target`'s code is `0xef0100 || address` (23 bytes). EIP-3541 forbids deploying code that
    ///         starts with 0xef, so this prefix only arises from EIP-7702. EXTCODECOPY would show only the designator,
    ///         and the key holder can re-delegate at will, so such an account is refused.
    function isDelegationDesignator(address target) internal view returns (bool d) {
        assembly ("memory-safe") {
            if eq(extcodesize(target), DESIGNATOR_LENGTH) {
                let p := mload(0x40)
                mstore(p, 0)
                extcodecopy(target, p, 0, 3)
                d := eq(shr(232, mload(p)), 0xef0100)
            }
        }
    }

    /// @notice Linear walk over `target`'s runtime code. Finds the first DELEGATECALL or CALLCODE on an instruction
    ///         boundary; PUSH1..PUSH32 immediates are skipped.
    /// @return found  True iff a forbidden opcode was found.
    /// @return offset Its code offset, or the code size when none was found.
    function scan(address target) internal view returns (bool found, uint256 offset) {
        assembly ("memory-safe") {
            let size := extcodesize(target)
            let base := mload(0x40)
            extcodecopy(target, base, 0, size)
            let end := add(base, size)
            let p := base
            for {} lt(p, end) {} {
                let op := byte(0, mload(p))
                if and(shr(op, FORBIDDEN_OPCODES), 1) {
                    found := 1
                    break
                }
                // PUSH1..PUSH32 (0x60..0x7f) skip 1 + (op - 0x5f) bytes, every other opcode 1 byte.
                // sub(op, 0x60) wraps for op < 0x60, so lt(…, 0x20) is false there.
                p := add(p, add(1, mul(lt(sub(op, 0x60), 0x20), sub(op, 0x5f))))
            }
            offset := size
            if found { offset := sub(p, base) }
        }
    }
}
