// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {ProbeHook} from "./probe/ProbeHook.sol";

/// @notice M1 / X3 FEASIBILITY ONLY. Shows that v4-periphery HookMiner (pinned 7ebd04b, compiled here against
///         v4-core d153b04) finds a CREATE2 salt whose address carries exactly the Plan v3 core flags, and that
///         BaseHook accepts the mined address. The salt found here is for ProbeHook's init code and is NOT the
///         deploy salt: the real salt depends on the final BreakwaterHook init code and constructor args (M3).
contract HookMinerFeasibilityTest is Test {
    uint160 constant CORE_FLAGS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;
    /// @dev CREATE2 deployer proxy used by `forge script` (BUILD_PLAN Step 7 G3).
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    function test_X3_minedSaltDeploysWithExactCoreFlags() public {
        bytes memory args = abi.encode(IPoolManager(address(0xBEEF)));
        (address predicted, bytes32 salt) =
            HookMiner.find(address(this), CORE_FLAGS, type(ProbeHook).creationCode, args);
        assertEq(uint160(predicted) & Hooks.ALL_HOOK_MASK, CORE_FLAGS, "low 14 bits == core flags exactly");

        ProbeHook hook = new ProbeHook{salt: salt}(IPoolManager(address(0xBEEF)));
        assertEq(address(hook), predicted, "deployed at the mined address; BaseHook validation passed");
        assertTrue(Hooks.hasPermission(IHooks(address(hook)), Hooks.BEFORE_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(IHooks(address(hook)), Hooks.AFTER_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(IHooks(address(hook)), Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
    }

    function test_X3_saltExistsForCanonicalCreate2Deployer() public view {
        bytes memory args = abi.encode(IPoolManager(address(0xBEEF)));
        (address predicted,) = HookMiner.find(CREATE2_DEPLOYER, CORE_FLAGS, type(ProbeHook).creationCode, args);
        assertEq(uint160(predicted) & Hooks.ALL_HOOK_MASK, CORE_FLAGS);
    }
}
