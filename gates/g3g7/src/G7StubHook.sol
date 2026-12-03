// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE CODE (M2 gate G7). NOT BreakwaterHook. A STUB whose beforeSwap performs the PLANNED swap-path READS
// (docs/interfaces.md §3.1-3.4, TECHNICAL_ARCHITECTURE §4) so their gas can be measured against a hookless twin.
// It does not implement Breakwater's state machine, quarantine, promotion or reopen. Never deploy it to a network.

import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";

/// @notice Bounded STATICCALL (gas cap + returndata cap checked before copy), as in the G2 spike.
library G7Read {
    function call(address target, bytes memory data, uint8 field) internal view returns (bytes memory ret) {
        bool ok;
        assembly ("memory-safe") {
            let success := staticcall(30000, target, add(data, 0x20), mload(data), 0, 0) // GETTER_GAS
            let size := returndatasize()
            ret := 0x60
            // P22 / S-9: a strict read with an EMPTY return (codeless target) is unreadable, not "ok".
            if and(and(success, iszero(iszero(size))), iszero(gt(size, 1024))) {
                // MAX_RET
                ok := 1
                ret := mload(0x40)
                mstore(ret, size)
                returndatacopy(add(ret, 0x20), 0, size)
                mstore(0x40, add(add(ret, 0x20), and(add(size, 0x1f), not(0x1f))))
            }
        }
        if (!ok) revert IBreakwaterHook.FieldUnreadable(field);
    }

    function word(address target, bytes memory data, uint8 field) internal view returns (uint256 w) {
        bytes memory r = call(target, data, field);
        if (r.length != 32) revert IBreakwaterHook.FieldUnreadable(field);
        assembly ("memory-safe") {
            w := mload(add(r, 0x20))
        }
    }

    function addr(address target, bytes memory data, uint8 field) internal view returns (address) {
        uint256 w = word(target, data, field);
        if (w >> 160 != 0) revert IBreakwaterHook.FieldUnreadable(field);
        return address(uint160(w));
    }

    /// @dev Role members via AccessControlEnumerable (count, then each member).
    function roleMembers(address token, bytes32 role, uint8 field) internal view returns (address[] memory m) {
        uint256 n = word(token, abi.encodeWithSignature("getRoleMemberCount(bytes32)", role), field);
        // Per-role sanity bound. The binding rule is the TOTAL cap in G7StubHook (decision P13: 10 in total).
        if (n > 10) revert IBreakwaterHook.FieldUnreadable(field);
        m = new address[](n);
        for (uint256 i; i < n; ++i) {
            m[i] = addr(token, abi.encodeWithSignature("getRoleMember(bytes32,uint256)", role, i), field);
        }
    }
}

