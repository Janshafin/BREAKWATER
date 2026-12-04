// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReplayGALA} from "./ReplayGALA.sol";

/// @dev The one function of Uniswap's deployed `PoolSwapTest` router that the minter calls. Declared here from its ABI
///      so that no source of that (UNLICENSED) contract is copied or imported into `src/` (same as `ReplayDOTAttacker`).
interface IGalaSwapRouter {
    struct TestSettings {
        bool takeClaims;
        bool settleUsingBurn;
    }

    function swap(PoolKey memory key, SwapParams memory params, TestSettings memory testSettings, bytes memory hookData)
        external
        payable
        returns (BalanceDelta delta);
}

/// @title ReplayGALAMinter
/// @notice TEST-ONLY. Models the compromised minter key of the GALA pattern: it already holds `MINTER_ROLE` (granted
///         before the hook pinned the control plane), so no role changes during the attack. Everything happens in ONE
///         transaction: mint `amount` to itself, then swap all of it for the paired asset through the swap router given
///         to the constructor (Plan v3: call the deployed router, never copy it).
contract ReplayGALAMinter {
    /// @dev TickMath.MIN_SQRT_PRICE + 1 and MAX_SQRT_PRICE - 1: "no price limit".
    uint160 internal constant MIN_PRICE_LIMIT = 4295128739 + 1;
    uint160 internal constant MAX_PRICE_LIMIT = 1461446703485210103287273052203988822378723970342 - 1;

    IGalaSwapRouter public immutable router;
    ReplayGALA public immutable gala;

    constructor(address router_, ReplayGALA gala_) {
        router = IGalaSwapRouter(router_);
        gala = gala_;
    }

    /// @notice Mint `amount` rGALA to this contract and swap all of it for the paired asset.
    /// @return out The amount of the paired asset received.
    function mintAndDump(uint256 amount, PoolKey calldata key) external returns (uint256 out) {
        gala.mint(address(this), amount); // the minter role is already held: no role change anywhere

        bool galaIsCurrency0 = Currency.unwrap(key.currency0) == address(gala);
        IERC20 paired = IERC20(Currency.unwrap(galaIsCurrency0 ? key.currency1 : key.currency0));
        uint256 before = paired.balanceOf(address(this));
        require(gala.approve(address(router), type(uint256).max), "approve failed");
        BalanceDelta delta = router.swap(
            key,
            SwapParams({
                zeroForOne: galaIsCurrency0,
                // forge-lint: disable-next-line(unsafe-typecast)
                amountSpecified: -int256(amount), // test-chosen amounts are far below 2^255
                sqrtPriceLimitX96: galaIsCurrency0 ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
            }),
            IGalaSwapRouter.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        delta; // the paired-asset amount is read from the balance instead
        out = paired.balanceOf(address(this)) - before;
    }
}
