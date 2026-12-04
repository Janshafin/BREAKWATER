// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {MockUSD} from "src/replay/MockUSD.sol";
import {ReplayDOT} from "src/replay/ReplayDOT.sol";
import {FlawedGateway} from "src/replay/FlawedGateway.sol";
import {ReplayDOTAttacker} from "src/replay/ReplayDOTAttacker.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title F7 cap versus pool depth (docs/replays.md, ReplayDOT open question 1), LOCAL, REPORT ONLY
/// @notice A copy of the relevant ReplayDOT setup (test/integration/ReplayDOT.t.sol is not edited; config/dot.json is
///         not edited). The Replay 1b attack (restore before the swap) mints EXACTLY the cap against a hook WITHOUT
///         HAS_EPOCH (`variants.noEpoch`), with `velocityCap` overridden in this test to about 1%, 2%, 5% and 10% of the
///         pool's rDOT reserve. Logs the share of the pool's mUSD taken, in basis points. Asserted only that each attack
///         went through (bounded, not blocked: P7) and that the four pools started identical.
contract ReplayDOTCapDepthTest is BreakwaterFixture {
    using PoolIdLibrary for PoolKey;

    // Same pool shape as ReplayDOT.t.sol.
    uint256 internal constant POOL_DOT = 210_000e18;
    uint256 internal constant POOL_USD = 1_100_000e6;
    int256 internal constant LIQUIDITY = 4.4e17;
    int24 internal constant PRICE_TICK = 260_160;
    uint256[4] internal PCT = [uint256(1), 2, 5, 10]; // the four cap settings, % of the rDOT reserve

    MockUSD internal usd;
    ReplayDOT internal dot;
    FlawedGateway internal gateway;
    ReplayDOTAttacker internal dotAttacker;
    bool internal dotIsCurrency0;
    int24 internal minTick;
    int24 internal maxTick;
    uint160 internal sqrtPrice;

    uint256 internal reserveDot; // rDOT reserve of every pool (measured on the hookless pool)
    uint256 internal reserveUsd;
    uint256[4] internal caps;
    PoolKey[4] internal keys;

    function setUp() public {
        vm.warp(START_TS);
        deployFreshManagerAndRouters();
        issuerAdmin = makeAddr("issuerAdmin");
        issuerMinter = makeAddr("issuerMinter");
        usd = new MockUSD();
        dot = new ReplayDOT(issuerAdmin, issuerMinter);
        gateway = new FlawedGateway(dot);
        vm.prank(issuerAdmin);
        dot.grantRole(Ref.DEFAULT_ADMIN_ROLE, address(gateway));
        dotAttacker = new ReplayDOTAttacker(address(swapRouter), dot, gateway);

        // LP funding for five pools, minted BEFORE the hooks exist (part of their F7 checkpoint).
        vm.prank(issuerMinter);
        dot.mint(address(this), 5 * POOL_DOT);
        usd.mint(address(this), 5 * POOL_USD);
        dot.approve(address(modifyLiquidityRouter), type(uint256).max);
        usd.approve(address(modifyLiquidityRouter), type(uint256).max);

        dotIsCurrency0 = address(dot) < address(usd);
        (currency0, currency1) = dotIsCurrency0
            ? (Currency.wrap(address(dot)), Currency.wrap(address(usd)))
            : (Currency.wrap(address(usd)), Currency.wrap(address(dot)));
        minTick = TickMath.minUsableTick(TICK_SPACING);
        maxTick = TickMath.maxUsableTick(TICK_SPACING);
        sqrtPrice = TickMath.getSqrtPriceAtTick(dotIsCurrency0 ? -PRICE_TICK : PRICE_TICK);

        // The hookless pool fixes the reserve the caps are sized against.
        PoolKey memory hookless = _key(IHooks(address(0)));
        _initPool(hookless);
        (reserveDot, reserveUsd) = _reserves(hookless);
        for (uint256 i; i < 4; ++i) {
            caps[i] = reserveDot * PCT[i] / 100;
            keys[i] = _key(IHooks(address(_deployDotHook(caps[i]))));
            _initPool(keys[i]);
        }
    }

    function _key(IHooks hooks) internal view returns (PoolKey memory) {
        return PoolKey({currency0: currency0, currency1: currency1, fee: FEE, tickSpacing: TICK_SPACING, hooks: hooks});
    }

    function _initPool(PoolKey memory k) internal {
        manager.initialize(k, sqrtPrice);
        modifyLiquidityRouter.modifyLiquidity(
            k, ModifyLiquidityParams({tickLower: minTick, tickUpper: maxTick, liquidityDelta: LIQUIDITY, salt: 0}), ""
        );
    }

    /// @dev config/dot.json `variants.noEpoch` (fieldMask 4), with `velocityCap` = `cap` (overridden here only).
    function _deployDotHook(uint256 cap) internal returns (IBreakwaterHook) {
        string memory j = vm.readFile("config/dot.json");
        Ref.SpecParams memory s;
        s.chainId = vm.parseJsonUint(j, ".spec.chainId");
        s.rootRegistry = vm.parseJsonAddress(j, ".spec.rootRegistry");
        s.token = address(dot);
        s.T = uint64(vm.parseJsonUint(j, ".spec.T"));
        s.Q = uint64(vm.parseJsonUint(j, ".spec.Q"));
        s.P = uint64(vm.parseJsonUint(j, ".spec.P"));
        s.mode = uint8(vm.parseJsonUint(j, ".spec.mode"));
        s.upgradeClass = uint8(vm.parseJsonUint(j, ".spec.upgradeClass"));
        s.pinnedCodehashes[0] = address(dot).codehash;
        s.velocityCap = cap;
        s.velocityWindow = uint64(vm.parseJsonUint(j, ".spec.velocityWindow"));
        s.G = uint64(vm.parseJsonUint(j, ".spec.G"));
        s.baseFeePips = uint24(vm.parseJsonUint(j, ".spec.baseFeePips"));
        s.ensNode = vm.parseJsonBytes32(j, ".spec.ensNode");
        s.manifestKeyHash = vm.parseJsonBytes32(j, ".spec.manifestKeyHash");
        s.fpVersion = vm.parseJsonUint(j, ".spec.fpVersion");
        s.fieldMask = uint16(vm.parseJsonUint(j, ".variants.noEpoch.fieldMask"));
        return _deployHook(s, new string[](0), "");
    }

    /// @dev Position reserves (rDOT, mUSD) of a full-range pool at its current price, without unclaimed fees.
    function _reserves(PoolKey memory k) internal view returns (uint256 dotR, uint256 usdR) {
        (uint160 sqrtP,,,) = StateLibrary.getSlot0(manager, k.toId());
        uint128 liq = StateLibrary.getLiquidity(manager, k.toId());
        uint256 a0 = SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(maxTick), liq, false);
        uint256 a1 = SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(minTick), sqrtP, liq, false);
        (dotR, usdR) = dotIsCurrency0 ? (a0, a1) : (a1, a0);
    }

    function test_capDepth_restoreBeforeSwapAtExactlyTheCap_logOnly() public {
        console2.log("CAPDEPTH|pool rDOT reserve (raw, 18 dec)", reserveDot);
        console2.log("CAPDEPTH|pool mUSD reserve (raw, 6 dec)", reserveUsd);
        for (uint256 i; i < 4; ++i) {
            (uint256 d, uint256 u) = _reserves(keys[i]);
            assertEq(d, reserveDot, "pools start identical (rDOT)");
            assertEq(u, reserveUsd, "pools start identical (mUSD)");
            uint256 snap = vm.snapshotState();
            (bool ok,) = address(dotAttacker).call(abi.encodeCall(ReplayDOTAttacker.runRestore, (keys[i], caps[i])));
            assertTrue(ok, "a restore-before-swap mint of exactly the cap goes through (bounded, not blocked)");
            uint256 taken = usd.balanceOf(address(dotAttacker));
            string memory l = string.concat("CAPDEPTH|cap=", vm.toString(PCT[i]), "% of the rDOT reserve");
            console2.log(string.concat(l, "|velocityCap (raw rDOT)"), caps[i]);
            console2.log(string.concat(l, "|mUSD taken (raw)"), taken);
            console2.log(string.concat(l, "|bps of the mUSD reserve"), taken * 10_000 / reserveUsd);
            vm.revertToState(snap);
        }
    }
}
