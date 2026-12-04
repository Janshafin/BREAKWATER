// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {MockUSD} from "src/replay/MockUSD.sol";
import {ReplayDOT} from "src/replay/ReplayDOT.sol";
import {FlawedGateway} from "src/replay/FlawedGateway.sol";
import {ReplayDOTAttacker} from "src/replay/ReplayDOTAttacker.sol";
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

/// @title ReplayDOT, tested LOCALLY (twin pools, no network)
/// @notice A hookless pool and protected pools with identical full-range liquidity. The dotAttacker forges an admin
///         through a flawed gateway, mints, and swaps in ONE transaction. Swap router: the v4-core test router that
///         the fixtures already deploy (the dotAttacker takes the router address as a constructor argument).
/// @dev    Two protected pools exist because the hook reports the LOWEST differing field and the token's
///         `controlEpoch` (F0) moves on every role change: with HAS_EPOCH set, the forged grant is reported as field 0.
///         The pool whose hook has no HAS_EPOCH shows the field-1 (ADMIN_SET) revert on its own. See docs/replays.md.
contract ReplayDOTTest is BreakwaterFixture {
    using PoolIdLibrary for PoolKey;

    uint256 internal constant ATTACK_MINT = 5_000_000e18; // 5x the F7 cap: the dotAttacker mints "a large amount"
    uint256 internal constant POOL_DOT = 210_000e18; // funding per pool (about 200,000 rDOT go into the position)
    uint256 internal constant POOL_USD = 1_100_000e6;
    int256 internal constant LIQUIDITY = 4.4e17; // full range: about 200,000 rDOT against 980,000 mUSD at the price below
    int24 internal constant PRICE_TICK = 260_160; // |tick|: about 5.07 mUSD per rDOT in raw units (18 vs 6 decimals)
    uint256 internal constant SMALL_SWAP = 100e18;

    MockUSD internal usd;
    ReplayDOT internal dot;
    FlawedGateway internal gateway;
    ReplayDOTAttacker internal dotAttacker;

    IBreakwaterHook internal hookF1; // spec without HAS_EPOCH (variants.noEpoch): shows the field-1 revert
    IBreakwaterHook internal hookF0; // spec as in config/dot.json (HAS_EPOCH | HAS_MINTERS)
    PoolKey internal keyHookless;
    PoolKey internal keyF1;
    PoolKey internal keyF0;
    bool internal dotIsCurrency0;
    int24 internal minTick;
    int24 internal maxTick;

    // ------------------------------------------------------------------ setup
    function setUp() public {
        vm.warp(START_TS);
        deployFreshManagerAndRouters(); // manager, swapRouter (PoolSwapTest), modifyLiquidityRouter
        issuerAdmin = makeAddr("issuerAdmin");
        issuerMinter = makeAddr("issuerMinter");

        usd = new MockUSD();
        dot = new ReplayDOT(issuerAdmin, issuerMinter);
        gateway = new FlawedGateway(dot);
        vm.prank(issuerAdmin);
        dot.grantRole(Ref.DEFAULT_ADMIN_ROLE, address(gateway)); // two admins (issuerAdmin, gateway) and one minter
        dotAttacker = new ReplayDOTAttacker(address(swapRouter), dot, gateway);

        // LP funding is minted BEFORE the hooks exist, so it is part of their F7 checkpoint.
        vm.startPrank(issuerMinter);
        dot.mint(address(this), 3 * POOL_DOT + 10_000e18);
        vm.stopPrank();
        usd.mint(address(this), 3 * POOL_USD + 100_000e6);
        dot.approve(address(modifyLiquidityRouter), type(uint256).max);
        dot.approve(address(swapRouter), type(uint256).max);
        usd.approve(address(modifyLiquidityRouter), type(uint256).max);
        usd.approve(address(swapRouter), type(uint256).max);

        dotIsCurrency0 = address(dot) < address(usd);
        (currency0, currency1) = dotIsCurrency0
            ? (Currency.wrap(address(dot)), Currency.wrap(address(usd)))
            : (Currency.wrap(address(usd)), Currency.wrap(address(dot)));
        minTick = TickMath.minUsableTick(TICK_SPACING);
        maxTick = TickMath.maxUsableTick(TICK_SPACING);

        hookF1 = _deployDotHook(true);
        hookF0 = _deployDotHook(false);

        keyHookless = _key(IHooks(address(0)));
        keyF1 = _key(IHooks(address(hookF1)));
        keyF0 = _key(IHooks(address(hookF0)));
        uint160 sqrtPrice = TickMath.getSqrtPriceAtTick(dotIsCurrency0 ? -PRICE_TICK : PRICE_TICK);
        PoolKey[3] memory keys = [keyHookless, keyF1, keyF0];
        for (uint256 i; i < keys.length; ++i) {
            manager.initialize(keys[i], sqrtPrice); // same sqrtPriceX96 for all three
            modifyLiquidityRouter.modifyLiquidity(
                keys[i],
                ModifyLiquidityParams({tickLower: minTick, tickUpper: maxTick, liquidityDelta: LIQUIDITY, salt: 0}),
                ZERO_BYTES
            );
        }
    }

    function _key(IHooks hooks) internal view returns (PoolKey memory) {
        return PoolKey({currency0: currency0, currency1: currency1, fee: FEE, tickSpacing: TICK_SPACING, hooks: hooks});
    }

    /// @dev The hook spec comes from config/dot.json; the token and its codehash are filled in here.
    function _deployDotHook(bool withoutEpoch) internal returns (IBreakwaterHook) {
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
        s.velocityCap = vm.parseJsonUint(j, ".spec.velocityCap");
        s.velocityWindow = uint64(vm.parseJsonUint(j, ".spec.velocityWindow"));
        s.G = uint64(vm.parseJsonUint(j, ".spec.G"));
        s.baseFeePips = uint24(vm.parseJsonUint(j, ".spec.baseFeePips"));
        s.ensNode = vm.parseJsonBytes32(j, ".spec.ensNode");
        s.manifestKeyHash = vm.parseJsonBytes32(j, ".spec.manifestKeyHash");
        s.fpVersion = vm.parseJsonUint(j, ".spec.fpVersion");
        s.fieldMask = uint16(vm.parseJsonUint(j, withoutEpoch ? ".variants.noEpoch.fieldMask" : ".spec.fieldMask"));
        return _deployHook(s, new string[](0), ""); // the fixture's helper; SNAPSHOT mode needs no labels
    }

    // ------------------------------------------------------------------ helpers
    /// @dev Position reserves (rDOT, mUSD) of a full-range pool at its current price, without unclaimed fees.
    function _reserves(PoolKey memory k) internal view returns (uint256 dotR, uint256 usdR) {
        PoolId id = k.toId();
        (uint160 sqrtP,,,) = StateLibrary.getSlot0(manager, id);
        uint128 liq = StateLibrary.getLiquidity(manager, id);
        uint256 a0 = SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(maxTick), liq, false);
        uint256 a1 = SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(minTick), sqrtP, liq, false);
        (dotR, usdR) = dotIsCurrency0 ? (a0, a1) : (a1, a0);
    }

    function _swapAs(address who, PoolKey memory k, bool sellDot, uint256 amountIn) internal {
        bool zeroForOne = sellDot == dotIsCurrency0;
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

    function _attack(PoolKey memory k, uint256 amount, bool restore) internal returns (bool ok, bytes memory ret) {
        bytes memory data = restore
            ? abi.encodeCall(ReplayDOTAttacker.runRestore, (k, amount))
            : abi.encodeCall(ReplayDOTAttacker.run, (k, amount));
        (ok, ret) = address(dotAttacker).call(data);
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

    /// @dev Decodes a revert and asserts it is a PoolManager `WrappedError` from `hook`'s `beforeSwap` carrying
    ///      `ControlDrift(field, expected, live)`; returns the decoded inner values.
    function _expectControlDrift(bytes memory ret, address hook, uint8 field, bytes32 expected, bytes32 live)
        internal
        view
    {
        (bytes4 outer, address target, bytes4 sel, bytes memory reason, bytes memory details) = this.unwrap(ret);
        assertEq(outer, CustomRevert.WrappedError.selector, "outer error is not the PoolManager WrappedError");
        assertEq(target, hook, "wrapped target is not the hook");
        assertEq(sel, IHooks.beforeSwap.selector, "wrapped selector is not beforeSwap");
        assertEq(details, abi.encodeWithSelector(Hooks.HookCallFailed.selector), "details are not HookCallFailed()");
        bytes4 innerSel = bytes4(reason);
        assertEq(innerSel, IBreakwaterHook.ControlDrift.selector, "inner error is not ControlDrift");
        bytes memory body = new bytes(reason.length - 4);
        for (uint256 i; i < body.length; ++i) {
            body[i] = reason[i + 4];
        }
        (uint8 f, bytes32 e, bytes32 l) = abi.decode(body, (uint8, bytes32, bytes32));
        console2.log("  WrappedError target (hook):", target);
        console2.log("  wrapped selector (beforeSwap):");
        console2.logBytes4(sel);
        console2.log("  inner error: ControlDrift, field =", uint256(f));
        console2.log("  expected fh:");
        console2.logBytes32(e);
        console2.log("  live fh:");
        console2.logBytes32(l);
        assertEq(f, field, "ControlDrift field");
        assertEq(e, expected, "ControlDrift expected hash");
        assertEq(l, live, "ControlDrift live hash");
    }

    function _adminsBefore() internal view returns (address[] memory a) {
        a = new address[](2);
        a[0] = issuerAdmin;
        a[1] = address(gateway);
    }

    function _mintersBefore() internal view returns (address[] memory m) {
        m = new address[](1);
        m[0] = issuerMinter;
    }

    function _withAttacker(address[] memory set) internal view returns (address[] memory out) {
        out = new address[](set.length + 1);
        for (uint256 i; i < set.length; ++i) {
            out[i] = set[i];
        }
        out[set.length] = address(dotAttacker);
    }

    /// @dev Nothing of the attack survived: no roles, no supply, no epoch change, no reserve change, no payout.
    function _assertNothingChanged(
        PoolKey memory k,
        uint256 epoch,
        uint256 supply,
        uint256 dotR,
        uint256 usdR,
        string memory why
    ) internal view {
        assertFalse(
            dot.hasRole(Ref.DEFAULT_ADMIN_ROLE, address(dotAttacker)), string.concat(why, ": dotAttacker is admin")
        );
        assertFalse(dot.hasRole(Ref.MINTER_ROLE, address(dotAttacker)), string.concat(why, ": dotAttacker is minter"));
        assertEq(dot.getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), 2, string.concat(why, ": admin count"));
        assertEq(dot.getRoleMemberCount(Ref.MINTER_ROLE), 1, string.concat(why, ": minter count"));
        assertEq(dot.controlEpoch(), epoch, string.concat(why, ": epoch moved"));
        assertEq(dot.totalSupply(), supply, string.concat(why, ": mint survived"));
        assertEq(usd.balanceOf(address(dotAttacker)), 0, string.concat(why, ": dotAttacker was paid"));
        assertEq(dot.balanceOf(address(dotAttacker)), 0, string.concat(why, ": dotAttacker holds rDOT"));
        (uint256 d, uint256 u) = _reserves(k);
        assertEq(d, dotR, string.concat(why, ": rDOT reserve moved"));
        assertEq(u, usdR, string.concat(why, ": mUSD reserve moved"));
    }

    function _logReserves(string memory label, PoolKey memory k) internal view {
        (uint256 d, uint256 u) = _reserves(k);
        console2.log(label);
        console2.log("  rDOT reserve (raw, 18 decimals):", d);
        console2.log("  mUSD reserve (raw, 6 decimals): ", u);
    }

    // ------------------------------------------------------------------ the setup is what the plan says
    function test_setup_twinPoolsAreIdenticalAndTheTokenIsAcceptedByTheHook() public view {
        (uint256 d0, uint256 u0) = _reserves(keyHookless);
        (uint256 d1, uint256 u1) = _reserves(keyF1);
        (uint256 d2, uint256 u2) = _reserves(keyF0);
        assertTrue(d0 > 0 && u0 > 0);
        assertEq(d0, d1);
        assertEq(u0, u1);
        assertEq(d0, d2);
        assertEq(u0, u2);
        (uint160 p0,,,) = StateLibrary.getSlot0(manager, keyHookless.toId());
        (uint160 p1,,,) = StateLibrary.getSlot0(manager, keyF1.toId());
        assertEq(p0, p1, "same sqrtPriceX96");
        assertEq(address(keyHookless.hooks), address(0));
        assertEq(keyHookless.fee, keyF1.fee);
        assertEq(keyHookless.tickSpacing, keyF1.tickSpacing);
        // The constructor's C1 walk accepted the plain U0 token (deploying the hooks in setUp proves it); roles at start:
        assertEq(dot.getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), 2);
        assertEq(dot.getRoleMemberCount(Ref.MINTER_ROLE), 1);
        assertEq(uint8(hookF1.status().state), uint8(IBreakwaterHook.State.ACTIVE));
        assertEq(uint8(hookF0.status().state), uint8(IBreakwaterHook.State.ACTIVE));
    }

    /// @notice Control: a normal small swap succeeds on every pool, so a later revert is the hook and not the setup.
    function test_control_smallSwapsSucceedOnEveryPool() public {
        PoolKey[3] memory keys = [keyHookless, keyF1, keyF0];
        for (uint256 i; i < keys.length; ++i) {
            uint256 usdBefore = usd.balanceOf(address(this));
            uint256 dotBefore = dot.balanceOf(address(this));
            _swapAs(address(this), keys[i], true, SMALL_SWAP); // sell rDOT
            assertGt(usd.balanceOf(address(this)), usdBefore, "no mUSD received");
            assertEq(dot.balanceOf(address(this)), dotBefore - SMALL_SWAP);
            _swapAs(address(this), keys[i], false, 100e6); // buy rDOT with 100 mUSD
        }
    }

    // ------------------------------------------------------------------ hookless pool: the attack works
    function test_attack_hooklessPoolIsDrained() public {
        (uint256 dotR0, uint256 usdR0) = _reserves(keyHookless);
        _logReserves("HOOKLESS pool, reserves BEFORE the attack", keyHookless);
        (bool ok,) = _attack(keyHookless, ATTACK_MINT, false);
        assertTrue(ok, "the attack must succeed on the hookless pool");
        _logReserves("HOOKLESS pool, reserves AFTER the attack", keyHookless);
        (uint256 dotR1, uint256 usdR1) = _reserves(keyHookless);
        uint256 stolen = usd.balanceOf(address(dotAttacker));
        console2.log("dotAttacker mUSD received (raw, 6 decimals):", stolen);
        console2.log("share of the pool's mUSD reserve taken, in basis points:", stolen * 10_000 / usdR0);
        console2.log("rDOT minted by the dotAttacker (raw):", ATTACK_MINT);
        assertGt(stolen, usdR0 * 9 / 10, "less than 90% of the mUSD was taken");
        assertApproxEqAbs(usdR1, usdR0 - stolen, usdR0 / 1000, "reserve did not fall by the payout");
        assertGt(dotR1, dotR0, "rDOT reserve did not rise");
        // The attack left the token in the dotAttacker's hands: admin, minter, a bumped epoch.
        assertTrue(dot.hasRole(Ref.DEFAULT_ADMIN_ROLE, address(dotAttacker)));
        assertTrue(dot.hasRole(Ref.MINTER_ROLE, address(dotAttacker)));
    }

    // ------------------------------------------------------------------ protected pool, hook without HAS_EPOCH: field 1
    function test_attack_protectedPoolRevertsControlDriftOnAdminSet() public {
        (uint256 dotR, uint256 usdR) = _reserves(keyF1);
        uint256 epoch = dot.controlEpoch();
        uint256 supply = dot.totalSupply();
        _logReserves("PROTECTED pool (hook without HAS_EPOCH), reserves BEFORE", keyF1);

        (bool ok, bytes memory ret) = _attack(keyF1, ATTACK_MINT, false);
        assertFalse(ok, "the attack must revert on the protected pool");
        console2.log("revert data (raw):");
        console2.logBytes(ret);
        _expectControlDrift(
            ret,
            address(hookF1),
            Ref.F1,
            Ref.fhAddressSet(_adminsBefore()),
            Ref.fhAddressSet(_withAttacker(_adminsBefore()))
        );
        _logReserves("PROTECTED pool, reserves AFTER the reverted attack", keyF1);
        _assertNothingChanged(keyF1, epoch, supply, dotR, usdR, "protected F1");
    }

    // ------------------------------------------------------------------ protected pool, hook with HAS_EPOCH: field 0 first
    /// @notice The same attack against the spec of config/dot.json (HAS_EPOCH set). F0 is the lowest differing field,
    ///         and the two forged grants moved the epoch by 2, so the hook reports field 0 (F1 and F2 differ too).
    function test_attack_protectedPoolWithEpochReportsTheLowestField_F0() public {
        (uint256 dotR, uint256 usdR) = _reserves(keyF0);
        uint256 epoch = dot.controlEpoch();
        uint256 supply = dot.totalSupply();
        (bool ok, bytes memory ret) = _attack(keyF0, ATTACK_MINT, false);
        assertFalse(ok);
        console2.log("PROTECTED pool (hook WITH HAS_EPOCH), same attack: revert data (raw):");
        console2.logBytes(ret);
        _expectControlDrift(
            ret,
            address(hookF0),
            Ref.F0,
            FingerprintEncoding.hashF0(epoch),
            FingerprintEncoding.hashF0(epoch + 2) // grant admin, grant minter
        );
        _assertNothingChanged(keyF0, epoch, supply, dotR, usdR, "protected F0");
    }

    // ------------------------------------------------------------------ Replay 1b: restore before the swap
    struct Before {
        uint256 epoch;
        uint256 supply;
        uint256 dotR;
        uint256 usdR;
        bytes32 activeF1;
        bytes32 activeF0;
    }

    function _before() internal view returns (Before memory b) {
        b.epoch = dot.controlEpoch();
        b.supply = dot.totalSupply();
        (b.dotR, b.usdR) = _reserves(keyF0);
        b.activeF1 = hookF1.status().activeSwapHash;
        b.activeF0 = hookF0.status().activeSwapHash;
    }

    /// @dev Replay 1b on the hookless pool: it still drains, and the control plane looks untouched except the epoch.
    function _replay1bOnTheHooklessPool(Before memory b) internal {
        (, uint256 usdHookless) = _reserves(keyHookless);
        (bool okHookless,) = _attack(keyHookless, ATTACK_MINT, true);
        assertTrue(okHookless, "1b must succeed on the hookless pool");
        uint256 stolen = usd.balanceOf(address(dotAttacker));
        console2.log("Replay 1b on the HOOKLESS pool: mUSD received (raw):", stolen);
        console2.log("  share of the mUSD reserve, basis points:", stolen * 10_000 / usdHookless);
        assertGt(stolen, usdHookless * 9 / 10);
        assertEq(Ref.fhAddressSet(_roleMembers(Ref.DEFAULT_ADMIN_ROLE)), Ref.fhAddressSet(_adminsBefore()), "admins");
        assertEq(Ref.fhAddressSet(_roleMembers(Ref.MINTER_ROLE)), Ref.fhAddressSet(_mintersBefore()), "minters");
        assertEq(dot.controlEpoch(), b.epoch + 4, "two grants and two renounces");
        // What each hook would see right now:
        assertEq(hookF1.liveSwapHash(), b.activeF1, "the hook without HAS_EPOCH sees no change");
        assertTrue(hookF0.liveSwapHash() != b.activeF0, "the hook with HAS_EPOCH sees the epoch");
        console2.log("  admin set and minter set are back to the original; epoch moved from", b.epoch);
        console2.log("  to", dot.controlEpoch());
    }

    /// @notice Replay 1b. On the hookless pool the restore variant still drains. Afterwards the admin and minter sets are
    ///         exactly the original ones (so the hook without HAS_EPOCH sees nothing), and only `controlEpoch` moved
    ///         (by 4: two grants, two renounces). The hook with HAS_EPOCH then reverts the same attack with field 0.
    function test_replay1b_epochOnlyCatchesTheRestore() public {
        Before memory b = _before();
        uint256 snap = vm.snapshotState();
        _replay1bOnTheHooklessPool(b);

        vm.revertToState(snap); // protected pool (hook with HAS_EPOCH): the same attack reverts with field 0
        (bool ok, bytes memory ret) = _attack(keyF0, ATTACK_MINT, true);
        assertFalse(ok, "1b must revert on the protected pool");
        console2.log("Replay 1b on the PROTECTED pool (hook with HAS_EPOCH): revert data (raw):");
        console2.logBytes(ret);
        _expectControlDrift(
            ret, address(hookF0), Ref.F0, FingerprintEncoding.hashF0(b.epoch), FingerprintEncoding.hashF0(b.epoch + 4)
        );
        _assertNothingChanged(keyF0, b.epoch, b.supply, b.dotR, b.usdR, "replay 1b");
    }

    /// @notice DOCUMENTED LIMIT (docs/interfaces.md section 11, P7 "restore-before-swap is bounded, not blocked"). With no
    ///         HAS_EPOCH, a restore-before-swap attack is not drift. It is stopped here only by F7, and only above the cap.
    function test_replay1b_withoutEpochOnlyTheF7CapBoundsIt() public {
        uint256 cap = VELOCITY_CAP;
        // Over the cap: VelocityExceeded with the full movement.
        (bool okOver, bytes memory retOver) = _attack(keyF1, cap + 1, true);
        assertFalse(okOver);
        (, address target, bytes4 sel, bytes memory reason,) = this.unwrap(retOver);
        assertEq(target, address(hookF1));
        assertEq(sel, IHooks.beforeSwap.selector);
        assertEq(reason, abi.encodeWithSelector(IBreakwaterHook.VelocityExceeded.selector, cap + 1, cap));
        console2.log("Replay 1b, hook WITHOUT HAS_EPOCH, mint above the cap: VelocityExceeded(cap + 1, cap)");
        // At the cap: the swap goes through (bounded, not blocked).
        (bool okCap,) = _attack(keyF1, cap, true);
        assertTrue(okCap, "a restore-before-swap mint within the cap is not detected without HAS_EPOCH");
        console2.log("Replay 1b, hook WITHOUT HAS_EPOCH, mint of exactly the cap: swap succeeded, mUSD received (raw):");
        console2.log(usd.balanceOf(address(dotAttacker)));
    }

    // ------------------------------------------------------------------ LP exit
    /// @notice After a reverted attack, removing liquidity from the protected pool still works (the hook has no remove
    ///         permission, and `vm.expectCall` proves it is not called).
    function test_lpExit_stillWorksAfterTheRevertedAttack() public {
        (bool ok,) = _attack(keyF1, ATTACK_MINT, false);
        assertFalse(ok);
        uint256 dotBefore = dot.balanceOf(address(this));
        uint256 usdBefore = usd.balanceOf(address(this));
        (uint256 dotR, uint256 usdR) = _reserves(keyF1);
        vm.expectCall(address(hookF1), "", 0);
        modifyLiquidityRouter.modifyLiquidity(
            keyF1,
            ModifyLiquidityParams({tickLower: minTick, tickUpper: maxTick, liquidityDelta: -LIQUIDITY, salt: 0}),
            ZERO_BYTES
        );
        uint256 dotOut = dot.balanceOf(address(this)) - dotBefore;
        uint256 usdOut = usd.balanceOf(address(this)) - usdBefore;
        console2.log("LP exit after the reverted attack: rDOT returned (raw):", dotOut);
        console2.log("LP exit after the reverted attack: mUSD returned (raw):", usdOut);
        assertApproxEqAbs(dotOut, dotR, 2, "all rDOT came back");
        assertApproxEqAbs(usdOut, usdR, 2, "all mUSD came back");
    }

    function _roleMembers(bytes32 role) internal view returns (address[] memory m) {
        uint256 n = dot.getRoleMemberCount(role);
        m = new address[](n);
        for (uint256 i; i < n; ++i) {
            m[i] = dot.getRoleMember(role, i);
        }
    }
}
