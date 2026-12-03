// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {FieldIds} from "./FieldIds.sol";
import {BoundedCall} from "./BoundedCall.sol";
import {IENSv2Registry} from "../interfaces/external/IENSv2Registry.sol";
import {IResolverResolve, IENSTextProfile} from "../interfaces/external/IResolverResolve.sol";

/// @title ManifestReader
/// @notice Fail-frozen read of the issuer's `breakwater.manifest` ENS text record (docs/interfaces.md §3.5, §2 C5).
/// @dev    The issuer name is given as leaf-first `labels` only (P9, C5), for example ["ankr", "issuer", "eth"].
///         The DNS wire name and the namehash are derived here, so they can never disagree with the labels.
///         - Walk: `root.getSubregistry(labels[n-1])` … down to the parent, then `parent.getResolver(labels[0])`.
///         - Record: `resolver.resolve(dnsName, abi.encodeCall(text, (node, "breakwater.manifest")))`.
///         - Every call is a `BoundedCall` STATICCALL with ENS_GAS (120_000) and MAX_RET (1024).
///         - Bounded two-level ABI decode (`bytes` → `string`), then the fixed-offset 204-character parse.
///         Any failure returns `ok = false` with zero hashes; no path reverts on hostile ENS data.
///         Worst case is (n + 1) capped calls, so the gas is bounded for n ≤ MAX_LABELS.
library ManifestReader {
    /// @notice Most labels accepted (P10, C6).
    uint256 internal constant MAX_LABELS = 3;

    /// @notice Longest label accepted, in bytes (one DNS length byte, ENS label limit 63).
    uint256 internal constant MAX_LABEL_LENGTH = 63;

    /// @notice Reads and parses the manifest of the name `labels` under `rootRegistry`. Never reverts.
    /// @return ok       True iff every call succeeded and the record is a well-formed manifest with non-zero hashes.
    /// @return swapHash The manifest's swap-tier hash (zero when `!ok`).
    /// @return tripHash The manifest's trip-tier hash (zero when `!ok`).
    /// @return specHash The manifest's spec hash (zero when `!ok`).
    function read(address rootRegistry, string[] memory labels)
        internal
        view
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        bytes memory dnsName;
        bytes32 node;
        (ok, dnsName, node) = encodeName(labels);
        if (!ok) return (false, bytes32(0), bytes32(0), bytes32(0));
        string memory text;
        (ok, text) = readText(rootRegistry, labels, dnsName, node, FieldIds.MANIFEST_KEY);
        if (!ok) return (false, bytes32(0), bytes32(0), bytes32(0));
        return parseManifest(bytes(text));
    }

    /// @notice DNS wire encoding (`len ‖ label ‖ … ‖ 0x00`) and ENS namehash of leaf-first `labels`.
    /// @return ok      False for 0 or more than MAX_LABELS labels, or a label of 0 or more than 63 bytes.
    /// @return dnsName The DNS-encoded name.
    /// @return node    namehash(labels).
    function encodeName(string[] memory labels) internal pure returns (bool ok, bytes memory dnsName, bytes32 node) {
        uint256 n = labels.length;
        if (n == 0 || n > MAX_LABELS) return (false, "", bytes32(0));
        for (uint256 i; i < n; ++i) {
            bytes memory l = bytes(labels[i]);
            if (l.length == 0 || l.length > MAX_LABEL_LENGTH) return (false, "", bytes32(0));
            dnsName = bytes.concat(dnsName, bytes1(uint8(l.length)), l);
        }
        dnsName = bytes.concat(dnsName, bytes1(0));
        for (uint256 i = n; i > 0; --i) {
            node = keccak256(abi.encode(node, keccak256(bytes(labels[i - 1]))));
        }
        ok = true;
    }

    /// @notice Same walk and bounds as `read`, for any text `key`. `ok` with an empty string means "record unset".
    function readText(
        address rootRegistry,
        string[] memory labels,
        bytes memory dnsName,
        bytes32 node,
        string memory key
    ) internal view returns (bool ok, string memory text) {
        address resolver;
        (ok, resolver) = findResolver(rootRegistry, labels);
        if (!ok) return (false, "");
        bytes memory ret;
        (ok, ret) = BoundedCall.tryRead(
            resolver,
            abi.encodeCall(IResolverResolve.resolve, (dnsName, abi.encodeCall(IENSTextProfile.text, (node, key)))),
            FieldIds.ENS_GAS,
            FieldIds.MAX_RET
        );
        if (!ok) return (false, "");
        return decodeResolvedText(ret);
    }

    /// @notice Registry walk only. `ok = false` on empty labels, a zero, codeless, reverting or looping registry,
    ///         a non-32-byte or dirty-address return, and a zero (missing or expired) registry or resolver.
    function findResolver(address rootRegistry, string[] memory labels)
        internal
        view
        returns (bool ok, address resolver)
    {
        uint256 n = labels.length;
        if (n == 0 || rootRegistry == address(0)) return (false, address(0));
        address registry = rootRegistry;
        for (uint256 i = n - 1; i > 0; --i) {
            (ok, registry) = _tryNonZeroAddress(registry, abi.encodeCall(IENSv2Registry.getSubregistry, (labels[i])));
            if (!ok) return (false, address(0));
        }
        (ok, resolver) = _tryNonZeroAddress(registry, abi.encodeCall(IENSv2Registry.getResolver, (labels[0])));
        if (!ok) return (false, address(0));
    }

    /// @notice Decodes the returndata of `resolve(bytes,bytes) returns (bytes)` whose payload is `abi.encode(string)`.
    ///         Accepts what `abi.decode(abi.decode(ret, (bytes)), (string))` accepts (non-canonical offsets, trailing
    ///         bytes), but never reverts: `ok = false` instead.
    function decodeResolvedText(bytes memory ret) internal pure returns (bool ok, string memory text) {
        uint256 innerStart;
        uint256 innerLen;
        (ok, innerStart, innerLen) = _decodeDynamic(ret, 0, ret.length);
        if (!ok) return (false, "");
        uint256 strStart;
        uint256 strLen;
        (ok, strStart, strLen) = _decodeDynamic(ret, innerStart, innerLen);
        if (!ok) return (false, "");
        text = new string(strLen);
        assembly ("memory-safe") {
            mcopy(add(text, 0x20), add(add(ret, 0x20), strStart), strLen)
        }
    }

    /// @notice Fixed-offset parse of `bw1:0x<64>:0x<64>:0x<64>`: exactly 204 bytes, `:` at 3/70/137, `0x` at
    ///         4/71/138, lowercase hex only, and no zero hash (P21). Anything else is `ok = false`.
    function parseManifest(bytes memory m)
        internal
        pure
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        if (m.length != FieldIds.MANIFEST_LENGTH) return (false, bytes32(0), bytes32(0), bytes32(0));
        if (m[0] != "b" || m[1] != "w" || m[2] != "1") return (false, bytes32(0), bytes32(0), bytes32(0));
        if (m[3] != ":" || m[4] != "0" || m[5] != "x") return (false, bytes32(0), bytes32(0), bytes32(0));
        if (m[70] != ":" || m[71] != "0" || m[72] != "x") return (false, bytes32(0), bytes32(0), bytes32(0));
        if (m[137] != ":" || m[138] != "0" || m[139] != "x") return (false, bytes32(0), bytes32(0), bytes32(0));
        bool okS;
        bool okT;
        bool okP;
        (okS, swapHash) = _hex64(m, 6);
        (okT, tripHash) = _hex64(m, 73);
        (okP, specHash) = _hex64(m, 140);
        if (!(okS && okT && okP)) return (false, bytes32(0), bytes32(0), bytes32(0));
        // A zero hash collides with the "no pending manifest" sentinel, so it makes the manifest malformed (P21).
        if (swapHash == bytes32(0) || tripHash == bytes32(0) || specHash == bytes32(0)) {
            return (false, bytes32(0), bytes32(0), bytes32(0));
        }
        ok = true;
    }

    // ------------------------------------------------------------------ private helpers

    /// @dev Bounded call expecting exactly one clean, non-zero address word.
    function _tryNonZeroAddress(address target, bytes memory callData) private view returns (bool ok, address a) {
        (ok, a) = BoundedCall.tryReadAddress(target, callData, FieldIds.ENS_GAS);
        if (a == address(0)) ok = false;
    }

    /// @dev One dynamic (`bytes`/`string`) ABI value whose head sits at `data[base]`, inside the region
    ///      `data[base : base + regionLen]`. Returns the payload's absolute start and length. Every bound is checked in
    ///      subtraction form, so no addition can wrap; the caller guarantees `base + regionLen <= data.length`.
    function _decodeDynamic(bytes memory data, uint256 base, uint256 regionLen)
        private
        pure
        returns (bool ok, uint256 start, uint256 len)
    {
        if (regionLen < 32) return (false, 0, 0);
        uint256 off = _word(data, base);
        if (off >= regionLen || regionLen - off < 32) return (false, 0, 0);
        len = _word(data, base + off);
        if (len > regionLen - off - 32) return (false, 0, 0);
        return (true, base + off + 32, len);
    }

    /// @dev 32-byte big-endian word at `data[i : i + 32]`; the caller has checked `i + 32 <= data.length`.
    function _word(bytes memory data, uint256 i) private pure returns (uint256 w) {
        assembly ("memory-safe") {
            w := mload(add(add(data, 0x20), i))
        }
    }

    /// @dev 64 lowercase hex digits at `m[at : at + 64]` → bytes32.
    function _hex64(bytes memory m, uint256 at) private pure returns (bool ok, bytes32 v) {
        uint256 acc;
        for (uint256 i; i < 64; ++i) {
            uint8 c = uint8(m[at + i]);
            uint256 nibble;
            if (c >= 0x30 && c <= 0x39) {
                nibble = c - 0x30;
            } else if (c >= 0x61 && c <= 0x66) {
                nibble = c - 0x57;
            } else {
                return (false, bytes32(0));
            }
            acc = (acc << 4) | nibble;
        }
        return (true, bytes32(acc));
    }
}
