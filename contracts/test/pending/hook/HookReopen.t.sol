// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {MockEnsResolver} from "../mocks/MockENS.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title reopen() (Plan v3 §J R1–R6, §C P0 "reopen() could bypass EXIT_ONLY", §F.2)
/// @notice Every negative case is built so that exactly ONE reopen condition fails; positive controls prove it.
contract HookReopenPendingTest is BreakwaterFixture {
    /// @dev Per-test setup (not setUp()) so every test id reports its own failure.
    modifier withPool() {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _;
    }

    /// @notice R1: a pending manifest first seen at or before `quarantinedAt` can never reopen the pool.
    function test_M4_R1_pendingFirstSeenBeforeQuarantineRevertsNoEligiblePending() public withPool {
        bytes32 mPrime = _announceNewMinter();
        uint256 t0 = _now();
        _warpBy(100);
        _grantMinter(newMinter); // premature: live == M' before T
        _poke(); // live == immature pending is drift -> QUARANTINED
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint64 tq = hook.status().quarantinedAt;
        assertEq(tq, uint64(t0 + 100));

        _heartbeatUntil(t0 + T); // pending matured, live == pending, ENS confirms, well within Q
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, mPrime);
        assertEq(st.pendingFirstSeen, uint64(t0));
        assertLe(st.pendingFirstSeen, tq);

        vm.expectRevert(_err(IBreakwaterHook.NoEligiblePending.selector));
        hook.reopen();
    }

    /// @notice R2: reopen before the acknowledged manifest matured reverts NoticeNotElapsed(remaining).
    function test_M4_R2_reopenBeforeTRevertsNoticeNotElapsed() public withPool {
        (,, uint64 firstSeen) = _quarantineThenAcknowledge(10); // acknowledged at tq+10
        _warpBy(100);
        vm.expectRevert(_errNoticeNotElapsed(uint256(firstSeen) + T - _now())); // 200 s left
        hook.reopen();

        _heartbeatUntil(uint256(firstSeen) + T); // control: the same setup reopens once T has passed
        hook.reopen();
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice R3: at quarantinedAt + Q reopen reverts ReopenWindowClosed(deadline); after the poke EXIT_ONLY is
    ///         absorbing (no reopen, no swaps, no adds, pokes cannot leave it, even with live == active manifest).
    function test_M4_R3_reopenAtQRevertsAndExitOnlyIsAbsorbing() public withPool {
        (uint64 tq, bytes32 mPrime,) = _quarantineThenAcknowledge(Q - 1);
        uint64 deadline = tq + Q;

        uint256 snap = vm.snapshotState();
        hook.reopen(); // control: eligible one second before the deadline
        _assertState(IBreakwaterHook.State.ACTIVE);
        assertEq(hook.status().activeSwapHash, mPrime);
        vm.revertToState(snap);

        vm.warp(deadline);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.ReopenWindowClosed.selector, deadline));
        hook.reopen();

        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ExitOnly(poker);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);

        // Absorbing (assumption A-R3: reopen in EXIT_ONLY reverts NotQuarantined(), "reopen() outside QUARANTINED").
        vm.expectRevert(_err(IBreakwaterHook.NotQuarantined.selector));
        hook.reopen();
        _revokeMinter(newMinter);
        _publish(_liveSwapHash()); // live == original active again, and ENS says so
        for (uint256 i = 0; i < 4; i++) {
            _warpBy(P);
            _poke();
            _assertState(IBreakwaterHook.State.EXIT_ONLY);
        }
        assertTrue(hook.isQuarantined());
        expectHookRevert(_err(IBreakwaterHook.PoolExitOnly.selector));
        _swapSellToken();
        _expectAddRevert(_err(IBreakwaterHook.PoolExitOnly.selector));
        _addLiquidity(1e18);
    }

    /// @notice R4: live != acknowledged pending -> LiveNotPending(pendingSwapHash, liveSwapHash).
    function test_M4_R4_liveDiffersFromPendingRevertsLiveNotPending() public withPool {
        (, bytes32 mPrime, uint64 firstSeen) = _quarantineThenAcknowledge(10);
        _heartbeatUntil(uint256(firstSeen) + T); // matured

        uint256 snap = vm.snapshotState();
        hook.reopen(); // control
        _assertState(IBreakwaterHook.State.ACTIVE);
        vm.revertToState(snap);

        _grantMinter(attacker); // live moves away from the acknowledged manifest
        bytes32 live = _liveSwapHash();
        assertTrue(live != mPrime);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.LiveNotPending.selector, mPrime, live));
        hook.reopen();
    }

    /// @notice R5 (P0 fix): nobody pokes after Q; a later reopen still reverts and the pool then goes EXIT_ONLY.
    function test_M4_R5_noPokeAfterQThenReopenReverts() public withPool {
        (uint64 tq,,) = _quarantineThenAcknowledge(Q - 1); // last poke at tq+Q-1, then silence
        vm.warp(uint256(tq) + Q + 3600);
        _assertState(IBreakwaterHook.State.QUARANTINED); // nobody poked: still QUARANTINED on paper

        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.ReopenWindowClosed.selector, uint64(tq + Q)));
        hook.reopen();

        _assertState(IBreakwaterHook.State.QUARANTINED);
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
    }

    /// @notice R6: the F7 checkpoint resets ONLY on a successful reopen; `Reopened` logs old and new supply.
    ///         Also covers ManifestNotConfirmed (ENS no longer confirms at reopen time).
    function test_M4_R6_reopenResetsF7CheckpointAndLogsSupplies() public withPool {
        uint256 s0 = IERC20(token).totalSupply(); // checkpoint taken at deploy
        _swapSellToken(); // ACTIVE swap commits a zero movement
        (, bytes32 mPrime, uint64 firstSeen) = _quarantineThenAcknowledge(10);

        _warpBy(100); // a failed reopen (too early) must not touch the checkpoint
        vm.expectRevert(_errNoticeNotElapsed(uint256(firstSeen) + T - _now()));
        hook.reopen();

        _heartbeatUntil(uint256(firstSeen) + T); // last poke happens BEFORE the mint below
        uint256 minted = VELOCITY_CAP + VELOCITY_CAP / 2; // 1.5x cap: a stale checkpoint would block every swap
        _mintTo(newMinter, minted);
        uint256 s1 = IERC20(token).totalSupply();
        assertEq(s1, s0 + minted);

        uint256 snap = vm.snapshotState();
        resolver.setMode(MockEnsResolver.Mode.REVERT);
        vm.expectRevert(_err(IBreakwaterHook.ManifestNotConfirmed.selector));
        hook.reopen();
        vm.revertToState(snap);

        address reopener = makeAddr("anyReopener");
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Reopened(reopener, mPrime, uint64(_now()), s0, s1);
        vm.prank(reopener);
        hook.reopen();

        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.ACTIVE));
        assertEq(st.activeSwapHash, mPrime);
        assertEq(st.reopenedAt, uint64(_now()));

        _swapSellToken(); // passes only if the checkpoint moved to s1 (moved = 0)
        _mintTo(newMinter, VELOCITY_CAP + 1);
        expectHookRevert(_errVelocity(VELOCITY_CAP + 1, VELOCITY_CAP)); // F7 resumes from the new checkpoint
        _swapSellToken();
    }
}
