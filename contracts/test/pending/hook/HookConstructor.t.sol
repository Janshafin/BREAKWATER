// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../utils/BreakwaterFixture.sol";
import {Ref} from "../utils/Ref.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";

/// @title Constructor (BUILD_PLAN Step 15 pass 1, docs/interfaces.md §2 V9, V11, V12, §10 item 9)
/// @notice Constructor reverts are matched through `this.deployHookExternal()`; `_deployHook` must bubble them.
contract HookConstructorPendingTest is BreakwaterFixture {
    function _expectDeployRevert(bytes4 selector) internal {
        vm.expectRevert(abi.encodeWithSelector(selector));
        this.deployHookExternal();
    }

    /// @notice V9: Q >= T + 2P (here T + 2P = 600).
    function test_M3_CT01_qBelowTPlus2PRevertsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.Q = T + 2 * P - 1;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.Q = T + 2 * P; // control: the boundary is valid
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice A pinned codehash that does not match the token is refused at deploy.
    /// @dev    M3 expectation change (U2-a, P15; docs/evidence/m3/expectation-changes.md): the fixture token moves from
    ///         the U2 proxy to a U0 token, so the mismatch itself is what is refused. The U2 refusal has its own test
    ///         (CT02b).
    function test_M3_CT02_codehashMismatchRevertsUnreadableUpgradePath() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        bytes32 tokenPin = spec.pinnedCodehashes[0];
        spec.pinnedCodehashes[0] = keccak256("bw.pending.wrong-token-codehash");
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        spec.pinnedCodehashes[0] = tokenPin; // control: the matching pin deploys
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    /// @notice CT02b (U2-a, P15): an upgrade class other than U0 is refused at deploy, with correct pins too.
    function test_M3_CT02b_u2ProxyIsRefusedAtDeploy() public {
        _prepare(TokenKind.U2_PROXY, SNAPSHOT);
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        spec.pinnedCodehashes[1] = keccak256("bw.pending.wrong-proxyadmin-codehash");
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    /// @notice V11: T > 0 and P > 0 (a zero notice period would let a pending manifest mature instantly).
    function test_M3_CT08_zeroNoticeOrHeartbeatRevertsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.T = 0; // V9 still holds: Q = 720 >= 0 + 2 * 150
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.T = T;
        spec.P = 0; // V9 still holds: Q = 720 >= 300 + 0
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    /// @notice V12: U2 needs a non-zero ProxyAdmin binding. Assumption A-H17 (docs §2 precedence): pure validity
    ///         checks run before any deploy-time read, so this is InvalidSpec, not UnreadableUpgradePath.
    function test_M3_CT09_u2ZeroAuxRevertsInvalidSpec() public {
        _prepare(TokenKind.U2_PROXY, SNAPSHOT);
        spec.aux = address(0);
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    /// @notice V12: the token binding itself must be non-zero (same precedence as CT09).
    function test_M3_CT10_zeroTokenPinRevertsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.pinnedCodehashes[0] = bytes32(0);
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    /// @notice MANAGED: an absent manifest -> ManifestMalformed (the constructor is strict, the reader lenient).
    function test_M3_CT03_managedWithoutManifestRevertsManifestMalformed() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        _publishRaw("");
        _expectDeployRevert(IBreakwaterHook.ManifestMalformed.selector);
    }

    function test_M3_CT04_managedWithUnparseableManifestRevertsManifestMalformed() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        string memory m = Ref.manifest(_liveSwapHash(), Ref.tripHashMvp(), _specHash());
        bytes memory b = bytes(m);
        b[0] = "B"; // "Bw1:" is not a manifest
        _publishRaw(string(b));
        _expectDeployRevert(IBreakwaterHook.ManifestMalformed.selector);
    }

    /// @notice MANAGED: a manifest for another spec -> SpecMismatch.
    function test_M3_CT05_managedWithForeignSpecHashRevertsSpecMismatch() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        Ref.SpecParams memory other = spec;
        other.T = T + 1;
        _publishRaw(Ref.manifest(_liveSwapHash(), Ref.tripHashMvp(), Ref.specHash(other)));
        _expectDeployRevert(IBreakwaterHook.SpecMismatch.selector);
    }

    /// @notice MANAGED: a manifest whose swapHash is not the live fingerprint -> SpecMismatch.
    function test_M3_CT06_managedWithNonLiveSwapHashRevertsSpecMismatch() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        _publish(_swapHashWithMinter(newMinter));
        _expectDeployRevert(IBreakwaterHook.SpecMismatch.selector);
    }

    /// @notice MANAGED happy path: views reflect the §3/§4 formulas and nothing is pending.
    /// @dev    M3 expectation change (U2-a, P15): the fixture token moves from the U2 proxy to a U0 token. The U2
    ///         MANAGED refusal is CT07b.
    function test_M3_CT07_managedWithMatchingManifestDeploysActive() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        hook = IBreakwaterHook(this.deployHookExternal());
        assertEq(uint8(hook.mode()), uint8(IBreakwaterHook.Mode.MANAGED));
        assertEq(hook.specHash(), _specHash());
        assertEq(hook.liveSwapHash(), _liveSwapHash());
        IBreakwaterHook.Status memory st = hook.status();
        assertEq(uint8(st.state), uint8(IBreakwaterHook.State.ACTIVE));
        assertEq(st.activeSwapHash, _liveSwapHash());
        assertEq(st.activeTripHash, Ref.tripHashMvp());
        assertEq(st.pendingSwapHash, bytes32(0));
        assertEq(st.quarantinedAt, 0);
        assertEq(st.reopenedAt, 0);
    }

    /// @notice CT07b (U2-a, P15): the ANKR-shaped U2 token is refused in MANAGED mode as well.
    function test_M3_CT07b_u2ManagedIsRefusedAtDeploy() public {
        _prepare(TokenKind.U2_PROXY, MANAGED);
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }
}
