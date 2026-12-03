// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title G3ProbeHookBase (M2 gate G3 probe; SPIKE code, NOT product code, never deployed to a network)
/// @notice Minimal OZ uniswap-hooks v1.1.1 `BaseHook` whose callbacks do nothing but count, so a pool can be
///         initialised, funded and traded through it. BaseHook's constructor runs `validateHookAddress`, so a
///         probe only deploys at an address whose low 14 bits equal its permission set exactly.
abstract contract G3ProbeHookBase is BaseHook {
    /// @notice Number of beforeInitialize callbacks seen.
    uint256 public beforeInitializeCount;
    /// @notice Number of beforeAddLiquidity callbacks seen.
    uint256 public beforeAddLiquidityCount;
    /// @notice Number of beforeSwap callbacks seen.
    uint256 public beforeSwapCount;

    constructor(IPoolManager pm) BaseHook(pm) {}

    function _beforeInitialize(address, PoolKey calldata, uint160) internal override returns (bytes4) {
        ++beforeInitializeCount;
        return this.beforeInitialize.selector;
    }

    function _beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        internal
        override
        returns (bytes4)
    {
        ++beforeAddLiquidityCount;
        return this.beforeAddLiquidity.selector;
    }

    function _beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        ++beforeSwapCount;
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }
}

/// @title G3ProbeHook3: the Plan v3 core permission set
/// @notice beforeInitialize | beforeAddLiquidity | beforeSwap, and nothing else (no afterSwap, no return deltas).
contract G3ProbeHook3 is G3ProbeHookBase {
    constructor(IPoolManager pm) G3ProbeHookBase(pm) {}

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
    }
}

/// @title G3ProbeHook4: the BUILD_PLAN Step 7 directive permission set
/// @notice beforeInitialize | beforeAddLiquidity | beforeSwap | afterSwap, and nothing else (no return deltas).
contract G3ProbeHook4 is G3ProbeHookBase {
    /// @notice Number of afterSwap callbacks seen.
    uint256 public afterSwapCount;

    constructor(IPoolManager pm) G3ProbeHookBase(pm) {}

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
    }

    function _afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        ++afterSwapCount;
        return (this.afterSwap.selector, 0);
    }
}
