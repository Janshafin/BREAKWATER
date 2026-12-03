// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {FieldIds} from "bw/lib/FieldIds.sol";
import {IENSv2Registry} from "bw/interfaces/external/IENSv2Registry.sol";
import {IResolverResolve, IENSTextProfile} from "bw/interfaces/external/IResolverResolve.sol";
import {G2BoundedCall} from "./G2BoundedCall.sol";

/// @title G2ManifestReader: M2 gate G2 SPIKE of `ManifestReader` (NOT production; see gates/README.md)
/// @notice FAIL-FROZEN ENSv2 manifest read, per contracts/test/pending/harness/IManifestReaderHarness.sol `read`:
///         - walk `root.getSubregistry(labels[n-1])` ... down to the parent, then `parent.getResolver(labels[0])`
///           (labels are leaf-first, e.g. ["ankr","issuer","eth"]);
///         - `resolver.resolve(dnsName, abi.encodeCall(IENSTextProfile.text, (node, key)))`;
///         - every call is a `G2BoundedCall` STATICCALL with ENS_GAS (120_000) and MAX_RET (1024);
///         - bounded two-level manual ABI decode (`bytes` -> `string`), every offset and length checked;
///         - fixed-offset 204-character parse of docs/interfaces.md §3.5.
///         Any failure returns `ok = false`. No path reverts on hostile ENS data.
/// @dev    Worst-case gas: (labels.length + 1) capped calls, so about (n + 1) * ENS_GAS plus overhead; the
///         A-MR3 bound of 600k therefore holds for n <= 3 labels (see gates/g2 tests and docs/evidence/g2/SUMMARY.md).
library G2ManifestReader {
    /// @notice ENSv2 manifest read. Never reverts on hostile ENS data.
    function read(address rootRegistry, string[] memory labels, bytes memory dnsName, bytes32 node)
        internal
        view
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        (bool okText, string memory text) = readText(rootRegistry, labels, dnsName, node, FieldIds.MANIFEST_KEY);
        if (!okText) return (false, bytes32(0), bytes32(0), bytes32(0));
        return parseManifest(bytes(text));
    }

    /// @notice Same walk and bounds as `read`, for any text `key`. `ok` with an empty string means "record unset".
    function readText(address rootRegistry, string[] memory labels, bytes memory dnsName, bytes32 node, string memory key)
        internal
        view
        returns (bool ok, string memory text)
    {
        address resolver;
        (ok, resolver) = findResolver(rootRegistry, labels);
        if (!ok) return (false, "");
        bytes memory ret;
        (ok, ret) = G2BoundedCall.tryRead(
            resolver,
            abi.encodeCall(IResolverResolve.resolve, (dnsName, abi.encodeCall(IENSTextProfile.text, (node, key)))),
            FieldIds.ENS_GAS,
            FieldIds.MAX_RET
        );
        if (!ok) return (false, "");
        return decodeResolvedText(ret);
    }

    /// @notice Registry walk only. `ok = false` on empty labels, zero/codeless/reverting/looping registries,
    ///         non-32-byte or dirty-address returns, and a zero (missing or expired) registry or resolver.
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
    ///         Accepts exactly what Solidity's `abi.decode(abi.decode(ret, (bytes)), (string))` accepts (offsets need
    ///         not be canonical; trailing bytes are allowed), but never reverts: `ok = false` instead.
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

    /// @notice Fixed-offset parse of `bw1:0x<64>:0x<64>:0x<64>` (docs/interfaces.md §3.5): exactly 204 bytes,
    ///         `:` at 3/70/137, `0x` at 4/71/138, lowercase hex only. Anything else is `ok = false`.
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
        // Review fix S-8: an all-zero hash collides with the "none" sentinel (pendingSwapHash == 0) and with the
        // "!ok => zero hashes" convention, so any zero hash makes the manifest malformed.
        if (swapHash == bytes32(0) || tripHash == bytes32(0) || specHash == bytes32(0)) {
            return (false, bytes32(0), bytes32(0), bytes32(0));
        }
        ok = true;
    }

    // ------------------------------------------------------------------ private helpers
    /// @dev Bounded call expecting exactly one clean, non-zero address word.
    function _tryNonZeroAddress(address target, bytes memory callData) private view returns (bool ok, address a) {
        (ok, a) = G2BoundedCall.tryReadAddress(target, callData, FieldIds.ENS_GAS);
        if (a == address(0)) ok = false;
    }

    /// @dev One dynamic (`bytes`/`string`) ABI value whose head sits at `data[base]`, inside the region
    ///      `data[base : base + regionLen]`. Returns the payload's absolute start and length. Checked in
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

    /// @dev 32-byte big-endian word at `data[i : i + 32]`; the caller has bounds-checked `i + 32 <= data.length`.
    function _word(bytes memory data, uint256 i) private pure returns (uint256 w) {
        assembly ("memory-safe") {
            w := mload(add(add(data, 0x20), i))
        }
    }

    /// @dev 64 lowercase hex digits at `m[at : at + 64]` -> bytes32.
    function _hex64(bytes memory m, uint256 at) private pure returns (bool ok, bytes32 v) {
        uint256 acc = 0;
        for (uint256 i = 0; i < 64; ++i) {
            uint8 c = uint8(m[at + i]);
            uint256 nibble;
            if (c >= 0x30 && c <= 0x39) {
                nibble = c - 0x30; // 0-9
            } else if (c >= 0x61 && c <= 0x66) {
                nibble = c - 0x57; // a-f
            } else {
                return (false, bytes32(0));
            }
            acc = (acc << 4) | nibble;
        }
        return (true, bytes32(acc));
    }
}
