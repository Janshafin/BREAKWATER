// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {Ref} from "../utils/Ref.sol";
import {MockEnsResolver} from "../mocks/MockENS.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";

/// @title ENS isolated from beforeSwap (Plan v3 §B Correction D, §J D1–D7)
/// @notice beforeSwap reads only hook storage and the token's control plane; ENS is read only in poke(), reopen()
///         and the MANAGED constructor.
contract HookEnsIsolationPendingTest is BreakwaterFixture {
    /// @dev Per-test setup (not setUp()) so every test id reports its own failure.
    modifier withPool() {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _;
    }

    function _swapOutcome() internal returns (int256) {
        return BalanceDelta.unwrap(_swapSellToken());
    }

    /// @notice D1: the resolver reverts, live == active -> the swap succeeds with the same output as before.
    function test_M3_D1_resolverRevertsSwapOutputUnchanged() public withPool {
        uint256 snap = vm.snapshotState();
        int256 baseline = _swapOutcome();
        vm.revertToState(snap);

        resolver.setMode(MockEnsResolver.Mode.REVERT);
        assertEq(_swapOutcome(), baseline, "swap output depends on ENS");
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice D2: the resolver returns a malformed record -> the swap is unchanged.
    function test_M3_D2_malformedRecordSwapOutputUnchanged() public withPool {
        uint256 snap = vm.snapshotState();
        int256 baseline = _swapOutcome();
        vm.revertToState(snap);

        _publishRaw("bw1:0xnot-a-manifest");
        assertEq(_swapOutcome(), baseline, "swap output depends on the ENS record");
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice D3: poisoned ENS — root, sub-registries and resolver are all INVALID (0xfe). ACTIVE swaps still
    ///         succeed in both directions, so no ENS call is reachable from beforeSwap.
    function test_M3_D3_poisonedEnsActiveSwapsSucceed() public withPool {
        vm.etch(address(ensRoot), hex"fe");
        vm.etch(address(ensEth), hex"fe");
        vm.etch(address(ensIssuer), hex"fe");
        vm.etch(address(resolver), hex"fe");
        _swapSellToken();
        _swap(false, SWAP_AMOUNT);
        _swapSellToken();
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice D4: `vm.expectCall(addr, "", 0)` — not a single call to any ENS contract during swaps.
    function test_M3_D4_noEnsCallDuringSwaps() public withPool {
        vm.expectCall(address(ensRoot), "", 0);
        vm.expectCall(address(ensEth), "", 0);
        vm.expectCall(address(ensIssuer), "", 0);
        vm.expectCall(address(resolver), "", 0);
        _swapSellToken();
        _swap(false, SWAP_AMOUNT);
    }

    /// @dev Announce M' at t0, heartbeat at t0+P and t0+T, then make the change live at t0+T without poking.
    function _maturedUnpromoted() internal returns (bytes32 mOld, bytes32 mPrime) {
        mOld = hook.status().activeSwapHash;
        mPrime = _announceNewMinter();
        uint256 t0 = _now();
        _heartbeatUntil(t0 + T);
        _grantMinter(newMinter);
        assertEq(_liveSwapHash(), mPrime, "fixture: live must equal the matured manifest");
    }

    /// @notice D5: a matured, unpromoted pending manifest -> the swap reverts PromotionRequired() (no ENS in swaps).
    function test_M4_D5_maturedUnpromotedPendingRevertsPromotionRequired() public withPool {
        _maturedUnpromoted();
        expectHookRevert(_err(IBreakwaterHook.PromotionRequired.selector));
        _swapSellToken();
        _assertState(IBreakwaterHook.State.PENDING);
    }

    /// @notice D6: a permissionless poke promotes it after re-reading ENS (and does not promote without ENS).
    function test_M4_D6_permissionlessPokePromotesAfterEnsReread() public withPool {
        (bytes32 mOld, bytes32 mPrime) = _maturedUnpromoted();
        address anyone = makeAddr("anyone");

        uint256 snap = vm.snapshotState();
        resolver.setMode(MockEnsResolver.Mode.REVERT);
        _pokeAs(anyone);
        assertEq(hook.status().activeSwapHash, mOld, "promoted without ENS confirming the manifest");
        vm.revertToState(snap);

        vm.expectEmit(true, true, true, true, address(hook));
        emit IBreakwaterHook.ManifestActivated(anyone, mPrime, Ref.tripHashMvp());
        _pokeAs(anyone);

        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.ACTIVE));
        assertEq(st.activeSwapHash, mPrime);
        assertEq(st.pendingSwapHash, bytes32(0), "pending not cleared on promotion");
    }

    /// @notice D7: the next swap follows the new active state (and the old state is now drift on F2).
    function test_M4_D7_nextSwapFollowsTheNewActiveState() public withPool {
        (, bytes32 mPrime) = _maturedUnpromoted();
        _poke();
        assertEq(hook.status().activeSwapHash, mPrime);
        _swapSellToken();

        bytes32 fh2New = _liveFieldHashes()[2];
        _revokeMinter(newMinter); // back to the OLD control plane
        bytes32 fh2Old = _liveFieldHashes()[2];
        expectHookRevert(_errControlDrift(Ref.F2, fh2New, fh2Old));
        _swapSellToken();
    }
}
