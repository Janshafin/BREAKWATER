// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockEnsRegistry — standalone ENSv2-shaped registry (`getSubregistry(string)`, `getResolver(string)`)
/// @notice Deliberately does not import `src/interfaces/external/*` (being written concurrently); the ABI is what
///         docs/interfaces.md Q1 and BUILD_PLAN Step 11 describe. An expired label returns address(0) for both getters.
contract MockEnsRegistry {
    mapping(bytes32 => address) internal _subregistry;
    mapping(bytes32 => address) internal _resolver;
    mapping(bytes32 => bool) public expired;
    bool public reverts;

    function setSubregistry(string calldata label, address registry) external {
        _subregistry[keccak256(bytes(label))] = registry;
    }

    function setResolver(string calldata label, address resolver) external {
        _resolver[keccak256(bytes(label))] = resolver;
    }

    function setExpired(string calldata label, bool isExpired) external {
        expired[keccak256(bytes(label))] = isExpired;
    }

    function setReverts(bool r) external {
        reverts = r;
    }

    function getSubregistry(string calldata label) external view returns (address) {
        require(!reverts, "MockEnsRegistry: down");
        bytes32 h = keccak256(bytes(label));
        return expired[h] ? address(0) : _subregistry[h];
    }

    function getResolver(string calldata label) external view returns (address) {
        require(!reverts, "MockEnsRegistry: down");
        bytes32 h = keccak256(bytes(label));
        return expired[h] ? address(0) : _resolver[h];
    }
}

/// @title MockEnsResolver — ENSIP-10 `resolve(bytes,bytes)` text resolver with hostile modes
contract MockEnsResolver {
    /// @notice EIP-3668 (CCIP-read) error.
    error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData);

    enum Mode {
        NORMAL, // abi.encode(text(node,key)) wrapped as the `bytes` return value
        REVERT, // revert("resolver down")
        OFFCHAIN_LOOKUP, // revert OffchainLookup(...)
        RAW, // return `raw` verbatim as returndata (malformed-ABI / oversized probes)
        LOOP // never returns
    }

    Mode public mode;
    bytes public raw;
    bytes public expectedName; // when set, resolve() requires `name == expectedName`
    uint256 public burn; // gas burned before answering (NORMAL/RAW)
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

    function setText(bytes32 node, string calldata key, string calldata value) external {
        _texts[node][key] = value;
    }

    function text(bytes32 node, string calldata key) external view returns (string memory) {
        return _texts[node][key];
    }

    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        if (mode == Mode.REVERT) revert("MockEnsResolver: resolver down");
        if (mode == Mode.OFFCHAIN_LOOKUP) {
            string[] memory urls = new string[](1);
            urls[0] = "https://gateway.invalid/{sender}/{data}.json";
            revert OffchainLookup(address(this), urls, data, this.resolve.selector, name);
        }
        if (mode == Mode.LOOP) {
            assembly {
                for {} 1 {} {}
            }
        }
        if (burn != 0) {
            uint256 start = gasleft();
            while (start - gasleft() < burn) {}
        }
        if (mode == Mode.RAW) {
            bytes memory r = raw;
            assembly {
                return(add(r, 0x20), mload(r))
            }
        }
        require(expectedName.length == 0 || keccak256(name) == keccak256(expectedName), "MockEnsResolver: wrong name");
        require(data.length >= 4 && bytes4(data[:4]) == this.text.selector, "MockEnsResolver: unsupported");
        (bytes32 node, string memory key) = abi.decode(data[4:], (bytes32, string));
        return abi.encode(_texts[node][key]);
    }
}
