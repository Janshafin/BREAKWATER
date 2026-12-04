// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {PoolHandler} from "./handlers/PoolHandler.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

/// @title Breakwater invariants (M4) — TA §12, BUILD_PLAN Step 21, Plan v3 §J "Invariants"
/// @notice Skeleton: setUp deploys the full fixture, so today the whole suite fails at setUp with
///         "M3: BreakwaterHook not implemented". TA §12 items 5 (price band, F8 variant only) and 6 (pending expiry)
///         are not asserted here; item 6 is covered by HookStateMachine SM02.
contract BreakwaterInvariantsPendingTest is BreakwaterFixture {
    PoolHandler internal handler;

    function setUp() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);

        handler = new PoolHandler(
            PoolHandler.Config({
                hook: hook,
                swapRouter: swapRouter,
                lpRouter: PoolModifyLiquidityTest(address(modifyLiquidityRouter)),
                key: key,
                token: token,
                paired: pairedCurrency,
                tokenIsCurrency0: tokenIsCurrency0,
                resolver: resolver,
                ensNode: ensNode,
                specHash: _specHash(),
                issuerAdmin: issuerAdmin,
                issuerMinter: issuerMinter,
                fieldMask: spec.fieldMask,
                upgradeClass: spec.upgradeClass,
                aux: spec.aux,
                T: T,
                P: P,
                velocityCap: VELOCITY_CAP,
                tickLower: TICK_LOWER,
                tickUpper: TICK_UPPER
            })
        );
        IERC20(token).transfer(address(handler), 2_000_000e18);
        IERC20(Currency.unwrap(pairedCurrency)).transfer(address(handler), 1e30);

        // M3 (stage 2, item 5): two guided scenarios so that I2-I4 see promotions, quarantines and reopens.
        bytes4[] memory selectors = new bytes4[](13);
        selectors[11] = PoolHandler.scenarioPromotion.selector;
        selectors[12] = PoolHandler.scenarioReopen.selector;
        selectors[0] = PoolHandler.swap.selector;
        selectors[1] = PoolHandler.addLiquidity.selector;
        selectors[2] = PoolHandler.removeLiquidity.selector;
        selectors[3] = PoolHandler.poke.selector;
        selectors[4] = PoolHandler.reopen.selector;
        selectors[5] = PoolHandler.warp.selector;
        selectors[6] = PoolHandler.publish.selector;
        selectors[7] = PoolHandler.grantMinter.selector;
        selectors[8] = PoolHandler.revokeMinter.selector;
        selectors[9] = PoolHandler.mint.selector;
        selectors[10] = PoolHandler.removeLiquidity.selector; // removals weighted x2
        targetContract(address(handler));
        targetSelector(StdInvariant.FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    /// @notice I1 (MUST-1.1): removeLiquidity never reverts because of the hook.
    function invariant_M4_I1_removalNeverBlocked() public view {
        assertFalse(handler.ghostRemovalBlocked(), string(handler.ghostRemovalRevert()));
    }

    /// @notice I2: no swap succeeds while live matches neither ACTIVE nor a matured PENDING.
    function invariant_M4_I2_noSwapUnlessLiveMatchesActiveOrMaturedPending() public view {
        assertFalse(handler.ghostIllegalSwap());
    }

    /// @notice I3: EXIT_ONLY is absorbing.
    function invariant_M4_I3_exitOnlyIsAbsorbing() public view {
        assertFalse(handler.ghostLeftExitOnly());
        if (handler.ghostExitOnlySeen()) {
            assertEq(uint8(hook.status().state), uint8(IBreakwaterHook.State.EXIT_ONLY));
        }
    }

    /// @notice I4: activation is never before firstSeen + T, and only ever promotes the pending slot.
    function invariant_M4_I4_activationNeverBeforeFirstSeenPlusT() public view {
        assertFalse(handler.ghostEarlyActivation());
        assertFalse(handler.ghostActivationNotFromPending());
    }
}
