// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title FieldIds
/// @notice Field identifiers, field-mask bits, caps and protocol constants shared by the hook,
///         its libraries and (byte-identically) by `packages/fingerprint/src/fields.ts`.
/// @dev    STATUS: PROPOSED (M1). Normative source: docs/interfaces.md §1–§2. BUILD_PLAN Step 5.
library FieldIds {
    // ------------------------------------------------------------------ field ids (uint8)
    /// @notice F0 CONTROL_EPOCH: `IControlEpoch(token).controlEpoch()`, self-reported, swap tier.
    uint8 internal constant F0 = 0;
    /// @notice F1 ADMIN_SET: sorted DEFAULT_ADMIN_ROLE members, or `owner()` when ADMIN_OWNABLE. Always present.
    uint8 internal constant F1 = 1;
    /// @notice F2 MINTER_SET: sorted MINTER_ROLE members (HAS_MINTERS).
    uint8 internal constant F2 = 2;
    /// @notice F3 SAFE_CONFIG (HAS_SAFE). Cut from MVP (P3).
    uint8 internal constant F3 = 3;
    /// @notice F4 UPGRADE_PATH: class tuple (U0..U4). Always present.
    uint8 internal constant F4 = 4;
    /// @notice F5 LZ_DELEGATE (HAS_OAPP). Cut from MVP (P3).
    uint8 internal constant F5 = 5;
    /// @notice F6 LZ_RECEIVE_LIB per eid (HAS_OAPP). Cut from MVP (P3).
    uint8 internal constant F6 = 6;
    /// @notice F7 SUPPLY_VELOCITY: rule field (LeakyBucket on totalSupply), never hashed.
    uint8 internal constant F7 = 7;
    /// @notice F8 PRICE_BAND: rule field, only in the separate BreakwaterHookBand variant (P2).
    uint8 internal constant F8 = 8;
    /// @notice F9 CUSTODY_OUTFLOW: rule field (HAS_CUSTODY). Cut from MVP (P3).
    uint8 internal constant F9 = 9;
    /// @notice T1 LZ_ULN_CONFIG per eid, trip tier (P3).
    uint8 internal constant T1 = 10;
    /// @notice T2 LZ_EXECUTOR_CONFIG per eid, trip tier (P3).
    uint8 internal constant T2 = 11;
    /// @notice T3 LZ_PEER per eid, trip tier (P3).
    uint8 internal constant T3 = 12;

    /// @notice Number of swap-tier field hashes (fh0..fh6) in swapHash.
    uint256 internal constant SWAP_FIELD_COUNT = 7;
    /// @notice Number of trip-tier field hashes (th1..th3) in tripHash.
    uint256 internal constant TRIP_FIELD_COUNT = 3;

    // ------------------------------------------------------------------ upgrade classes (uint8)
    /// @notice U0 IMMUTABLE: `(tokenCodehash)`.
    uint8 internal constant U0 = 0;
    /// @notice U1 BEACON: `(tokenCodehash, beacon, implementation, beaconOwner)`. Not MVP.
    uint8 internal constant U1 = 1;
    /// @notice U2 TRANSPARENT_V4 (OZ 4.9.x): `(tokenCodehash, proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner)`.
    uint8 internal constant U2 = 2;
    /// @notice U3 GLASS: `(tokenCodehash, implementation, upgradeCount)`. Not MVP.
    uint8 internal constant U3 = 3;
    /// @notice U4 TIMELOCKED: `(tokenCodehash, timelock, minDelay)`. Optional, cut first.
    uint8 internal constant U4 = 4;

    // ------------------------------------------------------------------ fieldMask bits (uint16)
    /// @notice F0 present.
    uint16 internal constant HAS_EPOCH = 1 << 0;
    /// @notice F1 = `owner()` (Ownable). When clear, F1 = sorted AccessControlEnumerable admins.
    uint16 internal constant ADMIN_OWNABLE = 1 << 1;
    /// @notice F2 present.
    uint16 internal constant HAS_MINTERS = 1 << 2;
    /// @notice F3 present.
    uint16 internal constant HAS_SAFE = 1 << 3;
    /// @notice F5, F6, T1, T2, T3 present; eids non-empty.
    uint16 internal constant HAS_OAPP = 1 << 4;
    /// @notice F9 custody buckets active.
    uint16 internal constant HAS_CUSTODY = 1 << 5;
    /// @notice All defined bits; any other bit set is invalid (V1).
    uint16 internal constant FIELD_MASK_ALL = 0x3f;
    /// @notice Bits a Plan v3 MVP hook accepts.
    uint16 internal constant FIELD_MASK_MVP = HAS_EPOCH | ADMIN_OWNABLE | HAS_MINTERS;

    /// @notice Bitmap over field ids whose label is "authoritative" (F3, F4, F5, F6, T1, T2); others in
    ///         F0..F6/T1..T3 are "self-reported"; F7..F9 are "rule".
    ///         0x0C78 == (1<<F3)|(1<<F4)|(1<<F5)|(1<<F6)|(1<<T1)|(1<<T2); asserted in test/m1/FieldIds.t.sol.
    uint16 internal constant AUTHORITATIVE_FIELDS = 0x0C78;

    // ------------------------------------------------------------------ protocol constants
    /// @notice Fingerprint format version, first word of swapHash/tripHash and specHash parameter 28.
    uint256 internal constant FP_VERSION = 2;
    /// @notice ENS text-record key holding the 204-character manifest.
    string internal constant MANIFEST_KEY = "breakwater.manifest";
    /// @notice keccak256(MANIFEST_KEY); specHash parameter 27.
    bytes32 internal constant MANIFEST_KEY_HASH = keccak256("breakwater.manifest");
    /// @notice Manifest length in bytes: "bw1:" + 3 x "0x"+64 hex, separated by ':'.
    uint256 internal constant MANIFEST_LENGTH = 204;
    /// @notice Fixed minter role id (not a parameter); replay tokens use it.
    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");
    /// @notice OpenZeppelin DEFAULT_ADMIN_ROLE.
    bytes32 internal constant DEFAULT_ADMIN_ROLE = 0x00;

    // ------------------------------------------------------------------ BoundedCall caps
    /// @notice Gas forwarded to each token/control-plane getter.
    uint256 internal constant GETTER_GAS = 30_000;
    /// @notice Gas forwarded to each ENS registry/resolver call (poke, reopen, constructor only).
    uint256 internal constant ENS_GAS = 120_000;
    /// @notice Max returndata bytes accepted from any getter.
    uint256 internal constant MAX_RET = 1024;
    /// @notice Max returndata for LayerZero `getConfig` (trip tier, P3).
    uint256 internal constant MAX_RET_LZ_CONFIG = 2048;
    /// @notice Max role members, admins + minters in total (P13, decided 2026-12-04; was 8 per set). More is
    ///         UnsupportedToken() at deploy and FieldUnreadable(1 or 2) at swap time (docs/interfaces.md §2 C3, §11).
    uint256 internal constant MAX_ROLE_MEMBERS = 10;
    /// @notice Max Safe owners read (P3).
    uint256 internal constant MAX_SAFE_OWNERS = 10;
    /// @notice Max Safe modules read via getModulesPaginated (P3).
    uint256 internal constant MAX_MODULES = 10;
    /// @notice Max LayerZero eids per spec (P3).
    uint256 internal constant MAX_EIDS = 2;
    /// @notice Max custody addresses per spec (P3).
    uint256 internal constant MAX_CUSTODY = 2;

    // ------------------------------------------------------------------ helpers
    /// @notice True iff `fieldId`'s label is "authoritative".
    function isAuthoritative(uint8 fieldId) internal pure returns (bool) {
        return fieldId < 16 && (AUTHORITATIVE_FIELDS & (uint16(1) << fieldId)) != 0;
    }
}
