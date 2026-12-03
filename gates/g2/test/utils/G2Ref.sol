// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Vm} from "forge-std/Vm.sol";

/// @title G2Ref: test-side reference implementations for gate G2 (independent of gates/g2/src)
/// @notice Constants are copied from docs/interfaces.md §1/§3.5 (not imported from FieldIds) so a drift is caught.
///         The reference parser checks characters against a per-position template and decodes with the
///         `vm.parseBytes32` cheatcode; the manifest builder uses `vm.toString(bytes32)`. Neither shares code with
///         `G2ManifestReader`.
library G2Ref {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    string internal constant MANIFEST_KEY = "breakwater.manifest";
    uint256 internal constant MANIFEST_LENGTH = 204;
    uint256 internal constant ENS_GAS = 120_000;
    uint256 internal constant GETTER_GAS = 30_000;
    uint256 internal constant MAX_RET = 1024;

    /// @notice DNS wire format of leaf-first labels: len|label ... 0x00.
    function dnsEncode(string[] memory labels) internal pure returns (bytes memory out) {
        for (uint256 i = 0; i < labels.length; i++) {
            bytes memory l = bytes(labels[i]);
            out = bytes.concat(out, bytes1(uint8(l.length)), l);
        }
        out = bytes.concat(out, bytes1(0));
    }

    /// @notice ENSIP-1 namehash of leaf-first labels.
    function namehash(string[] memory labels) internal pure returns (bytes32 node) {
        for (uint256 i = labels.length; i > 0; i--) {
            node = keccak256(abi.encodePacked(node, keccak256(bytes(labels[i - 1]))));
        }
    }

    /// @notice `bw1:0x<s>:0x<t>:0x<p>` built with `vm.toString(bytes32)` (lowercase 0x-hex).
    function manifest(bytes32 s, bytes32 t, bytes32 p) internal pure returns (string memory) {
        return string.concat("bw1:", VM.toString(s), ":", VM.toString(t), ":", VM.toString(p));
    }

    /// @notice True iff position `i` of a 204-char manifest is one of the 192 hex digits.
    function isHexPos(uint256 i) internal pure returns (bool) {
        return (i >= 6 && i <= 69) || (i >= 73 && i <= 136) || (i >= 140 && i <= 203);
    }

    /// @notice The fixed character at a non-hex position.
    function fixedChar(uint256 i) internal pure returns (bytes1) {
        if (i < 6) return bytes("bw1:0x")[i];
        if (i >= 70 && i <= 72) return bytes(":0x")[i - 70];
        return bytes(":0x")[i - 137]; // 137..139
    }

    function isLowerHex(bytes1 c) internal pure returns (bool) {
        return (c >= "0" && c <= "9") || (c >= "a" && c <= "f");
    }

    /// @notice Reference parser: template match, then `vm.parseBytes32` on each "0x"+64 slice.
    function refParse(bytes memory m) internal pure returns (bool ok, bytes32 s, bytes32 t, bytes32 p) {
        if (m.length != MANIFEST_LENGTH) return (false, 0, 0, 0);
        for (uint256 i = 0; i < MANIFEST_LENGTH; i++) {
            if (isHexPos(i)) {
                if (!isLowerHex(m[i])) return (false, 0, 0, 0);
            } else if (m[i] != fixedChar(i)) {
                return (false, 0, 0, 0);
            }
        }
        s = VM.parseBytes32(string(slice(m, 4, 70)));
        t = VM.parseBytes32(string(slice(m, 71, 137)));
        p = VM.parseBytes32(string(slice(m, 138, 204)));
        // Review fix S-8 (expectation change, mirrors the parser): a zero hash is malformed.
        if (s == 0 || t == 0 || p == 0) return (false, 0, 0, 0);
        ok = true;
    }

    function slice(bytes memory b, uint256 from, uint256 to) internal pure returns (bytes memory out) {
        out = new bytes(to - from);
        for (uint256 i = from; i < to; i++) {
            out[i - from] = b[i];
        }
    }

    function withCharAt(string memory base, uint256 i, bytes1 c) internal pure returns (string memory) {
        bytes memory b = bytes.concat(bytes(base));
        b[i] = c;
        return string(b);
    }

    /// @notice What `resolve(bytes,bytes) returns (bytes)` puts on the wire for a text answer.
    function wrapText(string memory text) internal pure returns (bytes memory) {
        return abi.encode(abi.encode(text));
    }

    function labels3(string memory a, string memory b, string memory c) internal pure returns (string[] memory l) {
        l = new string[](3);
        l[0] = a;
        l[1] = b;
        l[2] = c;
    }

    function labels2(string memory a, string memory b) internal pure returns (string[] memory l) {
        l = new string[](2);
        l[0] = a;
        l[1] = b;
    }
}
