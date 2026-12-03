// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title G8DnsNamehash
/// @notice M2 gate G8 helper (spike/gate code, NOT production): ENS namehash (EIP-137) of a DNS wire-format name
///         (`\x05token\x06issuer\x03eth\x00`). Written independently of viem's `namehash` so the G8 end-to-end
///         check compares two implementations of `ensNode`.
library G8DnsNamehash {
    /// @notice The name is not a well-formed DNS wire-format name (label overruns, or bytes after the root label).
    error G8BadDnsName();

    /// @notice namehash(name): node_0 = 0; node_{k} = keccak256(node_{k-1} ++ keccak256(label)), labels folded
    ///         from the right. Two bytes32 words are concatenated with `abi.encode`, which equals the packed form.
    function namehash(bytes memory dns) internal pure returns (bytes32 node) {
        if (dns.length == 0) revert G8BadDnsName();
        uint256 n = 0;
        uint256 i = 0;
        while (i < dns.length && dns[i] != 0) {
            i += 1 + uint8(dns[i]);
            ++n;
        }
        // The walk must stop exactly on the root label, which must be the last byte.
        if (i != dns.length - 1) revert G8BadDnsName();
        uint256[] memory starts = new uint256[](n);
        i = 0;
        for (uint256 k; k < n; ++k) {
            starts[k] = i;
            i += 1 + uint8(dns[i]);
        }
        for (uint256 k = n; k > 0; --k) {
            uint256 s = starts[k - 1];
            uint256 len = uint8(dns[s]);
            bytes32 labelHash;
            assembly ("memory-safe") {
                labelHash := keccak256(add(add(dns, 0x21), s), len)
            }
            node = keccak256(abi.encode(node, labelHash));
        }
    }
}
