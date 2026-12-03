// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console} from "forge-std/Test.sol";
import {G2TestBase} from "./utils/G2TestBase.sol";
import {G2Ref} from "./utils/G2Ref.sol";
import {MockENSRegistry} from "./mocks/MockENSRegistry.sol";
import {MockENSResolver} from "./mocks/MockENSResolver.sol";
import {G2ReaderProbe} from "../src/G2ReaderProbe.sol";
import {IManifestReaderHarness} from "bwpending/harness/IManifestReaderHarness.sol";

/// @title G2 ManifestReader tests against the MOCK ENS tree (root -> eth -> issuer -> resolver for "ankr")
/// @notice EVERYTHING HERE IS MOCK. These tests prove the READER's bounds (gas cap, returndata cap, fail-frozen
///         decode). They prove nothing about live ENSv2 behaviour; that is the fork test's job.
///         Directive cases: success, empty record, oversized record, reverting resolver, gas-griefing resolver,
///         huge returndata. Each failure case asserts ok == false AND zero hashes (fail-frozen), and that the
///         reader did not revert.
contract G2ManifestReaderTest is G2TestBase {
    uint256 internal constant ONE_MB = 1 << 20;
    /// @dev A-MR3 (test/pending/README.md): a 3-label read costs the caller at most 600k in the worst case.
    uint256 internal constant A_MR3_BOUND = 600_000;

    // ------------------------------------------------------------------ directive case 1: success
    function test_G2M_success() public view {
        _assertOkValid();
    }

    function test_G2M_harnessSignatureMatchesPendingInterface() public pure {
        // The spike's external `read` is ABI-identical to the M1 tests-first harness, so M3 can swap it in.
        assertEq(G2ReaderProbe.read.selector, IManifestReaderHarness.read.selector, "selector");
    }

    // ------------------------------------------------------------------ directive case 2: empty record
    function test_G2M_emptyRecordIsNotOk() public {
        _setRecord("");
        _assertNotOk("empty record must not parse");
        // readText distinguishes "unset" (ok, "") from "unreadable" (not ok).
        (bool ok, string memory text) = probe.readText(address(root), labels, dnsName, node, G2Ref.MANIFEST_KEY);
        assertTrue(ok, "unset key is a successful read of an empty string");
        assertEq(bytes(text).length, 0);
    }

    // ------------------------------------------------------------------ directive case 3: oversized record
    function test_G2M_oversizedRecordWithinMaxRetIsNotOk() public {
        _setRecord(string.concat(valid, "0")); // 205 chars, still far below MAX_RET
        _assertNotOk("205-char record");
    }

    function test_G2M_oversizedRecordAboveMaxRetIsNotOk() public {
        // A text whose honest encoding exceeds MAX_RET (1024): 1,000 chars -> 32+32+32+32+1024 bytes on the wire.
        _setRecord(string(new bytes(1000)));
        _assertNotOk("encoding > MAX_RET");
    }

    function test_G2M_validPrefixPaddedAboveMaxRetIsNotOk() public {
        resolver.setMode(MockENSResolver.Mode.OVERSIZED);
        resolver.setPad(1024);
        _assertNotOk("valid manifest followed by padding beyond MAX_RET");
    }

    function test_G2M_validPrefixPaddedWithinMaxRetIsOk() public {
        // Trailing bytes within MAX_RET are accepted, exactly as Solidity's abi.decode accepts them.
        resolver.setMode(MockENSResolver.Mode.OVERSIZED);
        resolver.setPad(64);
        _assertOkValid();
    }

    // ------------------------------------------------------------------ directive case 4: reverting resolver
    function test_G2M_revertingResolverIsNotOk() public {
        resolver.setMode(MockENSResolver.Mode.REVERT);
        _assertNotOk("reverting resolver");
    }

    function test_G2M_offchainLookupResolverIsNotOk() public {
        resolver.setMode(MockENSResolver.Mode.OFFCHAIN_LOOKUP);
        _assertNotOk("CCIP-read resolver (OffchainLookup) is fail-frozen, never followed");
    }

    // ------------------------------------------------------------------ directive case 5: gas-griefing resolver
    function test_G2M_gasGriefingResolverIsNotOkAndBounded() public {
        resolver.setMode(MockENSResolver.Mode.LOOP);
        _assertNotOk("looping resolver");
        (bool ok, uint256 used) = _readGas(5_000_000);
        console.log("G2M looping resolver, 5M budget: caller gas used", used);
        assertFalse(ok);
        assertLe(used, A_MR3_BOUND, "A-MR3: looping resolver costs <= 600k");
    }

    /// @notice The resolver's honest work is measured first (cold), then `burn` is set so the total lands just
    ///         under / just over ENS_GAS. A fixed burn is wrong: the MOCK's own honest work is not free.
    function test_G2M_resolverJustUnderCapIsOk_justOverIsNot() public {
        uint256 honest = _honestCost(address(resolver), _resolveCalldata(dnsName, node, G2Ref.MANIFEST_KEY));
        console.log("G2M MOCK resolver honest cold resolve() cost", honest);
        resolver.setBurn(G2Ref.ENS_GAS - honest - 5_000);
        _assertOkValid();
        resolver.setBurn(G2Ref.ENS_GAS - honest + 5_000);
        _assertNotOk("resolver total above ENS_GAS");
    }

    // ------------------------------------------------------------------ directive case 6: huge returndata
    function test_G2M_oneMegabyteReturnBombIsNotOkAndBounded() public {
        resolver.setMode(MockENSResolver.Mode.RETURN_BOMB);
        resolver.setBombSize(ONE_MB);
        _assertNotOk("1 MB return bomb");
        (bool ok, uint256 used) = _readGas(5_000_000);
        console.log("G2M 1MB return bomb: caller gas used", used);
        assertFalse(ok);
        assertLe(used, A_MR3_BOUND, "return bomb bounded");
    }

    function test_G2M_oneMegabyteRevertBombIsNotOkAndBounded() public {
        resolver.setMode(MockENSResolver.Mode.REVERT_BOMB);
        resolver.setBombSize(ONE_MB);
        _assertNotOk("1 MB revert bomb");
        (bool ok, uint256 used) = _readGas(5_000_000);
        console.log("G2M 1MB revert bomb: caller gas used", used);
        assertFalse(ok);
        assertLe(used, A_MR3_BOUND, "revert bomb bounded");
    }

    // ------------------------------------------------------------------ malformed answers
    function test_G2M_unwrappedEncodingIsNotOk() public {
        resolver.setMode(MockENSResolver.Mode.UNWRAPPED);
        _assertNotOk("abi.encode(string) without the outer bytes");
    }

    function test_G2M_emptyReturnIsNotOk() public {
        resolver.setMode(MockENSResolver.Mode.RETURN_NOTHING);
        _assertNotOk("0-byte return");
    }

    function test_G2M_outerOffsetOutOfRangeIsNotOk() public {
        bytes memory w = G2Ref.wrapText(valid);
        assembly {
            mstore(add(w, 0x20), 0xffffffff) // outer offset
        }
        resolver.setMode(MockENSResolver.Mode.RAW);
        resolver.setRaw(w);
        _assertNotOk("outer offset past the end");
    }

    function test_G2M_innerLengthOverflowIsNotOk() public {
        bytes memory w = G2Ref.wrapText(valid);
        // outer: [off=0x20][len][inner: [off=0x20][strlen][str...]] -> strlen sits at byte 32+32+32 = 96
        assembly {
            mstore(add(w, add(0x20, 96)), not(0))
        }
        resolver.setMode(MockENSResolver.Mode.RAW);
        resolver.setRaw(w);
        _assertNotOk("string length 2^256-1");
    }

    // ------------------------------------------------------------------ manifest template
    function test_G2M_uppercaseHexIsNotOk() public {
        _setRecord(G2Ref.withCharAt(valid, 10, "A"));
        _assertNotOk("uppercase hex");
    }

    function test_G2M_wrongVersionPrefixIsNotOk() public {
        _setRecord(G2Ref.withCharAt(valid, 2, "2"));
        _assertNotOk("bw2:");
    }

    function test_G2M_everyFixedPositionMutationIsNotOk() public {
        uint256[12] memory fixedPos = [uint256(0), 1, 2, 3, 4, 5, 70, 71, 72, 137, 138, 139];
        for (uint256 i; i < fixedPos.length; ++i) {
            _setRecord(G2Ref.withCharAt(valid, fixedPos[i], "z"));
            _assertNotOk("fixed char mutated");
        }
    }

    // ------------------------------------------------------------------ registry walk (each level hostile)
    function test_G2M_hostileRegistryAtEveryLevelIsNotOk() public {
        MockENSRegistry[3] memory regs = [root, ethReg, issuerReg];
        MockENSRegistry.Mode[6] memory modes = [
            MockENSRegistry.Mode.REVERT,
            MockENSRegistry.Mode.LOOP,
            MockENSRegistry.Mode.DIRTY,
            MockENSRegistry.Mode.SHORT,
            MockENSRegistry.Mode.LONG,
            MockENSRegistry.Mode.RETURN_BOMB
        ];
        for (uint256 r; r < 3; ++r) {
            for (uint256 m; m < modes.length; ++m) {
                regs[r].setMode(modes[m]);
                regs[r].setBombSize(ONE_MB);
                _assertNotOk("hostile registry");
                regs[r].setMode(MockENSRegistry.Mode.NORMAL);
            }
        }
        _assertOkValid(); // all back to honest
    }

    function test_G2M_expiredOrMissingNamesAreNotOk() public {
        ethReg.setExpired("issuer", true);
        _assertNotOk("expired subregistry");
        ethReg.setExpired("issuer", false);
        issuerReg.setExpired("ankr", true);
        _assertNotOk("expired leaf (resolver 0)");
        issuerReg.setExpired("ankr", false);
        issuerReg.setResolver("ankr", address(0));
        _assertNotOk("no resolver");
    }

    function test_G2M_codelessRegistryOrResolverIsNotOk() public {
        root.setSubregistry("eth", address(0xC0DE1E55));
        _assertNotOk("codeless subregistry");
        root.setSubregistry("eth", address(ethReg));
        issuerReg.setResolver("ankr", address(0xC0DE1E55));
        _assertNotOk("codeless resolver");
    }

    function test_G2M_emptyLabelsOrZeroRootIsNotOk() public {
        string[] memory none = new string[](0);
        (bool ok,,,) = probe.read(address(root), none, dnsName, node);
        assertFalse(ok, "no labels");
        (ok,,,) = probe.read(address(0), labels, dnsName, node);
        assertFalse(ok, "zero root");
    }

    /// @notice Worst HONEST case: every registry level and the resolver burn just under ENS_GAS, still ok.
    ///         Measures the caller's cost against A-MR3 (600k) for a 3-label name.
    function test_G2M_worstHonestThreeLabelReadWithinAMR3() public {
        _slowButHonest(root, abi.encodeCall(MockENSRegistry.getSubregistry, ("eth")));
        _slowButHonest(ethReg, abi.encodeCall(MockENSRegistry.getSubregistry, ("issuer")));
        _slowButHonest(issuerReg, abi.encodeCall(MockENSRegistry.getResolver, ("ankr")));
        uint256 honest = _honestCost(address(resolver), _resolveCalldata(dnsName, node, G2Ref.MANIFEST_KEY));
        resolver.setBurn(G2Ref.ENS_GAS - honest - 5_000);
        _coolAll(); // calibration warmed the accounts; the worst case is cold
        (bool ok, uint256 used) = _readGas(5_000_000);
        console.log("G2M worst honest 3-label read (4 calls, each ~5k under ENS_GAS): caller gas used", used);
        assertTrue(ok, "slow but honest ENS still reads");
        assertLe(used, A_MR3_BOUND, "A-MR3");
    }

    /// @notice Same, with every level LOOPING is impossible (the first loop ends the walk); the worst failing case is
    ///         three slow-honest registries and a looping resolver.
    function test_G2M_worstFailingThreeLabelReadWithinAMR3() public {
        _slowButHonest(root, abi.encodeCall(MockENSRegistry.getSubregistry, ("eth")));
        _slowButHonest(ethReg, abi.encodeCall(MockENSRegistry.getSubregistry, ("issuer")));
        _slowButHonest(issuerReg, abi.encodeCall(MockENSRegistry.getResolver, ("ankr")));
        resolver.setMode(MockENSResolver.Mode.LOOP);
        _coolAll();
        (bool ok, uint256 used) = _readGas(5_000_000);
        console.log("G2M worst failing 3-label read: caller gas used", used);
        assertFalse(ok);
        assertLe(used, A_MR3_BOUND, "A-MR3");
    }

    // ------------------------------------------------------------------ calibration helpers
    /// @dev Cold cost of one bounded call to `target` with no burn (measured inside the probe around the library).
    function _honestCost(address target, bytes memory cd) internal returns (uint256 used) {
        vm.cool(target);
        bool ok;
        (ok,, used) = probe.measureTryRead(target, cd, G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertTrue(ok, "honest calibration call");
    }

    function _coolAll() internal {
        vm.cool(address(probe));
        vm.cool(address(root));
        vm.cool(address(ethReg));
        vm.cool(address(issuerReg));
        vm.cool(address(resolver));
    }

    /// @dev Make a registry burn so that its total cost lands about 5k under ENS_GAS.
    function _slowButHonest(MockENSRegistry reg, bytes memory cd) internal {
        uint256 honest = _honestCost(address(reg), cd);
        reg.setBurn(G2Ref.ENS_GAS - honest - 5_000);
    }

    // ------------------------------------------------------------------ fuzz (runs = 1000, foundry.toml [fuzz])
    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_parseMatchesReferenceOnSingleMutation(uint256 pos, bytes1 c) public view {
        pos = bound(pos, 0, G2Ref.MANIFEST_LENGTH - 1);
        bytes memory m = bytes(G2Ref.withCharAt(valid, pos, c));
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = probe.parseManifest(m);
        (bool rok, bytes32 rs, bytes32 rt, bytes32 rp) = G2Ref.refParse(m);
        assertEq(ok, rok, "ok matches reference");
        assertEq(s, rs);
        assertEq(t, rt);
        assertEq(p, rp);
    }

    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_parseRoundTripsAnyHashes(bytes32 s, bytes32 t, bytes32 p) public view {
        (bool ok, bytes32 s2, bytes32 t2, bytes32 p2) = probe.parseManifest(bytes(G2Ref.manifest(s, t, p)));
        // Expectation change (review fix S-8): a zero hash is now malformed (ok = false, zero hashes).
        if (s == 0 || t == 0 || p == 0) {
            assertFalse(ok);
            assertEq(s2 | t2 | p2, bytes32(0));
            return;
        }
        assertTrue(ok);
        assertEq(s2, s);
        assertEq(t2, t);
        assertEq(p2, p);
    }

    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_parseArbitraryBytesNeverRevertsAndMatchesReference(bytes calldata m) public view {
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = probe.parseManifest(m);
        (bool rok, bytes32 rs, bytes32 rt, bytes32 rp) = G2Ref.refParse(m);
        assertEq(ok, rok);
        assertEq(s, rs);
        assertEq(t, rt);
        assertEq(p, rp);
    }

    /// @notice The manual decoder never reverts, and whenever Solidity's own two-level abi.decode succeeds, the
    ///         decoder returns the same string (and vice versa). Inputs are capped at MAX_RET like the live path.
    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_decodeEquivalentToSolidityAbiDecode(bytes calldata ret) public view {
        vm.assume(ret.length <= G2Ref.MAX_RET);
        (bool ok, string memory text) = probe.decodeResolvedText(ret);
        try this.solidityDecode(ret) returns (string memory expected) {
            assertTrue(ok, "manual decoder rejected what abi.decode accepts");
            assertEq(text, expected);
        } catch {
            assertFalse(ok, "manual decoder accepted what abi.decode rejects");
        }
    }

    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_decodeWellFormedRoundTrip(string calldata s) public view {
        bytes memory w = G2Ref.wrapText(s);
        vm.assume(w.length <= G2Ref.MAX_RET);
        (bool ok, string memory text) = probe.decodeResolvedText(w);
        assertTrue(ok);
        assertEq(text, s);
    }

    /// @notice Arbitrary resolver output end to end: the reader never reverts; ok implies a valid manifest.
    /// forge-config: default.fuzz.runs = 1000
    function testFuzz_G2M_arbitraryResolverOutputNeverRevertsOkImpliesValid(bytes calldata out) public {
        resolver.setMode(MockENSResolver.Mode.RAW);
        resolver.setRaw(out);
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = _read();
        if (ok) {
            (bool dok, string memory text) = probe.decodeResolvedText(out);
            assertTrue(dok);
            (bool rok, bytes32 rs, bytes32 rt, bytes32 rp) = G2Ref.refParse(bytes(text));
            assertTrue(rok, "ok only for a template-valid manifest");
            assertEq(s, rs);
            assertEq(t, rt);
            assertEq(p, rp);
        } else {
            assertEq(s, bytes32(0));
            assertEq(t, bytes32(0));
            assertEq(p, bytes32(0));
        }
    }

    /// @dev External so the fuzz test can try/catch Solidity's own decoder.
    function solidityDecode(bytes calldata ret) external pure returns (string memory) {
        return abi.decode(abi.decode(ret, (bytes)), (string));
    }
}
