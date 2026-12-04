// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {MockAccessControlToken} from "../pending/mocks/MockTokens.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {FieldIds} from "src/lib/FieldIds.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @dev AccessControl token with the optional F0 getter (IControlEpoch).
contract EpochToken is MockAccessControlToken {
    uint256 public controlEpoch;

    constructor(address admin, address minter) MockAccessControlToken(admin, minter) {}

    function bump() external {
        controlEpoch++;
    }
}

/// @title Hook stage 1 (constructor, beforeInitialize, beforeAddLiquidity, beforeSwap, views)
/// @notice Behaviour the pending suites do not pin: V13/V14, C1/C3/C4/C5/C6, cut fields, the opcode walk, swap-time
///         role caps, F4 drift, F7 width, F0. Constructor reverts are matched through `deployHookExternal`.
contract HookStage1Test is BreakwaterFixture {
    function _expectDeployRevert(bytes memory reason) internal {
        vm.expectRevert(reason);
        this.deployHookExternal();
    }

    function _expectDeployRevert(bytes4 selector) internal {
        _expectDeployRevert(abi.encodeWithSelector(selector));
    }

    function _unreadable(uint8 f) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, f);
    }

    function _grantAdmins(uint256 n) internal {
        for (uint256 i; i < n; ++i) {
            vm.prank(issuerAdmin);
            IAccessControl(token).grantRole(Ref.DEFAULT_ADMIN_ROLE, makeAddr(string.concat("admin", vm.toString(i))));
        }
    }

    function _grantMinters(uint256 n) internal {
        for (uint256 i; i < n; ++i) {
            _grantMinter(makeAddr(string.concat("minter", vm.toString(i))));
        }
    }

    // ------------------------------------------------------------------ V13 (P4): T and P floors
    function test_V13_mainnetFloorsApply() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        vm.chainId(1);
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector); // demo T=300, P=150 below 3600 / 600
        spec.T = 3599;
        spec.P = 600;
        spec.Q = 3599 + 1200;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.T = 3600;
        spec.P = 599;
        spec.Q = 3600 + 1198;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.P = 600;
        spec.Q = 3600 + 1200;
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    function test_V13_sepoliaAndLocalFloorIs60Seconds() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        uint256[2] memory chains = [uint256(11155111), uint256(31337)];
        for (uint256 i; i < chains.length; ++i) {
            vm.chainId(chains[i]);
            spec.T = 59;
            spec.P = 1;
            spec.Q = 61;
            _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
            spec.T = 60;
            spec.Q = 62;
            IBreakwaterHook h = IBreakwaterHook(this.deployHookExternal());
            assertEq(uint8(h.status().state), uint8(IBreakwaterHook.State.ACTIVE));
        }
    }

    /// The floor follows `block.chainid`, never `spec.chainId` (proposal P25 records the difference with the TS
    /// validator). Both directions are pinned with `vm.chainId`.
    function test_V13_floorFollowsBlockChainidNotSpecChainId() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        // Deployed on local (31337), spec claims mainnet: the testnet floor still applies.
        spec.chainId = 1;
        spec.T = 60;
        spec.P = 1;
        spec.Q = 62;
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
        // Deployed on mainnet, spec claims Sepolia: the mainnet floor applies and the deploy reverts.
        vm.chainId(1);
        spec.chainId = 11155111;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.chainId = 1; // control: the same T and P are refused on chain 1 whatever the spec says
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    // ------------------------------------------------------------------ V14 and the MVP cut parameters
    function test_V14_velocityCapAtTwoPow96IsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.velocityCap = 1 << 96;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.velocityCap = (1 << 96) - 1;
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    function test_cutParametersAreInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.baseFeePips = 500;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.baseFeePips = FEE;
        spec.maxDropTicks = 1;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.maxDropTicks = 0;
        spec.bandWindow = 1;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.bandWindow = 0;
        spec.reopenFeeStartPips = 1;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.reopenFeeStartPips = 0;
        spec.reopenDecaySecs = 1;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    function test_modeBindingsV8() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        spec.mode = 2;
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.mode = MANAGED;
        spec.rootRegistry = address(0);
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    // ------------------------------------------------------------------ C2 / MVP field set
    function test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.upgradeClass = FieldIds.U3; // aux = 0 and pin[1] = 0 hold for U3
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        spec.aux = address(0xBEEF);
        spec.pinnedCodehashes[1] = keccak256("aux");
        spec.upgradeClass = FieldIds.U1;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        spec.upgradeClass = FieldIds.U4;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        spec.upgradeClass = 5; // V7
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    function test_nonMvpFieldMaskBitsAreUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.fieldMask = Ref.HAS_MINTERS | FieldIds.HAS_SAFE;
        spec.safe = address(0x5AFE);
        spec.pinnedCodehashes[2] = keccak256("safe");
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    // ------------------------------------------------------------------ C1: the token must be readable as U0
    function test_C1_tokenWithoutCodeIsRefused() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        address eoa = makeAddr("funded-eoa");
        vm.deal(eoa, 1 ether); // an existing account without code: codehash = keccak256("")
        spec.token = eoa;
        spec.pinnedCodehashes[0] = keccak256("");
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    function test_C1_eip7702DelegationDesignatorIsRefused() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        address acct = makeAddr("delegated");
        vm.etch(acct, abi.encodePacked(hex"ef0100", address(token)));
        assertEq(acct.code.length, 23);
        spec.token = acct;
        spec.pinnedCodehashes[0] = acct.codehash;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    function test_C1_delegatecallInCodeIsRefused_pushDataIsSkipped() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        address bad = makeAddr("has-delegatecall");
        vm.etch(bad, hex"6000f4"); // PUSH1 0; DELEGATECALL
        spec.token = bad;
        spec.pinnedCodehashes[0] = bad.codehash;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        vm.etch(bad, hex"60f4fd"); // PUSH1 0xf4; REVERT: 0xf4 is push data, not an opcode
        spec.pinnedCodehashes[0] = bad.codehash;
        // The walk now passes; the deploy fails later because this code has no getters (fail closed).
        _expectDeployRevert(_unreadable(FieldIds.F1));
        vm.etch(bad, hex"60005bf2"); // CALLCODE after a JUMPDEST
        spec.pinnedCodehashes[0] = bad.codehash;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    /// Known limit P24 option (a): frozen bytes of an honest token whose metadata trailer holds 0xf4 are refused.
    function test_C1_knownLimit_honestTokenWithF4InTrailerIsRefused() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        bytes memory code = vm.parseBytes(
            string.concat("0x", vm.trim(vm.readFile("test/m3/fixtures/G5MockTokenV2.trailer-f4.runtime.hex")))
        );
        address honest = makeAddr("g5.trailerF4");
        vm.etch(honest, code);
        assertEq(honest.codehash, 0x593e85275115c0b903a9cffff74fa62aedba4e113dee64ed295cb0f84e389091);
        spec.token = honest;
        spec.pinnedCodehashes[0] = honest.codehash;
        _expectDeployRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    // ------------------------------------------------------------------ C3 / C4 (P13, P20)
    function test_C3_tenMembersInTotalDeploy_elevenAreUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        _grantMinters(8); // 1 admin + 1 + 8 = 10
        hook = IBreakwaterHook(this.deployHookExternal());
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    function test_C3_elevenMembersInTotalAreUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        _grantMinters(9); // 11
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    function test_C3_elevenAdminsAreUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        _grantAdmins(10); // 11 admins
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    function test_C4_maskedF2WithALiveMinterIsUnsupportedToken() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.fieldMask = 0; // F2 masked, but the token has issuerMinter
        _expectDeployRevert(IBreakwaterHook.UnsupportedToken.selector);
    }

    // ------------------------------------------------------------------ C5 / C6 (P9, P10)
    function test_C5_ensNodeMustBeTheNamehashOfTheLabels() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32 node = spec.ensNode;
        spec.ensNode = keccak256("other");
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
        spec.ensNode = node;
        hook = IBreakwaterHook(this.deployHookExternal()); // control
        _assertState(IBreakwaterHook.State.ACTIVE);
    }

    function test_C6_moreThanThreeLabelsIsInvalidSpec() public {
        _prepare(TokenKind.ACCESS_CONTROL, MANAGED);
        ensLabels.push("extra"); // four labels
        _expectDeployRevert(IBreakwaterHook.InvalidSpec.selector);
    }

    // ------------------------------------------------------------------ swap path (pool set up, no poke needed)
    /// F4 (U0): any change of the token's code is drift on field 4 with FIELD HASHES, never raw codehashes (P3).
    function test_F4_codeChangeRevertsControlDriftWithFieldHashes() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _swapSellToken();
        bytes32 oldCodehash = token.codehash;
        vm.etch(token, bytes.concat(token.code, hex"00")); // same behaviour, other codehash
        bytes32 newCodehash = token.codehash;
        assertTrue(newCodehash != oldCodehash);
        expectHookRevert(_errControlDrift(Ref.F4, Ref.fhU0(oldCodehash), Ref.fhU0(newCodehash)));
        _swapSellToken();
    }

    /// P13 at swap time: 10 members in total are readable (the change is drift), 11 are FieldUnreadable(2).
    function test_P13_swapTimeRoleCap() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        bytes32[7] memory active = _liveFieldHashes();
        _grantMinters(8); // 10 members: readable
        bytes32 fh2 = _liveFieldHashes()[2];
        expectHookRevert(_errControlDrift(Ref.F2, active[2], fh2));
        _swapSellToken();
        _grantMinter(makeAddr("the-eleventh"));
        expectHookRevert(_unreadable(Ref.F2));
        _swapSellToken();
    }

    /// An admin set above 10 alone trips the per-role bound first: FieldUnreadable(1), not (2).
    function test_P13_adminSetAboveCapIsField1() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _grantAdmins(10); // 11 admins
        expectHookRevert(_unreadable(Ref.F1));
        _swapSellToken();
    }

    /// C7: a supply of 2^127 or more is unreadable for F7 (fail closed, no truncation).
    function test_C7_supplyAtTwoPow127IsFieldUnreadable7AtSwap() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _mintTo(attacker, (1 << 127));
        expectHookRevert(_unreadable(FieldIds.F7));
        _swapSellToken();
    }

    function test_C7_supplyAtTwoPow127IsFieldUnreadable7AtDeploy() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        _mintTo(attacker, (1 << 127));
        _expectDeployRevert(_unreadable(FieldIds.F7));
    }

    /// F7 is rate-bounded, not banked, and a no-movement swap does not write the bucket word.
    function test_F7_swapWithoutSupplyMovementDoesNotWriteTheBucket() public {
        _setUpPool(TokenKind.ACCESS_CONTROL, MANAGED);
        _warpBy(10);
        vm.record();
        _swapSellToken();
        (, bytes32[] memory writes) = vm.accesses(address(hook));
        assertEq(writes.length, 0, "a swap with no mint wrote hook storage");
    }

    // ------------------------------------------------------------------ F0 (HAS_EPOCH)
    function test_F0_epochTokenIsReadAndChangesTheSwapHash() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        EpochToken t = new EpochToken(issuerAdmin, issuerMinter);
        spec.token = address(t);
        spec.pinnedCodehashes[0] = address(t).codehash;
        spec.fieldMask = FieldIds.HAS_EPOCH | FieldIds.HAS_MINTERS;
        hook = IBreakwaterHook(this.deployHookExternal());

        bytes32 before = hook.liveSwapHash();
        bytes32[7] memory fh;
        fh[0] = FingerprintEncoding.hashF0(0);
        address[] memory a = new address[](1);
        a[0] = issuerAdmin;
        address[] memory m = new address[](1);
        m[0] = issuerMinter;
        fh[1] = FingerprintEncoding.hashF1Admins(a);
        fh[2] = FingerprintEncoding.hashF2(m);
        fh[4] = FingerprintEncoding.hashF4U0(address(t).codehash);
        assertEq(before, FingerprintEncoding.swapHash(fh, new uint32[](0)));

        t.bump();
        assertTrue(hook.liveSwapHash() != before, "the epoch is part of the fingerprint");
    }

    function test_F0_tokenWithoutTheGetterIsFieldUnreadable0() public {
        _prepare(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        spec.fieldMask = FieldIds.HAS_EPOCH | FieldIds.HAS_MINTERS;
        _expectDeployRevert(_unreadable(FieldIds.F0));
    }

    // ------------------------------------------------------------------ views
    function test_views_afterDeploy() public {
        _setUpPool(TokenKind.OWNABLE, SNAPSHOT);
        assertEq(hook.specHash(), _specHash());
        assertEq(hook.liveSwapHash(), _liveSwapHash());
        assertFalse(hook.isQuarantined());
        vm.etch(token, hex""); // live read of a codeless token: FieldUnreadable, view reverts
        vm.expectRevert(_unreadable(FieldIds.F1));
        hook.liveSwapHash();
    }
}
