// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title GitBlobHash
/// @notice SCRIPT-ONLY helper: the git blob id of a file, `sha1("blob " + <byte length> + "\0" + <content>)`, i.e. what
///         `git hash-object <file>` prints. It lets a script (run with ffi OFF) print which exact version of a source
///         file it was built against. Not used by any contract in `src/` and not meant to run on chain.
library GitBlobHash {
    uint256 private constant M = 0xFFFFFFFF;

    function blobId(bytes memory content) internal pure returns (bytes20) {
        bytes memory header = abi.encodePacked("blob ", _decimal(content.length), bytes1(0x00));
        return sha1(bytes.concat(header, content));
    }

    /// @notice SHA-1 of `data` (FIPS 180-4).
    function sha1(bytes memory data) internal pure returns (bytes20) {
        uint256 len = data.length;
        // Pad: 0x80, zeros up to 56 mod 64, then the bit length as 8 big-endian bytes.
        uint256 padded = ((len + 8) / 64 + 1) * 64;
        bytes memory m = new bytes(padded);
        for (uint256 i; i < len; ++i) {
            m[i] = data[i];
        }
        m[len] = 0x80;
        uint256 bits = len * 8;
        for (uint256 i; i < 8; ++i) {
            m[padded - 1 - i] = bytes1(uint8(bits >> (8 * i)));
        }

        uint256 h0 = 0x67452301;
        uint256 h1 = 0xEFCDAB89;
        uint256 h2 = 0x98BADCFE;
        uint256 h3 = 0x10325476;
        uint256 h4 = 0xC3D2E1F0;
        uint256[80] memory w;
        for (uint256 off; off < padded; off += 64) {
            for (uint256 i; i < 16; ++i) {
                uint256 p = off + 4 * i;
                w[i] = (uint256(uint8(m[p])) << 24) | (uint256(uint8(m[p + 1])) << 16) | (uint256(uint8(m[p + 2])) << 8)
                    | uint256(uint8(m[p + 3]));
            }
            for (uint256 i = 16; i < 80; ++i) {
                w[i] = _rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
            }
            (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) = (h0, h1, h2, h3, h4);
            for (uint256 i; i < 80; ++i) {
                uint256 f;
                uint256 k;
                if (i < 20) {
                    f = (b & c) | ((b ^ M) & d);
                    k = 0x5A827999;
                } else if (i < 40) {
                    f = b ^ c ^ d;
                    k = 0x6ED9EBA1;
                } else if (i < 60) {
                    f = (b & c) | (b & d) | (c & d);
                    k = 0x8F1BBCDC;
                } else {
                    f = b ^ c ^ d;
                    k = 0xCA62C1D6;
                }
                uint256 t = (_rol(a, 5) + f + e + k + w[i]) & M;
                e = d;
                d = c;
                c = _rol(b, 30);
                b = a;
                a = t;
            }
            h0 = (h0 + a) & M;
            h1 = (h1 + b) & M;
            h2 = (h2 + c) & M;
            h3 = (h3 + d) & M;
            h4 = (h4 + e) & M;
        }
        return bytes20(bytes32((h0 << 224) | (h1 << 192) | (h2 << 160) | (h3 << 128) | (h4 << 96)));
    }

    function _rol(uint256 x, uint256 n) private pure returns (uint256) {
        return ((x << n) | (x >> (32 - n))) & M;
    }

    function _decimal(uint256 v) private pure returns (bytes memory out) {
        if (v == 0) return "0";
        uint256 digits;
        for (uint256 t = v; t != 0; t /= 10) {
            ++digits;
        }
        out = new bytes(digits);
        while (v != 0) {
            out[--digits] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
    }
}
