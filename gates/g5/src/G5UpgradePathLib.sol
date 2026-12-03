// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE CODE (M2 gate G5). NOT production, NOT BreakwaterHook. Never import from contracts/src or packages/*.

import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {IProxyAdmin49} from "bw/interfaces/external/IProxyAdmin49.sol";

/// @title G5BoundedRead (spike)
/// @notice Bounded STATICCALL reads per Plan v3 §F.1: a gas cap per getter, a returndata cap checked BEFORE any copy,
///         and strict decoding (exactly 32 bytes; addresses with the upper 96 bits clear).
library G5BoundedRead {
    /// @notice Never reverts. `ok` is false if the call failed or returned more than `maxRet` bytes.
    ///         On failure nothing is copied (`ret` is the empty bytes at 0x60).
    function tryRead(address target, bytes memory data, uint256 gasCap, uint256 maxRet)
        internal
        view
        returns (bool ok, bytes memory ret)
    {
        assembly ("memory-safe") {
            let success := staticcall(gasCap, target, add(data, 0x20), mload(data), 0, 0)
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

    /// @notice Exactly one 32-byte word from a GETTER_GAS / MAX_RET bounded call, else `FieldUnreadable(field)`.
    function readWord(address target, bytes memory data, uint8 field) internal view returns (bytes32 w) {
        (bool ok, bytes memory ret) = tryRead(target, data, FieldIds.GETTER_GAS, FieldIds.MAX_RET);
        if (!ok || ret.length != 32) revert IBreakwaterHook.FieldUnreadable(field);
        assembly ("memory-safe") {
            w := mload(add(ret, 0x20))
        }
    }

    /// @notice Strict address decoding: the upper 96 bits must be zero, else `FieldUnreadable(field)`.
    function readAddress(address target, bytes memory data, uint8 field) internal view returns (address) {
        uint256 w = uint256(readWord(target, data, field));
        if (w >> 160 != 0) revert IBreakwaterHook.FieldUnreadable(field);
        return address(uint160(w));
    }

    function readUint(address target, bytes memory data, uint8 field) internal view returns (uint256) {
        return uint256(readWord(target, data, field));
    }
}

/// @title G5UpgradePathLib (spike)
/// @notice F4 reads for U0 and U2 (docs/interfaces.md §3.2). U2 = OZ 4.9.x TransparentUpgradeableProxy + ProxyAdmin.
library G5UpgradePathLib {
    /// @notice The five values the gate asks for, plus the ProxyAdmin codehash.
    struct U2Raw {
        bytes32 tokenCodehash; // EXTCODEHASH(proxy)
        address proxyAdmin; // spec.aux
        address implementation; // ProxyAdmin.getProxyImplementation(proxy)
        address proxyAdminOfToken; // ProxyAdmin.getProxyAdmin(proxy)
        address proxyAdminOwner; // ProxyAdmin.owner()
        bytes32 proxyAdminCodehash; // EXTCODEHASH(ProxyAdmin)
    }

    /// @notice Every getter is bounded; any failure reverts `FieldUnreadable(4)`.
    function readU2Raw(address token, address aux) internal view returns (U2Raw memory r) {
        r.tokenCodehash = token.codehash;
        r.proxyAdmin = aux;
        r.implementation = G5BoundedRead.readAddress(
            aux, abi.encodeWithSelector(IProxyAdmin49.getProxyImplementation.selector, token), FieldIds.F4
        );
        r.proxyAdminOfToken = G5BoundedRead.readAddress(
            aux, abi.encodeWithSelector(IProxyAdmin49.getProxyAdmin.selector, token), FieldIds.F4
        );
        r.proxyAdminOwner =
            G5BoundedRead.readAddress(aux, abi.encodeWithSelector(IProxyAdmin49.owner.selector), FieldIds.F4);
        r.proxyAdminCodehash = aux.codehash;
    }

    /// @notice Live U2 fh4 via `FingerprintEncoding.hashF4U2` (parameter order = docs §3.2). No pin checks.
    function liveFh4U2(address token, address aux) internal view returns (bytes32) {
        U2Raw memory r = readU2Raw(token, aux);
        return FingerprintEncoding.hashF4U2(
            r.tokenCodehash, r.proxyAdmin, r.implementation, r.proxyAdminOfToken, r.proxyAdminOwner
        );
    }

    /// @notice Library-level read with pin checks (IUpgradePathHarness.read semantics).
    /// @dev    A-U1: token codehash mismatch -> ControlDrift(4, pinned[0], EXTCODEHASH(token)) with RAW codehashes.
    ///         A-U5 (unspecified upstream; spike choice): ProxyAdmin codehash mismatch at read time ->
    ///         ControlDrift(4, pinned[1], EXTCODEHASH(aux)), mirroring A-U1.
    function read(uint8 cls, address token, address aux, bytes32[3] memory pinned) internal view returns (bytes32) {
        bytes32 ch = token.codehash;
        if (ch != pinned[0]) revert IBreakwaterHook.ControlDrift(FieldIds.F4, pinned[0], ch);
        if (cls == FieldIds.U0) return FingerprintEncoding.hashF4U0(ch);
        if (cls == FieldIds.U2) {
            bytes32 ach = aux.codehash;
            if (ach != pinned[1]) revert IBreakwaterHook.ControlDrift(FieldIds.F4, pinned[1], ach);
            return liveFh4U2(token, aux);
        }
        revert IBreakwaterHook.UnreadableUpgradePath();
    }
}

/// @title G5BytecodeWalker (spike, Q4 candidate fix)
/// @notice Linear walk over a contract's runtime code (EXTCODECOPY), skipping PUSH1..PUSH32 immediates.
/// @dev    Soundness of `scan`: the EVM's own JUMPDEST analysis is the same linear PUSH-skipping sweep, and every
///         instruction that can execute starts on a sweep boundary (offset 0, a valid JUMPDEST, or the boundary after
///         an executed instruction). So any executable DELEGATECALL/CALLCODE is seen. Bytes inside PUSH data are never
///         executed. The converse does not hold: non-executable bytes (e.g. the CBOR metadata trailer) are scanned too,
///         which can cause false refusals. `scanLive` is a refinement (PROTOTYPE, beyond the brief) that ignores bytes
///         after a terminating opcode until the next JUMPDEST; it is equally sound (see G5 SUMMARY).
library G5BytecodeWalker {
    /// @dev Bitmap over opcodes: bit 0xf2 (CALLCODE) | bit 0xf4 (DELEGATECALL).
    uint256 internal constant FORBIDDEN = 0x14000000000000000000000000000000000000000000000000000000000000;
    /// @dev Bitmap over terminating opcodes: 0x00 STOP, 0x56 JUMP, 0xf3 RETURN, 0xfd REVERT, 0xfe INVALID,
    ///      0xff SELFDESTRUCT. Undefined opcodes are deliberately NOT treated as terminators (future-fork safe).
    uint256 internal constant TERMINATORS = 0xe008000000000000000000000000000000000000004000000000000000000001;

    /// @notice Review fix S-2 (P6 amendment, candidate): true iff `target`'s code is an EIP-7702 delegation
    ///         designator (`0xef0100 || address`, 23 bytes). EXTCODECOPY on such an account returns only the
    ///         designator, so `scan` cannot see the delegate's code, and the key holder can re-delegate at will.
    ///         EIP-3541 forbids deploying code that starts with 0xef, so this prefix only arises from EIP-7702.
    function isDelegationDesignator(address target) internal view returns (bool d) {
        assembly ("memory-safe") {
            if eq(extcodesize(target), 23) {
                let p := mload(0x40)
                mstore(p, 0)
                extcodecopy(target, p, 0, 3)
                d := eq(shr(232, mload(p)), 0xef0100)
            }
        }
    }

    /// @notice The U0 deploy-time refusal (P6 candidate + S-2): refuse a delegation designator, or any code with a
    ///         DELEGATECALL/CALLCODE on an instruction boundary. `scan` itself is unchanged (its measured cost stands).
    function refusesU0(address target) internal view returns (bool) {
        if (isDelegationDesignator(target)) return true;
        (bool found,) = scan(target);
        return found;
    }

    /// @notice First DELEGATECALL/CALLCODE on an instruction boundary. `offset` is its code offset, or the code size.
    function scan(address target) internal view returns (bool found, uint256 offset) {
        assembly ("memory-safe") {
            let size := extcodesize(target)
            let base := mload(0x40)
            extcodecopy(target, base, 0, size)
            let end := add(base, size)
            let p := base
            for {} lt(p, end) {} {
                let op := byte(0, mload(p))
                if and(shr(op, 0x14000000000000000000000000000000000000000000000000000000000000), 1) {
                    found := 1
                    break
                }
                // PUSH1..PUSH32 (0x60..0x7f): skip 1 + (op - 0x5f) bytes; else 1. sub() wraps for op < 0x60.
                p := add(p, add(1, mul(lt(sub(op, 0x60), 0x20), sub(op, 0x5f))))
            }
            offset := size
            if found { offset := sub(p, base) }
        }
    }

    /// @notice Like `scan`, but only flags DELEGATECALL/CALLCODE reachable by straight-line flow from offset 0 or a
    ///         JUMPDEST without crossing a terminator. PROTOTYPE (beyond the brief).
    function scanLive(address target) internal view returns (bool found, uint256 offset) {
        assembly ("memory-safe") {
            let size := extcodesize(target)
            let base := mload(0x40)
            extcodecopy(target, base, 0, size)
            let end := add(base, size)
            let p := base
            let live := 1
            for {} lt(p, end) {} {
                let op := byte(0, mload(p))
                if eq(op, 0x5b) { live := 1 }
                if and(live, and(shr(op, 0x14000000000000000000000000000000000000000000000000000000000000), 1)) {
                    found := 1
                    break
                }
                if and(shr(op, 0xe008000000000000000000000000000000000000004000000000000000000001), 1) { live := 0 }
                p := add(p, add(1, mul(lt(sub(op, 0x60), 0x20), sub(op, 0x5f))))
            }
            offset := size
            if found { offset := sub(p, base) }
        }
    }
}
