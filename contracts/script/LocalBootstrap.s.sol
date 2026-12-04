// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title LocalBootstrap: LOCAL DRY-RUN ONLY. Never run this against a public network.
/// @notice A plain local anvil has no Uniswap v4. This script deploys the v4-core `PoolManager`, `PoolSwapTest` and
///         `PoolModifyLiquidityTest` from `lib/` (the same contracts the tests compile) so that the real deploy scripts can
///         be rehearsed. It refuses to run on any chain id other than 31337. The contracts are imported HERE, from `script/`:
///         nothing is imported into `src/`. On a public network the PoolManager and the test routers come from the official
///         Uniswap v4 deployments page and are given to the other scripts through POOL_MANAGER, POOL_SWAP_TEST and
///         POOL_MODIFY_LIQUIDITY_TEST.
/// @dev    The v4-core PoolManager built with this repo's compiler settings is 26,947 bytes, above the 24,576-byte EIP-170
///         limit, so the local anvil must run with `--disable-code-size-limit` (and this script with the same flag).
contract LocalBootstrap is ReplayScriptBase {
    function run() external {
        require(
            block.chainid == 31337,
            "LocalBootstrap: local chain 31337 only. Use the official Uniswap v4 deployments elsewhere."
        );
        vm.startBroadcast();
        PoolManager manager = new PoolManager(address(0));
        PoolSwapTest swapTest = new PoolSwapTest(manager);
        PoolModifyLiquidityTest modifyTest = new PoolModifyLiquidityTest(manager);
        vm.stopBroadcast();

        console2.log("LOCAL BOOTSTRAP (chain 31337 only)");
        console2.log("POOL_MANAGER=", address(manager));
        console2.log("POOL_SWAP_TEST=", address(swapTest));
        console2.log("POOL_MODIFY_LIQUIDITY_TEST=", address(modifyTest));
        _setDep("poolManager", address(manager));
        _setDep("poolSwapTest", address(swapTest));
        _setDep("poolModifyLiquidityTest", address(modifyTest));
    }
}
