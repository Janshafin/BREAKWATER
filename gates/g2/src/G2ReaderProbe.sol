// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {G2BoundedCall} from "./G2BoundedCall.sol";
import {G2ManifestReader} from "./G2ManifestReader.sol";

/// @title G2ReaderProbe: thin external wrapper over the G2 spike libraries (NOT production)
/// @notice Exists so tests can call the libraries externally (gas measurement, try/catch "never reverts" checks).
///         `read` has the exact signature of `IManifestReaderHarness.read` (asserted in the tests); the other
///         functions wrap the library function of the same name.
contract G2ReaderProbe {
    // ------------------------------------------------------------------ G2ManifestReader
    function read(address rootRegistry, string[] calldata labels, bytes calldata dnsName, bytes32 node)
        external
        view
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        return G2ManifestReader.read(rootRegistry, labels, dnsName, node);
    }

    function readText(
        address rootRegistry,
        string[] calldata labels,
        bytes calldata dnsName,
        bytes32 node,
        string calldata key
    ) external view returns (bool ok, string memory text) {
        return G2ManifestReader.readText(rootRegistry, labels, dnsName, node, key);
    }

    function findResolver(address rootRegistry, string[] calldata labels)
        external
        view
        returns (bool ok, address resolver)
    {
        return G2ManifestReader.findResolver(rootRegistry, labels);
    }

    function decodeResolvedText(bytes calldata ret) external pure returns (bool ok, string memory text) {
        return G2ManifestReader.decodeResolvedText(ret);
    }

    function parseManifest(bytes calldata m)
        external
        pure
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        return G2ManifestReader.parseManifest(m);
    }

    // ------------------------------------------------------------------ G2BoundedCall
    function tryRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet)
        external
        view
        returns (bool ok, bytes memory ret)
    {
        return G2BoundedCall.tryRead(target, callData, gasCap, maxRet);
    }

    /// @notice `G2BoundedCall.read` (renamed only to avoid overloading `read` above).
    function boundedRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet, uint8 fieldId)
        external
        view
        returns (bytes memory)
    {
        return G2BoundedCall.read(target, callData, gasCap, maxRet, fieldId);
    }

    function readWord(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (bytes32)
    {
        return G2BoundedCall.readWord(target, callData, gasCap, fieldId);
    }

    function readAddress(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (address)
    {
        return G2BoundedCall.readAddress(target, callData, gasCap, fieldId);
    }

    /// @notice `tryRead` plus the gas consumed by the bounded call itself (the STATICCALL and the copy), measured
    ///         with `gasleft()` around the library call. Used for the cold/warm resolver measurements.
    function measureTryRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet)
        external
        view
        returns (bool ok, uint256 retLen, uint256 gasUsed)
    {
        bytes memory cd = callData;
        uint256 g0 = gasleft();
        bytes memory ret;
        (ok, ret) = G2BoundedCall.tryRead(target, cd, gasCap, maxRet);
        gasUsed = g0 - gasleft();
        retLen = ret.length;
    }
}
