// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {Ref} from "../utils/Ref.sol";
import {MockEnsResolver} from "../mocks/MockENS.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

/// @title State machine (TA §3, BUILD_PLAN Step 15 pass 1/2 + Step 21, Plan v3 §F.2)
contract HookStateMachinePendingTest is BreakwaterFixture {
    // ------------------------------------------------------------------ M4: Q limit, grace, replacement
    /// @notice MUST-1.5: QUARANTINED at quarantinedAt + Q becomes EXIT_ONLY whatever is pending — even a matured,
    ///         live-matching, ENS-confirmed manifest (the Q check comes first in poke).
    function test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        (uint64 tq, bytes32 mPrime,) = _quarantineThenAcknowledge(Q - 1);
        assertEq(_liveSwapHash(), mPrime, "fixture: pending matches live");

        vm.warp(uint256(tq) + Q);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ExitOnly(poker);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        assertEq(hook.status().activeSwapHash, Ref.swapHashMvp(_baselineFieldHashes()), "active moved at EXIT_ONLY");
    }

    /// @notice MUST-1.11: an unmatched pending expires after firstSeen + T + G (ManifestCancelled reason 1 = EXPIRED)
    ///         and adds resume.
    function test_M4_SM02_graceExpiryCancelsPendingAndResumesAdds() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mPrime = _announceNewMinter(); // never made live
        uint256 t0 = _now();
        _heartbeatUntil(t0 + T + G); // keep it alive (no clock restart) up to the grace boundary
        _assertState(IBreakwaterHook.State.PENDING);
        _expectAddRevert(_err(IBreakwaterHook.AddsPaused.selector));
        _addLiquidity(1e18);

        vm.warp(t0 + T + G + 1);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, mPrime, 1); // EXPIRED
        _poke();
        _assertState(IBreakwaterHook.State.ACTIVE);
        assertEq(hook.status().pendingSwapHash, bytes32(0));
        _addLiquidity(1e18); // adds resume
    }

    /// @notice A new manifest value replaces the single pending slot (ManifestCancelled reason 2 = REPLACED) and
    ///         restarts the clock.
    function test_M4_SM03_newManifestReplacesThePendingSlot() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mPrime = _announceNewMinter();
        _warpBy(50);
        bytes32 mSecond = _swapHashWithMinter(attacker);
        _publish(mSecond);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, mPrime, 2); // REPLACED
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestPending(poker, mSecond, Ref.tripHashMvp(), uint64(_now()));
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, mSecond);
        assertEq(st.pendingFirstSeen, uint64(_now()));
    }

    // ------------------------------------------------------------------ M4: what each state allows
    function test_M4_SM04_addsPausedWhilePending() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _addLiquidity(1e18); // control: ACTIVE accepts adds
        _announceNewMinter();
        _expectAddRevert(_err(IBreakwaterHook.AddsPaused.selector));
        _addLiquidity(1e18);
    }

    function test_M4_SM05_addsPausedWhileQuarantined() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _quarantineByUnannouncedMinter();
        _expectAddRevert(_err(IBreakwaterHook.AddsPaused.selector));
        _addLiquidity(1e18);
    }

    function test_M4_SM06_exitOnlyBlocksSwapsAndAdds() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        uint64 tq = _quarantineByUnannouncedMinter();
        vm.warp(uint256(tq) + Q);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        expectHookRevert(_err(IBreakwaterHook.PoolExitOnly.selector));
        _swapSellToken();
        expectHookRevert(_err(IBreakwaterHook.PoolExitOnly.selector));
        _swap(false, SWAP_AMOUNT);
        _expectAddRevert(_err(IBreakwaterHook.PoolExitOnly.selector));
        _addLiquidity(1e18);
    }

    /// @notice QUARANTINED pauses swaps both ways even after live returns to the active fingerprint.
    function test_M4_SM07_quarantinedBlocksSwapsEvenWhenLiveEqualsActive() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 active = hook.status().activeSwapHash;
        _quarantineByUnannouncedMinter();
        _revokeMinter(newMinter);
        assertEq(_liveSwapHash(), active, "fixture: live back to active");
        expectHookRevert(_err(IBreakwaterHook.PoolQuarantined.selector));
        _swapSellToken();
        expectHookRevert(_err(IBreakwaterHook.PoolQuarantined.selector));
        _swap(false, SWAP_AMOUNT);
    }

    function test_M4_SM08_isQuarantinedTrueOnlyForQuarantinedAndExitOnly() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        assertFalse(hook.isQuarantined(), "ACTIVE");
        _announceNewMinter();
        assertFalse(hook.isQuarantined(), "PENDING");
        _warpBy(10);
        _grantMinter(newMinter);
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        assertTrue(hook.isQuarantined(), "QUARANTINED");
        vm.warp(uint256(hook.status().quarantinedAt) + Q);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        assertTrue(hook.isQuarantined(), "EXIT_ONLY");
    }

    /// @notice poke quarantines on unannounced drift and emits Quarantined(caller, field, expected, live).
    function test_M4_SM09_pokeQuarantinesOnUnannouncedDrift() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 fh2Active = _liveFieldHashes()[2];
        _grantMinter(newMinter);
        bytes32 fh2Live = _liveFieldHashes()[2];
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Quarantined(poker, Ref.F2, fh2Active, fh2Live);
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.QUARANTINED));
        assertEq(st.quarantinedAt, uint64(_now()));
    }

    /// @notice Fail-frozen: no ENS failure makes poke revert or changes state on its own (TA §3 "poke()").
    function test_M4_SM10_pokeIsFailFrozenOnBadEns() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 active = hook.status().activeSwapHash;
        MockEnsResolver.Mode[4] memory modes = [
            MockEnsResolver.Mode.REVERT,
            MockEnsResolver.Mode.OFFCHAIN_LOOKUP,
            MockEnsResolver.Mode.LOOP,
            MockEnsResolver.Mode.RAW
        ];
        for (uint256 i = 0; i < modes.length; i++) {
            uint256 snap = vm.snapshotState();
            resolver.setRaw(hex"deadbeef");
            resolver.setMode(modes[i]);
            _poke();
            _assertNothingChanged(active);
            vm.revertToState(snap);
        }
        uint256 snap2 = vm.snapshotState();
        _publishRaw("bw1:0xMALFORMED");
        _poke();
        _assertNothingChanged(active);
        vm.revertToState(snap2);

        vm.etch(address(ensRoot), hex"fe");
        vm.etch(address(resolver), hex"fe");
        _poke();
        _assertNothingChanged(active);
    }

    function test_M4_SM11_reopenOutsideQuarantineRevertsNotQuarantined() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        vm.expectRevert(_err(IBreakwaterHook.NotQuarantined.selector));
        hook.reopen();
        _announceNewMinter();
        vm.expectRevert(_err(IBreakwaterHook.NotQuarantined.selector));
        hook.reopen();
    }

    /// @notice More than MAX_ROLE_MEMBERS (10, in total) members: swaps fail closed with FieldUnreadable(2); poke
    ///         quarantines.
    /// @dev    M3 expectation change (P13; docs/evidence/m3/expectation-changes.md): the cap is 10 admins + minters in
    ///         total, so 9 extra minters (1 admin + 1 + 9 = 11 members) are needed, where 8 extra were for the old cap.
    function test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        for (uint256 i = 0; i < 9; i++) {
            _grantMinter(makeAddr(string.concat("extraMinter", vm.toString(i)))); // 1 admin + 1 + 9 = 11 members
        }
        expectHookRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, Ref.F2));
        _swapSellToken();
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
    }

    // ------------------------------------------------------------------ M3: beforeInitialize pins the PoolKey
    function test_M3_SM13_wrongFeeRevertsSpecMismatch() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        hook = _deployHook(spec, ensLabels, ensDnsName);
        _expectInitRevert(_err(IBreakwaterHook.SpecMismatch.selector));
        manager.initialize(_poolKey(500, TICK_SPACING), SQRT_PRICE_1_1);
        _expectInitRevert(_err(IBreakwaterHook.SpecMismatch.selector));
        manager.initialize(_poolKey(LPFeeLibrary.DYNAMIC_FEE_FLAG, TICK_SPACING), SQRT_PRICE_1_1);
        manager.initialize(_poolKey(FEE, TICK_SPACING), SQRT_PRICE_1_1); // control: the static 3000 pool
    }

    function test_M3_SM14_secondPoolRevertsSpecMismatch() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _expectInitRevert(_err(IBreakwaterHook.SpecMismatch.selector));
        manager.initialize(_poolKey(FEE, 10), SQRT_PRICE_1_1);
    }

    function test_M3_SM15_poolWithoutTheTokenRevertsSpecMismatch() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        hook = _deployHook(spec, ensLabels, ensDnsName);
        Currency other = deployMintAndApproveCurrency();
        (Currency c0, Currency c1) =
            Currency.unwrap(other) < Currency.unwrap(pairedCurrency) ? (other, pairedCurrency) : (pairedCurrency, other);
        PoolKey memory foreign =
            PoolKey({currency0: c0, currency1: c1, fee: FEE, tickSpacing: TICK_SPACING, hooks: IHooks(address(hook))});
        _expectInitRevert(_err(IBreakwaterHook.SpecMismatch.selector));
        manager.initialize(foreign, SQRT_PRICE_1_1);
        manager.initialize(_poolKey(FEE, TICK_SPACING), SQRT_PRICE_1_1); // control
    }

    /// @notice Permissions are exactly beforeInitialize | beforeAddLiquidity | beforeSwap (docs §10 item 6).
    function test_M3_SM16_permissionBitsAreExactlyTheThreeCoreFlags() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, HOOK_FLAGS);
        IHooks h = IHooks(address(hook));
        assertTrue(Hooks.hasPermission(h, Hooks.BEFORE_INITIALIZE_FLAG));
        assertTrue(Hooks.hasPermission(h, Hooks.BEFORE_ADD_LIQUIDITY_FLAG));
        assertTrue(Hooks.hasPermission(h, Hooks.BEFORE_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(h, Hooks.AFTER_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(h, Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
        assertFalse(Hooks.hasPermission(h, Hooks.AFTER_REMOVE_LIQUIDITY_FLAG));
        assertFalse(Hooks.hasPermission(h, Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG));
    }

    // ------------------------------------------------------------------ helpers
    /// @dev fh of the deploy-time control plane (issuerAdmin admin, issuerMinter minter, U0).
    function _baselineFieldHashes() internal view returns (bytes32[7] memory fh) {
        address[] memory a = new address[](1);
        a[0] = issuerAdmin;
        address[] memory m = new address[](1);
        m[0] = issuerMinter;
        fh[1] = Ref.fhAddressSet(a);
        fh[2] = Ref.fhAddressSet(m);
        fh[4] = Ref.fhU0(token.codehash);
    }

    function _assertNothingChanged(bytes32 active) internal view {
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.ACTIVE), "bad ENS changed the state");
        assertEq(st.activeSwapHash, active, "bad ENS changed the active manifest");
        assertEq(st.pendingSwapHash, bytes32(0), "bad ENS recorded a pending manifest");
    }
}
