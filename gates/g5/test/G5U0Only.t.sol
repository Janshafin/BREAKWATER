// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE CODE (M2 gate G5). Task 2 after reviewer S: the deploy-time check (`G5Reader.assertReadable`, what the
// hook constructor would run) accepts U0 only. DECIDED by jan 2026-12-03: refuse U2 (P15 option U2-a); keep the
// opcode walk with the EIP-7702 check (P6 + S-2); U1, U3 and U4 stay refused, unchanged ("U0 only").

import {Test} from "forge-std/Test.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {
    TransparentUpgradeableProxy,
    ITransparentUpgradeableProxy
} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G5MockTokenV1, G5MockTokenV2, G5Reader} from "./G5Fixtures.sol";

/// An implementation that answers the transparent-proxy admin getters itself (the S-1 attack implementation).
contract G5U0OnlyEvilImpl is G5MockTokenV1 {
    address public immutable fakeImpl;
    address public immutable fakeAdmin;

    constructor(address i, address a) {
        fakeImpl = i;
        fakeAdmin = a;
    }

    function implementation() external view returns (address) {
        return fakeImpl;
    }

    function admin() external view returns (address) {
        return fakeAdmin;
    }
}

contract G5U0OnlyTest is Test {
    G5Reader internal reader;
    G5MockTokenV1 internal v1;
    ProxyAdmin internal admin;
    address internal proxy;
    address internal owner = makeAddr("proxyAdminOwner");

    function setUp() public {
        reader = new G5Reader();
        v1 = new G5MockTokenV1();
        admin = new ProxyAdmin();
        proxy = address(
            new TransparentUpgradeableProxy(
                address(v1), address(admin), abi.encodeCall(G5MockTokenV1.initialize, (owner))
            )
        );
        admin.transferOwnership(owner);
    }

    function _u2Pins() internal view returns (bytes32[3] memory p) {
        p[0] = proxy.codehash;
        p[1] = address(admin).codehash;
    }

    function _u0Pins(address t) internal view returns (bytes32[3] memory p) {
        p[0] = t.codehash;
    }

    /// (1) A U2 proxy (honest OZ 4.9.6 TUP + its own ProxyAdmin) is refused with the designed error.
    function test_U0Only_U2ProxyIsRefused() public {
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, address(admin), _u2Pins());
    }

    /// (1b) The same proxy cannot be smuggled in as U0: the opcode walk finds the proxy's DELEGATECALL.
    function test_U0Only_U2ProxyDeclaredU0IsRefused() public {
        (bool found,,) = reader.measureScan(proxy);
        assertTrue(found, "TUP runtime contains DELEGATECALL");
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, proxy, address(0), _u0Pins(proxy));
    }

    /// (2) "Upgrade, then hand the admin role to an outside wallet" (S-1) cannot fool the hook: after the attack the
    ///     library-level U2 read is fooled (recorded), but no class is accepted at deploy, so no hook can exist for the
    ///     token. Checked for every class 0..4 and for a U0 declaration.
    function test_U0Only_S1UpgradeThenAdminHandoffCannotFoolDeploy() public {
        bytes32 fh4Pinned = reader.liveFh4U2(proxy, address(admin));
        G5U0OnlyEvilImpl evil = new G5U0OnlyEvilImpl(address(v1), address(admin));
        vm.startPrank(owner);
        admin.upgrade(ITransparentUpgradeableProxy(proxy), address(evil));
        admin.changeProxyAdmin(ITransparentUpgradeableProxy(proxy), makeAddr("outsideWallet"));
        vm.stopPrank();
        assertEq(reader.liveFh4U2(proxy, address(admin)), fh4Pinned, "record: the U2 read is fooled (why U2 is refused)");
        for (uint8 c; c <= 4; ++c) {
            vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
            reader.assertReadable(c, proxy, address(admin), _u2Pins());
        }
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, proxy, address(0), _u0Pins(proxy));
    }

    /// (3) U0 still passes: a plain, non-proxy token is accepted, and its fh4 is EXTCODEHASH-based.
    function test_U0Only_plainTokenAccepted() public {
        G5MockTokenV1 plain = new G5MockTokenV1();
        assertFalse(reader.refusesU0(address(plain)), "positive control: the walk accepts the plain token");
        reader.assertReadable(FieldIds.U0, address(plain), address(0), _u0Pins(address(plain)));
        assertEq(
            reader.read(FieldIds.U0, address(plain), address(0), _u0Pins(address(plain))),
            FingerprintEncoding.hashF4U0(address(plain).codehash)
        );
        G5MockTokenV2 plain2 = new G5MockTokenV2();
        reader.assertReadable(FieldIds.U0, address(plain2), address(0), _u0Pins(address(plain2)));
    }

    /// (3b) U0 with a wrong pinned codehash is still refused (the existing A-U1 rule, unchanged).
    function test_U0Only_wrongPinIsRefused() public {
        G5MockTokenV1 plain = new G5MockTokenV1();
        bytes32[3] memory p;
        p[0] = bytes32(uint256(1));
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, address(plain), address(0), p);
    }

    /// (3c) U1, U3 and U4 behave exactly as before this change: refused with the designed error (jan: "U0 only").
    ///      Tried both with a plain token and with the proxy, so no class is accepted for either.
    function test_U0Only_U1U3U4StillRefusedUnchanged() public {
        G5MockTokenV1 plain = new G5MockTokenV1();
        uint8[3] memory cls = [FieldIds.U1, FieldIds.U3, FieldIds.U4];
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
            reader.assertReadable(cls[i], address(plain), address(0), _u0Pins(address(plain)));
            vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
            reader.assertReadable(cls[i], proxy, address(admin), _u2Pins());
        }
    }

    /// (4) Reviewer 2 finding R2-1: an address with no code is refused as U0: never touched (codehash 0), a funded
    ///     EOA (codehash keccak("")) and the SHA-256 precompile. Before the fix all three were accepted.
    function test_U0Only_R2_1_codelessAndPrecompileRefused() public {
        address never = makeAddr("neverTouched");
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, never, address(0), _u0Pins(never));
        address eoa = makeAddr("fundedEoa");
        vm.deal(eoa, 1 ether);
        assertEq(eoa.codehash, keccak256(""));
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, eoa, address(0), _u0Pins(eoa));
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, address(2), address(0), _u0Pins(address(2)));
    }
}
