// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {HarnessSuite} from "../utils/PendingBase.sol";
import {Ref} from "../utils/Ref.sol";
import {IManifestReaderHarness} from "../harness/IManifestReaderHarness.sol";
import {MockEnsRegistry, MockEnsResolver} from "../mocks/MockENS.sol";

/// @title ManifestReader (M3) — BUILD_PLAN Step 11 "Done when", docs/interfaces.md §3.5, Plan v3 §B.D (fail-frozen)
/// @notice The reader must NEVER revert; every malformed or unreachable record is `ok = false`.
contract ManifestReaderPendingTest is HarnessSuite {
    uint256 internal constant MAX_RET = 1024; // docs §1

    IManifestReaderHarness internal h;
    MockEnsRegistry internal root;
    MockEnsRegistry internal ethReg;
    MockEnsRegistry internal issuerReg;
    MockEnsResolver internal resolver;

    string[] internal labels;
    bytes internal dnsName;
    bytes32 internal node;

    bytes32 internal swapH;
    bytes32 internal tripH;
    bytes32 internal specH;
    string internal valid;

    function _harnessArtifact() internal pure override returns (string memory) {
        return "ManifestReaderHarness.sol:ManifestReaderHarness";
    }

    function _harnessMilestone() internal pure override returns (string memory) {
        return "M3";
    }

    function setUp() public override {
        super.setUp();
        h = IManifestReaderHarness(harness);

        root = new MockEnsRegistry();
        ethReg = new MockEnsRegistry();
        issuerReg = new MockEnsRegistry();
        resolver = new MockEnsResolver();
        root.setSubregistry("eth", address(ethReg));
        ethReg.setSubregistry("issuer", address(issuerReg));
        issuerReg.setResolver("ankr", address(resolver));

        labels.push("ankr");
        labels.push("issuer");
        labels.push("eth");
        dnsName = Ref.dnsEncode(labels);
        node = Ref.namehash(labels);
        resolver.setExpectedName(dnsName);

        swapH = keccak256("bw.pending.manifest.swap");
        tripH = Ref.tripHashMvp();
        specH = keccak256("bw.pending.manifest.spec");
        valid = Ref.manifest(swapH, tripH, specH);
        _setRecord(valid);
    }

    // ------------------------------------------------------------------ helpers
    function _setRecord(string memory value) internal {
        resolver.setText(node, Ref.MANIFEST_KEY, value);
    }

    function _read() internal view returns (bool ok, bytes32 s, bytes32 t, bytes32 p) {
        return h.read(address(root), labels);
    }

    function _assertNotOk(string memory why) internal view {
        (bool ok,,,) = _read();
        assertFalse(ok, why);
    }

    function _withCharAt(string memory base, uint256 i, bytes1 c) internal pure returns (string memory) {
        bytes memory b = bytes(base);
        bytes memory out = new bytes(b.length);
        for (uint256 k = 0; k < b.length; k++) {
            out[k] = b[k];
        }
        out[i] = c;
        return string(out);
    }

    function _wrapResolveReturn(bytes memory innerAbi) internal pure returns (bytes memory) {
        return abi.encode(innerAbi); // what `resolve(bytes,bytes) returns (bytes)` puts on the wire
    }

    function _isHexPos(uint256 i) internal pure returns (bool) {
        return (i >= 6 && i <= 69) || (i >= 73 && i <= 136) || (i >= 140 && i <= 203);
    }

    // ------------------------------------------------------------------ happy paths
    function test_M3_MR01_validManifestParsesToTheThreeHashes() public view requiresHarness {
        assertEq(bytes(valid).length, 204, "fixture: manifest length");
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = _read();
        assertTrue(ok, "valid manifest rejected");
        assertEq(s, swapH);
        assertEq(t, tripH);
        assertEq(p, specH);
    }

    function test_M3_MR02_leadingZerosAndEveryHexDigitParse() public requiresHarness {
        bytes32 s = bytes32(uint256(1));
        bytes32 t = bytes32(type(uint256).max);
        bytes32 p = 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef;
        _setRecord(Ref.manifest(s, t, p));
        (bool ok, bytes32 rs, bytes32 rt, bytes32 rp) = _read();
        assertTrue(ok);
        assertEq(rs, s);
        assertEq(rt, t);
        assertEq(rp, p);
    }

    /// @notice MUST-3: a value written in the same block is read (no caching anywhere).
    function test_M3_MR03_valueWrittenInTheSameBlockIsRead() public requiresHarness {
        (bool ok1, bytes32 s1,,) = _read();
        assertTrue(ok1);
        assertEq(s1, swapH);
        uint256 blockBefore = block.number;
        bytes32 newSwap = keccak256("bw.pending.manifest.swap.v2");
        _setRecord(Ref.manifest(newSwap, tripH, specH));
        assertEq(block.number, blockBefore);
        (bool ok2, bytes32 s2,,) = _read();
        assertTrue(ok2);
        assertEq(s2, newSwap, "stale manifest read in the same block");
    }

    /// @notice The resolver gets ENS_GAS (120k), not GETTER_GAS (30k): a 60k-gas resolver still answers.
    function test_M3_MR04_resolverNeedingMoreThanGetterGasIsRead() public requiresHarness {
        resolver.setBurn(60_000);
        (bool ok, bytes32 s,,) = _read();
        assertTrue(ok, "resolver must be called with ENS_GAS = 120_000");
        assertEq(s, swapH);
    }

    // ------------------------------------------------------------------ unreachable names / resolvers
    function test_M3_MR05_expiredParentNameIsNotOk() public requiresHarness {
        ethReg.setExpired("issuer", true); // getSubregistry("issuer") -> 0
        _assertNotOk("expired parent");
    }

    function test_M3_MR06_expiredNameIsNotOk() public requiresHarness {
        issuerReg.setExpired("ankr", true); // getResolver("ankr") -> 0
        _assertNotOk("expired name");
    }

    function test_M3_MR07_missingResolverIsNotOk() public requiresHarness {
        issuerReg.setResolver("ankr", address(0));
        _assertNotOk("missing resolver");
    }

    function test_M3_MR08_resolverRevertIsNotOk() public requiresHarness {
        resolver.setMode(MockEnsResolver.Mode.REVERT);
        _assertNotOk("resolver revert");
    }

    function test_M3_MR09_offchainLookupIsNotOk() public requiresHarness {
        resolver.setMode(MockEnsResolver.Mode.OFFCHAIN_LOOKUP);
        _assertNotOk("OffchainLookup");
    }

    function test_M3_MR10_registryRevertIsNotOk() public requiresHarness {
        ethReg.setReverts(true);
        _assertNotOk("registry revert");
    }

    function test_M3_MR11_zeroOrCodelessRootIsNotOk() public requiresHarness {
        (bool ok,,,) = h.read(address(0), labels);
        assertFalse(ok, "zero root");
        (ok,,,) = h.read(makeAddr("codelessRoot"), labels);
        assertFalse(ok, "codeless root");
    }

    function test_M3_MR12_poisonedEnsContractsAreNotOk() public requiresHarness {
        vm.etch(address(resolver), hex"fe");
        _assertNotOk("INVALID-opcode resolver");
        vm.etch(address(root), hex"fe");
        _assertNotOk("INVALID-opcode root");
    }

    /// @notice A resolver that never returns costs at most ENS_GAS-bounded gas and still yields `ok = false`.
    function test_M3_MR13_loopingResolverIsNotOkAndBounded() public requiresHarness {
        resolver.setMode(MockEnsResolver.Mode.LOOP);
        uint256 g0 = gasleft();
        (bool ok,,,) = h.read{gas: 20_000_000}(address(root), labels);
        uint256 used = g0 - gasleft();
        assertFalse(ok);
        assertLe(used, 600_000, "ENS reads must be gas-capped (ENS_GAS), not bounded by the caller's budget");
    }

    /// @notice M3 expectation change (P9): `node` is no longer an input. The test now proves the reader asks for the
    ///         node it derives from `labels`: with the record stored only under another node, the read is not ok.
    function test_M3_MR14_wrongNodeIsNotOk() public requiresHarness {
        _setRecord("");
        resolver.setText(keccak256("bw.pending.other-node"), Ref.MANIFEST_KEY, valid);
        (bool ok,,,) = h.read(address(root), labels);
        assertFalse(ok, "record read under the wrong node");
    }

    /// @notice M3 expectation change (P9): `dnsName` is no longer an input. The test now proves `resolve()` receives
    ///         the DNS name derived from `labels`: a resolver that requires another name answers nothing.
    function test_M3_MR15_wrongDnsNameIsNotOk() public requiresHarness {
        string[] memory other = new string[](3);
        other[0] = "dot";
        other[1] = "issuer";
        other[2] = "eth";
        resolver.setExpectedName(Ref.dnsEncode(other));
        (bool ok,,,) = h.read(address(root), labels);
        assertFalse(ok, "resolve() must receive the DNS-encoded name");
        resolver.setExpectedName(dnsName);
        (ok,,,) = h.read(address(root), labels);
        assertTrue(ok, "control: the derived name is accepted");
    }

    // ------------------------------------------------------------------ format (§3.5)
    function test_M3_MR16_emptyRecordIsNotOk() public requiresHarness {
        _setRecord("");
        _assertNotOk("empty");
    }

    function test_M3_MR17_length203IsNotOk() public requiresHarness {
        bytes memory b = bytes(valid);
        bytes memory s = new bytes(203);
        for (uint256 i = 0; i < 203; i++) {
            s[i] = b[i];
        }
        _setRecord(string(s));
        _assertNotOk("203 chars");
    }

    function test_M3_MR18_length205IsNotOk() public requiresHarness {
        _setRecord(string.concat(valid, "0"));
        _assertNotOk("205 chars");
    }

    function test_M3_MR19_uppercaseHexIsNotOk() public requiresHarness {
        uint16[6] memory at = [uint16(6), 69, 73, 136, 140, 203];
        for (uint256 k = 0; k < at.length; k++) {
            _setRecord(_withCharAt(valid, at[k], "A"));
            _assertNotOk(string.concat("uppercase hex at ", vm.toString(uint256(at[k]))));
        }
        _setRecord(_withCharAt(valid, 6, "F"));
        _assertNotOk("uppercase F");
    }

    function test_M3_MR20_uppercase0XPrefixIsNotOk() public requiresHarness {
        uint16[3] memory at = [uint16(5), 72, 139];
        for (uint256 k = 0; k < at.length; k++) {
            _setRecord(_withCharAt(valid, at[k], "X"));
            _assertNotOk("0X prefix");
        }
    }

    function test_M3_MR21_wrongSeparatorOrPrefixIsNotOk() public requiresHarness {
        uint16[3] memory colons = [uint16(3), 70, 137];
        for (uint256 k = 0; k < colons.length; k++) {
            _setRecord(_withCharAt(valid, colons[k], ";"));
            _assertNotOk("wrong separator");
        }
        _setRecord(_withCharAt(valid, 2, "2")); // bw2:
        _assertNotOk("bw2 prefix");
        _setRecord(_withCharAt(valid, 0, "B")); // Bw1:
        _assertNotOk("uppercase prefix");
        _setRecord(_withCharAt(valid, 4, "o")); // o x
        _assertNotOk("missing 0x");
        _setRecord(_withCharAt(valid, 71, "1"));
        _assertNotOk("1x instead of 0x");
    }

    function test_M3_MR22_nonHexDigitIsNotOk() public requiresHarness {
        uint16[3] memory at = [uint16(6), 100, 203];
        for (uint256 k = 0; k < at.length; k++) {
            _setRecord(_withCharAt(valid, at[k], "g"));
            _assertNotOk("non-hex g");
        }
        _setRecord(_withCharAt(valid, 150, ":"));
        _assertNotOk("colon inside a hash");
    }

    function testFuzz_M3_MR23_anySingleInvalidCharIsNotOk(uint8 pos, bytes1 c) public requiresHarness {
        uint256 i = uint256(pos) % 204;
        bytes1 orig = bytes(valid)[i];
        bool isLowerHex = (c >= "0" && c <= "9") || (c >= "a" && c <= "f");
        if (_isHexPos(i)) vm.assume(!isLowerHex);
        else vm.assume(c != orig);
        _setRecord(_withCharAt(valid, i, c));
        _assertNotOk("single invalid character accepted");
    }

    // ------------------------------------------------------------------ returndata / ABI
    function test_M3_MR24_rawPlumbingControlAcceptsTheCanonicalEncoding() public requiresHarness {
        // Control for MR25/MR26: the same bytes the NORMAL mode produces are accepted in RAW mode.
        resolver.setRaw(_wrapResolveReturn(abi.encode(valid)));
        resolver.setMode(MockEnsResolver.Mode.RAW);
        (bool ok, bytes32 s,,) = _read();
        assertTrue(ok);
        assertEq(s, swapH);
    }

    function test_M3_MR25_oversizedReturndataIsNotOk() public requiresHarness {
        bytes memory canonical = _wrapResolveReturn(abi.encode(valid));
        assertLt(canonical.length, MAX_RET, "fixture: canonical answer fits");
        resolver.setRaw(bytes.concat(canonical, new bytes(MAX_RET))); // valid prefix, > MAX_RET in total
        resolver.setMode(MockEnsResolver.Mode.RAW);
        _assertNotOk("returndata > MAX_RET");
    }

    function test_M3_MR26_malformedAbiIsNotOk() public requiresHarness {
        bytes memory inner = abi.encode(valid); // [0x20][204][224 bytes]
        bytes memory canonical = _wrapResolveReturn(inner); // [0x20][288][inner]
        bytes[] memory blobs = new bytes[](10);
        blobs[0] = "";
        blobs[1] = new bytes(31);
        blobs[2] = abi.encode(uint256(0x20)); // offset, no length
        blobs[3] = bytes.concat(abi.encode(type(uint256).max), _slice(canonical, 32)); // outer offset overflow
        blobs[4] = bytes.concat(abi.encode(uint256(0x20), uint256(10_000)), inner); // outer length too large
        blobs[5] = bytes.concat(abi.encode(uint256(0x20), uint256(type(uint256).max)), inner); // outer length overflow
        blobs[6] = _wrapResolveReturn(bytes.concat(abi.encode(uint256(0x1000)), _slice(inner, 32))); // inner offset OOB
        blobs[7] = _wrapResolveReturn(bytes.concat(abi.encode(uint256(0x20), type(uint256).max), _slice(inner, 64))); // inner length overflow
        blobs[8] = _wrapResolveReturn(bytes.concat(abi.encode(uint256(0x20), uint256(300)), _slice(inner, 64))); // inner length > data
        blobs[9] = _slice(canonical, 0, canonical.length - 32); // truncated
        resolver.setMode(MockEnsResolver.Mode.RAW);
        for (uint256 k = 0; k < blobs.length; k++) {
            resolver.setRaw(blobs[k]);
            _assertNotOk(string.concat("malformed ABI blob #", vm.toString(k)));
        }
    }

    function testFuzz_M3_MR27_neverRevertsOnArbitraryResolverReturndata(bytes calldata raw) public requiresHarness {
        vm.assume(raw.length <= 2048);
        resolver.setRaw(raw);
        resolver.setMode(MockEnsResolver.Mode.RAW);
        (bool ok,,,) = _read(); // a revert here fails the test
        assertFalse(ok);
    }

    // ------------------------------------------------------------------ slicing helpers
    function _slice(bytes memory b, uint256 from) internal pure returns (bytes memory) {
        return _slice(b, from, b.length);
    }

    function _slice(bytes memory b, uint256 from, uint256 to) internal pure returns (bytes memory out) {
        out = new bytes(to - from);
        for (uint256 i = from; i < to; i++) {
            out[i - from] = b[i];
        }
    }
}
