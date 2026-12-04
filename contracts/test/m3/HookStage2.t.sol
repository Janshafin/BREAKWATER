// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref, LiveRef} from "../pending/utils/Ref.sol";
import {MockEnsResolver} from "../pending/mocks/MockENS.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {FieldIds} from "src/lib/FieldIds.sol";
import {EpochToken} from "./HookStage1.t.sol";

/// @title Hook stage 2 (poke, reopen, F7 exit, events) beyond the pending suites
contract HookStage2Test is BreakwaterFixture {
    function _unreadable(uint8 f) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, f);
    }

    // ------------------------------------------------------------------ HAS_EPOCH pool (F0 / F7-c)
    /// @dev fh0..fh6 of the epoch token, from the encoders (LiveRef does not model HAS_EPOCH).
    function _epochFh() internal view returns (bytes32[7] memory fh) {
        fh[0] = FingerprintEncoding.hashF0(EpochToken(token).controlEpoch());
        fh[1] = FingerprintEncoding.hashF1Admins(LiveRef.roleMembers(token, Ref.DEFAULT_ADMIN_ROLE));
        fh[2] = FingerprintEncoding.hashF2(LiveRef.roleMembers(token, Ref.MINTER_ROLE));
        fh[4] = FingerprintEncoding.hashF4U0(token.codehash);
    }

    function _epochSwapHash() internal view returns (bytes32) {
        return FingerprintEncoding.swapHash(_epochFh(), new uint32[](0));
    }

    function _publishEpoch() internal {
        _publishRaw(Ref.manifest(_epochSwapHash(), Ref.tripHashMvp(), Ref.specHash(spec)));
    }

    /// @dev A MANAGED pool whose token reports `controlEpoch()` and whose spec sets HAS_EPOCH (the F7-c shape).
    function _setUpEpochPool() internal {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        vm.etch(token, address(new EpochToken(issuerAdmin, issuerMinter)).code); // storage is kept
        spec.pinnedCodehashes[0] = token.codehash;
        spec.fieldMask = FieldIds.HAS_EPOCH | FieldIds.HAS_MINTERS;
        _publishEpoch();
        _deployAndInitialize();
    }

    // ------------------------------------------------------------------ F7-c: HAS_EPOCH + the F7 exit (P17, P23)
    /// F0 is part of the fingerprint: an epoch bump is drift on field 0 at swap time and quarantines at poke time.
    function test_F7c_hasEpoch_epochBumpIsDriftOnField0() public {
        _setUpEpochPool();
        _swapSellToken();
        bytes32 fh0Old = _epochFh()[0];
        EpochToken(token).bump();
        bytes32 fh0New = _epochFh()[0];
        expectHookRevert(_errControlDrift(Ref.F0, fh0Old, fh0New));
        _swapSellToken();
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Quarantined(poker, Ref.F0, fh0Old, fh0New);
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
    }

    /// P23 end to end on a HAS_EPOCH token: a mint above the cap reverts swaps with the full movement, `poke`
    /// quarantines with field 7, removal and the paired exit still work, and the issuer's re-confirmation (pending ==
    /// active) reopens the pool with the checkpoint reset to the new supply.
    function test_F7c_hasEpoch_overCapMintQuarantinesThenReopensAfterReconfirmation() public {
        _setUpEpochPool();
        uint256 s0 = IERC20Like(token).totalSupply();
        uint256 minted = VELOCITY_CAP + VELOCITY_CAP / 2;
        _mintTo(attacker, minted); // permissionless in this scenario: any caller could do it
        expectHookRevert(_errVelocity(minted, VELOCITY_CAP)); // A-H2: the full movement, not the excess
        _swapSellToken();

        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Quarantined(poker, FieldIds.F7, bytes32(VELOCITY_CAP), bytes32(minted));
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint64 tq = uint64(_now());
        expectHookRevert(_err(IBreakwaterHook.PoolQuarantined.selector));
        _swapSellToken();
        _expectAddRevert(_err(IBreakwaterHook.AddsPaused.selector));
        _addLiquidity(1e18);
        _removeLiquidity(LP_LIQUIDITY / 10); // removal is never blocked

        // Without re-confirmation reopen has nothing eligible; the pending slot is empty.
        vm.expectRevert(_err(IBreakwaterHook.NoEligiblePending.selector));
        hook.reopen();

        // The issuer re-confirms the (unchanged) control plane: the active manifest becomes the pending one.
        _warpBy(10);
        _publishEpoch();
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, st.activeSwapHash, "P23 (4): pending == active after an F7 quarantine");
        assertGt(st.pendingFirstSeen, tq);
        _heartbeatUntil(uint256(st.pendingFirstSeen) + T);

        address reopener = makeAddr("reopener");
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Reopened(reopener, st.activeSwapHash, uint64(_now()), s0, s0 + minted);
        vm.prank(reopener);
        hook.reopen();
        _assertState(IBreakwaterHook.State.ACTIVE);
        _swapSellToken(); // the checkpoint moved: the earlier mint no longer counts
        _mintTo(attacker, VELOCITY_CAP + 1);
        expectHookRevert(_errVelocity(VELOCITY_CAP + 1, VELOCITY_CAP));
        _swapSellToken();
    }

    /// P23 (5): no re-confirmation before the deadline leaves the pool QUARANTINED, then EXIT_ONLY; removal stays open.
    function test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _mintTo(attacker, VELOCITY_CAP + 1);
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint256 tq = _now();
        vm.warp(tq + Q - 1);
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        vm.warp(tq + Q);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.ReopenWindowClosed.selector, uint64(tq + Q)));
        hook.reopen();
        _poke();
        _assertState(IBreakwaterHook.State.EXIT_ONLY);
        _removeLiquidity(LP_LIQUIDITY / 2);
        vm.expectRevert(_err(IBreakwaterHook.NotQuarantined.selector));
        hook.reopen();
    }

    /// A supply that grows within the cap is observed by `poke` too, so the swap path does not have to be the only
    /// observer; the bucket is committed and the pool stays ACTIVE.
    function test_F7_pokeWithinCapKeepsActive() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _mintTo(attacker, VELOCITY_CAP / 2);
        _poke();
        _assertState(IBreakwaterHook.State.ACTIVE);
        _mintTo(attacker, VELOCITY_CAP / 2 + 1); // the poke committed the first half, so the sum is over the cap
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
    }

    // ------------------------------------------------------------------ poke
    /// Fail-frozen on arbitrary resolver returndata: `poke` never reverts and changes nothing.
    function testFuzz_pokeNeverRevertsOnArbitraryResolverReturndata(bytes calldata raw) public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        IBreakwaterHook.Status memory before = hook.status();
        resolver.setRaw(raw);
        resolver.setMode(MockEnsResolver.Mode.RAW);
        _poke();
        IBreakwaterHook.Status memory afterSt = hook.status();
        // A random record cannot be a manifest naming this spec, so the only legal outcome is "unchanged".
        assertEq(uint8(afterSt.state), uint8(before.state));
        assertEq(afterSt.activeSwapHash, before.activeSwapHash);
        assertEq(afterSt.pendingSwapHash, bytes32(0));
    }

    /// Grace expiry (A-H9) does not need ENS to be readable at the moment it fires.
    function test_poke_graceExpiryFiresEvenWhenEnsIsUnreadable() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mPrime = _announceNewMinter();
        uint256 t0 = _now();
        resolver.setMode(MockEnsResolver.Mode.REVERT);
        vm.warp(t0 + T + G); // not yet strictly past
        _poke();
        _assertState(IBreakwaterHook.State.PENDING);
        vm.warp(t0 + T + G + 1);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, mPrime, 1);
        _poke();
        _assertState(IBreakwaterHook.State.ACTIVE);
        assertEq(hook.status().pendingSwapHash, bytes32(0));
    }

    /// A pending manifest that is live is never expired by grace (it is waiting for promotion, not stale).
    function test_poke_graceDoesNotExpireAPendingThatIsLive() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mPrime = _announceNewMinter();
        uint256 t0 = _now();
        _heartbeatUntil(t0 + T);
        _grantMinter(newMinter); // live == pending, matured, ENS confirms
        vm.warp(t0 + T + G + 1);
        // The heartbeat has lapsed (> P) but the pending is live: it is promoted or restarted, never expired.
        vm.recordLogs();
        _poke();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(
                logs[i].topics[0] != IBreakwaterHook.ManifestCancelled.selector, "a live pending must not be cancelled"
            );
        }
        assertTrue(hook.status().pendingSwapHash == mPrime || hook.status().activeSwapHash == mPrime);
    }

    /// An unreadable field quarantines with the ACTIVE field hash as `expected` and zero as `live`.
    function test_poke_unreadableFieldQuarantinesWithZeroLive() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 fh2 = _liveFieldHashes()[2];
        for (uint256 i; i < 9; ++i) {
            _grantMinter(makeAddr(string.concat("m", vm.toString(i)))); // 11 members in total
        }
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Quarantined(poker, Ref.F2, fh2, bytes32(0));
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        // The set shrinks back: the pool stays QUARANTINED (it is not drift any more, but nothing reopens it by itself).
        for (uint256 i; i < 9; ++i) {
            _revokeMinter(makeAddr(string.concat("m", vm.toString(i))));
        }
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
    }

    // ------------------------------------------------------------------ HK-3: heartbeat gap while QUARANTINED
    /// While PENDING a heartbeat gap restarts the notice period (S5b). While QUARANTINED a poke refreshes `lastSeen`
    /// only (pending tests R2 and R6 depend on it): `firstSeen` stays, and `reopen` still needs a fresh `lastSeen`.
    function test_HK3_quarantinedPokeAfterGapKeepsFirstSeen_reopenNeedsFreshHeartbeat() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        (,, uint64 firstSeen) = _quarantineThenAcknowledge(10);
        vm.warp(uint256(firstSeen) + T); // matured, but nobody poked for T seconds (gap > P)
        vm.expectRevert(_err(IBreakwaterHook.ManifestNotConfirmed.selector));
        hook.reopen();
        _poke(); // refreshes lastSeen only
        assertEq(hook.status().pendingFirstSeen, firstSeen, "firstSeen must not restart while QUARANTINED");
        hook.reopen();
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    // ------------------------------------------------------------------ reopen
    /// Reopen order (A-H6): the Q window comes before eligibility, which comes before maturity.
    function test_reopen_checkOrder() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        uint64 tq = _quarantineByUnannouncedMinter();
        vm.expectRevert(_err(IBreakwaterHook.NoEligiblePending.selector)); // nothing pending
        hook.reopen();
        vm.warp(tq + Q); // window closed beats "nothing pending"
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.ReopenWindowClosed.selector, uint64(tq + Q)));
        hook.reopen();
    }

    /// Reopen does not touch the state when a later check fails (no partial effects).
    function test_reopen_failureLeavesTheStateUntouched() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        (,, uint64 firstSeen) = _quarantineThenAcknowledge(10);
        _heartbeatUntil(uint256(firstSeen) + T);
        resolver.setMode(MockEnsResolver.Mode.REVERT);
        IBreakwaterHook.Status memory before = hook.status();
        vm.expectRevert(_err(IBreakwaterHook.ManifestNotConfirmed.selector));
        hook.reopen();
        IBreakwaterHook.Status memory afterSt = hook.status();
        assertEq(uint8(afterSt.state), uint8(before.state));
        assertEq(afterSt.activeSwapHash, before.activeSwapHash);
        assertEq(afterSt.pendingSwapHash, before.pendingSwapHash);
        assertEq(afterSt.reopenedAt, 0);
    }

    // ------------------------------------------------------------------ events: `caller` is the indexed first topic
    /// Every event the hook emits in a full lifecycle has the caller as topic 1.
    function test_events_everyHookEventCarriesTheCallerAsIndexedTopic() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        address a = makeAddr("callerA");
        address b = makeAddr("callerB");
        vm.recordLogs();

        // PENDING -> cancel -> pending -> promote (ManifestPending, ManifestCancelled, ManifestActivated)
        bytes32 mActive = hook.status().activeSwapHash;
        bytes32 mPrime = _swapHashWithMinter(newMinter);
        _publish(mPrime);
        _pokeAs(a);
        _publish(mActive);
        _pokeAs(b);
        _publish(mPrime);
        _pokeAs(a);
        _heartbeatUntil(_now() + T);
        _grantMinter(newMinter);
        _pokeAs(b);
        // Quarantined, Reopened (unannounced change then acknowledgement), then ExitOnly on a second hook life is
        // covered by the pending suites; here: QUARANTINED -> reopen.
        _grantMinter(attacker);
        _pokeAs(a);
        _warpBy(10);
        _publish(_liveSwapHash());
        _pokeAs(b);
        _heartbeatUntil(_now() + T);
        vm.prank(a);
        hook.reopen();
        _grantMinter(makeAddr("another"));
        _pokeAs(b);
        vm.warp(uint256(hook.status().quarantinedAt) + Q);
        _pokeAs(a);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 seen;
        bytes32[8] memory kinds = [
            IBreakwaterHook.ManifestPending.selector,
            IBreakwaterHook.ManifestCancelled.selector,
            IBreakwaterHook.ManifestActivated.selector,
            IBreakwaterHook.Quarantined.selector,
            IBreakwaterHook.Reopened.selector,
            IBreakwaterHook.ExitOnly.selector,
            bytes32(0),
            bytes32(0)
        ];
        uint256 mask;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(hook)) continue;
            ++seen;
            assertEq(logs[i].topics.length, 2, "event must have exactly one indexed parameter: caller");
            address caller = address(uint160(uint256(logs[i].topics[1])));
            assertTrue(caller == a || caller == b, "caller topic is not the msg.sender");
            for (uint256 k; k < 6; ++k) {
                if (logs[i].topics[0] == kinds[k]) mask |= 1 << k;
            }
        }
        assertGt(seen, 0);
        assertEq(mask, 63, "the lifecycle must emit all six event kinds");
    }
}

interface IERC20Like {
    function totalSupply() external view returns (uint256);
}
