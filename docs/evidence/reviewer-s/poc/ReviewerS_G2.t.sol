// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console} from "forge-std/Test.sol";
import {G2TestBase} from "./utils/G2TestBase.sol";
import {G2Ref} from "./utils/G2Ref.sol";
import {MockENSRegistry} from "./mocks/MockENSRegistry.sol";

/// Resolver keyed by DNS name (like the live Sepolia PermissionedResolver, which ignores `node`), serving 2 names.
contract DnsKeyedResolver {
    mapping(bytes32 => string) public rec; // keccak(dnsName) -> manifest
    function set(bytes calldata dns, string calldata v) external { rec[keccak256(dns)] = v; }
    function resolve(bytes calldata dns, bytes calldata) external view returns (bytes memory) {
        return abi.encode(rec[keccak256(dns)]);
    }
}

contract ReviewerS_G2 is G2TestBase {
    function test_S6_allZeroManifestParsesOk() public view {
        string memory z = G2Ref.manifest(bytes32(0), bytes32(0), bytes32(0));
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = probe.parseManifest(bytes(z));
        console.log("S6 all-zero manifest ok?", ok);
        assertTrue(ok);
        assertEq(s, bytes32(0)); assertEq(t, bytes32(0)); assertEq(p, bytes32(0));
    }

    function test_S7_labelsAndDnsNameAreNotBound() public {
        DnsKeyedResolver r = new DnsKeyedResolver();
        issuerReg.setResolver("ankr", address(r));
        string[] memory shadow = new string[](3);
        shadow[0] = "ankr-shadow"; shadow[1] = "issuer"; shadow[2] = "eth";
        bytes memory dnsCanon = G2Ref.dnsEncode(labels);
        bytes memory dnsShadow = G2Ref.dnsEncode(shadow);
        bytes32 hA = keccak256("A.canonical"); bytes32 hB = keccak256("B.shadow");
        r.set(dnsCanon, G2Ref.manifest(hA, tripH, specH));
        r.set(dnsShadow, G2Ref.manifest(hB, tripH, specH));
        // labels + node of the canonical name, dnsName of the shadow name:
        (bool ok, bytes32 s,,) = probe.read(address(root), labels, dnsShadow, node);
        console.log("S7 ok?", ok);
        console.logBytes32(s);
        assertTrue(ok);
        assertEq(s, hB, "hook reads the SHADOW record while walking/pinning the canonical name");
        (, bytes32 s2,,) = probe.read(address(root), labels, dnsCanon, node);
        assertEq(s2, hA);
    }

    /// Caller-chosen gas turns an honest read into ok=false without reverting (63/64 starvation is indistinguishable
    /// from a callee failure). Reports the window.
    function test_S8_callerStarvationNeverYieldsSilentNotOk() public view {
        uint256 lastNotOk; uint256 firstOk; uint256 reverts;
        for (uint256 g = 2_000; g <= 157_000; g += (g < 140_000 ? 500 : 5)) {
            try probe.read{gas: g}(address(root), labels, dnsName, node) returns (bool ok, bytes32, bytes32, bytes32) {
                if (ok && firstOk == 0) firstOk = g;
                if (!ok) lastNotOk = g;
            } catch { reverts++; }
        }
        console.log("S8 budgets that reverted (OOG in caller)", reverts);
        console.log("S8 largest budget returning ok=false (no revert)", lastNotOk);
        console.log("S8 smallest budget returning ok=true", firstOk);
        assertEq(lastNotOk, 0, "no budget gives a silent ok=false");
    }

    /// Header of G2BoundedCall says "the strict helpers then reject the 0-byte return"; strict `read` does not.
    function test_S10_strictReadOnCodelessTargetReturnsEmptyWithoutRevert() public {
        address eoa = makeAddr("codeless");
        bytes memory r = probe.boundedRead(eoa, abi.encodeWithSignature("getOwners()"), 30_000, 1024, 3);
        console.log("S10 strict read on codeless target: no revert, length", r.length);
        assertEq(r.length, 0);
    }
}
