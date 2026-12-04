// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {Ref} from "../utils/Ref.sol";
import {IMintable, MockOwnableToken} from "../mocks/MockTokens.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @title Swap path and state (Plan v3 §J S1–S6)
contract HookSwapPathPendingTest is BreakwaterFixture {
    /// @notice S1 (MUST-1.10, ANKR): the ANKR-shaped token (OZ transparent proxy, upgradable through a ProxyAdmin)
    ///         cannot be protected by the MVP hook, because the ProxyAdmin owner can make every U2 read return the
    ///         pinned values (reviewer S finding S-1). The hook therefore refuses it at deploy.
    /// @dev    M3 expectation change (U2-a, P15; docs/evidence/m3/expectation-changes.md). Before: the atomic
    ///         ProxyAdmin.upgrade + mint + approve + swap reverted `ControlDrift(4, activeFh4, liveFh4)`. Now: the
    ///         deploy reverts `UnreadableUpgradePath()`. The atomic attack on a U0 token (code replaced) is covered
    ///         by test/m3 (HookSwapStage1.t.sol).
    function test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4() public {
        _prepare(TokenKind.U2_PROXY, MANAGED);
        vm.expectRevert(_err(IBreakwaterHook.UnreadableUpgradePath.selector));
        this.deployHookExternal();
    }

    /// @notice S2 (DOT): a forged admin is drift on F1 (the first differing field, even though F2 moved too).
    function test_M3_S2_dotForgedAdminRevertsControlDriftF1() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _swapSellToken();
        bytes32[7] memory active = _liveFieldHashes();

        vm.prank(issuerAdmin);
        IAccessControl(token).grantRole(Ref.DEFAULT_ADMIN_ROLE, attacker); // forged admin
        vm.startPrank(attacker);
        IAccessControl(token).grantRole(Ref.MINTER_ROLE, attacker);
        IMintable(token).mint(attacker, 5_000_000e18);
        IERC20(token).approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();
        bytes32[7] memory live = _liveFieldHashes();

        expectHookRevert(_errControlDrift(Ref.F1, active[1], live[1]));
        vm.prank(attacker);
        _swap(true, 1_000_000e18);
    }

    /// @notice S3 (GALA): a mint above the F7 cap blocks swaps; exactly `cap` per full window is allowed.
    function test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _warpBy(VELOCITY_WINDOW); // after a full window the bucket holds exactly `cap`, whatever its initial fill

        uint256 snap = vm.snapshotState();
        _mintTo(attacker, VELOCITY_CAP);
        _swapSellToken(); // control: exactly the cap passes
        vm.revertToState(snap);

        _mintTo(attacker, VELOCITY_CAP + 1);
        expectHookRevert(_errVelocity(VELOCITY_CAP + 1, VELOCITY_CAP));
        _swapSellToken();
    }

    /// @notice S3b (MUST-1.9): unused allowance is never banked — wait 10 windows, mint 10·cap, still blocked.
    function test_M4_S3b_unusedAllowanceIsNotBanked() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _warpBy(10 * uint256(VELOCITY_WINDOW));
        _mintTo(attacker, 10 * VELOCITY_CAP);
        expectHookRevert(_errVelocity(10 * VELOCITY_CAP, VELOCITY_CAP));
        _swapSellToken();
    }

    /// @notice S4 (MUST-1.3): the announced change made live before T reverts NoticeNotElapsed(remaining).
    function test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mPrime = _swapHashWithMinter(newMinter);
        _publish(mPrime);
        uint256 t0 = _now();
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestPending(poker, mPrime, Ref.tripHashMvp(), uint64(t0));
        _poke();
        _assertState(IBreakwaterHook.State.PENDING);

        _swapSellToken(); // PENDING still trades while live == active

        _warpBy(100);
        _grantMinter(newMinter);
        assertEq(_liveSwapHash(), mPrime, "fixture: live must equal the announced manifest");
        expectHookRevert(_errNoticeNotElapsed(t0 + T - _now())); // 200 s left
        _swapSellToken();
    }

    /// @notice S5a (MUST-1.4): flip-flop M' -> M -> M' restarts the notice clock.
    function test_M4_S5a_flipFlopRestartsTheNoticeClock() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mActive = hook.status().activeSwapHash;
        bytes32 mPrime = _announceNewMinter();
        uint256 t0 = _now();

        _warpBy(100);
        _publish(mActive); // revert to the active manifest
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, mPrime, 0); // REVERTED_TO_ACTIVE
        _poke();
        _assertState(IBreakwaterHook.State.ACTIVE);
        assertEq(hook.status().pendingSwapHash, bytes32(0), "pending not cleared");

        vm.warp(t0 + 200);
        _publish(mPrime); // flip back
        _poke();
        assertEq(hook.status().pendingFirstSeen, uint64(t0 + 200), "clock did not restart");

        vm.warp(t0 + 320); // past the ORIGINAL maturity (t0+300), before the restarted one (t0+500)
        _grantMinter(newMinter);
        expectHookRevert(_errNoticeNotElapsed(t0 + 200 + T - _now())); // 180 s left
        _swapSellToken();
    }

    /// @notice S5b: a heartbeat lapse (no poke seeing the value within P) restarts maturity.
    function test_M4_S5b_heartbeatLapseRestartsTheNoticeClock() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _announceNewMinter();
        uint256 t0 = _now();

        vm.warp(t0 + P + 1); // lapse
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingFirstSeen, uint64(t0 + P + 1), "heartbeat lapse did not restart firstSeen");
        assertEq(st.pendingLastSeen, uint64(t0 + P + 1));

        vm.warp(t0 + P + 1 + 150); // 150 s after the restart, within P of the last poke
        _grantMinter(newMinter);
        expectHookRevert(_errNoticeNotElapsed(t0 + P + 1 + T - _now())); // 150 s left
        _swapSellToken();
    }

    /// @notice S6 (MUST-1.11): SNAPSHOT runs with ENS fully absent (no registry, no resolver deployed).
    function test_M3_S6_snapshotModeRunsWithEnsAbsent() public {
        _setUpPool(TokenKind.OWNABLE, SNAPSHOT);
        assertEq(address(ensRoot), address(0), "fixture: no ENS may exist");
        assertEq(spec.rootRegistry, address(0));
        assertEq(spec.ensNode, bytes32(0));

        assertEq(uint8(hook.mode()), uint8(IBreakwaterHook.Mode.SNAPSHOT));
        assertEq(hook.specHash(), _specHash(), "specHash != docs 3.4 formula");
        assertEq(hook.liveSwapHash(), _liveSwapHash(), "liveSwapHash != docs 3.4 formula");
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.ACTIVE));
        assertEq(st.activeSwapHash, _liveSwapHash());
        assertEq(st.activeTripHash, Ref.tripHashMvp());
        assertFalse(hook.isQuarantined());

        _swapSellToken();
        _swap(false, SWAP_AMOUNT);
    }

    /// @notice S6b: SNAPSHOT drift -> QUARANTINED -> EXIT_ONLY, no reopen (no manifest), poke never needs ENS.
    function test_M4_S6b_snapshotDriftQuarantinesThenExitOnly() public {
        _setUpPool(TokenKind.OWNABLE, SNAPSHOT);
        _poke();
        _assertState(IBreakwaterHook.State.ACTIVE);

        bytes32 fhOwner = _liveFieldHashes()[1];
        vm.prank(issuerAdmin);
        MockOwnableToken(token).transferOwnership(attacker);
        bytes32 fhAttacker = _liveFieldHashes()[1];
        expectHookRevert(_errControlDrift(Ref.F1, fhOwner, fhAttacker));
        _swapSellToken();

        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint256 tq = _now();

        vm.expectRevert(_err(IBreakwaterHook.NoEligiblePending.selector));
        hook.reopen();

        vm.warp(tq + Q);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
    }
}
