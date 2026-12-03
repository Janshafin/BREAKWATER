// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {ExitRouter} from "../mocks/Actors.sol";
import {MockPausableAccessControlToken} from "../mocks/MockTokens.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IERC20Minimal} from "@uniswap/v4-core/src/interfaces/external/IERC20Minimal.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title LP exit is never blocked by the hook (Plan v3 §B Correction A, §J A1–A4)
/// @notice "Breakwater never blocks liquidity removal through its hook. Actual withdrawal remains subject to the
///         underlying token's transfer restrictions." A4 (LP agent WITHDRAW_FAILED reporting) is a vitest test in
///         the agents package, not a Foundry test — see README.
contract HookLpExitPendingTest is BreakwaterFixture {
    int256 internal constant SLICE = LP_LIQUIDITY / 10;

    function _removeSliceAndCollect(string memory where) internal {
        (uint256 tokenBefore, uint256 pairedBefore) = _balances();
        _removeLiquidity(SLICE);
        (uint256 tokenAfter, uint256 pairedAfter) = _balances();
        assertGt(tokenAfter, tokenBefore, string.concat("A1: no token back in ", where));
        assertGt(pairedAfter, pairedBefore, string.concat("A1: no paired asset back in ", where));
        _pokePosition(); // zero-delta (fee collection) is routed as a removal too
    }

    /// @notice A1: removal (and zero-delta) succeeds in ACTIVE, PENDING, QUARANTINED and EXIT_ONLY.
    function test_M4_A1_removalWorksInEveryState() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _swapSellToken();
        _swap(false, SWAP_AMOUNT); // accrue fees so zero-delta has something to collect

        _assertState(IBreakwaterHook.State.ACTIVE);
        _removeSliceAndCollect("ACTIVE");

        _announceNewMinter();
        _removeSliceAndCollect("PENDING");

        _warpBy(100);
        _grantMinter(newMinter); // premature change -> drift
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint256 tq = _now();
        _removeSliceAndCollect("QUARANTINED");

        vm.warp(tq + Q);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        _removeSliceAndCollect("EXIT_ONLY");
        _removeLiquidity(LP_LIQUIDITY - 4 * SLICE); // everything that is left
    }

    /// @notice A2 (ACTIVE): the hook is never called during removal or zero-delta (no remove permission bits).
    function test_M3_A2_hookNeverCalledDuringRemovalActive() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        assertFalse(Hooks.hasPermission(IHooks(address(hook)), Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
        assertFalse(Hooks.hasPermission(IHooks(address(hook)), Hooks.AFTER_REMOVE_LIQUIDITY_FLAG));
        vm.expectCall(address(hook), "", 0);
        _removeLiquidity(SLICE);
        _pokePosition();
        _removeLiquidity(LP_LIQUIDITY - SLICE);
    }

    /// @notice A2 (EXIT_ONLY): same proof once the pool is frozen for swaps and adds.
    function test_M4_A2b_hookNeverCalledDuringRemovalExitOnly() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        uint64 tq = _quarantineByUnannouncedMinter();
        vm.warp(uint256(tq) + Q);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        vm.expectCall(address(hook), "", 0);
        _pokePosition();
        _removeLiquidity(LP_LIQUIDITY);
    }

    /// @notice A3: a paused token makes DECREASE + TAKE_PAIR revert inside the TOKEN (documented limitation, not
    ///         the hook); DECREASE + TAKE(paired) + CLEAR(token) still recovers the paired asset.
    function test_M3_A3_pausedTokenClearPathRecoversPairedAsset() public {
        _setUpPool(TokenKind.PAUSABLE, MANAGED);
        ExitRouter exit = new ExitRouter(manager);
        IERC20(token).approve(address(exit), type(uint256).max);
        IERC20(Currency.unwrap(pairedCurrency)).approve(address(exit), type(uint256).max);
        bytes32 salt = bytes32(uint256(7));
        exit.add(
            key,
            ModifyLiquidityParams({tickLower: TICK_LOWER, tickUpper: TICK_UPPER, liquidityDelta: SLICE, salt: salt})
        );

        vm.prank(issuerAdmin);
        MockPausableAccessControlToken(token).pause();
        ModifyLiquidityParams memory out =
            ModifyLiquidityParams({tickLower: TICK_LOWER, tickUpper: TICK_UPPER, liquidityDelta: -SLICE, salt: salt});

        vm.expectRevert(
            abi.encodeWithSelector(
                CustomRevert.WrappedError.selector,
                token, // the TOKEN reverted, not the hook
                IERC20Minimal.transfer.selector,
                abi.encodeWithSelector(Pausable.EnforcedPause.selector),
                abi.encodeWithSelector(CurrencyLibrary.ERC20TransferFailed.selector)
            )
        );
        exit.removeTakeBoth(key, out);

        (, uint256 pairedBefore) = _balances();
        BalanceDelta d = exit.exitForfeitToken(key, out, Currency.wrap(token));
        (, uint256 pairedAfter) = _balances();
        int128 pairedDelta = tokenIsCurrency0 ? d.amount1() : d.amount0();
        assertGt(pairedDelta, 0, "A3: nothing to recover");
        assertEq(pairedAfter - pairedBefore, uint256(uint128(pairedDelta)), "A3: paired asset not recovered");
    }
}
