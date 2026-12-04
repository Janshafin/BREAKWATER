// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {MockUSD} from "src/replay/MockUSD.sol";
import {ReplayGALA} from "src/replay/ReplayGALA.sol";
import {ReplayGALAMinter} from "src/replay/ReplayGALAMinter.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

/// @title ReplayGALA, tested LOCALLY (twin pools, no network)
/// @notice The Gala pattern: a bulk mint by a minter that ALREADY holds the role. No role changes, so F1, F2 and F4
///         stay equal and only F7 (the supply-velocity cap) can see it. This is the opposite of ReplayDOT, where a
///         role change was the signal. A hookless pool and a protected pool (no HAS_EPOCH) have identical full-range
///         liquidity. The pool shape, price and funding are copied from ReplayDOT.t.sol (which is not edited).
/// @dev    `velocityCap` is 2% of the token reserve of the pool (Jan's default; Jan may change `CAP_PERCENT`), computed
///         here from the real pool and written into the spec at runtime. Everything else comes from config/gala.json.
contract ReplayGALATest is BreakwaterFixture {
    using PoolIdLibrary for PoolKey;

    uint256 internal constant CAP_PERCENT = 2;
    uint256 internal constant ATTACK_MULTIPLE = 5; // the above-cap attack mints 5 x cap
    uint256 internal constant POOL_TOKEN = 210_000e18; // funding per pool (about 196,000 rGALA go into the position)
    uint256 internal constant POOL_USD = 1_100_000e6;
    int256 internal constant LIQUIDITY = 4.4e17; // full range, as in ReplayDOT.t.sol
    int24 internal constant PRICE_TICK = 260_160; // |tick|, as in ReplayDOT.t.sol
    uint256 internal constant SMALL_SWAP = 100e18;

    MockUSD internal usd;
    ReplayGALA internal gala;
    ReplayGALAMinter internal minter; // the compromised key: a minter from the start

    PoolKey internal keyHookless;
    PoolKey internal keyProtected;
    bool internal galaIsCurrency0;
    int24 internal minTick;
    int24 internal maxTick;
    uint256 internal reserveToken0; // token reserve of the pools at the start
    uint256 internal reserveUsd0;
    uint256 internal cap; // 2% of reserveToken0
    uint256 internal window;

    // ------------------------------------------------------------------ setup
    function setUp() public {
        vm.warp(START_TS);
        deployFreshManagerAndRouters(); // manager, swapRouter (PoolSwapTest), modifyLiquidityRouter
        issuerAdmin = makeAddr("issuerAdmin");
        issuerMinter = makeAddr("issuerMinter");

        usd = new MockUSD();
        gala = new ReplayGALA(issuerAdmin, issuerMinter);
        minter = new ReplayGALAMinter(address(swapRouter), gala);
        // The compromised key is a minter FROM THE START: it is in the set the hook pins. No role changes afterwards.
        vm.prank(issuerAdmin);
        gala.grantRole(Ref.MINTER_ROLE, address(minter));

        // LP funding is minted BEFORE the hook exists, so it is part of its F7 checkpoint.
        vm.prank(issuerMinter);
        gala.mint(address(this), 2 * POOL_TOKEN + 10_000e18);
        usd.mint(address(this), 2 * POOL_USD + 100_000e6);
        gala.approve(address(modifyLiquidityRouter), type(uint256).max);
        gala.approve(address(swapRouter), type(uint256).max);
        usd.approve(address(modifyLiquidityRouter), type(uint256).max);
        usd.approve(address(swapRouter), type(uint256).max);

        galaIsCurrency0 = address(gala) < address(usd);
        (currency0, currency1) = galaIsCurrency0
            ? (Currency.wrap(address(gala)), Currency.wrap(address(usd)))
            : (Currency.wrap(address(usd)), Currency.wrap(address(gala)));
        minTick = TickMath.minUsableTick(TICK_SPACING);
        maxTick = TickMath.maxUsableTick(TICK_SPACING);
        uint160 sqrtPrice = TickMath.getSqrtPriceAtTick(galaIsCurrency0 ? -PRICE_TICK : PRICE_TICK);

        // The hookless pool fixes the reserve the cap is sized against.
        keyHookless = _key(IHooks(address(0)));
        _initPool(keyHookless, sqrtPrice);
        (reserveToken0, reserveUsd0) = _reserves(keyHookless);
        cap = reserveToken0 * CAP_PERCENT / 100;

        hook = _deployGalaHook(cap);
        keyProtected = _key(IHooks(address(hook)));
        _initPool(keyProtected, sqrtPrice); // same sqrtPriceX96 for both pools
    }

    function _key(IHooks hooks) internal view returns (PoolKey memory) {
        return PoolKey({currency0: currency0, currency1: currency1, fee: FEE, tickSpacing: TICK_SPACING, hooks: hooks});
    }

    function _initPool(PoolKey memory k, uint160 sqrtPrice) internal {
        manager.initialize(k, sqrtPrice);
        modifyLiquidityRouter.modifyLiquidity(
            k,
            ModifyLiquidityParams({tickLower: minTick, tickUpper: maxTick, liquidityDelta: LIQUIDITY, salt: 0}),
            ZERO_BYTES
        );
    }

    /// @dev The hook spec comes from config/gala.json; the token, its codehash and the cap are filled in here.
    function _deployGalaHook(uint256 velocityCap) internal returns (IBreakwaterHook) {
        string memory j = vm.readFile("config/gala.json");
        Ref.SpecParams memory s;
        s.chainId = vm.parseJsonUint(j, ".spec.chainId");
        s.rootRegistry = vm.parseJsonAddress(j, ".spec.rootRegistry");
        s.token = address(gala);
        s.T = uint64(vm.parseJsonUint(j, ".spec.T"));
        s.Q = uint64(vm.parseJsonUint(j, ".spec.Q"));
        s.P = uint64(vm.parseJsonUint(j, ".spec.P"));
        s.mode = uint8(vm.parseJsonUint(j, ".spec.mode"));
        s.upgradeClass = uint8(vm.parseJsonUint(j, ".spec.upgradeClass"));
        s.pinnedCodehashes[0] = address(gala).codehash;
        s.velocityCap = velocityCap;
        s.velocityWindow = uint64(vm.parseJsonUint(j, ".spec.velocityWindow"));
        window = s.velocityWindow;
        s.G = uint64(vm.parseJsonUint(j, ".spec.G"));
        s.baseFeePips = uint24(vm.parseJsonUint(j, ".spec.baseFeePips"));
        s.ensNode = vm.parseJsonBytes32(j, ".spec.ensNode");
        s.manifestKeyHash = vm.parseJsonBytes32(j, ".spec.manifestKeyHash");
        s.fpVersion = vm.parseJsonUint(j, ".spec.fpVersion");
        s.fieldMask = uint16(vm.parseJsonUint(j, ".spec.fieldMask")); // HAS_MINTERS only
        return _deployHook(s, new string[](0), ""); // the fixture's helper; SNAPSHOT mode needs no labels
    }

    // ------------------------------------------------------------------ helpers
    /// @dev Position reserves (rGALA, mUSD) of a full-range pool at its current price, without unclaimed fees.
    function _reserves(PoolKey memory k) internal view returns (uint256 tokenR, uint256 usdR) {
        PoolId id = k.toId();
        (uint160 sqrtP,,,) = StateLibrary.getSlot0(manager, id);
        uint128 liq = StateLibrary.getLiquidity(manager, id);
        uint256 a0 = SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(maxTick), liq, false);
        uint256 a1 = SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(minTick), sqrtP, liq, false);
        (tokenR, usdR) = galaIsCurrency0 ? (a0, a1) : (a1, a0);
    }

    function _swapAs(address who, PoolKey memory k, bool sellToken, uint256 amountIn) internal {
        bool zeroForOne = sellToken == galaIsCurrency0;
        vm.prank(who);
        swapRouter.swap(
            k,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    function _attack(PoolKey memory k, uint256 amount) internal returns (bool ok, bytes memory ret) {
        (ok, ret) = address(minter).call(abi.encodeCall(ReplayGALAMinter.mintAndDump, (amount, k)));
    }

    /// @dev External so that `abi.decode` can slice calldata. Decodes ERC-7751 `WrappedError(target, selector, reason, details)`.
    function unwrap(bytes calldata data)
        external
        pure
        returns (bytes4 outer, address target, bytes4 sel, bytes memory reason, bytes memory details)
    {
        outer = bytes4(data[:4]);
        (target, sel, reason, details) = abi.decode(data[4:], (address, bytes4, bytes, bytes));
    }

    /// @dev Decodes a revert and asserts it is a PoolManager `WrappedError` from the hook's `beforeSwap` carrying
    ///      `VelocityExceeded(minted, cap)`; asserts it is NOT `ControlDrift`; returns the decoded numbers.
    function _expectVelocityExceeded(bytes memory ret, uint256 minted, uint256 capWanted)
        internal
        view
        returns (uint256 movedOut, uint256 capOut)
    {
        (bytes4 outer, address target, bytes4 sel, bytes memory reason, bytes memory details) = this.unwrap(ret);
        assertEq(outer, CustomRevert.WrappedError.selector, "outer error is not the PoolManager WrappedError");
        assertEq(target, address(hook), "wrapped target is not the hook");
        assertEq(sel, IHooks.beforeSwap.selector, "wrapped selector is not beforeSwap");
        assertEq(details, abi.encodeWithSelector(Hooks.HookCallFailed.selector), "details are not HookCallFailed()");
        bytes4 innerSel = bytes4(reason);
        assertTrue(innerSel != IBreakwaterHook.ControlDrift.selector, "inner error must NOT be ControlDrift");
        assertEq(innerSel, IBreakwaterHook.VelocityExceeded.selector, "inner error is not VelocityExceeded");
        bytes memory body = new bytes(reason.length - 4);
        for (uint256 i; i < body.length; ++i) {
            body[i] = reason[i + 4];
        }
        (movedOut, capOut) = abi.decode(body, (uint256, uint256));
        console2.log("  WrappedError target (hook):", target);
        console2.log("  wrapped selector (beforeSwap):");
        console2.logBytes4(sel);
        console2.log("  inner error: VelocityExceeded, moved =", movedOut);
        console2.log("  cap                                 =", capOut);
        assertEq(movedOut, minted, "VelocityExceeded moved");
        assertEq(capOut, capWanted, "VelocityExceeded cap");
    }

    function _logReserves(string memory label, PoolKey memory k) internal view {
        (uint256 d, uint256 u) = _reserves(k);
        console2.log(label);
        console2.log("  rGALA reserve (raw, 18 decimals):", d);
        console2.log("  mUSD reserve (raw, 6 decimals):  ", u);
    }

    // ------------------------------------------------------------------ the setup is what the task says
    function test_setup_twinPoolsAreIdenticalAndTheMinterIsAlreadyPinned() public view {
        (uint256 d0, uint256 u0) = _reserves(keyHookless);
        (uint256 d1, uint256 u1) = _reserves(keyProtected);
        assertTrue(d0 > 0 && u0 > 0);
        assertEq(d0, d1);
        assertEq(u0, u1);
        (uint160 p0,,,) = StateLibrary.getSlot0(manager, keyHookless.toId());
        (uint160 p1,,,) = StateLibrary.getSlot0(manager, keyProtected.toId());
        assertEq(p0, p1, "same sqrtPriceX96");
        assertEq(address(keyHookless.hooks), address(0));
        assertEq(keyHookless.fee, keyProtected.fee);
        assertEq(keyHookless.tickSpacing, keyProtected.tickSpacing);
        assertEq(keyProtected.fee, 3000);
        assertEq(keyProtected.tickSpacing, 60);
        // The constructor's C1 walk accepted the plain U0 token (deploying the hook in setUp proves it).
        assertEq(uint8(hook.status().state), uint8(IBreakwaterHook.State.ACTIVE));
        // The attacker is ALREADY in the minter set the hook pinned: live == active, nothing for F1/F2/F4 to see.
        assertTrue(gala.hasRole(Ref.MINTER_ROLE, address(minter)), "the compromised key must be a minter");
        assertEq(gala.getRoleMemberCount(Ref.MINTER_ROLE), 2);
        assertEq(gala.getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), 1);
        assertEq(hook.liveSwapHash(), hook.status().activeSwapHash, "the control plane is unchanged");
        // The cap is 2% of the token reserve of the pool.
        assertEq(cap, reserveToken0 * 2 / 100);
        console2.log("rGALA reserve of each pool (raw, 18 decimals):", reserveToken0);
        console2.log("mUSD reserve of each pool (raw, 6 decimals):  ", reserveUsd0);
        console2.log("velocityCap = 2% of the token reserve (raw):  ", cap);
        console2.log("velocityWindow (s):                           ", window);
    }

    /// @notice Control: a normal small swap succeeds on both pools, so a later revert is the hook and not the setup.
    function test_control_smallSwapsSucceedOnBothPools() public {
        PoolKey[2] memory keys = [keyHookless, keyProtected];
        for (uint256 i; i < keys.length; ++i) {
            uint256 usdBefore = usd.balanceOf(address(this));
            uint256 tokBefore = gala.balanceOf(address(this));
            _swapAs(address(this), keys[i], true, SMALL_SWAP); // sell rGALA
            assertGt(usd.balanceOf(address(this)), usdBefore, "no mUSD received");
            assertEq(gala.balanceOf(address(this)), tokBefore - SMALL_SWAP);
            _swapAs(address(this), keys[i], false, 100e6); // buy rGALA with 100 mUSD
        }
    }

    // ------------------------------------------------------------------ hookless pool: the attack works
    function test_attack_hooklessPoolIsDrained_aboveCap() public {
        uint256 amount = ATTACK_MULTIPLE * cap;
        (uint256 tokR0, uint256 usdR0) = _reserves(keyHookless);
        _logReserves("HOOKLESS pool, reserves BEFORE the attack", keyHookless);
        (bool ok,) = _attack(keyHookless, amount);
        assertTrue(ok, "the attack must succeed on the hookless pool");
        _logReserves("HOOKLESS pool, reserves AFTER the attack", keyHookless);
        (uint256 tokR1, uint256 usdR1) = _reserves(keyHookless);
        uint256 taken = usd.balanceOf(address(minter));
        console2.log("rGALA minted by the minter (raw, 5 x cap):", amount);
        console2.log("minter mUSD received (raw, 6 decimals):   ", taken);
        console2.log("share of the pool's mUSD reserve taken, in basis points:", taken * 10_000 / usdR0);
        assertGt(taken, 0);
        assertApproxEqAbs(usdR1, usdR0 - taken, usdR0 / 1000, "reserve did not fall by the payout");
        assertGt(tokR1, tokR0, "rGALA reserve did not rise");
        // No role ever changed.
        assertEq(gala.getRoleMemberCount(Ref.MINTER_ROLE), 2);
        assertEq(gala.getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), 1);
    }

    // ------------------------------------------------------------------ protected pool: F7 catches the 5 x cap mint
    function test_attack_protectedPoolRevertsVelocityExceeded_aboveCap() public {
        uint256 amount = ATTACK_MULTIPLE * cap;
        (uint256 tokR, uint256 usdR) = _reserves(keyProtected);
        uint256 supply = gala.totalSupply();
        _logReserves("PROTECTED pool, reserves BEFORE", keyProtected);

        (bool ok, bytes memory ret) = _attack(keyProtected, amount);
        assertFalse(ok, "the attack must revert on the protected pool");
        console2.log("revert data (raw):");
        console2.logBytes(ret);
        _expectVelocityExceeded(ret, amount, cap); // moved = the whole mint, cap = velocityCap
        _logReserves("PROTECTED pool, reserves AFTER the reverted attack", keyProtected);

        // The whole transaction rolled back.
        (uint256 tokR1, uint256 usdR1) = _reserves(keyProtected);
        assertEq(tokR1, tokR, "rGALA reserve moved");
        assertEq(usdR1, usdR, "mUSD reserve moved");
        assertEq(gala.totalSupply(), supply, "the mint survived");
        assertEq(gala.balanceOf(address(minter)), 0, "the minter holds rGALA");
        assertEq(usd.balanceOf(address(minter)), 0, "the minter was paid");
        assertEq(gala.getRoleMemberCount(Ref.MINTER_ROLE), 2);
        assertEq(gala.getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), 1);
        assertEq(uint8(hook.status().state), uint8(IBreakwaterHook.State.ACTIVE));
    }

    // ------------------------------------------------------------------ at the cap: bounded, NOT blocked
    /// @notice DOCUMENTED LIMIT (docs/interfaces.md section 11, P7: "bounded, not blocked"). A mint of exactly the cap
    ///         is inside the F7 budget, so the hook lets the swap through. F8 is not in the core hook. This is NOT a
    ///         catch: the attacker is paid.
    function test_attack_protectedPoolAllowsAMintOfExactlyTheCap() public {
        (, uint256 usdR0) = _reserves(keyProtected);
        (bool ok,) = _attack(keyProtected, cap);
        assertTrue(ok, "a mint of exactly the cap is inside the F7 budget");
        uint256 taken = usd.balanceOf(address(minter));
        console2.log("Mint of exactly the cap (raw rGALA):", cap);
        console2.log("  swap succeeded, mUSD received (raw):", taken);
        console2.log("  share of the mUSD reserve, basis points:", taken * 10_000 / usdR0);
        assertGt(taken, 0, "the minter was paid");
        assertEq(uint8(hook.status().state), uint8(IBreakwaterHook.State.ACTIVE), "the pool is still ACTIVE");
    }

    // ------------------------------------------------------------------ the cap is per window
    /// @notice The F7 budget refills: inside one window a second exactly-cap mint is refused, and after the window the
    ///         same mint succeeds again (so the total over many windows is not bounded).
    function test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow() public {
        (, uint256 usdStart) = _reserves(keyProtected);
        (bool ok1,) = _attack(keyProtected, cap);
        assertTrue(ok1, "window 1: exactly the cap");
        uint256 taken1 = usd.balanceOf(address(minter));
        console2.log("Window 1, mint of exactly the cap: mUSD received (raw):", taken1);
        console2.log("  basis points of the mUSD reserve at the start:", taken1 * 10_000 / usdStart);

        // Same window: the bucket is full, so a second exactly-cap mint is refused.
        (bool okSame, bytes memory retSame) = _attack(keyProtected, cap);
        assertFalse(okSame, "inside the window the second mint must be refused");
        console2.log("Same window, a second mint of exactly the cap: reverted, revert data (raw):");
        console2.logBytes(retSame);
        _expectVelocityExceeded(retSame, 2 * cap, cap);

        // After the window: the same mint succeeds again.
        vm.warp(_now() + window);
        (, uint256 usdBefore2) = _reserves(keyProtected);
        (bool ok2,) = _attack(keyProtected, cap);
        assertTrue(ok2, "window 2: exactly the cap succeeds again");
        uint256 taken2 = usd.balanceOf(address(minter)) - taken1;
        console2.log("Window 2 (after warping the window), mint of exactly the cap: mUSD received (raw):", taken2);
        console2.log("  basis points of the mUSD reserve at the start of window 2:", taken2 * 10_000 / usdBefore2);
        console2.log("  basis points of the ORIGINAL mUSD reserve:", taken2 * 10_000 / usdStart);
        console2.log(
            "  total over the two windows, basis points of the original reserve:", (taken1 + taken2) * 10_000 / usdStart
        );
        assertGt(taken2, 0);
    }

    // ------------------------------------------------------------------ LP exit
    /// @notice After a reverted attack, removing liquidity from the protected pool still works (the hook has no remove
    ///         permission, and `vm.expectCall` proves it is not called).
    function test_lpExit_stillWorksAfterTheRevertedAttack() public {
        (bool ok,) = _attack(keyProtected, ATTACK_MULTIPLE * cap);
        assertFalse(ok);
        uint256 tokBefore = gala.balanceOf(address(this));
        uint256 usdBefore = usd.balanceOf(address(this));
        (uint256 tokR, uint256 usdR) = _reserves(keyProtected);
        vm.expectCall(address(hook), "", 0);
        modifyLiquidityRouter.modifyLiquidity(
            keyProtected,
            ModifyLiquidityParams({tickLower: minTick, tickUpper: maxTick, liquidityDelta: -LIQUIDITY, salt: 0}),
            ZERO_BYTES
        );
        uint256 tokOut = gala.balanceOf(address(this)) - tokBefore;
        uint256 usdOut = usd.balanceOf(address(this)) - usdBefore;
        console2.log("LP exit after the reverted attack: rGALA returned (raw):", tokOut);
        console2.log("LP exit after the reverted attack: mUSD returned (raw):", usdOut);
        assertApproxEqAbs(tokOut, tokR, 2, "all rGALA came back");
        assertApproxEqAbs(usdOut, usdR, 2, "all mUSD came back");
    }
}
