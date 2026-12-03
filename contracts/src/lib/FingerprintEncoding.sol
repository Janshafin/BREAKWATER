// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FieldIds} from "./FieldIds.sol";

/// @title FingerprintEncoding
/// @notice Canonical (normative) hashing of Breakwater field fingerprints, top-level swap/trip hashes and
///         the spec hash. Byte-identical mirror of `packages/fingerprint` (TypeScript/viem) and `cast`.
/// @dev    STATUS: PROPOSED (M1). Normative source: docs/interfaces.md §3 (encoding) and §4 (spec list).
///         Rules applied everywhere (docs §3 "General rules"):
///         - every hash is `keccak256` over standard ABI encoding (`abi.encode`); `abi.encodePacked` is never used;
///         - address sets are sorted ascending by numeric value before encoding, duplicates preserved;
///         - masking is the CALLER's job: a masked field hash is `bytes32(0)` and must not be computed from raw
///           values; these functions always hash what they are given (a present empty set hashes to
///           `keccak256(abi.encode(new address[](0)))`, which is never zero);
///         - validity rules V1–V12 (docs §2) are NOT enforced here; the hook constructor / `validateSpec` do that.
///         All functions are `internal pure` so they inline into the hook and into tests.
library FingerprintEncoding {
    /// @notice Two parallel input arrays have different lengths (docs §3.1 F6: "each array is parallel to
    ///         `spec.eids` and has the same length").
    error ArrayLengthMismatch();

    /// @notice The 29 `specHash` parameters, in docs §4 order and with the docs §4 ABI types.
    /// @dev    Field order and types are normative: `specHash` = keccak256 of the flat ABI encoding of exactly these
    ///         29 values (docs §3.4). Member names `T`, `Q`, `P`, `G` are the docs §4 names.
    struct SpecParams {
        uint256 chainId; //               1  block.chainid
        address rootRegistry; //          2  ENSv2 RootRegistry (0 in SNAPSHOT)
        address token; //                 3  protected token
        address oapp; //                  4  0 unless HAS_OAPP
        address endpoint; //              5  0 unless HAS_OAPP
        uint32[] eids; //                 6  [] unless HAS_OAPP; strictly ascending
        address safe; //                  7  0 unless HAS_SAFE
        address aux; //                   8  U1 beacon / U2 ProxyAdmin / U4 timelock / U0,U3: 0
        uint64 T; //                      9  notice (s)
        uint64 Q; //                      10 quarantine limit (s)
        uint64 P; //                      11 heartbeat (s)
        uint8 mode; //                    12 0 MANAGED / 1 SNAPSHOT
        uint8 upgradeClass; //            13 U0..U4
        bytes32[3] pinnedCodehashes; //   14 [tokenCodehash, auxCodehash, safeSingletonCodehash]
        address[] custody; //             15 [] unless HAS_CUSTODY
        uint256[] custodyCaps; //         16 parallel to custody
        uint64 custodyWindow; //          17 0 unless HAS_CUSTODY
        uint256 velocityCap; //           18 token base units
        uint64 velocityWindow; //         19 (s)
        uint24 maxDropTicks; //           20 BreakwaterHookBand only
        uint64 bandWindow; //             21 BreakwaterHookBand only
        uint64 G; //                      22 grace (s)
        uint24 baseFeePips; //            23 3000 in MVP
        uint24 reopenFeeStartPips; //     24 0 in MVP
        uint64 reopenDecaySecs; //        25 0 in MVP
        bytes32 ensNode; //               26 0 in SNAPSHOT
        bytes32 manifestKeyHash; //       27 FieldIds.MANIFEST_KEY_HASH
        uint256 fpVersion; //             28 FieldIds.FP_VERSION
        uint16 fieldMask; //              29 docs §2
    }

    // ------------------------------------------------------------------ address sets (docs §3 general rules)

    /// @notice Returns a NEW array holding `addrs` sorted ascending by numeric value; duplicates are kept.
    /// @dev    docs §3 "Address sets". Insertion sort into a fresh array: the caller's array is never modified and
    ///         the result never aliases it. O(n^2), intended for the small capped sets (<= 10 entries) of docs §1.
    /// @param  addrs Input addresses, any order.
    /// @return sorted Ascending copy of `addrs`.
    function sortAddresses(address[] memory addrs) internal pure returns (address[] memory sorted) {
        uint256 n = addrs.length;
        sorted = new address[](n);
        for (uint256 i; i < n; ++i) {
            address x = addrs[i];
            uint256 j = i;
            while (j != 0 && sorted[j - 1] > x) {
                sorted[j] = sorted[j - 1];
                --j;
            }
            sorted[j] = x;
        }
    }

    /// @notice keccak256(abi.encode(address[] sorted)) of an address set.
    /// @dev    docs §3 "Address sets"; shared by F1 (AccessControl), F2. Hashes a sorted copy; input untouched.
    function _hashAddressSet(address[] memory set) private pure returns (bytes32) {
        return keccak256(abi.encode(sortAddresses(set)));
    }

    // ------------------------------------------------------------------ swap-tier field hashes (docs §3.1)

    /// @notice F0 CONTROL_EPOCH: keccak256(abi.encode(uint256 epoch)).
    /// @dev    docs §3.1 row F0. Present iff `HAS_EPOCH`; otherwise the caller uses bytes32(0).
    function hashF0(uint256 epoch) internal pure returns (bytes32) {
        return keccak256(abi.encode(epoch));
    }

    /// @notice F1 ADMIN_SET for Ownable tokens: keccak256(abi.encode(address owner)).
    /// @dev    docs §3.1 row F1, `ADMIN_OWNABLE` set. F1 is always present.
    function hashF1Owner(address owner) internal pure returns (bytes32) {
        return keccak256(abi.encode(owner));
    }

    /// @notice F1 ADMIN_SET for AccessControl tokens: keccak256(abi.encode(address[] admins)), admins sorted.
    /// @dev    docs §3.1 row F1, `ADMIN_OWNABLE` clear. Sorts a COPY (see `sortAddresses`); `admins` is not
    ///         modified. An empty set hashes to keccak256(abi.encode(new address[](0))), never zero.
    function hashF1Admins(address[] memory admins) internal pure returns (bytes32) {
        return _hashAddressSet(admins);
    }

    /// @notice F2 MINTER_SET: keccak256(abi.encode(address[] minters)), minters sorted.
    /// @dev    docs §3.1 row F2. Present iff `HAS_MINTERS`. Sorts a COPY; `minters` is not modified. An empty
    ///         set hashes to keccak256(abi.encode(new address[](0))) and is distinguishable from masked (0).
    function hashF2(address[] memory minters) internal pure returns (bytes32) {
        return _hashAddressSet(minters);
    }

    /// @notice F3 SAFE_CONFIG: keccak256(abi.encode(bytes32 singletonCodehash, address[] owners, uint256 threshold,
    ///         address[] modules, address guard, address fallbackHandler, address moduleGuard)).
    /// @dev    docs §3.1 row F3. Present iff `HAS_SAFE` (cut, P3). `owners` and `modules` are hashed as sorted
    ///         COPIES; the caller's arrays are not modified.
    function hashF3(
        bytes32 singletonCodehash,
        address[] memory owners,
        uint256 threshold,
        address[] memory modules,
        address guard,
        address fallbackHandler,
        address moduleGuard
    ) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                singletonCodehash,
                sortAddresses(owners),
                threshold,
                sortAddresses(modules),
                guard,
                fallbackHandler,
                moduleGuard
            )
        );
    }

    // ------------------------------------------------------------------ F4 upgrade path (docs §3.2)

    /// @notice F4 for U0 IMMUTABLE: keccak256(abi.encode(bytes32 tokenCodehash)).
    /// @dev    docs §3.2 row U0. The class id is NOT hashed here; it is bound by `specHash.upgradeClass`.
    function hashF4U0(bytes32 tokenCodehash) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokenCodehash));
    }

    /// @notice F4 for U1 BEACON: keccak256(abi.encode(bytes32 tokenCodehash, address beacon, address implementation,
    ///         address beaconOwner)).
    /// @dev    docs §3.2 row U1 (beacon = `spec.aux`). Class id not hashed.
    function hashF4U1(bytes32 tokenCodehash, address beacon, address implementation, address beaconOwner)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(tokenCodehash, beacon, implementation, beaconOwner));
    }

    /// @notice F4 for U2 TRANSPARENT_V4: keccak256(abi.encode(bytes32 tokenCodehash, address proxyAdmin,
    ///         address implementation, address proxyAdminOfToken, address proxyAdminOwner)).
    /// @dev    docs §3.2 row U2 (proxyAdmin = `spec.aux`). Class id not hashed.
    function hashF4U2(
        bytes32 tokenCodehash,
        address proxyAdmin,
        address implementation,
        address proxyAdminOfToken,
        address proxyAdminOwner
    ) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokenCodehash, proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner));
    }

    /// @notice F4 for U3 GLASS: keccak256(abi.encode(bytes32 tokenCodehash, address implementation,
    ///         uint256 upgradeCount)).
    /// @dev    docs §3.2 row U3. Class id not hashed.
    function hashF4U3(bytes32 tokenCodehash, address implementation, uint256 upgradeCount)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(tokenCodehash, implementation, upgradeCount));
    }

    /// @notice F4 for U4 TIMELOCKED: keccak256(abi.encode(bytes32 tokenCodehash, address timelock,
    ///         uint256 minDelay)).
    /// @dev    docs §3.2 row U4 (timelock = `spec.aux`). Class id not hashed.
    function hashF4U4(bytes32 tokenCodehash, address timelock, uint256 minDelay) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokenCodehash, timelock, minDelay));
    }

    /// @notice F5 LZ_DELEGATE: keccak256(abi.encode(address delegate)).
    /// @dev    docs §3.1 row F5. Present iff `HAS_OAPP` (cut, P3).
    function hashF5(address delegate) internal pure returns (bytes32) {
        return keccak256(abi.encode(delegate));
    }

    /// @notice F6 LZ_RECEIVE_LIB: keccak256(abi.encode(uint32[] eids, address[] recvLib, bool[] isDefault,
    ///         address[] timeoutLib, uint256[] expiry)).
    /// @dev    docs §3.1 row F6. Present iff `HAS_OAPP` (cut, P3). Every array is parallel to `eids` (= `spec.eids`,
    ///         ascending); reverts `ArrayLengthMismatch` unless all five lengths are equal. Arrays are NOT sorted.
    function hashF6(
        uint32[] memory eids,
        address[] memory recvLib,
        bool[] memory isDefault,
        address[] memory timeoutLib,
        uint256[] memory expiry
    ) internal pure returns (bytes32) {
        uint256 n = eids.length;
        if (recvLib.length != n || isDefault.length != n || timeoutLib.length != n || expiry.length != n) {
            revert ArrayLengthMismatch();
        }
        return keccak256(abi.encode(eids, recvLib, isDefault, timeoutLib, expiry));
    }

    // ------------------------------------------------------------------ trip tier (docs §3.3)

    /// @notice T1 per-eid entry: keccak256(abi.encode(uint32 eid, address sendLib, bytes sendUln, address recvLib,
    ///         bytes recvUln)).
    /// @dev    docs §3.3 `e1[eid]`. One entry per eid, in `spec.eids` order; combine with `hashTrip`.
    function hashT1Entry(uint32 eid, address sendLib, bytes memory sendUln, address recvLib, bytes memory recvUln)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(eid, sendLib, sendUln, recvLib, recvUln));
    }

    /// @notice T2 per-eid entry: keccak256(abi.encode(uint32 eid, bytes executorCfg)).
    /// @dev    docs §3.3 `e2[eid]`. One entry per eid, in `spec.eids` order; combine with `hashTrip`.
    function hashT2Entry(uint32 eid, bytes memory executorCfg) internal pure returns (bytes32) {
        return keccak256(abi.encode(eid, executorCfg));
    }

    /// @notice T3 per-eid entry: keccak256(abi.encode(uint32 eid, bytes32 peer)).
    /// @dev    docs §3.3 `e3[eid]`. One entry per eid, in `spec.eids` order; combine with `hashTrip`.
    function hashT3Entry(uint32 eid, bytes32 peer) internal pure returns (bytes32) {
        return keccak256(abi.encode(eid, peer));
    }

    /// @notice Trip field hash th_k = keccak256(abi.encode(bytes32[] entries)).
    /// @dev    docs §3.3 and §10 item 11. `entries` are the per-eid entry hashes in `spec.eids` order (NOT sorted).
    ///         Present iff `HAS_OAPP`; otherwise the caller uses bytes32(0).
    function hashTrip(bytes32[] memory entries) internal pure returns (bytes32) {
        return keccak256(abi.encode(entries));
    }

    // ------------------------------------------------------------------ top-level hashes (docs §3.4)

    /// @notice swapHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 fh0, ..., bytes32 fh6, uint32[] eids)).
    /// @dev    docs §3.4. `fh` holds fh0..fh6 with masked fields already set to bytes32(0) by the caller; `eids` is
    ///         `spec.eids`. The seven words are passed individually so the parameter list matches docs §3.4 verbatim.
    function swapHash(bytes32[7] memory fh, uint32[] memory eids) internal pure returns (bytes32) {
        return keccak256(abi.encode(FieldIds.FP_VERSION, fh[0], fh[1], fh[2], fh[3], fh[4], fh[5], fh[6], eids));
    }

    /// @notice tripHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 th1, bytes32 th2, bytes32 th3,
    ///         uint32[] eids)).
    /// @dev    docs §3.4. `th` holds th1..th3 (index 0..2), masked = bytes32(0); `eids` is `spec.eids`. In the MVP
    ///         (all masked, eids = []) this is a non-zero constant.
    function tripHash(bytes32[3] memory th, uint32[] memory eids) internal pure returns (bytes32) {
        return keccak256(abi.encode(FieldIds.FP_VERSION, th[0], th[1], th[2], eids));
    }

    /// @notice specHash = keccak256(abi.encode(<the 29 parameters of docs §4, in that order>)) (flat list).
    /// @dev    docs §3.4 "specHash in Solidity" / §10 item 14. A flat 29-argument `abi.encode` hits "stack too deep"
    ///         with via_ir = false, so this encodes the struct instead and drops the first word:
    ///         - `abi.encode(s)` encodes ONE parameter of tuple type. `SpecParams` contains dynamic members
    ///           (`eids`, `custody`, `custodyCaps`), so the tuple is dynamic and its head is a single offset word,
    ///           always 0x20 (the tail starts right after that one-word head).
    ///         - The tail is the tuple's own encoding: heads of the 29 members followed by their tails, with every
    ///           member offset measured from the start of the tuple. That is exactly how `abi.encode(v1, ..., v29)`
    ///           encodes the flat parameter list (a parameter list IS a tuple), so the bytes after the first word
    ///           are byte-identical to the flat encoding. `bytes32[3]` is static and encoded inline in both.
    ///         - Hence keccak256(enc[32:]) == keccak256(abi.encode(v1, ..., v29)).
    ///         Proven by test/m1/FingerprintEncoding.t.sol (first word == 0x20; cast 29-parameter oracle) and by the
    ///         golden vectors (test/m1/FingerprintVectors.t.sol vs viem and cast).
    function specHash(SpecParams memory s) internal pure returns (bytes32 h) {
        bytes memory enc = abi.encode(s);
        assembly ("memory-safe") {
            // enc: [len][0x20 offset word][flat encoding ...]; hash from enc+0x40 for len-0x20 bytes.
            h := keccak256(add(enc, 0x40), sub(mload(enc), 0x20))
        }
    }
}
