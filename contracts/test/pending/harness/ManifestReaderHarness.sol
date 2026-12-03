// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ManifestReader} from "src/lib/ManifestReader.sol";
import {IManifestReaderHarness} from "./IManifestReaderHarness.sol";

/// @notice Test-only wrapper exposing `ManifestReader` (src/lib/ManifestReader.sol) through IManifestReaderHarness.
contract ManifestReaderHarness is IManifestReaderHarness {
    function read(address rootRegistry, string[] calldata labels)
        external
        view
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        return ManifestReader.read(rootRegistry, labels);
    }

    /// @notice Extra (not in the interface): the derived DNS name and namehash, for the fuzz tests.
    function encodeName(string[] calldata labels) external pure returns (bool ok, bytes memory dnsName, bytes32 node) {
        return ManifestReader.encodeName(labels);
    }

    /// @notice Extra (not in the interface): the fixed-offset parse alone, for the fuzz tests.
    function parseManifest(bytes calldata m)
        external
        pure
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash)
    {
        return ManifestReader.parseManifest(m);
    }
}
