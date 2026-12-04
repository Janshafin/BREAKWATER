// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title CreateTwinPools: a hookless pool and a protected pool with identical full-range liquidity.
/// @notice For `REPLAY=DOT|GALA`: both pools have fee 3000, tickSpacing 60, the same `sqrtPriceX96` and the same liquidity
///         (the pool shape of the replay tests). The protected pool uses the hook recorded by `DeployHook`, so run
///         `DeployHook` first. Liquidity is added through the PoolModifyLiquidityTest given by POOL_MODIFY_LIQUIDITY_TEST,
///         from the signer's balance (minted by `DeployReplays`, before the hooks existed).
contract CreateTwinPools is ReplayScriptBase {
    using PoolIdLibrary for PoolKey;

    function run() external {
        string memory replay = _replay();
        address token = _tokenAddress(replay);
        address usd = _dep("mockUSD");
        address hook = _dep(_eq(replay, "DOT") ? "hookDOT" : "hookGALA");
        (PoolKey memory kHookless, bool tokenIs0) = _poolKey(token, usd, address(0));
        (PoolKey memory kProtected,) = _poolKey(token, usd, hook);

        _create(token, usd, kHookless, kProtected, tokenIs0);

        console2.log("CreateTwinPools for", replay);
        console2.log("  token is currency0:", tokenIs0);
        console2.log("  hookless  pool id:");
        console2.logBytes32(PoolId.unwrap(kHookless.toId()));
        console2.log("  protected pool id:");
        console2.logBytes32(PoolId.unwrap(kProtected.toId()));
        _logReserves("  hookless ", kHookless, tokenIs0);
        _logReserves("  protected", kProtected, tokenIs0);
        _requireIdentical(kHookless, kProtected, tokenIs0);
        console2.log("  the two pools are identical (same fee, tickSpacing, price and liquidity)");
    }

    function _create(address token, address usd, PoolKey memory kHookless, PoolKey memory kProtected, bool tokenIs0)
        internal
    {
        IPoolManager manager = _manager();
        PoolModifyLiquidityTest modifyRouter = PoolModifyLiquidityTest(payable(_modifyLiquidityRouter()));
        require(
            address(modifyRouter.manager()) == address(manager),
            "POOL_MODIFY_LIQUIDITY_TEST belongs to another PoolManager"
        );
        uint160 sqrtPrice = _sqrtPrice(tokenIs0);
        ModifyLiquidityParams memory add = ModifyLiquidityParams({
            tickLower: TickMath.minUsableTick(TICK_SPACING),
            tickUpper: TickMath.maxUsableTick(TICK_SPACING),
            liquidityDelta: LIQUIDITY,
            salt: 0
        });

        vm.startBroadcast();
        IERC20(token).approve(address(modifyRouter), type(uint256).max);
        IERC20(usd).approve(address(modifyRouter), type(uint256).max);
        manager.initialize(kHookless, sqrtPrice);
        modifyRouter.modifyLiquidity(kHookless, add, "");
        manager.initialize(kProtected, sqrtPrice); // same sqrtPriceX96; the hook's beforeInitialize runs here
        modifyRouter.modifyLiquidity(kProtected, add, "");
        vm.stopBroadcast();
    }

    function _requireIdentical(PoolKey memory a, PoolKey memory b, bool tokenIs0) internal view {
        (uint256 ta, uint256 ua) = _reserves(a, tokenIs0);
        (uint256 tb, uint256 ub) = _reserves(b, tokenIs0);
        require(ta == tb && ua == ub, "the twin pools are not identical");
    }
}
