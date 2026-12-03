// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockENSResolver
/// @notice MOCK: not ENSv2. ENSIP-10 `resolve(bytes,bytes)` text resolver with hostile modes for gate G2.
///         HONEST mode returns `bytes` wrapping `abi.encode(string)` (the shape the live Sepolia PermissionedResolver
///         returns; see docs/evidence/g2/cast-crymeow-reads.txt), keyed by `(node, key)`, and checks the DNS name when
///         `expectedName` is set. Unlike the live resolver, this mock does NOT ignore `node` (see the fork test
///         `test_G2F_liveResolverIgnoresNodeInsideData`). Results from this mock never count toward a live gate.
contract MockENSResolver {
    /// @notice ERC-3668 (CCIP-read) error; selector 0x556f1830.
    error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData);

    enum Mode {
        HONEST, // abi.encode(abi.encode(text[node][key])), after burning `burn` gas
        REVERT, // revert("MockENSResolver: down")
        OFFCHAIN_LOOKUP, // revert OffchainLookup(...)
        LOOP, // never returns (gas griefer)
        RETURN_BOMB, // return `bombSize` zero bytes
        REVERT_BOMB, // revert with `bombSize` zero bytes
        RAW, // return `raw` verbatim (malformed ABI probes)
        UNWRAPPED, // abi.encode(text) with no outer `bytes`
        OVERSIZED, // the honest encoding followed by `pad` zero bytes (valid prefix, total > MAX_RET)
        RETURN_NOTHING // return 0 bytes
    }

    Mode public mode;
    bytes public raw;
    bytes public expectedName;
    uint256 public burn;
    uint256 public bombSize;
    uint256 public pad;
    mapping(bytes32 => mapping(string => string)) internal _texts;

    function setMode(Mode m) external {
        mode = m;
    }

    function setRaw(bytes calldata r) external {
        raw = r;
    }

    function setExpectedName(bytes calldata n) external {
        expectedName = n;
    }

    function setBurn(uint256 b) external {
        burn = b;
    }

    function setBombSize(uint256 n) external {
        bombSize = n;
    }

    function setPad(uint256 n) external {
        pad = n;
    }

    function setText(bytes32 node, string calldata key, string calldata value) external {
        _texts[node][key] = value;
    }

    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        Mode m = mode;
        if (m == Mode.REVERT) revert("MockENSResolver: down");
        if (m == Mode.OFFCHAIN_LOOKUP) {
            string[] memory urls = new string[](1);
            urls[0] = "https://gateway.invalid/{sender}/{data}.json";
            revert OffchainLookup(address(this), urls, data, this.resolve.selector, name);
        }
        if (m == Mode.LOOP) {
            assembly {
                for {} 1 {} {}
            }
        }
        if (m == Mode.RETURN_BOMB || m == Mode.REVERT_BOMB) {
            uint256 n = bombSize;
            if (m == Mode.RETURN_BOMB) {
                assembly {
                    return(0x00, n)
                }
            }
            assembly {
                revert(0x00, n)
            }
        }
        if (m == Mode.RETURN_NOTHING) {
            assembly {
                return(0x00, 0x00)
            }
        }
        if (m == Mode.RAW) _returnVerbatim(raw);

        if (burn != 0) {
            uint256 start = gasleft();
            while (start - gasleft() < burn) {}
        }
        bytes memory expected = expectedName;
        require(expected.length == 0 || keccak256(name) == keccak256(expected), "MockENSResolver: wrong name");
        require(data.length >= 4 && bytes4(data[:4]) == bytes4(0x59d1d43c), "MockENSResolver: not text()");
        (bytes32 node, string memory key) = abi.decode(data[4:], (bytes32, string));
        string memory value = _texts[node][key];

        if (m == Mode.UNWRAPPED) _returnVerbatim(abi.encode(value));
        if (m == Mode.OVERSIZED) _returnVerbatim(bytes.concat(abi.encode(abi.encode(value)), new bytes(pad)));
        return abi.encode(value);
    }

    function _returnVerbatim(bytes memory r) internal pure {
        assembly {
            return(add(r, 0x20), mload(r))
        }
    }
}
