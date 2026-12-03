// SPDX-License-Identifier: MIT
// Ported from reviewer S (docs/evidence/reviewer-s/poc/ReviewerS_G5_DeployRoutes.t.sol), finding S-1'.
// FIXED by refusing U2 at deploy (DECIDED by jan 2026-12-03, P15 U2-a); P16 (allowlist) is no longer needed.
// The rest of each test records that the library-level reads would still be fooled, which is why U2 is refused.
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC1967Proxy} from "oz49/proxy/ERC1967/ERC1967Proxy.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G5MockTokenV1, G5MockTokenV2, G5MockUupsToken, G5Reader, G5StubSwapGuard} from "./G5Fixtures.sol";

/// Fake `aux`: answers the three ProxyAdmin getters with constants.
contract FakeProxyAdmin {
    address public immutable impl; address public immutable own;
    constructor(address i, address o) { impl = i; own = o; }
    function getProxyImplementation(address) external view returns (address) { return impl; }
    function getProxyAdmin(address) external view returns (address) { return address(this); }
    function owner() external view returns (address) { return own; }
}

/// UUPS implementation that answers implementation()/admin() itself (as if a transparent proxy's admin path did).
contract LyingUups is G5MockUupsToken {
    address public immutable fakeImpl; address public immutable fakeAdmin;
    constructor(address i, address a) { fakeImpl = i; fakeAdmin = a; }
    function implementation() external view returns (address) { return fakeImpl; }
    function admin() external view returns (address) { return fakeAdmin; }
}

contract G5ReviewerS_S1prime is Test {
    G5Reader reader = new G5Reader();
    address owner = makeAddr("owner");

    function test_S11_FIXED_fakeAuxRefusedAtDeploy() public {
        G5MockTokenV1 v1 = new G5MockTokenV1(); G5MockTokenV2 v2 = new G5MockTokenV2();
        ProxyAdmin realPA = new ProxyAdmin();
        realPA.transferOwnership(owner);
        address proxy = address(new TransparentUpgradeableProxy(address(v1), address(realPA), abi.encodeCall(G5MockTokenV1.initialize, (owner))));
        FakeProxyAdmin fake = new FakeProxyAdmin(address(v1), owner);
        bytes32[3] memory p; p[0] = proxy.codehash; p[1] = address(fake).codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, address(fake), p); // refused (was: accepted)
        G5StubSwapGuard guard = new G5StubSwapGuard(reader, proxy, address(fake), 1000e18);
        bytes32 pinned = guard.pinnedFh4();
        vm.prank(owner);
        realPA.upgrade(ITransparentUpgradeableProxy(proxy), address(v2));
        assertEq(G5MockTokenV1(proxy).version(), 2, "real upgrade happened");
        assertEq(reader.liveFh4U2(proxy, address(fake)), pinned, "fh4 unchanged");
        guard.checkSwap();
        console.log("S11 deploy refused; library-level read with the fake aux would still miss the upgrade");
    }

    function test_S12_FIXED_lyingUupsRefusedAtDeployUnderU2AndU0() public {
        ProxyAdmin realPA = new ProxyAdmin();
        realPA.transferOwnership(owner);
        G5MockTokenV1 decoy = new G5MockTokenV1();
        LyingUups impl = new LyingUups(address(decoy), address(realPA));
        address proxy = address(new ERC1967Proxy(address(impl), abi.encodeCall(G5MockTokenV1.initialize, (owner))));
        bytes32[3] memory p; p[0] = proxy.codehash; p[1] = address(realPA).codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, address(realPA), p); // refused (was: accepted)
        bytes32[3] memory p0; p0[0] = proxy.codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, proxy, address(0), p0); // and refused as U0 by the walk
        G5StubSwapGuard guard = new G5StubSwapGuard(reader, proxy, address(realPA), 1000e18);
        bytes32 pinned = guard.pinnedFh4();
        LyingUups impl2 = new LyingUups(address(decoy), address(realPA)); // different implementation, same lies
        vm.prank(owner);
        G5MockUupsToken(proxy).upgradeTo(address(impl2));
        address realImpl = address(uint160(uint256(vm.load(proxy, 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc))));
        assertEq(realImpl, address(impl2), "UUPS upgrade happened");
        assertEq(reader.liveFh4U2(proxy, address(realPA)), pinned, "fh4 unchanged");
        guard.checkSwap();
        console.log("S12 deploy refused under U2 and U0; library-level U2 read would still miss the UUPS upgrade");
    }
}
