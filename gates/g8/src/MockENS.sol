// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {G8DnsNamehash} from "./G8DnsNamehash.sol";

/// @notice Encode-only ENS text profile (ENSIP-5). Used to build and check `resolve()` calldata.
interface IG8TextProfile {
    function text(bytes32 node, string calldata key) external view returns (string memory);
}

/// @title MockENSRegistry
/// @notice MOCK (it is NOT ENS, and NOT the ENSv2 registry hierarchy). A minimal node -> resolver map, so the G8
///         end-to-end check has a `rootRegistry` address to bind into `specHash` and a place to find the resolver.
///         MOCK results never count toward a live gate.
contract MockENSRegistry {
    address public immutable owner;
    mapping(bytes32 node => address) public resolver;

    error MockNotOwner();

    constructor() {
        owner = msg.sender;
    }

    function setResolver(bytes32 node, address resolver_) external {
        if (msg.sender != owner) revert MockNotOwner();
        resolver[node] = resolver_;
    }
}

/// @title MockTextResolver
/// @notice MOCK (it is NOT an ENS resolver). Stores text records and serves them through ENSIP-10
///         `resolve(bytes name, bytes data)`, which returns `abi.encode(bytes(abi.encode(string)))`: the outer
///         `bytes` layer is added by the ABI return encoding, the inner layer is `abi.encode(value)`, as a real
///         extended resolver returns the encoded result of the inner `text(node, key)` call.
///         Only `text(bytes32,string)` is served. The node in `data` must equal namehash(`name`).
///         MOCK results never count toward a live gate.
contract MockTextResolver {
    address public immutable owner;
    mapping(bytes32 node => mapping(string key => string)) internal _texts;

    event MockTextSet(bytes32 indexed node, string key, string value);

    error MockNotOwner();
    error MockUnsupportedSelector(bytes4 selector);
    error MockNodeMismatch(bytes32 nameNode, bytes32 dataNode);

    constructor() {
        owner = msg.sender;
    }

    function setText(bytes32 node, string calldata key, string calldata value) external {
        if (msg.sender != owner) revert MockNotOwner();
        _texts[node][key] = value;
        emit MockTextSet(node, key, value);
    }

    function text(bytes32 node, string calldata key) external view returns (string memory) {
        return _texts[node][key];
    }

    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        bytes4 selector = data.length < 4 ? bytes4(0) : bytes4(data[:4]);
        if (selector != IG8TextProfile.text.selector) revert MockUnsupportedSelector(selector);
        (bytes32 node, string memory key) = abi.decode(data[4:], (bytes32, string));
        bytes32 nameNode = G8DnsNamehash.namehash(name);
        if (nameNode != node) revert MockNodeMismatch(nameNode, node);
        return abi.encode(_texts[node][key]);
    }
}
