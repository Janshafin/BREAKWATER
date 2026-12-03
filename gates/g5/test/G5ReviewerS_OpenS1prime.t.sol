// SPDX-License-Identifier: MIT
// Ported from reviewer S (docs/evidence/reviewer-s/poc/ReviewerS_G5_DeployRoutes.t.sol). RECORDED NEGATIVE RESULT
// (finding S-1-prime, OPEN, proposal P16). PASS means the deploy-time route is still open.
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC1967Proxy} from "oz49/proxy/ERC1967/ERC1967Proxy.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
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

contract G5ReviewerS_OpenS1prime is Test {
    G5Reader reader = new G5Reader();
    address owner = makeAddr("owner");

    function test_S11_OPEN_fakeAuxAcceptedAndRealUpgradeInvisible() public {
        G5MockTokenV1 v1 = new G5MockTokenV1(); G5MockTokenV2 v2 = new G5MockTokenV2();
        ProxyAdmin realPA = new ProxyAdmin();
        realPA.transferOwnership(owner);
        address proxy = address(new TransparentUpgradeableProxy(address(v1), address(realPA), abi.encodeCall(G5MockTokenV1.initialize, (owner))));
        FakeProxyAdmin fake = new FakeProxyAdmin(address(v1), owner);
        bytes32[3] memory p; p[0] = proxy.codehash; p[1] = address(fake).codehash;
        reader.assertReadable(FieldIds.U2, proxy, address(fake), p); // deploy-time acceptance
        G5StubSwapGuard guard = new G5StubSwapGuard(reader, proxy, address(fake), 1000e18);
        bytes32 pinned = guard.pinnedFh4();
        vm.prank(owner);
        realPA.upgrade(ITransparentUpgradeableProxy(proxy), address(v2));
        assertEq(G5MockTokenV1(proxy).version(), 2, "real upgrade happened");
        assertEq(reader.liveFh4U2(proxy, address(fake)), pinned, "fh4 unchanged");
        guard.checkSwap();
        console.log("S11 fake aux accepted at deploy; real upgrade to v2 invisible; checkSwap passes");
    }

    function test_S12_OPEN_lyingUupsDeclaredU2_withRealProxyAdmin_isAccepted() public {
        ProxyAdmin realPA = new ProxyAdmin();
        realPA.transferOwnership(owner);
        G5MockTokenV1 decoy = new G5MockTokenV1();
        LyingUups impl = new LyingUups(address(decoy), address(realPA));
        address proxy = address(new ERC1967Proxy(address(impl), abi.encodeCall(G5MockTokenV1.initialize, (owner))));
        bytes32[3] memory p; p[0] = proxy.codehash; p[1] = address(realPA).codehash;
        reader.assertReadable(FieldIds.U2, proxy, address(realPA), p);
        G5StubSwapGuard guard = new G5StubSwapGuard(reader, proxy, address(realPA), 1000e18);
        bytes32 pinned = guard.pinnedFh4();
        LyingUups impl2 = new LyingUups(address(decoy), address(realPA)); // different implementation, same lies
        vm.prank(owner);
        G5MockUupsToken(proxy).upgradeTo(address(impl2));
        address realImpl = address(uint160(uint256(vm.load(proxy, 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc))));
        assertEq(realImpl, address(impl2), "UUPS upgrade happened");
        assertEq(reader.liveFh4U2(proxy, address(realPA)), pinned, "fh4 unchanged");
        guard.checkSwap();
        console.log("S12 UUPS (no ProxyAdmin control) accepted as U2; UUPS upgrade invisible");
    }
}
