// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IBreakwaterHook} from "./interfaces/IBreakwaterHook.sol";
import {IControlEpoch} from "./interfaces/IControlEpoch.sol";
import {FieldIds} from "./lib/FieldIds.sol";
import {FingerprintEncoding} from "./lib/FingerprintEncoding.sol";
import {BoundedCall} from "./lib/BoundedCall.sol";
import {ManifestReader} from "./lib/ManifestReader.sol";
import {UpgradePath} from "./lib/UpgradePath.sol";
import {LeakyBucket} from "./lib/LeakyBucket.sol";

/// @dev Token getters Breakwater reads (OZ AccessControlEnumerable, Ownable, ERC-20).
interface ITokenReads {
    function owner() external view returns (address);
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
    function getRoleMember(bytes32 role, uint256 index) external view returns (address);
    function totalSupply() external view returns (uint256);
}

/// @title BreakwaterHook (MVP)
/// @notice A Uniswap v4 hook that protects ONE pool of ONE token against unannounced control-plane changes.
///         Swaps run only while the token's live control-plane fingerprint equals the active one. A change must be
///         announced in the issuer's ENS manifest, wait the notice period T, and be promoted by a permissionless
///         `poke()` before swaps resume. Unannounced drift quarantines the pool; after Q it becomes exit-only.
///         LP removal is never routed through this hook (no remove-liquidity permission).
/// @dev    Spec: docs/interfaces.md §1–§4 (encoding, V1–V14, C1–C7) and §11 (runtime rules). MVP scope:
///         - permissions: beforeInitialize | beforeAddLiquidity | beforeSwap (P5); static fee `baseFeePips`;
///         - swap-tier fields F0 (HAS_EPOCH), F1, F2 (HAS_MINTERS), F4 (U0 only, P15); F3/F5/F6 refused;
///         - F7: net `totalSupply` increase rate-bounded by `LeakyBucket` (P17 + P23);
///         - no ENS read in `beforeSwap` (Plan v3 Correction D); ENS is read in the constructor, `poke` and `reopen`.
///         Interpretations made in M3 are listed in docs/m3-report.md.
contract BreakwaterHook is BaseHook, IBreakwaterHook {
    // ------------------------------------------------------------------ constants
    /// @dev "No unreadable field" marker returned by `_readLive`.
    uint8 internal constant NONE = type(uint8).max;
    /// @dev Cancellation reasons of `ManifestCancelled`.
    uint8 internal constant REVERTED_TO_ACTIVE = 0;
    uint8 internal constant EXPIRED = 1;
    uint8 internal constant REPLACED = 2;
    /// @dev V13 floors (P4) and the chains where the short demo values are allowed.
    uint64 internal constant MIN_T = 3600;
    uint64 internal constant MIN_P = 600;
    uint64 internal constant MIN_T_TESTNET = 60;
    uint256 internal constant SEPOLIA = 11155111;
    uint256 internal constant LOCAL = 31337;
    /// @dev Static fee of the MVP pool.
    uint24 internal constant MVP_FEE = 3000;

    // ------------------------------------------------------------------ immutables (from the spec)
    address internal immutable TOKEN;
    address internal immutable ROOT_REGISTRY;
    Mode internal immutable MODE;
    uint16 internal immutable FIELD_MASK;
    uint64 internal immutable NOTICE_T;
    uint64 internal immutable HEARTBEAT_P;
    uint64 internal immutable GRACE_G;
    uint64 internal immutable QUARANTINE_Q;
    uint256 internal immutable VELOCITY_CAP;
    uint64 internal immutable VELOCITY_WINDOW;
    uint24 internal immutable BASE_FEE;
    bytes32 internal immutable SPEC_HASH;
    bytes32 internal immutable MVP_TRIP_HASH;

    // ------------------------------------------------------------------ storage
    /// @dev Hot word read by every swap, add and poke.
    struct Core {
        State state;
        uint8 quarantineField; // field that caused the current quarantine (7 = F7)
        bool poolInitialized;
        uint64 pendingFirstSeen;
        uint64 pendingLastSeen;
        uint64 quarantinedAt;
    }

    Core internal _core;
    bytes32 internal _activeSwapHash;
    /// @dev F7 bucket (LeakyBucket layout).
    uint256 internal _bucket;
    bytes32 internal _activeTripHash;
    bytes32 internal _pendingSwapHash;
    bytes32 internal _pendingTripHash;
    uint64 internal _reopenedAt;
    /// @dev fh0..fh6 of the active control plane; read only to name the first differing field.
    bytes32[7] internal _activeFh;
    /// @dev Issuer name, leaf-first (MANAGED only).
    string[] internal _labels;

    // =================================================================================================================
    // constructor
    // =================================================================================================================

    /// @param manager The v4 PoolManager. The deploy address must carry exactly the three permission flags.
    /// @param s       The §4 spec. Its specHash is what the issuer's manifest must name (MANAGED).
    /// @param labels  Issuer ENS name, leaf-first (P9, C5); empty in SNAPSHOT mode.
    /// @dev   Check order (docs §2 "Constructor errors", A-H17): pure checks first (V1–V14, cut parameters, C6, C5:
    ///        `InvalidSpec`), then C2 (`UnreadableUpgradePath`), then the MVP field set (`UnsupportedToken`), then
    ///        chain reads: C1 (`UnreadableUpgradePath`), C3/C4 (`UnsupportedToken`), the live fingerprint
    ///        (`FieldUnreadable`), C7 (`FieldUnreadable(7)`), and in MANAGED mode the manifest
    ///        (`ManifestMalformed`, `SpecMismatch`).
    constructor(IPoolManager manager, FingerprintEncoding.SpecParams memory s, string[] memory labels)
        BaseHook(manager)
    {
        _checkPure(s, labels);
        if (s.upgradeClass != FieldIds.U0) revert UnreadableUpgradePath(); // C2 (P15)
        if (s.fieldMask & ~FieldIds.FIELD_MASK_MVP != 0) revert UnsupportedToken();

        UpgradePath.assertReadable(s.upgradeClass, s.token, s.aux, s.pinnedCodehashes); // C1
        _checkRoleShape(s.token, s.fieldMask); // C3, C4

        (uint8 bad, bytes32[7] memory fh, bytes32 live) = _readLive(s.token, s.fieldMask);
        if (bad != NONE) revert FieldUnreadable(bad);
        uint256 supply = BoundedCall.readUint(s.token, _totalSupplyCall(), FieldIds.GETTER_GAS, FieldIds.F7);
        _bucket = LeakyBucket.init(supply, block.timestamp); // C7

        bytes32 specH = FingerprintEncoding.specHash(s);
        bytes32 trip = FingerprintEncoding.tripHash([bytes32(0), bytes32(0), bytes32(0)], new uint32[](0));
        if (s.mode == uint8(Mode.MANAGED)) {
            (bool ok, bytes32 mSwap, bytes32 mTrip, bytes32 mSpec) = ManifestReader.read(s.rootRegistry, labels);
            if (!ok) revert ManifestMalformed();
            if (mSpec != specH || mSwap != live || mTrip != trip) revert SpecMismatch();
            for (uint256 i; i < labels.length; ++i) {
                _labels.push(labels[i]);
            }
        }

        _activeSwapHash = live;
        _activeTripHash = trip;
        for (uint256 i; i < FieldIds.SWAP_FIELD_COUNT; ++i) {
            if (fh[i] != bytes32(0)) _activeFh[i] = fh[i];
        }

        TOKEN = s.token;
        ROOT_REGISTRY = s.rootRegistry;
        MODE = Mode(s.mode);
        FIELD_MASK = s.fieldMask;
        NOTICE_T = s.T;
        HEARTBEAT_P = s.P;
        GRACE_G = s.G;
        QUARANTINE_Q = s.Q;
        VELOCITY_CAP = s.velocityCap;
        VELOCITY_WINDOW = s.velocityWindow;
        BASE_FEE = s.baseFeePips;
        SPEC_HASH = specH;
        MVP_TRIP_HASH = trip;
    }

    // =================================================================================================================
    // v4 hook callbacks
    // =================================================================================================================

    /// @inheritdoc BaseHook
    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
    }

    /// @dev One pool per hook, holding the token, with the spec's static fee (A-H10). tickSpacing is free.
    function _beforeInitialize(address, PoolKey calldata key, uint160) internal override returns (bytes4) {
        if (_core.poolInitialized) revert SpecMismatch();
        if (key.fee != BASE_FEE) revert SpecMismatch();
        if (Currency.unwrap(key.currency0) != TOKEN && Currency.unwrap(key.currency1) != TOKEN) revert SpecMismatch();
        _core.poolInitialized = true;
        return this.beforeInitialize.selector;
    }

    /// @dev Adds are allowed only while ACTIVE. No external read.
    function _beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        internal
        view
        override
        returns (bytes4)
    {
        State st = _core.state;
        if (st == State.ACTIVE) return this.beforeAddLiquidity.selector;
        if (st == State.EXIT_ONLY) revert PoolExitOnly();
        revert AddsPaused();
    }

    /// @dev The swap path: state, live fingerprint == active, then F7. Reads only hook storage and the token.
    function _beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        Core memory c = _core;
        if (c.state == State.QUARANTINED) revert PoolQuarantined();
        if (c.state == State.EXIT_ONLY) revert PoolExitOnly();
        (uint8 bad, bytes32[7] memory fh, bytes32 live) = _readLive(TOKEN, FIELD_MASK);
        if (bad != NONE) revert FieldUnreadable(bad);
        if (live != _activeSwapHash) _revertDrift(c, fh, live);

        uint256 supply = BoundedCall.readUint(TOKEN, _totalSupplyCall(), FieldIds.GETTER_GAS, FieldIds.F7);
        uint256 word = _bucket;
        (bool ok, uint256 minted, uint256 newWord) =
            LeakyBucket.observe(word, supply, VELOCITY_CAP, VELOCITY_WINDOW, block.timestamp);
        if (!ok) revert VelocityExceeded(minted, VELOCITY_CAP);
        if (newWord != word) _bucket = newWord;
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    // =================================================================================================================
    // poke / reopen (stage 2)
    // =================================================================================================================

    /// @notice Raised by `poke` and `reopen` until stage 2 of the implementation lands.
    error NotImplementedYet();

    /// @inheritdoc IBreakwaterHook
    function poke() external pure {
        revert NotImplementedYet();
    }

    /// @inheritdoc IBreakwaterHook
    function reopen() external pure {
        revert NotImplementedYet();
    }

    // =================================================================================================================
    // views
    // =================================================================================================================

    /// @inheritdoc IBreakwaterHook
    function status() external view returns (Status memory st) {
        Core memory c = _core;
        st.state = c.state;
        st.activeSwapHash = _activeSwapHash;
        st.activeTripHash = _activeTripHash;
        st.pendingSwapHash = _pendingSwapHash;
        st.pendingTripHash = _pendingTripHash;
        st.pendingFirstSeen = c.pendingFirstSeen;
        st.pendingLastSeen = c.pendingLastSeen;
        st.quarantinedAt = c.quarantinedAt;
        st.reopenedAt = _reopenedAt;
    }

    /// @inheritdoc IBreakwaterHook
    function liveSwapHash() external view returns (bytes32 live) {
        uint8 bad;
        (bad,, live) = _readLive(TOKEN, FIELD_MASK);
        if (bad != NONE) revert FieldUnreadable(bad);
    }

    /// @inheritdoc IBreakwaterHook
    function mode() external view returns (Mode) {
        return MODE;
    }

    /// @inheritdoc IBreakwaterHook
    function specHash() external view returns (bytes32) {
        return SPEC_HASH;
    }

    /// @inheritdoc IBreakwaterHook
    function isQuarantined() external view returns (bool) {
        State st = _core.state;
        return st == State.QUARANTINED || st == State.EXIT_ONLY;
    }

    // =================================================================================================================
    // internal: reads
    // =================================================================================================================

    /// @dev Swap-path revert for live != active (A-H1, A-H3): live == pending → NoticeNotElapsed before maturity,
    ///      PromotionRequired after; otherwise ControlDrift with the field hashes of the lowest differing field.
    function _revertDrift(Core memory c, bytes32[7] memory fh, bytes32 live) internal view {
        bytes32 pending = _pendingSwapHash;
        if (pending != bytes32(0) && live == pending) {
            uint256 due = uint256(c.pendingFirstSeen) + NOTICE_T;
            if (block.timestamp < due) revert NoticeNotElapsed(uint64(due - block.timestamp));
            revert PromotionRequired();
        }
        (uint8 field, bytes32 expected, bytes32 liveFh) = _firstDiff(fh);
        revert ControlDrift(field, expected, liveFh);
    }

    /// @dev Lowest field whose live hash differs from the active one. If none differs (impossible while the
    ///      swap hashes differ with eids = []), field 0xff with the swap hashes.
    function _firstDiff(bytes32[7] memory fh) internal view returns (uint8, bytes32, bytes32) {
        for (uint256 i; i < FieldIds.SWAP_FIELD_COUNT; ++i) {
            bytes32 a = _activeFh[i];
            if (a != fh[i]) return (uint8(i), a, fh[i]);
        }
        return (NONE, _activeSwapHash, FingerprintEncoding.swapHash(fh, new uint32[](0)));
    }

    /// @dev Live fh0..fh6 and swapHash of `token`. Never reverts on token data: `bad` names the first unreadable
    ///      field (NONE when all were read). Role sets above MAX_ROLE_MEMBERS in total are unreadable (P13): the
    ///      admin set alone above the cap is field 1, the total above the cap is field 2.
    function _readLive(address token, uint16 mask)
        internal
        view
        returns (uint8 bad, bytes32[7] memory fh, bytes32 live)
    {
        bool ok;
        if (mask & FieldIds.HAS_EPOCH != 0) {
            bytes32 epoch;
            (ok, epoch) = BoundedCall.tryReadWord(
                token, abi.encodeWithSelector(IControlEpoch.controlEpoch.selector), FieldIds.GETTER_GAS
            );
            if (!ok) return (FieldIds.F0, fh, bytes32(0));
            fh[0] = FingerprintEncoding.hashF0(uint256(epoch));
        }
        uint256 used;
        if (mask & FieldIds.ADMIN_OWNABLE != 0) {
            address owner_;
            (ok, owner_) = BoundedCall.tryReadAddress(
                token, abi.encodeWithSelector(ITokenReads.owner.selector), FieldIds.GETTER_GAS
            );
            if (!ok) return (FieldIds.F1, fh, bytes32(0));
            fh[1] = FingerprintEncoding.hashF1Owner(owner_);
        } else {
            address[] memory admins;
            (ok, admins) = _readRole(token, FieldIds.DEFAULT_ADMIN_ROLE, FieldIds.MAX_ROLE_MEMBERS);
            if (!ok) return (FieldIds.F1, fh, bytes32(0));
            used = admins.length;
            fh[1] = FingerprintEncoding.hashF1Admins(admins);
        }
        if (mask & FieldIds.HAS_MINTERS != 0) {
            address[] memory minters;
            (ok, minters) = _readRole(token, FieldIds.MINTER_ROLE, FieldIds.MAX_ROLE_MEMBERS - used);
            if (!ok) return (FieldIds.F2, fh, bytes32(0));
            fh[2] = FingerprintEncoding.hashF2(minters);
        }
        fh[4] = FingerprintEncoding.hashF4U0(token.codehash);
        live = FingerprintEncoding.swapHash(fh, new uint32[](0));
        bad = NONE;
    }

    /// @dev AccessControlEnumerable members of `role`, at most `budget` of them, else `ok = false`.
    function _readRole(address token, bytes32 role, uint256 budget)
        internal
        view
        returns (bool ok, address[] memory members)
    {
        bytes32 w;
        (ok, w) = BoundedCall.tryReadWord(
            token, abi.encodeWithSelector(ITokenReads.getRoleMemberCount.selector, role), FieldIds.GETTER_GAS
        );
        uint256 n = uint256(w);
        if (!ok || n > budget) return (false, members);
        members = new address[](n);
        for (uint256 i; i < n; ++i) {
            (ok, members[i]) = BoundedCall.tryReadAddress(
                token, abi.encodeWithSelector(ITokenReads.getRoleMember.selector, role, i), FieldIds.GETTER_GAS
            );
            if (!ok) return (false, members);
        }
    }

    function _totalSupplyCall() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(ITokenReads.totalSupply.selector);
    }

    // =================================================================================================================
    // internal: constructor checks
    // =================================================================================================================

    /// @dev V1–V14, the cut parameters (band, reopen fee, fee), C6 and C5. Pure: no external read (A-H17).
    ///      One `if` per rule so that each revert site names its rule.
    function _checkPure(FingerprintEncoding.SpecParams memory s, string[] memory labels) internal view {
        uint16 mask = s.fieldMask;
        bool hasOapp = mask & FieldIds.HAS_OAPP != 0;
        bool hasSafe = mask & FieldIds.HAS_SAFE != 0;
        bool hasCustody = mask & FieldIds.HAS_CUSTODY != 0;
        uint8 u = s.upgradeClass;

        if (mask & ~FieldIds.FIELD_MASK_ALL != 0) revert InvalidSpec(); // V1
        if (mask & FieldIds.ADMIN_OWNABLE != 0 && mask & FieldIds.HAS_MINTERS != 0) revert InvalidSpec(); // V2
        if (hasOapp) {
            if (s.eids.length == 0 || s.eids.length > FieldIds.MAX_EIDS) revert InvalidSpec(); // V3
        } else if (s.oapp != address(0) || s.endpoint != address(0) || s.eids.length != 0) {
            revert InvalidSpec(); // V3
        }
        if (!_strictlyAscending(s.eids)) revert InvalidSpec(); // V4
        if (!hasSafe && (s.safe != address(0) || s.pinnedCodehashes[2] != bytes32(0))) revert InvalidSpec(); // V5
        if (!_custodyOk(s, hasCustody)) revert InvalidSpec(); // V6
        if (u > FieldIds.U4) revert InvalidSpec(); // V7
        if ((u == FieldIds.U0 || u == FieldIds.U3) && (s.aux != address(0) || s.pinnedCodehashes[1] != bytes32(0))) {
            revert InvalidSpec(); // V7
        }
        if (!_modeOk(s)) revert InvalidSpec(); // V8
        if (uint256(s.Q) < uint256(s.T) + 2 * uint256(s.P) || s.velocityWindow == 0) revert InvalidSpec(); // V9
        if (s.manifestKeyHash != FieldIds.MANIFEST_KEY_HASH || s.fpVersion != FieldIds.FP_VERSION) {
            revert InvalidSpec(); // V10
        }
        if (s.T == 0 || s.P == 0) revert InvalidSpec(); // V11
        if (!_bindingsOk(s, hasSafe, hasOapp, hasCustody)) revert InvalidSpec(); // V12
        if (!_floorsOk(s)) revert InvalidSpec(); // V13
        if (s.velocityCap > LeakyBucket.LEVEL_MASK) revert InvalidSpec(); // V14
        // MVP cut parameters (Plan v3): no band, no reopen fee, the static fee.
        if (s.maxDropTicks != 0 || s.bandWindow != 0) revert InvalidSpec();
        if (s.reopenFeeStartPips != 0 || s.reopenDecaySecs != 0) revert InvalidSpec();
        if (s.baseFeePips != MVP_FEE) revert InvalidSpec();

        if (s.mode == uint8(Mode.MANAGED)) {
            (bool nameOk,, bytes32 node) = ManifestReader.encodeName(labels); // C6 (<= 3 labels) and C5
            if (!nameOk || node != s.ensNode) revert InvalidSpec();
        }
    }

    function _strictlyAscending(uint32[] memory eids) internal pure returns (bool) {
        for (uint256 i = 1; i < eids.length; ++i) {
            if (eids[i] <= eids[i - 1]) return false;
        }
        return true;
    }

    function _custodyOk(FingerprintEncoding.SpecParams memory s, bool hasCustody) internal pure returns (bool) {
        if (hasCustody) {
            return s.custody.length >= 1 && s.custody.length <= FieldIds.MAX_CUSTODY
                && s.custodyCaps.length == s.custody.length;
        }
        return s.custody.length == 0 && s.custodyCaps.length == 0 && s.custodyWindow == 0;
    }

    function _modeOk(FingerprintEncoding.SpecParams memory s) internal pure returns (bool) {
        if (s.mode == uint8(Mode.MANAGED)) return s.ensNode != bytes32(0) && s.rootRegistry != address(0);
        if (s.mode == uint8(Mode.SNAPSHOT)) return s.ensNode == bytes32(0) && s.rootRegistry == address(0);
        return false;
    }

    function _bindingsOk(FingerprintEncoding.SpecParams memory s, bool hasSafe, bool hasOapp, bool hasCustody)
        internal
        pure
        returns (bool)
    {
        if (s.token == address(0) || s.pinnedCodehashes[0] == bytes32(0)) return false;
        uint8 u = s.upgradeClass;
        if (
            (u == FieldIds.U1 || u == FieldIds.U2 || u == FieldIds.U4)
                && (s.aux == address(0) || s.pinnedCodehashes[1] == bytes32(0))
        ) return false;
        if (hasSafe && (s.safe == address(0) || s.pinnedCodehashes[2] == bytes32(0))) return false;
        if (hasOapp && (s.oapp == address(0) || s.endpoint == address(0))) return false;
        if (hasCustody) {
            if (s.custodyWindow == 0) return false;
            for (uint256 i; i < s.custody.length; ++i) {
                if (s.custody[i] == address(0)) return false;
            }
        }
        return true;
    }

    /// @dev V13 (P4). The floor depends on the chain the hook is deployed on (`block.chainid`), not on the spec's
    ///      `chainId` field, so a spec cannot claim the testnet floor on mainnet.
    function _floorsOk(FingerprintEncoding.SpecParams memory s) internal view returns (bool) {
        if (block.chainid == SEPOLIA || block.chainid == LOCAL) return s.T >= MIN_T_TESTNET;
        return s.T >= MIN_T && s.P >= MIN_P;
    }

    /// @dev C3 (P13): admins + minters <= MAX_ROLE_MEMBERS. C4 (P20): an AccessControl token with F2 masked must
    ///      have no MINTER_ROLE member. Both give UnsupportedToken; an unreadable count gives FieldUnreadable.
    function _checkRoleShape(address token, uint16 mask) internal view {
        if (mask & FieldIds.ADMIN_OWNABLE != 0) return;
        uint256 admins = BoundedCall.readUint(
            token,
            abi.encodeWithSelector(ITokenReads.getRoleMemberCount.selector, FieldIds.DEFAULT_ADMIN_ROLE),
            FieldIds.GETTER_GAS,
            FieldIds.F1
        );
        uint256 minters = BoundedCall.readUint(
            token,
            abi.encodeWithSelector(ITokenReads.getRoleMemberCount.selector, FieldIds.MINTER_ROLE),
            FieldIds.GETTER_GAS,
            FieldIds.F2
        );
        if (mask & FieldIds.HAS_MINTERS == 0) {
            if (minters != 0) revert UnsupportedToken(); // C4
        }
        uint256 cap = FieldIds.MAX_ROLE_MEMBERS;
        if (admins > cap || minters > cap || admins + minters > cap) revert UnsupportedToken(); // C3
    }
}
