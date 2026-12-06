// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {MockEnsResolver} from "../pending/mocks/MockENS.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FieldIds} from "src/lib/FieldIds.sol";

/// @title Tests that close the gaps listed in docs/test-map.md (T6b, T13a, T14a, T14b, HAS_OAPP / HAS_CUSTODY refusal).
/// @dev Tests only: nothing in `src/` changes. Each test names the gap it closes.
contract HookGapClosersTest is BreakwaterFixture {
    function _expectDeployRevert(bytes4 selector) internal {
        vm.expectRevert(abi.encodeWithSelector(selector));
        this.deployHookExternal();
    }

    /// @dev Quarantined by an unannounced minter; the issuer then publishes `x` (not the active manifest) and a poke
    ///      records it as pending. Returns (quarantinedAt, firstSeen of x).
    function _quarantinedWithPending(bytes32 x) internal returns (uint64 tq, uint64 firstSeen) {
        tq = _quarantineByUnannouncedMinter();
        _warpBy(10);
        _publish(x);
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        assertEq(st.pendingSwapHash, x, "fixture: x is pending");
        assertGt(st.pendingFirstSeen, tq, "fixture: eligible (firstSeen > quarantinedAt)");
        firstSeen = st.pendingFirstSeen;
    }

    // ------------------------------------------------------------------ Rule: HAS_OAPP and HAS_CUSTODY refused at deploy
    function test_nonMvpFieldMaskBit_hasOappIsUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.fieldMask = Ref.HAS_MINTERS | FieldIds.HAS_OAPP;
        spec.oapp = address(0x0A99); // a well-formed OApp binding, so only the MVP field-set check can refuse it
        spec.endpoint = address(0x0E9D);
        spec.eids = new uint32[](1);
        spec.eids[0] = 30101;
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    function test_nonMvpFieldMaskBit_hasCustodyIsUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.fieldMask = Ref.HAS_MINTERS | FieldIds.HAS_CUSTODY;
        spec.custody = new address[](1); // a well-formed custody rule, so only the MVP field-set check can refuse it
        spec.custody[0] = address(0xC057);
        spec.custodyCaps = new uint256[](1);
        spec.custodyCaps[0] = 1e18;
        spec.custodyWindow = 3600;
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    // ------------------------------------------------------------------ T6b: matured pending, ENS unreadable → frozen, state unchanged
    /// A-H14: live == a matured pending but ENS does not confirm it in this poke. Nothing is promoted (test_M4_D6 asserts
    /// that) and, here, nothing else changes either: state, active, pending slot, firstSeen and lastSeen, and no event.
    function test_T6b_maturedPendingWithUnreadableEnsLeavesTheWholeStateUntouched() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 mOld = hook.status().activeSwapHash;
        bytes32 mPrime = _announceNewMinter();
        _heartbeatUntil(_now() + T);
        _grantMinter(newMinter); // live == pending, matured
        _warpBy(10); // still far inside T + G, so grace does not fire
        resolver.setMode(MockEnsResolver.Mode.REVERT);

        IBreakwaterHook.Status memory before = hook.status();
        vm.recordLogs();
        _poke();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        IBreakwaterHook.Status memory afterSt = hook.status();

        assertEq(logs.length, 0, "a frozen poke emits nothing");
        assertEq(uint8(afterSt.state), uint8(IBreakwaterHook.State.PENDING));
        assertEq(afterSt.activeSwapHash, mOld, "not promoted");
        assertEq(afterSt.pendingSwapHash, mPrime, "pending kept");
        assertEq(afterSt.pendingFirstSeen, before.pendingFirstSeen, "firstSeen kept");
        assertEq(afterSt.pendingLastSeen, before.pendingLastSeen, "lastSeen not refreshed without ENS");
        assertEq(afterSt.quarantinedAt, 0);
    }

    // ------------------------------------------------------------------ T13a: F7 reopen without HAS_EPOCH
    /// P23 on a token WITHOUT `controlEpoch()`: a mint above the cap quarantines by F7 at `poke`, the live fingerprint is
    /// unchanged (so live == active), and the issuer's re-confirmation (pending == active) reopens the pool.
    function test_T13a_f7QuarantineThenReopenByReconfirmation_withoutHasEpoch() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        assertEq(spec.fieldMask & FieldIds.HAS_EPOCH, 0, "fixture: no HAS_EPOCH");
        bytes32 active = hook.status().activeSwapHash;
        uint256 minted = VELOCITY_CAP + VELOCITY_CAP / 2;
        _mintTo(attacker, minted);
        assertEq(_liveSwapHash(), active, "a mint does not change the fingerprint without HAS_EPOCH");

        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.Quarantined(poker, FieldIds.F7, bytes32(VELOCITY_CAP), bytes32(minted));
        _poke();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        uint64 tq = uint64(_now());
        vm.expectRevert(_err(IBreakwaterHook.NoEligiblePending.selector));
        hook.reopen();

        _warpBy(10);
        _publish(active); // the issuer re-confirms the unchanged control plane
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, active, "P23 (4): pending == active after an F7 quarantine");
        assertGt(st.pendingFirstSeen, tq);
        _heartbeatUntil(uint256(st.pendingFirstSeen) + T);

        hook.reopen();
        _assertState(IBreakwaterHook.State.ACTIVE);
        assertEq(hook.status().activeSwapHash, active);
        assertEq(hook.status().pendingSwapHash, bytes32(0));
    }

    // ------------------------------------------------------------------ T14a: QUARANTINED, grace expiry of the pending slot
    /// The G check runs while QUARANTINED too: a pending manifest that is not live and is older than T + G (strict) is
    /// cancelled with reason 1 (EXPIRED). The pool stays QUARANTINED and `quarantinedAt` does not move.
    function test_T14a_quarantinedGraceExpiryCancelsThePendingSlot() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 x = keccak256("a manifest that never goes live");
        (uint64 tq, uint64 firstSeen) = _quarantinedWithPending(x);

        vm.warp(uint256(firstSeen) + T + G); // not yet strictly past
        _poke();
        assertEq(hook.status().pendingSwapHash, x, "still pending at exactly T + G");

        vm.warp(uint256(firstSeen) + T + G + 1);
        assertLt(_now(), uint256(tq) + Q, "fixture: inside the quarantine window");
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, x, 1);
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, bytes32(0), "slot freed");
        assertEq(st.pendingFirstSeen, 0);
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.QUARANTINED), "still quarantined");
        assertEq(st.quarantinedAt, tq, "quarantinedAt does not move");
    }

    // ------------------------------------------------------------------ T14b: QUARANTINED, ENS cancels (reason 0) or replaces (reason 2)
    /// ENS names the active manifest again: the pending manifest is cancelled, reason 0 (REVERTED_TO_ACTIVE). Not an F7
    /// quarantine, so the active manifest is not accepted as a new pending one.
    function test_T14b_quarantinedEnsBackToActiveCancelsThePending() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 active = hook.status().activeSwapHash;
        bytes32 x = keccak256("x");
        (uint64 tq,) = _quarantinedWithPending(x);

        _warpBy(10);
        _publish(active);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, x, 0);
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, bytes32(0), "cancelled, not re-recorded as active");
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.QUARANTINED));
        assertEq(st.quarantinedAt, tq);
    }

    /// ENS names a third manifest: the old pending is cancelled with reason 2 (REPLACED), the new one is recorded with
    /// `firstSeen` = now, and the pool stays QUARANTINED.
    function test_T14b_quarantinedEnsThirdManifestReplacesThePending() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 x = keccak256("x");
        bytes32 y = keccak256("y");
        (uint64 tq,) = _quarantinedWithPending(x);

        _warpBy(10);
        _publish(y);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestCancelled(poker, x, 2);
        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestPending(poker, y, Ref.tripHashMvp(), uint64(_now()));
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(st.pendingSwapHash, y);
        assertEq(st.pendingFirstSeen, uint64(_now()), "notice period restarts for the new manifest");
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.QUARANTINED));
        assertEq(st.quarantinedAt, tq);
    }
}
