// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Ported from reviewer S (docs/evidence/reviewer-s/poc/ReviewerS_G2.t.sol).
// Finding map (reviewer-internal id -> public id): S6 -> S-8 (FIXED), S7 -> S-6 (OPEN, P9 extension),
// S8 -> 63/64 claim (verified, could not break), S10 -> S-9 (FIXED). OPEN tests PASS because the gap EXISTS.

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

contract G2ReviewerSTest is G2TestBase {
    /// FIX S-8 (was: ok = true with 0/0/0; reviewer log docs/evidence/reviewer-s/g2-reviewerS.log).
    function test_S8_FIXED_zeroHashManifestIsMalformed() public view {
        bytes32 h = keccak256("x");
        bytes32[3][4] memory cases = [[bytes32(0), bytes32(0), bytes32(0)], [bytes32(0), h, h], [h, bytes32(0), h], [h, h, bytes32(0)]];
        for (uint256 i; i < 4; ++i) {
            (bool ok, bytes32 s, bytes32 t, bytes32 p) =
                probe.parseManifest(bytes(G2Ref.manifest(cases[i][0], cases[i][1], cases[i][2])));
            assertFalse(ok, "a zero hash is malformed");
            assertEq(s, bytes32(0)); assertEq(t, bytes32(0)); assertEq(p, bytes32(0));
        }
        (bool okAll,,,) = probe.parseManifest(bytes(G2Ref.manifest(h, h, h)));
        assertTrue(okAll, "positive control: non-zero hashes parse");
    }

    function test_S6_OPEN_labelsAndDnsNameAreNotBound() public {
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
        console.log("S-6 ok?", ok);
        console.logBytes32(s);
        assertTrue(ok);
        assertEq(s, hB, "hook reads the SHADOW record while walking/pinning the canonical name");
        (, bytes32 s2,,) = probe.read(address(root), labels, dnsCanon, node);
        assertEq(s2, hA);
    }

    /// Caller-chosen gas turns an honest read into ok=false without reverting (63/64 starvation is indistinguishable
    /// from a callee failure). Reports the window.
    function test_S_claim_callerStarvationNeverYieldsSilentNotOk() public view {
        uint256 lastNotOk; uint256 firstOk; uint256 reverts;
        for (uint256 g = 2_000; g <= 157_000; g += (g < 140_000 ? 500 : 5)) {
            try probe.read{gas: g}(address(root), labels, dnsName, node) returns (bool ok, bytes32, bytes32, bytes32) {
                if (ok && firstOk == 0) firstOk = g;
                if (!ok) lastNotOk = g;
            } catch { reverts++; }
        }
        console.log("63/64 budgets that reverted (OOG in caller)", reverts);
        console.log("63/64 largest budget returning ok=false (no revert)", lastNotOk);
        console.log("63/64 smallest budget returning ok=true", firstOk);
        assertEq(lastNotOk, 0, "no budget gives a silent ok=false");
    }

    /// FIX S-9 (was: strict `read` on a codeless target returned 0 bytes without reverting).
    function test_S9_FIXED_strictReadOnCodelessTargetIsUnreadable() public {
        address eoa = makeAddr("codeless");
        vm.expectRevert(abi.encodeWithSignature("FieldUnreadable(uint8)", uint8(3)));
        probe.boundedRead(eoa, abi.encodeWithSignature("getOwners()"), 30_000, 1024, 3);
    }
}
