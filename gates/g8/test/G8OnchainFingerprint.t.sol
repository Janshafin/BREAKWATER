// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {
    TransparentUpgradeableProxy,
    ITransparentUpgradeableProxy
} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {G8FixtureToken} from "../src/G8FixtureToken.sol";
import {G8OnchainFingerprint} from "../src/G8OnchainFingerprint.sol";
import {G8DnsNamehash} from "../src/G8DnsNamehash.sol";
import {MockENSRegistry, MockTextResolver, IG8TextProfile} from "../src/MockENS.sol";

/// @notice Calls the library through an external function so `vm.expectRevert` can observe its reverts.
contract G8NamehashProbe {
    function namehash(bytes memory dns) external pure returns (bytes32) {
        return G8DnsNamehash.namehash(dns);
    }
}

/// @title G8OnchainFingerprintTest
/// @notice M2 gate G8 (spike/gate code). In-EVM checks of the G8 fixtures: REAL OZ 4.9.6 token + transparent proxy +
///         ProxyAdmin, the MOCK ENS registry/resolver, and the on-chain fingerprint reader. The cross-language
///         (Solidity vs TypeScript) comparison lives in gates/ts/scripts/g8-e2e.ts.
contract G8OnchainFingerprintTest is Test {
    /// @dev DNS wire format of "g8token.issuer.eth".
    bytes internal constant G8_DNS = "\x07g8token\x06issuer\x03eth\x00";

    G8FixtureToken internal implV1;
    G8FixtureToken internal implV2;
    ProxyAdmin internal proxyAdmin;
    address internal token;
    MockENSRegistry internal registry;
    MockTextResolver internal resolver;
    G8OnchainFingerprint internal fp;

    address[] internal admins;
    address[] internal minters;

    function _addr(string memory label) internal pure returns (address) {
        return address(uint160(uint256(keccak256(bytes(label)))));
    }

    /// @dev Reference insertion sort, written independently of FingerprintEncoding.sortAddresses.
    function _sorted(address[] memory a) internal pure returns (address[] memory s) {
        s = new address[](a.length);
        for (uint256 i; i < a.length; ++i) {
            s[i] = a[i];
        }
        for (uint256 i = 1; i < s.length; ++i) {
            for (uint256 j = i; j > 0 && s[j - 1] > s[j]; --j) {
                (s[j - 1], s[j]) = (s[j], s[j - 1]);
            }
        }
    }

    function _isSorted(address[] memory a) internal pure returns (bool) {
        for (uint256 i = 1; i < a.length; ++i) {
            if (a[i - 1] > a[i]) return false;
        }
        return true;
    }

    function _deployProxy(address[] memory a, address[] memory m) internal returns (address) {
        bytes memory init = abi.encodeCall(G8FixtureToken.initialize, (a, m));
        return address(new TransparentUpgradeableProxy(address(implV1), address(proxyAdmin), init));
    }

    function setUp() public {
        // Two admins and three minters, each list in DESCENDING order so the on-chain enumeration is unsorted.
        address a0 = _addr("g8.admin.0");
        address a1 = _addr("g8.admin.1");
        (a0, a1) = a0 > a1 ? (a0, a1) : (a1, a0);
        admins.push(a0);
        admins.push(a1);
        address[] memory m = new address[](3);
        m[0] = _addr("g8.minter.0");
        m[1] = _addr("g8.minter.1");
        m[2] = _addr("g8.minter.2");
        m = _sorted(m);
        minters.push(m[2]);
        minters.push(m[0]);
        minters.push(m[1]);

        implV1 = new G8FixtureToken();
        implV2 = new G8FixtureToken();
        proxyAdmin = new ProxyAdmin();
        token = _deployProxy(admins, minters);
        registry = new MockENSRegistry();
        resolver = new MockTextResolver();
        fp = new G8OnchainFingerprint(token, address(proxyAdmin), address(registry), G8_DNS);
        registry.setResolver(fp.ENS_NODE(), address(resolver));
    }

    // ------------------------------------------------------------------ fixtures and raw reads

    function test_RawReadsMatchFixture_AndEnumerationIsUnsorted() public view {
        G8OnchainFingerprint.RawU2 memory r = fp.readRaw();
        assertEq(r.admins.length, 2);
        assertEq(r.minters.length, 3);
        for (uint256 i; i < 2; ++i) {
            assertEq(r.admins[i], admins[i]);
        }
        for (uint256 i; i < 3; ++i) {
            assertEq(r.minters[i], minters[i]);
        }
        assertFalse(_isSorted(r.admins), "admin enumeration must be unsorted for the sort to matter");
        assertFalse(_isSorted(r.minters), "minter enumeration must be unsorted for the sort to matter");
        assertEq(r.tokenCodehash, token.codehash);
        assertEq(r.proxyAdmin, address(proxyAdmin));
        assertEq(r.implementation, address(implV1));
        assertEq(r.proxyAdminOfToken, address(proxyAdmin));
        assertEq(r.proxyAdminOwner, address(this));
    }

    function test_HashesMatchIndependentEncoding() public view {
        G8OnchainFingerprint.Hashes memory h = fp.hashes();
        G8OnchainFingerprint.RawU2 memory r = fp.readRaw();
        bytes32 fh1 = keccak256(abi.encode(_sorted(admins)));
        bytes32 fh2 = keccak256(abi.encode(_sorted(minters)));
        bytes32 fh4 = keccak256(
            abi.encode(token.codehash, address(proxyAdmin), address(implV1), address(proxyAdmin), address(this))
        );
        assertEq(h.fh[0], bytes32(0), "F0 masked");
        assertEq(h.fh[1], fh1, "fh1");
        assertEq(h.fh[2], fh2, "fh2");
        assertEq(h.fh[3], bytes32(0), "F3 masked");
        assertEq(h.fh[4], fh4, "fh4");
        assertEq(h.fh[5], bytes32(0), "F5 masked");
        assertEq(h.fh[6], bytes32(0), "F6 masked");
        for (uint256 i; i < 3; ++i) {
            assertEq(h.th[i], bytes32(0), "trip masked");
        }
        uint32[] memory eids = new uint32[](0);
        bytes32 sw =
            keccak256(abi.encode(uint256(2), bytes32(0), fh1, fh2, bytes32(0), fh4, bytes32(0), bytes32(0), eids));
        bytes32 tr = keccak256(abi.encode(uint256(2), bytes32(0), bytes32(0), bytes32(0), eids));
        assertEq(h.swapHash, sw, "swapHash");
        assertEq(h.tripHash, tr, "tripHash");
        // The sort is a copy: the raw arrays keep enumeration order.
        assertEq(r.admins[0], admins[0]);
    }

    function test_SpecBuiltFromOwnReads() public view {
        FingerprintEncoding.SpecParams memory s = fp.spec();
        assertEq(s.chainId, block.chainid);
        assertEq(s.rootRegistry, address(registry));
        assertEq(s.token, token);
        assertEq(s.aux, address(proxyAdmin));
        assertEq(s.upgradeClass, FieldIds.U2);
        assertEq(s.mode, 0);
        assertEq(s.pinnedCodehashes[0], token.codehash);
        assertEq(s.pinnedCodehashes[1], address(proxyAdmin).codehash);
        assertEq(s.pinnedCodehashes[2], bytes32(0));
        assertEq(s.eids.length, 0);
        assertEq(s.custody.length, 0);
        assertEq(s.custodyCaps.length, 0);
        assertEq(s.manifestKeyHash, keccak256("breakwater.manifest"));
        assertEq(s.fpVersion, 2);
        assertEq(s.fieldMask, FieldIds.HAS_MINTERS);
        assertGe(s.Q, s.T + 2 * s.P, "V9");
        assertEq(fp.hashes().specHash, FingerprintEncoding.specHash(s));
    }

    function test_EnsNodeIsNamehash() public view {
        bytes32 n = bytes32(0);
        n = keccak256(abi.encodePacked(n, keccak256("eth")));
        n = keccak256(abi.encodePacked(n, keccak256("issuer")));
        n = keccak256(abi.encodePacked(n, keccak256("g8token")));
        assertEq(fp.ENS_NODE(), n);
        assertEq(fp.spec().ensNode, n);
    }

    // ------------------------------------------------------------------ mutations (both sides must move identically)

    function _assertOnlyChanged(
        G8OnchainFingerprint.Hashes memory a,
        G8OnchainFingerprint.Hashes memory b,
        bool fh2Changes,
        bool fh4Changes
    ) internal pure {
        assertEq(a.fh[0], b.fh[0]);
        assertEq(a.fh[1], b.fh[1], "fh1 must not change");
        assertEq(a.fh[2] != b.fh[2], fh2Changes, "fh2 change flag");
        assertEq(a.fh[3], b.fh[3]);
        assertEq(a.fh[4] != b.fh[4], fh4Changes, "fh4 change flag");
        assertEq(a.fh[5], b.fh[5]);
        assertEq(a.fh[6], b.fh[6]);
        assertTrue(a.swapHash != b.swapHash, "swapHash must change");
        assertEq(a.tripHash, b.tripHash, "tripHash must not change");
        assertEq(a.specHash, b.specHash, "specHash must not change");
    }

    function test_Mutation_GrantMinter_ChangesOnlyFh2AndSwapHash() public {
        G8OnchainFingerprint.Hashes memory before = fp.hashes();
        bytes32 role = G8FixtureToken(token).MINTER_ROLE();
        vm.prank(admins[0]);
        G8FixtureToken(token).grantRole(role, _addr("g8.minter.extra"));
        assertEq(G8FixtureToken(token).getRoleMemberCount(role), 4);
        _assertOnlyChanged(before, fp.hashes(), true, false);
    }

    function test_Mutation_UpgradeImplementation_ChangesOnlyFh4AndSwapHash() public {
        G8OnchainFingerprint.Hashes memory before = fp.hashes();
        proxyAdmin.upgrade(ITransparentUpgradeableProxy(token), address(implV2));
        assertEq(fp.readRaw().implementation, address(implV2));
        _assertOnlyChanged(before, fp.hashes(), false, true);
    }

    function test_Mutation_ProxyAdminOwnerChange_ChangesOnlyFh4AndSwapHash() public {
        G8OnchainFingerprint.Hashes memory before = fp.hashes();
        proxyAdmin.transferOwnership(_addr("g8.newOwner"));
        assertEq(fp.readRaw().proxyAdminOwner, _addr("g8.newOwner"));
        _assertOnlyChanged(before, fp.hashes(), false, true);
    }

    /// @notice Granting the same members in any order yields the same fh1/fh2 (and swapHash), on fresh proxies.
    function testFuzz_GrantOrderDoesNotChangeHashes(uint256 seed) public {
        address[] memory a = new address[](admins.length);
        address[] memory m = new address[](minters.length);
        for (uint256 i; i < a.length; ++i) {
            a[i] = admins[i];
        }
        for (uint256 i; i < m.length; ++i) {
            m[i] = minters[i];
        }
        for (uint256 i = m.length; i > 1; --i) {
            uint256 j = uint256(keccak256(abi.encode(seed, "m", i))) % i;
            (m[i - 1], m[j]) = (m[j], m[i - 1]);
        }
        if ((seed & 1) == 1) (a[0], a[1]) = (a[1], a[0]);
        address t2 = _deployProxy(a, m);
        G8OnchainFingerprint fp2 = new G8OnchainFingerprint(t2, address(proxyAdmin), address(registry), G8_DNS);
        G8OnchainFingerprint.Hashes memory h1 = fp.hashes();
        G8OnchainFingerprint.Hashes memory h2 = fp2.hashes();
        assertEq(h1.fh[1], h2.fh[1]);
        assertEq(h1.fh[2], h2.fh[2]);
        // The OZ 4.9.6 proxy has no immutables, so both proxies share a codehash and fh4 (which never hashes the
        // token address) is equal too; only specHash differs, through spec.token.
        assertEq(h1.fh[4], h2.fh[4]);
        assertEq(h1.swapHash, h2.swapHash);
        assertTrue(h1.specHash != h2.specHash);
    }

    function test_RevertWhen_MoreThanMaxRoleMembers() public {
        bytes32 role = G8FixtureToken(token).MINTER_ROLE();
        for (uint256 i; i < FieldIds.MAX_ROLE_MEMBERS - 3 + 1; ++i) {
            vm.prank(admins[0]);
            G8FixtureToken(token).grantRole(role, _addr(string.concat("g8.flood.", vm.toString(i))));
        }
        // Expectation change (P13, 2026-12-04): MAX_ROLE_MEMBERS moved from 8 to 10, so the first refused count is 11
        // (was the literal 9). This spike bounds each set; the hook's total cap is docs/interfaces.md §2 C3.
        vm.expectRevert(
            abi.encodeWithSelector(G8OnchainFingerprint.G8TooManyRoleMembers.selector, role, FieldIds.MAX_ROLE_MEMBERS + 1)
        );
        fp.readRaw();
    }

    // ------------------------------------------------------------------ MOCK resolver and manifest round trip

    function _manifest(G8OnchainFingerprint.Hashes memory h) internal pure returns (string memory) {
        return
            string.concat("bw1:", vm.toString(h.swapHash), ":", vm.toString(h.tripHash), ":", vm.toString(h.specHash));
    }

    function test_ManifestRoundTrip() public {
        string memory m = _manifest(fp.hashes());
        assertEq(bytes(m).length, FieldIds.MANIFEST_LENGTH);
        resolver.setText(fp.ENS_NODE(), FieldIds.MANIFEST_KEY, m);
        assertEq(string(fp.readManifest()), m);
    }

    function test_MockResolverReturnsDoubleEncodedString() public {
        resolver.setText(fp.ENS_NODE(), FieldIds.MANIFEST_KEY, "hello");
        bytes memory data = abi.encodeCall(IG8TextProfile.text, (fp.ENS_NODE(), FieldIds.MANIFEST_KEY));
        (bool ok, bytes memory ret) = address(resolver).staticcall(abi.encodeCall(resolver.resolve, (G8_DNS, data)));
        assertTrue(ok);
        bytes memory inner = abi.decode(ret, (bytes));
        assertEq(inner, abi.encode("hello"));
        assertEq(abi.decode(inner, (string)), "hello");
    }

    function test_MockResolverRejectsNodeMismatchAndOtherSelectors() public {
        bytes32 node = fp.ENS_NODE(); // read before expectRevert: an external call would be the "next call"
        bytes32 wrong = keccak256("wrong");
        bytes memory data = abi.encodeCall(IG8TextProfile.text, (wrong, FieldIds.MANIFEST_KEY));
        vm.expectRevert(abi.encodeWithSelector(MockTextResolver.MockNodeMismatch.selector, node, wrong));
        resolver.resolve(G8_DNS, data);
        bytes memory addrCall = abi.encodeWithSelector(bytes4(0x3b3b57de), node); // addr(bytes32)
        vm.expectRevert(abi.encodeWithSelector(MockTextResolver.MockUnsupportedSelector.selector, bytes4(0x3b3b57de)));
        resolver.resolve(G8_DNS, addrCall);
    }

    function test_MockWritesAreOwnerOnly() public {
        bytes32 node = fp.ENS_NODE();
        vm.prank(_addr("g8.stranger"));
        vm.expectRevert(MockTextResolver.MockNotOwner.selector);
        resolver.setText(node, FieldIds.MANIFEST_KEY, "x");
    }

    function test_RevertWhen_NoResolver() public {
        G8OnchainFingerprint other = new G8OnchainFingerprint(
            token, address(proxyAdmin), address(registry), abi.encodePacked(hex"05", "other", hex"03", "eth", hex"00")
        );
        vm.expectRevert(G8OnchainFingerprint.G8NoResolver.selector);
        other.readManifest();
    }

    function test_NamehashRejectsMalformedDnsNames() public {
        G8NamehashProbe probe = new G8NamehashProbe();
        assertEq(probe.namehash(hex"00"), bytes32(0));
        vm.expectRevert(G8DnsNamehash.G8BadDnsName.selector);
        probe.namehash(hex"");
        vm.expectRevert(G8DnsNamehash.G8BadDnsName.selector);
        probe.namehash(hex"0561626300"); // label length 5 overruns
        vm.expectRevert(G8DnsNamehash.G8BadDnsName.selector);
        probe.namehash(hex"03616263"); // no root label
        vm.expectRevert(G8DnsNamehash.G8BadDnsName.selector);
        probe.namehash(hex"0361626300ff"); // bytes after the root label
    }
}
