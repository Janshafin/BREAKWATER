// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

/// @title ProbeHook (M1 compile probe for risk X2; NOT product code, never deployed to a network)
/// @notice Proves that OZ uniswap-hooks v1.1.1 `BaseHook` and v4-core `StateLibrary` compile together
///         with the pinned commits on solc 0.8.26 / cancun, and that BaseHook's constructor accepts an
///         address carrying exactly the Plan v3 core permission set
///         beforeInitialize | beforeAddLiquidity | beforeSwap (no afterSwap, no return-delta flags).
contract ProbeHook is BaseHook {
    using StateLibrary for IPoolManager;

    constructor(IPoolManager pm) BaseHook(pm) {}

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
    }
}
