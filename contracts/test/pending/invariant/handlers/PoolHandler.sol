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
        int256 l = int256(bound(seed, 1e18, 100_000e18));
        try c.lpRouter.modifyLiquidity(c.key, _params(l), "") {
            ghostLiquidity += l;
        } catch {}
        _observe();
    }

    /// @notice Invariant 1: with a normal token, removal never reverts (the hook has no remove permission).
    function removeLiquidity(uint256 seed) external {
        if (ghostLiquidity == 0) return;
        int256 l = int256(bound(seed, 0, uint256(ghostLiquidity))); // 0 = zero-delta fee collection
        try c.lpRouter.modifyLiquidity(c.key, _params(-l), "") {
            ghostLiquidity -= l;
        } catch (bytes memory err) {
            ghostRemovalBlocked = true;
            ghostRemovalRevert = err;
        }
        _observe();
    }

    function poke() external {
        IBreakwaterHook.Status memory before = c.hook.status();
        try c.hook.poke() {} catch {}
        _checkActivation(before);
        _observe();
    }

    function reopen() external {
        IBreakwaterHook.Status memory before = c.hook.status();
        try c.hook.reopen() {} catch {}
        _checkActivation(before);
        _observe();
    }

    function warp(uint256 seed) external {
        vm.warp(vm.getBlockTimestamp() + bound(seed, 1, 400));
        _observe();
    }

    /// @notice Issuer writes: 0 = active, 1 = live, 2 = live + a candidate minter, 3 = garbage, 4 = empty.
    function publish(uint8 choice, uint8 who) external {
        choice = uint8(bound(choice, 0, 4));
        string memory value;
        if (choice == 0) value = _manifest(c.hook.status().activeSwapHash);
        else if (choice == 1) value = _manifest(_liveSwapHash());
        else if (choice == 2) value = _manifest(_swapHashWithExtraMinter(candidates[who % 3]));
        else if (choice == 3) value = "bw1:0xgarbage";
        c.resolver.setText(c.ensNode, Ref.MANIFEST_KEY, value);
    }

    function grantMinter(uint8 who) external {
        vm.prank(c.issuerAdmin);
        IAccessControl(c.token).grantRole(Ref.MINTER_ROLE, candidates[who % 3]);
    }

    function revokeMinter(uint8 who) external {
        vm.prank(c.issuerAdmin);
        IAccessControl(c.token).revokeRole(Ref.MINTER_ROLE, candidates[who % 3]);
    }

    function mint(uint256 seed) external {
        vm.prank(c.issuerMinter);
        IMintable(c.token).mint(address(this), bound(seed, 1, 2 * c.velocityCap));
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
