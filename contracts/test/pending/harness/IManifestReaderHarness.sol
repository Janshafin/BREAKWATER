// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IManifestReaderHarness — the exact API the M3 implementer must expose for `src/lib/ManifestReader.sol`
/// @notice Contract to add at M3: `contracts/test/pending/harness/ManifestReaderHarness.sol`, contract
///         `ManifestReaderHarness` (no constructor arguments). Spec: BUILD_PLAN Step 11, docs/interfaces.md §3.5,
///         Plan v3 §B.D (fail-frozen).
interface IManifestReaderHarness {
    /// @notice NEVER reverts. Walks ENSv2 with `BoundedCall.tryRead` (ENS_GAS = 120_000, MAX_RET = 1024):
    ///         `root.getSubregistry(labels[n-1])` … down to the parent, then `parent.getResolver(labels[0])`
    ///         (labels are leaf-first, e.g. ["ankr","issuer","eth"]); then
    ///         `resolver.resolve(dnsName, abi.encodeWithSignature("text(bytes32,string)", node, "breakwater.manifest"))`.
    ///         Bounded manual ABI decode (`bytes` → `string`), then the fixed-offset 204-char parse of §3.5.
    ///         Any failure (zero/expired registry or resolver, revert, OffchainLookup, gas exhaustion,
    ///         returndata > 1024, malformed ABI, malformed manifest) returns `ok = false`.
    ///         M3 change (P9 with the `labels` binding, C5): the input is `labels` only. `dnsName` and `node` are
    ///         derived from the labels inside the library and are never separate inputs.
    function read(address rootRegistry, string[] calldata labels)
        external
        view
        returns (bool ok, bytes32 swapHash, bytes32 tripHash, bytes32 specHash);
}
