// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {HarnessSuite} from "../utils/PendingBase.sol";
import {Ref} from "../utils/Ref.sol";
import {IUpgradePathHarness} from "../harness/IUpgradePathHarness.sol";
import {
    MockAccessControlToken,
    ProxiedAccessControlTokenV1,
    MaliciousTokenImplV2,
    MockUUPSToken
} from "../mocks/MockTokens.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {
    TransparentUpgradeableProxy,
    ITransparentUpgradeableProxy
} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

/// @title UpgradePath (M3: U0, U2) — BUILD_PLAN Step 9, Plan v3 §F.1, docs/interfaces.md §3.2
/// @notice Uses the real vendored OZ 4.9.6 TransparentUpgradeableProxy + ProxyAdmin. Expected fh4 values are computed
///         in-test with `keccak256(abi.encode(...))` from the §3.2 tuple (see utils/Ref.sol), never hard-coded.
contract UpgradePathPendingTest is HarnessSuite {
    IUpgradePathHarness internal h;

    address internal paOwner;
    address internal admin;
    address internal minter;

    MockAccessControlToken internal plainToken; // U0
    ProxyAdmin internal pa; // U2 aux
    address internal implV1;
    address internal implV2;
    address internal proxy; // U2 token
    address internal uupsProxy; // refused

    function _harnessArtifact() internal pure override returns (string memory) {
        return "UpgradePathHarness.sol:UpgradePathHarness";
    }

    function _harnessMilestone() internal pure override returns (string memory) {
        return "M3";
    }

    function setUp() public override {
        super.setUp();
        h = IUpgradePathHarness(harness);
        paOwner = makeAddr("proxyAdminOwner");
        admin = makeAddr("admin");
        minter = makeAddr("minter");

        plainToken = new MockAccessControlToken(admin, minter);

        implV1 = address(new ProxiedAccessControlTokenV1());
        implV2 = address(new MaliciousTokenImplV2());
        vm.prank(paOwner);
        pa = new ProxyAdmin(); // OZ 4.9.6 Ownable: owner = deployer
        proxy = address(
            new TransparentUpgradeableProxy(
                implV1, address(pa), abi.encodeCall(ProxiedAccessControlTokenV1.initialize, (admin, minter))
            )
        );

        address uupsImpl = address(new MockUUPSToken());
        uupsProxy = address(new ERC1967Proxy(uupsImpl, abi.encodeCall(MockUUPSToken.initialize, (admin, minter))));
    }

    // ------------------------------------------------------------------ helpers
    function _pinnedU0(address token) internal view returns (bytes32[3] memory p) {
        p[0] = token.codehash;
    }

    function _pinnedU2(address token, address aux) internal view returns (bytes32[3] memory p) {
        p[0] = token.codehash;
        p[1] = aux.codehash;
    }

    function _expectedU2(address impl, address owner) internal view returns (bytes32) {
        return Ref.fhU2(proxy.codehash, address(pa), impl, address(pa), owner);
    }

    function _drift(bytes32 expected, bytes32 live) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.ControlDrift.selector, uint8(4), expected, live);
    }

    function _unreadablePath() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.UnreadableUpgradePath.selector);
    }

    // ------------------------------------------------------------------ U0
    function test_M3_U0_readIsKeccakOfTokenCodehash() public view requiresHarness {
        address t = address(plainToken);
        assertEq(h.read(Ref.U0, t, address(0), _pinnedU0(t)), keccak256(abi.encode(t.codehash)));
    }

    function test_M3_U0_pinnedCodehashMismatchRevertsControlDrift4() public requiresHarness {
        address t = address(plainToken);
        bytes32[3] memory p;
        p[0] = keccak256("bw.pending.not-the-token");
        // M3 expectation change (P3, A-U1): the payload is fh4 = keccak256(abi.encode(codehash)), not raw codehashes.
        vm.expectRevert(_drift(Ref.fhU0(p[0]), Ref.fhU0(t.codehash)));
        h.read(Ref.U0, t, address(0), p);
    }

    function test_M3_U0_codeReplacedAfterPinningRevertsControlDrift4() public requiresHarness {
        address t = address(plainToken);
        bytes32[3] memory p = _pinnedU0(t);
        vm.etch(t, address(new MockUUPSToken()).code);
        // M3 expectation change (P3, A-U1): field hashes, not raw codehashes.
        vm.expectRevert(_drift(Ref.fhU0(p[0]), Ref.fhU0(t.codehash)));
        h.read(Ref.U0, t, address(0), p);
    }

    // ------------------------------------------------------------------ U2 (OZ 4.9.6 transparent + ProxyAdmin)
    // M3 expectation change (decision U2-a, P15; approved list R1): the MVP library reads U0 only, so every U2 read
    // and every U2 assertReadable reverts UnreadableUpgradePath(). The fixture facts that motivated U2-a (an upgrade
    // that leaves the proxy codehash unchanged) are still asserted, because they are the reason U2 is refused.
    function test_M3_U2_readMatchesTheSpecTuple() public requiresHarness {
        // The vendored ProxyAdmin really reports what the tuple claims (guards the fixture, not the library).
        assertEq(pa.getProxyImplementation(ITransparentUpgradeableProxy(proxy)), implV1);
        assertEq(pa.getProxyAdmin(ITransparentUpgradeableProxy(proxy)), address(pa));
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    /// @notice MUST-1.10 at library level: `ProxyAdmin.upgrade` changes fh4 while the proxy codehash stays the same.
    function test_M3_U2_proxyAdminUpgradeChangesF4() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        bytes32 codehashBefore = proxy.codehash;
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);

        vm.prank(paOwner);
        pa.upgrade(ITransparentUpgradeableProxy(proxy), implV2);

        assertEq(proxy.codehash, codehashBefore, "fixture: a transparent upgrade must not change the proxy codehash");
        assertTrue(_expectedU2(implV2, paOwner) != _expectedU2(implV1, paOwner), "reference: fh4 tuple changes");
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    function test_M3_U2_proxyAdminOwnershipTransferChangesF4() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        address newOwner = makeAddr("newProxyAdminOwner");
        vm.prank(paOwner);
        pa.transferOwnership(newOwner);
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    /// @notice After `changeProxyAdmin`, the pinned ProxyAdmin can no longer read the proxy: fail closed with F4.
    function test_M3_U2_changeProxyAdminMakesF4Unreadable() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        vm.prank(paOwner);
        pa.changeProxyAdmin(ITransparentUpgradeableProxy(proxy), makeAddr("someOtherAdmin"));
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    function test_M3_U2_tokenCodehashIsCheckedFirst() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        p[0] = keccak256("bw.pending.wrong-proxy-codehash");
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    function test_M3_U2_proxyCodeReplacedRevertsControlDrift4() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        vm.etch(proxy, implV2.code);
        vm.expectRevert(_unreadablePath());
        h.read(Ref.U2, proxy, address(pa), p);
    }

    // ------------------------------------------------------------------ assertReadable (constructor only)
    function test_M3_U_assertReadableAcceptsU0AndU2() public requiresHarness {
        h.assertReadable(Ref.U0, address(plainToken), address(0), _pinnedU0(address(plainToken)));
        // M3 expectation change (U2-a, P15): U2 is refused at deploy by class.
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U2, proxy, address(pa), p);
    }

    function test_M3_U_assertReadableRefusesEveryNonMvpClass() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        uint8[5] memory classes = [Ref.U1, Ref.U3, Ref.U4, uint8(5), uint8(255)];
        for (uint256 i = 0; i < classes.length; i++) {
            vm.expectRevert(_unreadablePath());
            h.assertReadable(classes[i], proxy, address(pa), p);
        }
    }

    /// @notice "a UUPS token with a direct admin is refused at deploy" (Step 9 Done-when), declared as U2.
    function test_M3_U_assertReadableRefusesUupsToken() public requiresHarness {
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U2, uupsProxy, address(pa), _pinnedU2(uupsProxy, address(pa)));
    }

    function test_M3_U_assertReadableRefusesTokenCodehashMismatch() public requiresHarness {
        bytes32[3] memory p0 = _pinnedU0(address(plainToken));
        p0[0] = keccak256("bw.pending.wrong");
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U0, address(plainToken), address(0), p0);

        bytes32[3] memory p2 = _pinnedU2(proxy, address(pa));
        p2[0] = keccak256("bw.pending.wrong");
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U2, proxy, address(pa), p2);
    }

    function test_M3_U_assertReadableRefusesProxyAdminCodehashMismatch() public requiresHarness {
        bytes32[3] memory p = _pinnedU2(proxy, address(pa));
        p[1] = keccak256("bw.pending.wrong-proxyadmin-codehash");
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U2, proxy, address(pa), p);
    }

    function test_M3_U_assertReadableRefusesAProxyAdminThatDoesNotAdministerTheToken() public requiresHarness {
        vm.prank(paOwner);
        ProxyAdmin foreign = new ProxyAdmin(); // same codehash as `pa`, but not the proxy's admin
        assertEq(address(foreign).codehash, address(pa).codehash);
        vm.expectRevert(_unreadablePath());
        h.assertReadable(Ref.U2, proxy, address(foreign), _pinnedU2(proxy, address(foreign)));
    }
}
