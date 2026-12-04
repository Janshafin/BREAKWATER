// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {CommonBase} from "forge-std/Base.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Ref, LiveRef} from "../../utils/Ref.sol";
import {MockEnsResolver} from "../../mocks/MockENS.sol";
import {IMintable} from "../../mocks/MockTokens.sol";

/// @title PoolHandler — invariant handler for TA §12 / BUILD_PLAN Step 21 (M4)
/// @notice Drives swap, add, remove, poke, reopen, warp, manifest writes, control writes and mints against one
///         protected pool, and records violations in ghost flags that BreakwaterInvariants asserts.
///         Live fingerprints come from the reference encoder (Ref/LiveRef), never from the hook under test.
contract PoolHandler is CommonBase, StdUtils {
    struct Config {
        IBreakwaterHook hook;
        PoolSwapTest swapRouter;
        PoolModifyLiquidityTest lpRouter;
        PoolKey key;
        address token;
        Currency paired;
        bool tokenIsCurrency0;
        MockEnsResolver resolver;
        bytes32 ensNode;
        bytes32 specHash;
        address issuerAdmin;
        address issuerMinter;
        uint16 fieldMask;
        uint8 upgradeClass;
        address aux;
        uint64 T;
        uint64 P;
        uint256 velocityCap;
        int24 tickLower;
        int24 tickUpper;
    }

    /// @notice Smallest non-zero liquidity the handler removes (approved harness fix, jan 2026-12-04; see
    ///         docs/evidence/m3/expectation-changes.md). `PoolModifyLiquidityTest` asserts a non-zero delta on every
    ///         removal, but the pool rounds a removal's amounts DOWN, so removing a few wei of liquidity gives deltas
    ///         of exactly (0, 0) and the router panics (`Panic(1)`) with no hook call involved. In this fixture
    ///         (range -6000..6000 around price 1) 1e12 liquidity returns about 2.6e11 wei of each token, so the delta
    ///         is never zero. Any other removal revert, and any hook call on a removal, still fails I1.
    uint256 internal constant REMOVAL_FLOOR = 1e12;

    Config internal c;
    address[3] internal candidates;
    bytes32 internal immutable salt;

    // ------------------------------------------------------------------ ghosts
    int256 public ghostLiquidity;
    bool public ghostRemovalBlocked;
    bytes public ghostRemovalRevert;
    bool public ghostIllegalSwap;
    bool public ghostExitOnlySeen;
    bool public ghostLeftExitOnly;
    bool public ghostEarlyActivation;
    bool public ghostActivationNotFromPending;
    uint256 public swapsOk;
    uint256 public swapsReverted;

    // ------------------------------------------------------------------ coverage counters (stage 2, item 5)
    // calls: every call of the handler action; reverts: calls whose inner pool or hook call reverted.
    uint256 public swapCalls;
    uint256 public addCalls;
    uint256 public addReverts;
    uint256 public removeCalls;
    uint256 public removeDustSkips; // removals skipped under REMOVAL_FLOOR (not counted as reverts)
    uint256 public removeReverts; // any removal revert: also sets ghostRemovalBlocked
    uint256 public pokeCalls;
    uint256 public pokeReverts;
    uint256 public reopenCalls;
    uint256 public reopenReverts;
    uint256 public reopenOk; // successful reopens (QUARANTINED -> ACTIVE)
    uint256 public activations; // promotions (active hash changed through poke)
    uint256 public warpCalls;
    uint256 public publishCalls;
    uint256 public grantCalls;
    uint256 public revokeCalls;
    uint256 public mintCalls;
    uint256 public promotionScenarios; // scenarioPromotion runs that got past the preconditions
    uint256 public reopenScenarios; // scenarioReopen runs that got past the preconditions
    // states reached by the run (set by `_observe`, which every action calls)
    bool public ghostPendingSeen;
    bool public ghostQuarantinedSeen;

    constructor(Config memory cfg) {
        c = cfg;
        salt = bytes32(uint256(uint160(address(this))));
        candidates = [address(0xA11CE), address(0xB0B), address(0xCA401)];
        IERC20(cfg.token).approve(address(cfg.swapRouter), type(uint256).max);
        IERC20(cfg.token).approve(address(cfg.lpRouter), type(uint256).max);
        IERC20(Currency.unwrap(cfg.paired)).approve(address(cfg.swapRouter), type(uint256).max);
        IERC20(Currency.unwrap(cfg.paired)).approve(address(cfg.lpRouter), type(uint256).max);
    }

    // ------------------------------------------------------------------ actions
    function swap(bool sellToken, uint256 amountSeed) external {
        uint256 amount = bound(amountSeed, 1e15, 10_000e18);
        swapCalls++;
        bool allowed = _swapAllowed();
        bool zeroForOne = sellToken == c.tokenIsCurrency0;
        try c.swapRouter
            .swap(
                c.key,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(amount),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
                ""
            ) {
            swapsOk++;
            if (!allowed) ghostIllegalSwap = true;
        } catch {
            swapsReverted++;
        }
        _observe();
    }

    function addLiquidity(uint256 seed) external {
        addCalls++;
        int256 l = int256(bound(seed, 1e18, 100_000e18));
        try c.lpRouter.modifyLiquidity(c.key, _params(l), "") {
            ghostLiquidity += l;
        } catch {
            addReverts++;
        }
        _observe();
    }

    /// @notice Invariant 1: with a normal token, removal never reverts (the hook has no remove permission).
    function removeLiquidity(uint256 seed) external {
        if (ghostLiquidity == 0) return;
        removeCalls++;
        int256 l = int256(bound(seed, 0, uint256(ghostLiquidity))); // 0 = zero-delta fee collection
        if (l != 0 && uint256(l) < REMOVAL_FLOOR) {
            removeDustSkips++; // see REMOVAL_FLOOR
            return;
        }
        try c.lpRouter.modifyLiquidity(c.key, _params(-l), "") {
            ghostLiquidity -= l;
        } catch (bytes memory err) {
            removeReverts++;
            ghostRemovalBlocked = true;
            ghostRemovalRevert = err;
        }
        _observe();
    }

    function poke() external {
        pokeCalls++;
        IBreakwaterHook.Status memory before = c.hook.status();
        try c.hook.poke() {}
        catch {
            pokeReverts++;
        }
        _checkActivation(before);
        _observe();
    }

    function reopen() external {
        reopenCalls++;
        IBreakwaterHook.Status memory before = c.hook.status();
        try c.hook.reopen() {
            if (before.state == IBreakwaterHook.State.QUARANTINED) reopenOk++;
        } catch {
            reopenReverts++;
        }
        _checkActivation(before);
        _observe();
    }

    function warp(uint256 seed) external {
        warpCalls++;
        vm.warp(vm.getBlockTimestamp() + bound(seed, 1, 400));
        _observe();
    }

    /// @notice Issuer writes: 0 = active, 1 = live, 2 = live + a candidate minter, 3 = garbage, 4 = empty.
    function publish(uint8 choice, uint8 who) external {
        publishCalls++;
        choice = uint8(bound(choice, 0, 4));
        string memory value;
        if (choice == 0) value = _manifest(c.hook.status().activeSwapHash);
        else if (choice == 1) value = _manifest(_liveSwapHash());
        else if (choice == 2) value = _manifest(_swapHashWithExtraMinter(candidates[who % 3]));
        else if (choice == 3) value = "bw1:0xgarbage";
        c.resolver.setText(c.ensNode, Ref.MANIFEST_KEY, value);
    }

    function grantMinter(uint8 who) external {
        grantCalls++;
        vm.prank(c.issuerAdmin);
        IAccessControl(c.token).grantRole(Ref.MINTER_ROLE, candidates[who % 3]);
    }

    function revokeMinter(uint8 who) external {
        revokeCalls++;
        vm.prank(c.issuerAdmin);
        IAccessControl(c.token).revokeRole(Ref.MINTER_ROLE, candidates[who % 3]);
    }

    function mint(uint256 seed) external {
        mintCalls++;
        vm.prank(c.issuerMinter);
        IMintable(c.token).mint(address(this), bound(seed, 1, 2 * c.velocityCap));
    }

    // ------------------------------------------------------------------ guided scenarios (stage 2, item 5)
    // Random single actions almost never produce the multi-step flows the invariants need (announce, heartbeat to T,
    // execute, promote or reopen). These two scenarios walk those flows with randomised branches, then end in the same
    // ghost checks as every other action. They drive only public entry points of the hook.

    /// @notice ACTIVE -> announce live+candidate -> heartbeat to T -> (maybe) execute the change -> poke.
    ///         Branch bits of `seed`: bit0 execute the change (else leave it unexecuted), bit1 execute one P early,
    ///         bit2 let the heartbeat lapse once before T.
    function scenarioPromotion(uint8 who, uint256 seed) external {
        if (c.hook.status().state != IBreakwaterHook.State.ACTIVE) return;
        address cand = candidates[who % 3];
        if (IAccessControl(c.token).hasRole(Ref.MINTER_ROLE, cand)) return;
        promotionScenarios++;
        c.resolver.setText(c.ensNode, Ref.MANIFEST_KEY, _manifest(_swapHashWithExtraMinter(cand)));
        _pokeObserved();
        uint256 due = uint256(c.hook.status().pendingFirstSeen) + c.T;
        if (seed & 4 != 0) _warpOnly(c.P + 1);
        _heartbeatTo(seed & 2 != 0 ? due - c.P : due);
        if (seed & 1 != 0) {
            vm.prank(c.issuerAdmin);
            IAccessControl(c.token).grantRole(Ref.MINTER_ROLE, cand);
        }
        if (vm.getBlockTimestamp() < due) _warpOnly(due - vm.getBlockTimestamp());
        _pokeObserved();
        _observe();
    }

    /// @notice ACTIVE -> unannounced grant -> QUARANTINED -> issuer acknowledges live -> heartbeat to T -> reopen.
    ///         Branch bits of `seed`: bit0 skip the reopen call, bit1 reopen one P early, bit2 let the heartbeat lapse
    ///         once before T.
    function scenarioReopen(uint8 who, uint256 seed) external {
        if (c.hook.status().state != IBreakwaterHook.State.ACTIVE) return;
        address cand = candidates[who % 3];
        if (IAccessControl(c.token).hasRole(Ref.MINTER_ROLE, cand)) return;
        reopenScenarios++;
        vm.prank(c.issuerAdmin);
        IAccessControl(c.token).grantRole(Ref.MINTER_ROLE, cand);
        _pokeObserved(); // QUARANTINED
        _warpOnly(10);
        c.resolver.setText(c.ensNode, Ref.MANIFEST_KEY, _manifest(_liveSwapHash()));
        _pokeObserved(); // acknowledged: pending == live
        uint256 due = uint256(c.hook.status().pendingFirstSeen) + c.T;
        if (seed & 4 != 0) _warpOnly(c.P + 1);
        _heartbeatTo(seed & 2 != 0 ? due - c.P : due);
        if (vm.getBlockTimestamp() < due) _warpOnly(due - vm.getBlockTimestamp());
        if (seed & 1 == 0) {
            IBreakwaterHook.Status memory before = c.hook.status();
            reopenCalls++;
            try c.hook.reopen() {
                if (before.state == IBreakwaterHook.State.QUARANTINED) reopenOk++;
            } catch {
                reopenReverts++;
            }
            _checkActivation(before);
        }
        _observe();
    }

    function _warpOnly(uint256 dt) internal {
        warpCalls++;
        vm.warp(vm.getBlockTimestamp() + dt);
    }

    /// @dev Pokes every <= P seconds until `target`, the last poke landing on it (like the fixture's heartbeat).
    function _heartbeatTo(uint256 target) internal {
        while (vm.getBlockTimestamp() + c.P < target) {
            _warpOnly(c.P);
            _pokeObserved();
        }
        if (vm.getBlockTimestamp() < target) {
            _warpOnly(target - vm.getBlockTimestamp());
            _pokeObserved();
        }
    }

    function _pokeObserved() internal {
        pokeCalls++;
        IBreakwaterHook.Status memory before = c.hook.status();
        try c.hook.poke() {}
        catch {
            pokeReverts++;
        }
        _checkActivation(before);
        _observe();
    }

    // ------------------------------------------------------------------ bookkeeping
    function _swapAllowed() internal view returns (bool) {
        bytes32 live = _liveSwapHash();
        IBreakwaterHook.Status memory st = c.hook.status();
        uint256 nowTs = vm.getBlockTimestamp();
        bool matured = st.pendingSwapHash != bytes32(0) && nowTs >= uint256(st.pendingFirstSeen) + c.T
            && nowTs - st.pendingLastSeen <= c.P;
        // TA §12 (looser than Plan v3, which never lets a swap pass on a pending match).
        return live == st.activeSwapHash || (matured && live == st.pendingSwapHash);
    }

    /// @notice Invariant 4: every activation is a promotion of the pending slot, never before firstSeen + T.
    function _checkActivation(IBreakwaterHook.Status memory before) internal {
        IBreakwaterHook.Status memory afterSt = c.hook.status();
        if (afterSt.activeSwapHash == before.activeSwapHash) return;
        activations++;
        if (before.pendingSwapHash == bytes32(0) || afterSt.activeSwapHash != before.pendingSwapHash) {
            ghostActivationNotFromPending = true;
        } else if (vm.getBlockTimestamp() < uint256(before.pendingFirstSeen) + c.T) {
            ghostEarlyActivation = true;
        }
    }

    /// @notice Invariant 3: once EXIT_ONLY, always EXIT_ONLY.
    function _observe() internal {
        IBreakwaterHook.State s = c.hook.status().state;
        if (ghostExitOnlySeen && s != IBreakwaterHook.State.EXIT_ONLY) ghostLeftExitOnly = true;
        if (s == IBreakwaterHook.State.EXIT_ONLY) ghostExitOnlySeen = true;
        if (s == IBreakwaterHook.State.PENDING) ghostPendingSeen = true;
        if (s == IBreakwaterHook.State.QUARANTINED) ghostQuarantinedSeen = true;
    }

    function _params(int256 delta) internal view returns (ModifyLiquidityParams memory) {
        return
            ModifyLiquidityParams({tickLower: c.tickLower, tickUpper: c.tickUpper, liquidityDelta: delta, salt: salt});
    }

    function _liveSwapHash() internal view returns (bytes32) {
        return LiveRef.swapHash(c.token, c.fieldMask, c.upgradeClass, c.aux);
    }

    function _swapHashWithExtraMinter(address extra) internal view returns (bytes32) {
        bytes32[7] memory fh = LiveRef.fieldHashes(c.token, c.fieldMask, c.upgradeClass, c.aux);
        address[] memory m = LiveRef.roleMembers(c.token, Ref.MINTER_ROLE);
        address[] memory m2 = new address[](m.length + 1);
        for (uint256 i = 0; i < m.length; i++) {
            m2[i] = m[i];
        }
        m2[m.length] = extra;
        fh[2] = Ref.fhAddressSet(m2);
        return Ref.swapHashMvp(fh);
    }

    function _manifest(bytes32 swapHash) internal view returns (string memory) {
        return Ref.manifest(swapHash, Ref.tripHashMvp(), c.specHash);
    }
}
