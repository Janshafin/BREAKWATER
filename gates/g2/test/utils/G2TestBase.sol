// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {G2ReaderProbe} from "../../src/G2ReaderProbe.sol";
import {MockENSRegistry} from "../mocks/MockENSRegistry.sol";
import {MockENSResolver} from "../mocks/MockENSResolver.sol";
import {G2Ref} from "./G2Ref.sol";

/// @title G2TestBase: MOCK tree root -> "eth" -> "issuer" -> getResolver("ankr") for the offline G2 tests
abstract contract G2TestBase is Test {
    G2ReaderProbe internal probe;
    MockENSRegistry internal root;
    MockENSRegistry internal ethReg;
    MockENSRegistry internal issuerReg;
    MockENSResolver internal resolver;

    string[] internal labels;
    bytes internal dnsName;
    bytes32 internal node;

    bytes32 internal swapH;
    bytes32 internal tripH;
    bytes32 internal specH;
    string internal valid;

    function setUp() public virtual {
        probe = new G2ReaderProbe();
        root = new MockENSRegistry();
        ethReg = new MockENSRegistry();
        issuerReg = new MockENSRegistry();
        resolver = new MockENSResolver();
        root.setSubregistry("eth", address(ethReg));
        ethReg.setSubregistry("issuer", address(issuerReg));
        issuerReg.setResolver("ankr", address(resolver));

        labels.push("ankr");
        labels.push("issuer");
        labels.push("eth");
        dnsName = G2Ref.dnsEncode(labels);
        node = G2Ref.namehash(labels);
        resolver.setExpectedName(dnsName);

        swapH = keccak256("g2.manifest.swap");
        tripH = keccak256("g2.manifest.trip");
        specH = keccak256("g2.manifest.spec");
        valid = G2Ref.manifest(swapH, tripH, specH);
        _setRecord(valid);
    }

    // ------------------------------------------------------------------ helpers
    function _setRecord(string memory value) internal {
        resolver.setText(node, G2Ref.MANIFEST_KEY, value);
    }

    /// @dev `probe.read` that turns any revert into a failed assertion (the reader must NEVER revert).
    function _read() internal view returns (bool ok, bytes32 s, bytes32 t, bytes32 p) {
        try probe.read(address(root), labels, dnsName, node) returns (bool ok_, bytes32 s_, bytes32 t_, bytes32 p_) {
            return (ok_, s_, t_, p_);
        } catch {
            assertTrue(false, "G2: reader reverted");
        }
    }

    /// @dev Asserts `ok == false` and that the fail-frozen result carries no hashes.
    function _assertNotOk(string memory why) internal view {
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = _read();
        assertFalse(ok, why);
        assertEq(s, bytes32(0), "not-ok result must carry zero swapHash");
        assertEq(t, bytes32(0), "not-ok result must carry zero tripHash");
        assertEq(p, bytes32(0), "not-ok result must carry zero specHash");
    }

    function _assertOkValid() internal view {
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = _read();
        assertTrue(ok, "valid manifest rejected");
        assertEq(s, swapH, "swapHash");
        assertEq(t, tripH, "tripHash");
        assertEq(p, specH, "specHash");
    }

    /// @dev Gas the caller spends on `probe.read{gas: budget}`; a revert fails the test.
    function _readGas(uint256 budget) internal view returns (bool ok, uint256 used) {
        uint256 g0 = gasleft();
        try probe.read{gas: budget}(address(root), labels, dnsName, node) returns (bool ok_, bytes32, bytes32, bytes32) {
            ok = ok_;
        } catch {
            assertTrue(false, "G2: reader reverted");
        }
        used = g0 - gasleft();
    }

    function _resolveCalldata(bytes memory name, bytes32 n, string memory key) internal pure returns (bytes memory) {
        return abi.encodeWithSignature(
            "resolve(bytes,bytes)", name, abi.encodeWithSignature("text(bytes32,string)", n, key)
        );
    }
}
