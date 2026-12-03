// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {FieldIds} from "../../src/lib/FieldIds.sol";

/// @notice Pins every constant of `src/lib/FieldIds.sol` against docs/interfaces.md §1–§2.
contract FieldIdsTest is Test {
    /// @dev cast 1.9.0:
    ///      $ cast keccak 'breakwater.manifest'
    bytes32 internal constant CAST_MANIFEST_KEY_HASH =
        0x583e5deb0c5dd1cd3960d01c0716ec8448afc5f512d936cbe9d07021da1bdfb3;
    /// @dev cast 1.9.0:
    ///      $ cast keccak 'MINTER_ROLE'
    bytes32 internal constant CAST_MINTER_ROLE = 0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6;

    /// @dev docs §1 field table: F0..F9 = 0..9, T1..T3 = 10..12.
    function test_fieldIds() public pure {
        assertEq(FieldIds.F0, 0);
        assertEq(FieldIds.F1, 1);
        assertEq(FieldIds.F2, 2);
        assertEq(FieldIds.F3, 3);
        assertEq(FieldIds.F4, 4);
        assertEq(FieldIds.F5, 5);
        assertEq(FieldIds.F6, 6);
        assertEq(FieldIds.F7, 7);
        assertEq(FieldIds.F8, 8);
        assertEq(FieldIds.F9, 9);
        assertEq(FieldIds.T1, 10);
        assertEq(FieldIds.T2, 11);
        assertEq(FieldIds.T3, 12);
        assertEq(FieldIds.SWAP_FIELD_COUNT, 7); // fh0..fh6 in swapHash (docs §3.4)
        assertEq(FieldIds.TRIP_FIELD_COUNT, 3); // th1..th3 in tripHash (docs §3.4)
    }

    /// @dev docs §1 "Upgrade classes".
    function test_upgradeClasses() public pure {
        assertEq(FieldIds.U0, 0);
        assertEq(FieldIds.U1, 1);
        assertEq(FieldIds.U2, 2);
        assertEq(FieldIds.U3, 3);
        assertEq(FieldIds.U4, 4);
    }

    /// @dev docs §2 fieldMask table and V1 / MVP-deployable rules.
    function test_fieldMaskBits() public pure {
        assertEq(FieldIds.HAS_EPOCH, 0x01);
        assertEq(FieldIds.ADMIN_OWNABLE, 0x02);
        assertEq(FieldIds.HAS_MINTERS, 0x04);
        assertEq(FieldIds.HAS_SAFE, 0x08);
        assertEq(FieldIds.HAS_OAPP, 0x10);
        assertEq(FieldIds.HAS_CUSTODY, 0x20);
        assertEq(FieldIds.FIELD_MASK_ALL, 0x3f);
        assertEq(
            FieldIds.FIELD_MASK_ALL,
            FieldIds.HAS_EPOCH | FieldIds.ADMIN_OWNABLE | FieldIds.HAS_MINTERS | FieldIds.HAS_SAFE | FieldIds.HAS_OAPP
                | FieldIds.HAS_CUSTODY
        );
        assertEq(FieldIds.FIELD_MASK_MVP, 0x07);
        assertEq(FieldIds.FIELD_MASK_MVP, FieldIds.HAS_EPOCH | FieldIds.ADMIN_OWNABLE | FieldIds.HAS_MINTERS);
    }

    /// @dev docs §6 labels: authoritative = F3, F4, F5, F6, T1, T2.
    function test_authoritativeBitmap() public pure {
        assertEq(FieldIds.AUTHORITATIVE_FIELDS, (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 10) | (1 << 11));
        assertEq(FieldIds.AUTHORITATIVE_FIELDS, 0x0C78);
    }

    /// @dev `isAuthoritative` for every defined id 0..12 (docs §1 "Label" column / §6).
    function test_isAuthoritativeEveryId() public pure {
        bool[13] memory expected = [
            false, // F0 self-reported
            false, // F1 self-reported
            false, // F2 self-reported
            true, // F3 authoritative
            true, // F4 authoritative
            true, // F5 authoritative
            true, // F6 authoritative
            false, // F7 rule
            false, // F8 rule
            false, // F9 rule
            true, // T1 authoritative
            true, // T2 authoritative
            false // T3 self-reported
        ];
        for (uint8 id; id < 13; ++id) {
            assertEq(
                FieldIds.isAuthoritative(id), expected[id], string.concat("isAuthoritative(", vm.toString(id), ")")
            );
        }
    }

    /// @dev Undefined ids (13..255) are never authoritative, including 13..15 (inside the uint16 bitmap) and >= 16.
    function testFuzz_isAuthoritativeFalseForUndefinedIds(uint8 id) public pure {
        id = uint8(bound(id, 13, type(uint8).max));
        assertFalse(FieldIds.isAuthoritative(id));
    }

    /// @dev docs §1 constants table.
    function test_protocolConstants() public pure {
        assertEq(FieldIds.FP_VERSION, 2);
        assertEq(FieldIds.MANIFEST_KEY, "breakwater.manifest");
        assertEq(FieldIds.MANIFEST_KEY_HASH, keccak256(bytes(FieldIds.MANIFEST_KEY)));
        assertEq(FieldIds.MANIFEST_KEY_HASH, CAST_MANIFEST_KEY_HASH);
        assertEq(FieldIds.MINTER_ROLE, keccak256("MINTER_ROLE"));
        assertEq(FieldIds.MINTER_ROLE, CAST_MINTER_ROLE);
        assertEq(FieldIds.DEFAULT_ADMIN_ROLE, bytes32(0));
        // "bw1:" + 3 x ("0x" + 64 hex) + 2 x ":" (docs §3.5)
        assertEq(FieldIds.MANIFEST_LENGTH, 204);
        assertEq(FieldIds.MANIFEST_LENGTH, 4 + 3 * 66 + 2);
    }

    /// @dev docs §1 constants table: BoundedCall caps.
    function test_caps() public pure {
        assertEq(FieldIds.GETTER_GAS, 30_000);
        assertEq(FieldIds.ENS_GAS, 120_000);
        assertEq(FieldIds.MAX_RET, 1024);
        assertEq(FieldIds.MAX_RET_LZ_CONFIG, 2048);
        assertEq(FieldIds.MAX_ROLE_MEMBERS, 10); // expectation change (P13, 2026-12-04): was 8 per set
        assertEq(FieldIds.MAX_SAFE_OWNERS, 10);
        assertEq(FieldIds.MAX_MODULES, 10);
        assertEq(FieldIds.MAX_EIDS, 2);
        assertEq(FieldIds.MAX_CUSTODY, 2);
    }
}
