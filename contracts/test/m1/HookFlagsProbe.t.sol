// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {ProbeHook} from "./probe/ProbeHook.sol";

/// @notice M1 / X2: BaseHook compiles and validates the Plan v3 three-flag permission set.
///         X3 (mining the real deploy salt) is NOT covered: the salt depends on the final hook init code (M3).
contract HookFlagsProbeTest is Test {
    uint160 constant CORE_FLAGS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;

    function test_coreFlagBitsMatchPlanV3() public pure {
        assertEq(uint256(CORE_FLAGS), 0x2000 | 0x0800 | 0x0080);
    }

    function test_baseHookAcceptsExactCoreFlagAddress() public {
        address target = address(uint160(0x4444000000000000000000000000000000000000) | CORE_FLAGS);
        deployCodeTo("ProbeHook.sol:ProbeHook", abi.encode(IPoolManager(address(0xBEEF))), target);
        assertTrue(Hooks.hasPermission(IHooks(target), Hooks.BEFORE_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(IHooks(target), Hooks.AFTER_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(IHooks(target), Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
    }

    /// @dev Runs the constructor directly at `target` (no forge-std wrapper) so the exact revert data is checked:
    ///      deployCodeTo would replace it with a generic "Failed to create runtime bytecode" string.
    function test_baseHookRejectsAddressWithExtraAfterSwapBit() public {
        address target =
            address(uint160(0x4444000000000000000000000000000000000000) | CORE_FLAGS | Hooks.AFTER_SWAP_FLAG);
        vm.etch(target, abi.encodePacked(type(ProbeHook).creationCode, abi.encode(IPoolManager(address(0xBEEF)))));
        (bool ok, bytes memory ret) = target.call("");
        assertFalse(ok, "constructor must revert");
        assertEq(ret, abi.encodeWithSelector(Hooks.HookAddressNotValid.selector, target), "exact revert data");
    }
}
