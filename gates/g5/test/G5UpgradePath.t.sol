// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {
    TransparentUpgradeableProxy,
    ITransparentUpgradeableProxy
} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC1967Proxy} from "oz49/proxy/ERC1967/ERC1967Proxy.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {G5UpgradePathLib} from "../src/G5UpgradePathLib.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {
    G5MockTokenV1,
    G5MockTokenV2,
    G5MockTokenEvil,
    G5MockUupsToken,
    G5Reader,
    G5StubSwapGuard,
    G5Attacker
} from "./G5Fixtures.sol";

/// @title G5: upgrade-path reads (real OZ 4.9.6 TransparentUpgradeableProxy + ProxyAdmin), refused classes, Q4 walk,
///        and T12 restore-before-swap. SPIKE tests; tokens are MOCK; the swap-time check is a STUB (not the hook).
/// @notice Run locally (`forge test`) AND against a fresh anvil node (`forge test --fork-url http://127.0.0.1:8545`,
///         see gates/run-gates.sh). Nothing touches a public network.
contract G5UpgradePathTest is Test {
    bytes32 internal constant IMPL_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
    bytes32 internal constant ADMIN_SLOT = 0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103;
    uint256 internal constant CAP = 1_000e18;

    G5Reader internal reader;
    G5MockTokenV1 internal v1;
    G5MockTokenV2 internal v2;
    G5MockTokenEvil internal evil;
    ProxyAdmin internal admin;
    address internal proxy;
    G5Attacker internal attacker;
    G5StubSwapGuard internal guard;

    function setUp() public {
        reader = new G5Reader();
        v1 = new G5MockTokenV1();
        v2 = new G5MockTokenV2();
        evil = new G5MockTokenEvil();
        attacker = new G5Attacker();
        admin = new ProxyAdmin();
        proxy = address(
            new TransparentUpgradeableProxy(
                address(v1), address(admin), abi.encodeCall(G5MockTokenV1.initialize, (address(attacker)))
            )
        );
        admin.transferOwnership(address(attacker));
        guard = new G5StubSwapGuard(reader, proxy, address(admin), CAP);
        attacker.wire(admin, proxy, guard);
    }

    function _pins() internal view returns (bytes32[3] memory p) {
        p[0] = proxy.codehash;
        p[1] = address(admin).codehash;
    }

    // ================================================================== U2 reads from a contract
    function test_G5_U2_readsMatchIndependentSources() public view {
        G5UpgradePathLib.U2Raw memory r = _raw();
        assertEq(r.tokenCodehash, proxy.codehash, "EXTCODEHASH(proxy)");
        assertEq(r.implementation, address(v1), "ProxyAdmin.getProxyImplementation");
        assertEq(r.implementation, address(uint160(uint256(vm.load(proxy, IMPL_SLOT)))), "== ERC-1967 impl slot");
        assertEq(r.proxyAdminOfToken, address(admin), "ProxyAdmin.getProxyAdmin");
        assertEq(r.proxyAdminOfToken, address(uint160(uint256(vm.load(proxy, ADMIN_SLOT)))), "== ERC-1967 admin slot");
        assertEq(r.proxyAdminOwner, address(attacker), "ProxyAdmin.owner");
        assertEq(r.proxyAdminCodehash, address(admin).codehash, "EXTCODEHASH(ProxyAdmin)");
        assertEq(
            reader.liveFh4U2(proxy, address(admin)),
            FingerprintEncoding.hashF4U2(proxy.codehash, address(admin), address(v1), address(admin), address(attacker)),
            "fh4 == M1 encoding of the tuple"
        );
        console.log("G5 U2 raw: implementation", r.implementation);
        console.log("G5 U2 raw: proxyAdmin", r.proxyAdminOfToken);
        console.log("G5 U2 raw: proxyAdminOwner", r.proxyAdminOwner);
        console.logBytes32(r.tokenCodehash);
        console.logBytes32(r.proxyAdminCodehash);
    }

    /// @notice THE property the design depends on (MUST-1.10): an upgrade changes what is read IN THE SAME
    ///         TRANSACTION, while EXTCODEHASH(proxy) does not change.
    function test_G5_U2_upgradeChangesReadInSameTransaction() public {
        bytes32 codeBefore = proxy.codehash;
        (bytes32 before, bytes32 afterUp) = attacker.readUpgradeRead(reader, address(v2));
        assertTrue(before != afterUp, "fh4 changed within one call");
        assertEq(proxy.codehash, codeBefore, "EXTCODEHASH(proxy) is unchanged by an upgrade");
        assertEq(_raw().implementation, address(v2));
        assertEq(G5MockTokenV1(proxy).version(), 2);
    }

    function test_G5_U2_ownershipTransferChangesFh4() public {
        bytes32 before = reader.liveFh4U2(proxy, address(admin));
        vm.prank(address(attacker));
        admin.transferOwnership(address(0xB0B));
        assertTrue(reader.liveFh4U2(proxy, address(admin)) != before);
    }

    function test_G5_U2_changeProxyAdminMakesReadUnreadable() public {
        ProxyAdmin other = new ProxyAdmin();
        vm.prank(address(attacker));
        admin.changeProxyAdmin(ITransparentUpgradeableProxy(proxy), address(other));
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, FieldIds.F4));
        reader.liveFh4U2(proxy, address(admin));
    }

    function test_G5_U2_pinnedReadAndTokenCodehashCheckedFirst() public {
        bytes32[3] memory p = _pins();
        assertEq(reader.read(FieldIds.U2, proxy, address(admin), p), reader.liveFh4U2(proxy, address(admin)));
        p[0] = keccak256("wrong");
        vm.expectRevert(
            abi.encodeWithSelector(IBreakwaterHook.ControlDrift.selector, FieldIds.F4, p[0], proxy.codehash)
        );
        reader.read(FieldIds.U2, proxy, address(admin), p);
    }

    /// @notice Expectation change (DECIDED by jan 2026-12-03, P15 U2-a; reason S-1): the honest OZ 4.9.6 TUP + ProxyAdmin
    ///         setup, which was ACCEPTED before (`test_G5_U2_assertReadableAcceptsTheRealSetup`), is now REFUSED at deploy.
    ///         The U2 read tests above are kept: they document what a U2 read can and cannot see.
    function test_G5_U2_realSetupIsRefusedAtDeploy() public {
        reader.read(FieldIds.U2, proxy, address(admin), _pins()); // still readable at the library level
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, address(admin), _pins());
    }

    function test_G5_U2_foreignProxyAdminIsRefused() public {
        ProxyAdmin foreign = new ProxyAdmin();
        bytes32[3] memory p = _pins();
        p[1] = address(foreign).codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, address(foreign), p);
    }

    // ================================================================== refused classes
    function test_G5_refuse_nonMvpClasses() public {
        uint8[5] memory cls = [uint8(1), 3, 4, 5, 255];
        for (uint256 i; i < cls.length; ++i) {
            vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
            reader.assertReadable(cls[i], proxy, address(admin), _pins());
        }
    }

    /// @notice Direct-admin UUPS (OZ 4.9.6 ERC1967Proxy + UUPSUpgradeable) declared as U2: refused with the designed
    ///         deploy-time error, whatever `aux` the deployer supplies.
    function test_G5_refuse_directAdminUupsDeclaredU2() public {
        address uups = _deployUups();
        address[3] memory auxes = [address(attacker), uups, address(admin)]; // EOA-like admin, itself, a real PA
        for (uint256 i; i < 3; ++i) {
            bytes32[3] memory p;
            p[0] = uups.codehash;
            p[1] = auxes[i].codehash;
            vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
            reader.assertReadable(FieldIds.U2, uups, auxes[i], p);
        }
    }

    /// @notice Q4: a UUPS proxy declared as U0. The U0 fh4 cannot see a UUPS upgrade (recorded below at the library
    ///         level), so the deploy check must refuse it.
    ///         Expectation change (DECIDED by jan 2026-12-03: "keep the opcode walk with the EIP-7702 check"): this was
    ///         `test_G5_Q4_uupsDeclaredU0IsAcceptedAndItsUpgradeIsInvisible`, which asserted acceptance (the gap). The deploy
    ///         check now runs the walk, so the same proxy is REFUSED.
    function test_G5_Q4_uupsDeclaredU0IsRefusedAndItsUpgradeWouldBeInvisible() public {
        address uups = _deployUups();
        bytes32[3] memory p;
        p[0] = uups.codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, uups, address(0), p); // refused by the walk (was: accepted)
        bytes32 fh4Before = reader.read(FieldIds.U0, uups, address(0), p);

        G5MockUupsToken impl2 = new G5MockUupsToken();
        vm.prank(address(attacker));
        G5MockUupsToken(uups).upgradeTo(address(impl2));
        assertEq(address(uint160(uint256(vm.load(uups, IMPL_SLOT)))), address(impl2), "upgrade happened");
        assertEq(reader.read(FieldIds.U0, uups, address(0), p), fh4Before, "U0 fh4 did NOT change: invisible");

        // The Q4 candidate (opcode walk) would refuse it at deploy:
        (bool found,,) = reader.measureScan(uups);
        assertTrue(found, "ERC1967Proxy runtime contains DELEGATECALL");
    }

    // ================================================================== Q4 walker
    function test_G5_Q4_walkerFindsDelegatecallInEveryProxyKind() public {
        (bool fTup,,) = reader.measureScan(proxy);
        (bool fUups,,) = reader.measureScan(_deployUups());
        assertTrue(fTup, "OZ 4.9.6 TransparentUpgradeableProxy");
        assertTrue(fUups, "OZ 4.9.6 ERC1967Proxy");
    }

    function test_G5_Q4_walkerOnPlainImplementations() public {
        (bool fV1, uint256 offV1,) = reader.measureScan(address(v1));
        (bool fLiveV1,,) = reader.measureScanLive(address(v1));
        console.log("G5 Q4 scan(G5MockTokenV1 impl): found", fV1, "offset", offV1);
        console.log("G5 Q4 scanLive(G5MockTokenV1 impl): found", fLiveV1);
        assertFalse(fLiveV1, "plain token: no reachable DELEGATECALL");
        // A plain token whose metadata trailer happens to contain 0xf4 would be falsely refused by `scan`;
        // recorded, not asserted, because it depends on the metadata hash.
        address pushData = address(0xA11CE);
        vm.etch(pushData, hex"63f4f4f4f400"); // PUSH4 0xf4f4f4f4, STOP
        (bool fPush,,) = reader.measureScan(pushData);
        assertFalse(fPush, "0xf4 inside PUSH data is not an instruction");
        address raw = address(0xB0B0);
        vm.etch(raw, hex"6000f4"); // PUSH1 0, DELEGATECALL
        (bool fRaw, uint256 offRaw,) = reader.measureScan(raw);
        assertTrue(fRaw);
        assertEq(offRaw, 2);
        address cc = address(0xB0B1);
        vm.etch(cc, hex"5bf2"); // JUMPDEST, CALLCODE
        (bool fCc,,) = reader.measureScan(cc);
        assertTrue(fCc, "CALLCODE is refused too");
    }

    /// @notice Q4 cost: worst case is 24,576 one-byte instructions (EIP-170 max code size).
    function test_G5_Q4_walkerGasOnMaxSizeCode() public {
        address worst = address(0xC0DE0001);
        vm.etch(worst, _filled(24_576, 0x5b)); // JUMPDEST x 24,576: every byte is an instruction
        (bool f1,, uint256 gWorst) = reader.measureScan(worst);
        (bool f1l,, uint256 gWorstLive) = reader.measureScanLive(worst);
        address push = address(0xC0DE0002);
        vm.etch(push, _filled(24_576, 0x7f)); // PUSH32 chains: 1 instruction per 33 bytes
        (bool f2,, uint256 gPush) = reader.measureScan(push);
        console.log("G5 Q4 scan gas, 24,576 x JUMPDEST", gWorst);
        console.log("G5 Q4 scanLive gas, 24,576 x JUMPDEST", gWorstLive);
        console.log("G5 Q4 scan gas, 24,576 bytes of PUSH32", gPush);
        assertFalse(f1 || f1l || f2);
        // m2-assessment §7 HYPOTHESIS was "<= ~1.5M". MEASURED ~3.0M: the hypothesis is REFUTED and recorded so.
        assertGt(gWorst, 1_500_000, "records the refutation of the 1.5M hypothesis");
        // What matters for feasibility: a one-time constructor cost that must fit, together with the hook's own
        // deployment, under the per-transaction gas cap (EIP-7825, 2^24 = 16,777,216; verify activation at M3).
        assertLt(gWorst, 16_777_216 / 4, "scan uses < 1/4 of the EIP-7825 per-tx cap");
    }

    /// @notice The assembly walk equals a plain-Solidity reference sweep on arbitrary code.
    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G5_Q4_walkerMatchesReference(bytes memory code) public {
        vm.assume(code.length > 0 && code.length <= 2048);
        address t = address(0xF022);
        vm.etch(t, code);
        (bool found, uint256 off,) = reader.measureScan(t);
        (bool rf, uint256 roff) = _refScan(code);
        assertEq(found, rf);
        assertEq(off, roff);
    }

    // ================================================================== T12 restore-before-swap
    /// T12(a): upgrade, mint, swap -> BLOCKED by F4 (live fh4 carries the evil implementation).
    function test_G5_T12a_upgradeMintSwap_isBlockedByF4() public {
        bytes32 liveEvil =
            FingerprintEncoding.hashF4U2(proxy.codehash, address(admin), address(evil), address(admin), address(attacker));
        vm.expectRevert(
            abi.encodeWithSelector(IBreakwaterHook.ControlDrift.selector, FieldIds.F4, guard.pinnedFh4(), liveEvil)
        );
        attacker.caseA_upgradeMintSwap(address(evil), 1e30);
    }

    /// T12(a'): upgrade, mint, downgrade, swap -> F4 restored; BOUNDED by the F7 cap only.
    function test_G5_T12a2_upgradeMintRestoreSwap_isBoundedByF7() public {
        attacker.caseA2_upgradeMintRestoreSwap(address(evil), address(v1), CAP); // exactly the cap: passes
        assertEq(G5MockTokenV1(proxy).balanceOf(address(attacker)), CAP, "attacker kept CAP");
    }

    function test_G5_T12a2_aboveCapIsBlockedByF7() public {
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.VelocityExceeded.selector, CAP + 1, CAP));
        attacker.caseA2_upgradeMintRestoreSwap(address(evil), address(v1), CAP + 1);
    }

    /// T12(b): grant minter, mint, revoke, swap -> F2 restored; BOUNDED by the F7 cap only.
    function test_G5_T12b_grantMintRevokeSwap_isBoundedByF7() public {
        attacker.caseB_grantMintRevokeSwap(CAP);
        assertEq(G5MockTokenV1(proxy).balanceOf(address(attacker)), CAP);
        assertEq(guard.liveFh2(), guard.pinnedFh2(), "minter set restored");
    }

    function test_G5_T12b_aboveCapIsBlockedByF7() public {
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.VelocityExceeded.selector, CAP + 1, CAP));
        attacker.caseB_grantMintRevokeSwap(CAP + 1);
    }

    /// T12(c): stealth credit (totalSupply untouched) + implementation slot restored from inside, then swap.
    ///         EXPECTED AND CONFIRMED: NOT BOUNDED in the v3 MVP. The swap-time checks see nothing.
    function test_G5_T12c_stealthCreditRestoreSwap_isUNBOUNDEDinMvp() public {
        uint256 huge = 1e30; // 10^12 x CAP
        uint256 supplyBefore = G5MockTokenV1(proxy).totalSupply();
        attacker.caseC_stealthCreditRestoreSwap(address(evil), address(v1), huge); // does NOT revert
        assertEq(G5MockTokenV1(proxy).balanceOf(address(attacker)), huge, "attacker holds 10^12 x CAP");
        assertEq(G5MockTokenV1(proxy).totalSupply(), supplyBefore, "totalSupply untouched");
        assertEq(_raw().implementation, address(v1), "implementation restored");
        assertEq(reader.liveFh4U2(proxy, address(admin)), guard.pinnedFh4(), "F4 identical to the pin");
        assertEq(guard.liveFh2(), guard.pinnedFh2(), "F2 identical to the pin");
        guard.checkSwap(); // and a later swap also passes
        console.log("G5 T12(c): attacker balance credited without bound", huge);
    }

    // ================================================================== helpers
    function _raw() internal view returns (G5UpgradePathLib.U2Raw memory) {
        return reader.readU2Raw(proxy, address(admin));
    }

    function _deployUups() internal returns (address) {
        G5MockUupsToken impl = new G5MockUupsToken();
        return address(new ERC1967Proxy(address(impl), abi.encodeCall(G5MockTokenV1.initialize, (address(attacker)))));
    }

    function _filled(uint256 n, uint8 b) internal pure returns (bytes memory out) {
        out = new bytes(n);
        for (uint256 i; i < n; ++i) {
            out[i] = bytes1(b);
        }
    }

    function _refScan(bytes memory code) internal pure returns (bool, uint256) {
        uint256 i;
        while (i < code.length) {
            uint8 op = uint8(code[i]);
            if (op == 0xf4 || op == 0xf2) return (true, i);
            i += (op >= 0x60 && op <= 0x7f) ? (op - 0x5f + 1) : 1;
        }
        return (false, code.length);
    }
}
