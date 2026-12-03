// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {G2ReaderProbe} from "../src/G2ReaderProbe.sol";
import {MockENSRegistry} from "./mocks/MockENSRegistry.sol";
import {MockENSResolver} from "./mocks/MockENSResolver.sol";
import {G2Ref} from "./utils/G2Ref.sol";

/// @title Handler for the G2 fail-closed invariant (MOCK ENS tree; NOT live ENS)
/// @notice The fuzzer drives hostile modes on every component and arbitrary record values. The handler keeps a
///         ghost model of what an honest read should return, so the invariant can check fail-closed both ways.
contract G2Handler is Test {
    G2ReaderProbe public probe;
    MockENSRegistry public root;
    MockENSRegistry public ethReg;
    MockENSRegistry public issuerReg;
    MockENSResolver public resolver;
    string[] internal _labels;
    bytes public dnsName;
    bytes32 public node;

    /// @notice Ghost: the record currently stored (what an honest resolver would serve).
    bytes public ghostRecord;
    /// @notice Ghost: number of components currently in a hostile (non-honest) mode.
    uint256 public ghostHostile;
    uint8[4] internal _modes; // 0 = root, 1 = eth, 2 = issuer, 3 = resolver; 0 means honest

    constructor() {
        probe = new G2ReaderProbe();
        root = new MockENSRegistry();
        ethReg = new MockENSRegistry();
        issuerReg = new MockENSRegistry();
        resolver = new MockENSResolver();
        root.setSubregistry("eth", address(ethReg));
        ethReg.setSubregistry("issuer", address(issuerReg));
        issuerReg.setResolver("ankr", address(resolver));
        _labels = G2Ref.labels3("ankr", "issuer", "eth");
        dnsName = G2Ref.dnsEncode(_labels);
        node = G2Ref.namehash(_labels);
        resolver.setExpectedName(dnsName);
        root.setBombSize(1 << 20);
        ethReg.setBombSize(1 << 20);
        issuerReg.setBombSize(1 << 20);
        resolver.setBombSize(1 << 20);
        setValidRecord(bytes32(uint256(1)), bytes32(uint256(2)), bytes32(uint256(3)));
    }

    function labels() external view returns (string[] memory) {
        return _labels;
    }

    // ------------------------------------------------------------------ fuzzed actions
    function setValidRecord(bytes32 s, bytes32 t, bytes32 p) public {
        _store(bytes(G2Ref.manifest(s, t, p)));
    }

    function setMutatedRecord(uint256 pos, bytes1 c) public {
        bytes memory m = bytes(G2Ref.manifest(keccak256("a"), keccak256("b"), keccak256("c")));
        m[bound(pos, 0, m.length - 1)] = c;
        _store(m);
    }

    function setArbitraryRecord(bytes calldata value) public {
        _store(value);
    }

    /// @param which 0..3 = root, eth, issuer, resolver
    /// @param mode  0 = honest; otherwise a hostile mode of that component
    function setMode(uint8 which, uint8 mode) public {
        which = uint8(bound(which, 0, 3));
        if (which < 3) {
            // MockENSRegistry hostile modes 1..6 (REVERT, LOOP, DIRTY, SHORT, LONG, RETURN_BOMB)
            mode = uint8(bound(mode, 0, 6));
            MockENSRegistry r = which == 0 ? root : (which == 1 ? ethReg : issuerReg);
            r.setMode(MockENSRegistry.Mode(mode));
        } else {
            // MockENSResolver hostile modes: REVERT, OFFCHAIN_LOOKUP, LOOP, RETURN_BOMB, REVERT_BOMB, UNWRAPPED,
            // RETURN_NOTHING. (RAW and OVERSIZED are covered by the fuzz tests; HONEST = 0.)
            uint8[8] memory resolverModes = [0, 1, 2, 3, 4, 5, 7, 9];
            mode = resolverModes[bound(mode, 0, 7)];
            resolver.setMode(MockENSResolver.Mode(mode));
        }
        if (_modes[which] != 0) ghostHostile--;
        if (mode != 0) ghostHostile++;
        _modes[which] = mode;
    }

    function _store(bytes memory value) internal {
        ghostRecord = value;
        resolver.setText(node, G2Ref.MANIFEST_KEY, string(value));
    }
}

/// @title G2 invariant: the manifest read path is fail-closed (fail-frozen) and never reverts
contract G2InvariantTest is Test {
    G2Handler internal h;

    function setUp() public {
        h = new G2Handler();
        targetContract(address(h));
    }

    /// @notice (1) read never reverts; (2) ok implies every component is honest AND the stored record is a
    ///         template-valid manifest AND the returned hashes are exactly the record's; (3) any hostile component
    ///         or an invalid record implies ok == false with zero hashes.
    /// forge-config: default.invariant.runs = 256
    /// forge-config: default.invariant.depth = 64
    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_G2_readIsFailClosed() public view {
        G2ReaderProbe probe = h.probe();
        try probe.read(address(h.root()), h.labels(), h.dnsName(), h.node()) returns (
            bool ok, bytes32 s, bytes32 t, bytes32 p
        ) {
            bytes memory rec = h.ghostRecord();
            (bool refOk, bytes32 rs, bytes32 rt, bytes32 rp) = G2Ref.refParse(rec);
            bool expectOk = h.ghostHostile() == 0 && refOk && _encodedFits(rec);
            assertEq(ok, expectOk, "ok must equal (all honest && valid record)");
            if (ok) {
                assertEq(s, rs);
                assertEq(t, rt);
                assertEq(p, rp);
            } else {
                assertEq(s, bytes32(0));
                assertEq(t, bytes32(0));
                assertEq(p, bytes32(0));
            }
        } catch {
            assertTrue(false, "G2 invariant: reader reverted");
        }
    }

    /// @dev An honest answer only reaches the parser if its wire encoding fits MAX_RET.
    function _encodedFits(bytes memory rec) internal pure returns (bool) {
        return G2Ref.wrapText(string(rec)).length <= G2Ref.MAX_RET;
    }
}