/// @title G7StubHook: STUB with the planned swap-path reads, in four configurations
contract G7StubHook is BaseHook {
    enum Config {
        NOOP, // beforeSwap returns immediately: the cost of having a hook at all
        MVP, // Plan v3 MVP: F1 (admins), F2 (minters), F4 (U2), F7 (supply cap, one SSTORE)
        TA_NO_F3_F9, // TECHNICAL_ARCHITECTURE without F3 and F9: MVP + F5 + F6 (2 eids)
        TA_FULL, // TA full: + F3 (Safe) + F9 (2 custody balances)
        MVP_U0 // MVP after decision U2-a (jan 2026-12-03): F1, F2, F4-U0 (EXTCODEHASH only; non-proxy token), F7
    }

    /// @dev DECIDED (jan 2026-12-03, P13): admins + minters <= 10 in total. Above it, pin() (deploy) and every swap
    ///      revert FieldUnreadable(F2), or FieldUnreadable(F1) when the admin role alone exceeds 10 (the per-role
    ///      bound trips first; reviewer 2 finding R2-4): fail-closed either way; LP removal never calls the hook.
    uint256 internal constant MAX_ROLE_MEMBERS_TOTAL = 10;

    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 internal constant SENTINEL = bytes32(uint256(1));
    // Safe 1.4.1 storage slots read through getStorageAt (MOCK Safe serves them the same way).
    bytes32 internal constant GUARD_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;
    bytes32 internal constant FALLBACK_SLOT = 0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5;
    bytes32 internal constant MODULE_GUARD_SLOT = 0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947;

    Config public immutable config;
    address public immutable token; // MOCK token proxy (OZ 4.9.6 TUP)
    address public immutable proxyAdmin;
    address public immutable safe; // MOCK Safe (TA_FULL)
    address public immutable endpoint; // MOCK LayerZero endpoint (TA configs)
    address public immutable custody1;
    address public immutable custody2;
    uint32 internal immutable eid0;
    uint32 internal immutable eid1;

    bytes32 public pinnedSwapHash;
    /// @dev F7 bucket, packed: lastSupply (128) | level (96) | lastTs (32). Kept non-zero after pin().
    uint256 public bucket;
    uint256 public custodyFloor;

    constructor(
        IPoolManager pm,
        Config c,
        address t,
        address pa,
        address s,
        address ep,
        address c1,
        address c2,
        uint32 e0,
        uint32 e1
    ) BaseHook(pm) {
        config = c;
        token = t;
        proxyAdmin = pa;
        safe = s;
        endpoint = ep;
        custody1 = c1;
        custody2 = c2;
        eid0 = e0;
        eid1 = e1;
    }

    function getHookPermissions() public pure virtual override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
    }

    /// @notice Pins the current swapHash and seeds the bucket slot (non-zero), as the constructor/poke would.
    function pin() external {
        if (config == Config.NOOP) return;
        pinnedSwapHash = _liveSwapHash();
        bucket = (1 << 255) | (uint256(_supply()) << 128) | uint256(uint32(block.timestamp)); // S-4: marker bit 255
        custodyFloor = 1;
    }

    function _beforeInitialize(address, PoolKey calldata, uint160) internal pure override returns (bytes4) {
        return this.beforeInitialize.selector;
    }

    function _beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        internal
        pure
        override
        returns (bytes4)
    {
        return this.beforeAddLiquidity.selector;
    }

    function _beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (config != Config.NOOP) {
            bytes32 live = _liveSwapHash();
            bytes32 pinned = pinnedSwapHash; // cold SLOAD
            if (live != pinned) revert IBreakwaterHook.ControlDrift(0xff, pinned, live);
            _f7();
            if (config == Config.TA_FULL) _f9();
        }
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    // ------------------------------------------------------------------ fields
    function _liveSwapHash() internal view returns (bytes32) {
        bytes32[7] memory fh;
        // F1 ADMIN_SET (AccessControl): DEFAULT_ADMIN_ROLE members, sorted copy hashed.
        address[] memory admins = G7Read.roleMembers(token, bytes32(0), FieldIds.F1);
        // F2 MINTER_SET.
        address[] memory minters = G7Read.roleMembers(token, MINTER_ROLE, FieldIds.F2);
        if (admins.length + minters.length > MAX_ROLE_MEMBERS_TOTAL) revert IBreakwaterHook.FieldUnreadable(FieldIds.F2);
        fh[1] = FingerprintEncoding.hashF1Admins(admins);
        fh[2] = FingerprintEncoding.hashF2(minters);
        // F3 SAFE_CONFIG (TA_FULL only).
        if (config == Config.TA_FULL) fh[3] = _f3();
        // F4 UPGRADE_PATH. MVP_U0: EXTCODEHASH of a non-proxy token only. Other configs keep U2 (OZ 4.9.6), a class
        // REFUSED at deploy since decision U2-a; they remain as the recorded pre-decision measurements.
        if (config == Config.MVP_U0) {
            fh[4] = FingerprintEncoding.hashF4U0(token.codehash);
        } else {
            fh[4] = _f4U2();
        }
        uint32[] memory eids;
        if (config == Config.TA_NO_F3_F9 || config == Config.TA_FULL) {
            // F5 LZ_DELEGATE.
            fh[5] = FingerprintEncoding.hashF5(
                G7Read.addr(endpoint, abi.encodeWithSignature("delegates(address)", token), FieldIds.F5)
            );
            // F6 LZ_RECEIVE_LIB for 2 eids.
            eids = new uint32[](2);
            eids[0] = eid0;
            eids[1] = eid1;
            fh[6] = _f6(eids);
        } else {
            eids = new uint32[](0);
        }
        return FingerprintEncoding.swapHash(fh, eids);
    }

    /// @dev F4 U2 (OZ 4.9.6): 2 x EXTCODEHASH + 3 ProxyAdmin getters (pre-decision configurations only).
    function _f4U2() internal view returns (bytes32 h) {
        h = FingerprintEncoding.hashF4U2(
            token.codehash,
            proxyAdmin,
            G7Read.addr(proxyAdmin, abi.encodeWithSignature("getProxyImplementation(address)", token), FieldIds.F4),
            G7Read.addr(proxyAdmin, abi.encodeWithSignature("getProxyAdmin(address)", token), FieldIds.F4),
            G7Read.addr(proxyAdmin, abi.encodeWithSignature("owner()"), FieldIds.F4)
        );
        if (proxyAdmin.codehash == bytes32(0)) revert IBreakwaterHook.FieldUnreadable(FieldIds.F4);
    }

    function _f3() internal view returns (bytes32) {
        address singleton = address(uint160(_storageWord(bytes32(0))));
        bytes memory o = G7Read.call(safe, abi.encodeWithSignature("getOwners()"), FieldIds.F3);
        address[] memory owners = abi.decode(o, (address[]));
        uint256 threshold = G7Read.word(safe, abi.encodeWithSignature("getThreshold()"), FieldIds.F3);
        bytes memory mr = G7Read.call(
            safe, abi.encodeWithSignature("getModulesPaginated(address,uint256)", address(1), 10), FieldIds.F3
        );
        (address[] memory modules,) = abi.decode(mr, (address[], address));
        return FingerprintEncoding.hashF3(
            singleton.codehash,
            owners,
            threshold,
            modules,
            address(uint160(_storageWord(GUARD_SLOT))),
            address(uint160(_storageWord(FALLBACK_SLOT))),
            address(uint160(_storageWord(MODULE_GUARD_SLOT)))
        );
    }

    function _storageWord(bytes32 slot) internal view returns (uint256) {
        bytes memory r = G7Read.call(safe, abi.encodeWithSignature("getStorageAt(uint256,uint256)", slot, 1), FieldIds.F3);
        return uint256(bytes32(abi.decode(r, (bytes))));
    }

    function _f6(uint32[] memory eids) internal view returns (bytes32) {
        uint256 n = eids.length;
        address[] memory recvLib = new address[](n);
        bool[] memory isDefault = new bool[](n);
        address[] memory timeoutLib = new address[](n);
        uint256[] memory expiry = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            bytes memory a = G7Read.call(
                endpoint, abi.encodeWithSignature("getReceiveLibrary(address,uint32)", token, eids[i]), FieldIds.F6
            );
            (recvLib[i], isDefault[i]) = abi.decode(a, (address, bool));
            bytes memory b = G7Read.call(
                endpoint, abi.encodeWithSignature("receiveLibraryTimeout(address,uint32)", token, eids[i]), FieldIds.F6
            );
            (timeoutLib[i], expiry[i]) = abi.decode(b, (address, uint256));
        }
        return FingerprintEncoding.hashF6(eids, recvLib, isDefault, timeoutLib, expiry);
    }

    /// @dev F7 STUB: read totalSupply, leaky-bucket arithmetic, one SSTORE (nonzero -> nonzero).
    function _f7() internal {
        uint256 supply = _supply();
        if (supply >> 127 != 0) revert IBreakwaterHook.FieldUnreadable(7); // S-4: width check before any arithmetic
        uint256 b = bucket;
        uint256 last = (b >> 128) & ((1 << 127) - 1);
        uint256 level = (b >> 32) & type(uint96).max;
        uint256 ts = uint32(b);
        uint256 elapsed = block.timestamp - ts;
        uint256 leak = elapsed * 1e18; // spike leak rate
        level = level > leak ? level - leak : 0;
        if (supply > last) level += supply - last;
        if (level > 1_000_000e18) revert IBreakwaterHook.VelocityExceeded(level, 1_000_000e18);
        // Review fix S-4: the old `| 1` forced the stored timestamp odd, so at an even block.timestamp a second swap
        // in the same block computed `ts - (ts | 1)` and panicked (0x11). The "initialised" marker now lives in bit
        // 255, outside the timestamp field, and supply must fit in the 127 bits left (checked right after the read:
        // FieldUnreadable(7), fail-closed instead of silent truncation). level <= 1e24 < 2^96 by the revert above.
        bucket = (1 << 255) | (supply << 128) | (level << 32) | uint256(uint32(block.timestamp));
    }

    /// @dev F9 STUB: 2 custody balances against a floor.
    function _f9() internal view {
        uint256 floor = custodyFloor;
        uint256 a = G7Read.word(token, abi.encodeWithSignature("balanceOf(address)", custody1), 9);
        uint256 c = G7Read.word(token, abi.encodeWithSignature("balanceOf(address)", custody2), 9);
        if (a < floor || c < floor) revert IBreakwaterHook.FieldUnreadable(9);
    }

    function _supply() internal view returns (uint256) {
        return G7Read.word(token, abi.encodeWithSignature("totalSupply()"), FieldIds.F7);
    }
}

/// @title G7StubHook4: the same STUB with a no-op afterSwap (conflict C1: cost of the 4th flag)
contract G7StubHook4 is G7StubHook {
    constructor(
        IPoolManager pm,
        Config c,
        address t,
        address pa,
        address s,
        address ep,
        address c1,
        address c2,
        uint32 e0,
        uint32 e1
    ) G7StubHook(pm, c, t, pa, s, ep, c1, c2, e0, e1) {}

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
    }

    function _afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        internal
        pure
        override
        returns (bytes4, int128)
    {
        return (this.afterSwap.selector, 0);
    }
}
