// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// M2 gate G5 (spike code, not production). Known limit P24 / R29, decided (a) by jan on 2026-12-04:
// the P6 opcode walk may refuse an honest token whose solc metadata trailer contains a DELEGATECALL byte.
// The walk is unchanged and still fails closed. This file pins that behaviour on real bytes.
//
// Fixture: `fixtures/G5MockTokenV2.trailer-f4.runtime.hex` is the exact runtime code of the honest G5MockTokenV2
// (no DELEGATECALL in its code) that gate run 3 refused (finding F-R3-1). It was built with solc 0.8.26 and the
// default bytecode_hash = "ipfs", at commit 2264304. Its CBOR trailer's IPFS hash starts with 0xf4.
// Codehash 0x593e8527…9091. Provenance: docs/evidence/m2-decisions/g5-metadata/.
// The fixture is frozen bytes, so no build setting or source edit can change what this test pins.

import {Test} from "forge-std/Test.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G5Reader} from "./G5Fixtures.sol";

contract G5KnownLimitTrailerTest is Test {
    bytes32 internal constant FIXTURE_CODEHASH = 0x593e85275115c0b903a9cffff74fa62aedba4e113dee64ed295cb0f84e389091;
    /// @dev IPFS hash of the same contract built before the FieldIds.sol edit (no walk hit; walk-v2.txt "OLD").
    bytes32 internal constant NO_HIT_HASH = 0x2e58074af0232acac8d8a79c5b20f8d511a182b101332d2cb8f5e04d2a99f5f6;
    uint256 internal constant TRAILER_START = 3993; // runtime length 4046 - 2 - 51
    uint256 internal constant HASH_START = TRAILER_START + 10; // after a2 64 'ipfs' 58 22 12 20

    G5Reader internal reader;
    address internal honest;
    address internal control;

    function setUp() public {
        reader = new G5Reader();
        bytes memory code =
            vm.parseBytes(string.concat("0x", vm.trim(vm.readFile("fixtures/G5MockTokenV2.trailer-f4.runtime.hex"))));
        honest = makeAddr("g5.knownLimit.trailerF4");
        vm.etch(honest, code);

        // Control: the same bytes with only the 32 trailer-hash bytes replaced.
        for (uint256 i; i < 32; ++i) {
            code[HASH_START + i] = NO_HIT_HASH[i];
        }
        control = makeAddr("g5.knownLimit.trailerControl");
        vm.etch(control, code);
    }

    function _pins(address t) internal view returns (bytes32[3] memory p) {
        p[0] = t.codehash;
    }

    /// The fixture is what the provenance says: the honest V2 code, a standard solc trailer, and 0xf4 opening the hash.
    function test_KnownLimit_fixtureIsTheRecordedHonestToken() public {
        assertEq(honest.codehash, FIXTURE_CODEHASH);
        bytes memory c = honest.code;
        assertEq(c.length, 4046);
        assertEq(uint256(uint8(c[c.length - 2])) << 8 | uint256(uint8(c[c.length - 1])), 51, "CBOR length suffix");
        assertEq(uint8(c[TRAILER_START]), 0xa2, "CBOR map(2)");
        assertEq(uint8(c[HASH_START]), 0xf4, "IPFS hash starts with the DELEGATECALL byte");
        (bool ok, bytes memory ret) = honest.staticcall(abi.encodeWithSignature("version()"));
        assertTrue(ok);
        assertEq(abi.decode(ret, (uint256)), 2, "it is the honest G5MockTokenV2");
    }

    /// Known limit (P24 (a)): the walk flags the trailer byte and the honest token is refused at deploy.
    function test_KnownLimit_honestTokenWithF4InTrailerIsRefused() public {
        (bool found, uint256 offset,) = reader.measureScan(honest);
        assertTrue(found, "the walk flags the token");
        assertEq(offset, HASH_START, "at the first IPFS-hash byte");
        assertGe(offset, TRAILER_START, "the flagged byte is inside the metadata trailer, not in the code");
        assertTrue(reader.refusesU0(honest));
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U0, honest, address(0), _pins(honest));
    }

    /// Control: only the trailer hash differs, and the same code is accepted. So the refusal comes from the trailer alone.
    function test_KnownLimit_sameCodeWithAnotherTrailerHashIsAccepted() public view {
        (bool found,,) = reader.measureScan(control);
        assertFalse(found);
        assertFalse(reader.refusesU0(control));
        reader.assertReadable(FieldIds.U0, control, address(0), _pins(control));
    }
}
