// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Ref — test-side reference encoder for docs/interfaces.md §3 (canonical encoding)
/// @notice Deliberately independent of `src/`: every expected hash in the pending suite is computed here from the
///         documented formula (`keccak256(abi.encode(...))`, never `encodePacked`, never a hard-coded literal).
///         Constants are copied from docs/interfaces.md §1 so a drift in `src/lib/FieldIds.sol` is caught, not hidden.
library Ref {
    // ------------------------------------------------------------------ docs §1 constants
    uint256 internal constant FP_VERSION = 2;
    string internal constant MANIFEST_KEY = "breakwater.manifest";
    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 internal constant DEFAULT_ADMIN_ROLE = 0x00;
    uint256 internal constant MANIFEST_LENGTH = 204;

    // field ids
    uint8 internal constant F0 = 0;
    uint8 internal constant F1 = 1;
    uint8 internal constant F2 = 2;
    uint8 internal constant F4 = 4;
    uint8 internal constant F7 = 7;

    // docs §2 fieldMask bits
    uint16 internal constant HAS_EPOCH = 0x01;
    uint16 internal constant ADMIN_OWNABLE = 0x02;
    uint16 internal constant HAS_MINTERS = 0x04;

    // upgrade classes / modes
    uint8 internal constant U0 = 0;
    uint8 internal constant U1 = 1;
    uint8 internal constant U2 = 2;
    uint8 internal constant U3 = 3;
    uint8 internal constant U4 = 4;
    uint8 internal constant MODE_MANAGED = 0;
    uint8 internal constant MODE_SNAPSHOT = 1;

    /// @notice docs §4: the 29 specHash parameters, in order, with their declared ABI types.
    struct SpecParams {
        uint256 chainId;
        address rootRegistry;
        address token;
        address oapp;
        address endpoint;
        uint32[] eids;
        address safe;
        address aux;
        uint64 T;
        uint64 Q;
        uint64 P;
        uint8 mode;
        uint8 upgradeClass;
        bytes32[3] pinnedCodehashes;
        address[] custody;
        uint256[] custodyCaps;
        uint64 custodyWindow;
        uint256 velocityCap;
        uint64 velocityWindow;
        uint24 maxDropTicks;
        uint64 bandWindow;
        uint64 G;
        uint24 baseFeePips;
        uint24 reopenFeeStartPips;
        uint64 reopenDecaySecs;
        bytes32 ensNode;
        bytes32 manifestKeyHash;
        uint256 fpVersion;
        uint16 fieldMask;
    }

    // ------------------------------------------------------------------ §3.1 field hashes
    /// @notice Ascending numeric sort (copy), duplicates preserved (docs §3 "Address sets").
    function sortAddresses(address[] memory a) internal pure returns (address[] memory s) {
        s = new address[](a.length);
        for (uint256 i = 0; i < a.length; i++) {
            s[i] = a[i];
        }
        for (uint256 i = 1; i < s.length; i++) {
            address x = s[i];
            uint256 j = i;
            while (j > 0 && uint160(s[j - 1]) > uint160(x)) {
                s[j] = s[j - 1];
                j--;
            }
            s[j] = x;
        }
    }

    /// @notice F1 (AccessControl) / F2: `keccak256(abi.encode(address[] sorted))`.
    function fhAddressSet(address[] memory set) internal pure returns (bytes32) {
        return keccak256(abi.encode(sortAddresses(set)));
    }

    /// @notice F1 (ADMIN_OWNABLE): `keccak256(abi.encode(address owner))`.
    function fhOwner(address owner) internal pure returns (bytes32) {
        return keccak256(abi.encode(owner));
    }

    /// @notice F4 U0: `keccak256(abi.encode(bytes32 tokenCodehash))` (docs §3.2).
    function fhU0(bytes32 tokenCodehash) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokenCodehash));
    }

    /// @notice F4 U2: `keccak256(abi.encode(tokenCodehash, proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner))`.
    function fhU2(
        bytes32 tokenCodehash,
        address proxyAdmin,
        address implementation,
        address proxyAdminOfToken,
        address proxyAdminOwner
    ) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokenCodehash, proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner));
    }

    // ------------------------------------------------------------------ §3.4 top-level hashes
    function swapHash(bytes32[7] memory fh, uint32[] memory eids) internal pure returns (bytes32) {
        return keccak256(abi.encode(FP_VERSION, fh[0], fh[1], fh[2], fh[3], fh[4], fh[5], fh[6], eids));
    }

    function swapHashMvp(bytes32[7] memory fh) internal pure returns (bytes32) {
        return swapHash(fh, new uint32[](0));
    }

    /// @notice MVP tripHash: every trip field masked, `eids = []` (a non-zero constant).
    function tripHashMvp() internal pure returns (bytes32) {
        return keccak256(abi.encode(FP_VERSION, bytes32(0), bytes32(0), bytes32(0), new uint32[](0)));
    }

    /// @notice specHash = keccak256 of the flat 29-parameter `abi.encode`, computed as docs §3.4 prescribes:
    ///         `abi.encode(SpecParams)` minus its first 32-byte word (the 0x20 tuple offset).
    function specHash(SpecParams memory s) internal pure returns (bytes32 h) {
        bytes memory enc = abi.encode(s);
        assembly ("memory-safe") {
            h := keccak256(add(enc, 0x40), sub(mload(enc), 0x20))
        }
    }

    // ------------------------------------------------------------------ §3.5 manifest
    bytes16 private constant HEX = "0123456789abcdef";

    /// @notice 64 lowercase hex digits, no prefix.
    function hex64(bytes32 v) internal pure returns (bytes memory out) {
        out = new bytes(64);
        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(v[i]);
            out[2 * i] = HEX[b >> 4];
            out[2 * i + 1] = HEX[b & 0x0f];
        }
    }

    /// @notice `bw1:0x<swapHash>:0x<tripHash>:0x<specHash>` — exactly 204 ASCII characters.
    function manifest(bytes32 swap, bytes32 trip, bytes32 spec) internal pure returns (string memory) {
        return string(bytes.concat("bw1:0x", hex64(swap), ":0x", hex64(trip), ":0x", hex64(spec)));
    }

    // ------------------------------------------------------------------ ENS helpers (ENSIP-1 / RFC 1035)
    /// @notice namehash over leaf-first labels, e.g. ["ankr","issuer","eth"].
    ///         `keccak256(node ‖ labelhash)` is computed as `abi.encode(bytes32, bytes32)`, which is byte-identical.
    function namehash(string[] memory labelsLeafFirst) internal pure returns (bytes32 node) {
        for (uint256 i = labelsLeafFirst.length; i > 0; i--) {
            node = keccak256(abi.encode(node, keccak256(bytes(labelsLeafFirst[i - 1]))));
        }
    }

    /// @notice DNS wire encoding: `len ‖ label ‖ … ‖ 0x00`.
    function dnsEncode(string[] memory labelsLeafFirst) internal pure returns (bytes memory out) {
        for (uint256 i = 0; i < labelsLeafFirst.length; i++) {
            bytes memory l = bytes(labelsLeafFirst[i]);
            require(l.length > 0 && l.length < 64, "Ref: bad label");
            out = bytes.concat(out, bytes1(uint8(l.length)), l);
        }
        out = bytes.concat(out, bytes1(0));
    }
}

/// @dev Minimal read interfaces used by {LiveRef}; standalone on purpose (no src/ imports).
interface IRoleEnumerableReader {
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
    function getRoleMember(bytes32 role, uint256 index) external view returns (address);
}

interface IOwnerReader {
    function owner() external view returns (address);
}

/// @dev OZ 4.9.6 ProxyAdmin getters (the proxy parameter is ABI-encoded as `address`).
interface IProxyAdmin49Reader {
    function getProxyImplementation(address proxy) external view returns (address);
    function getProxyAdmin(address proxy) external view returns (address);
    function owner() external view returns (address);
}

/// @title LiveRef — reference "live" fingerprint read straight from the token, via its public getters
library LiveRef {
    function roleMembers(address token, bytes32 role) internal view returns (address[] memory m) {
        uint256 n = IRoleEnumerableReader(token).getRoleMemberCount(role);
        m = new address[](n);
        for (uint256 i = 0; i < n; i++) {
            m[i] = IRoleEnumerableReader(token).getRoleMember(role, i);
        }
    }

    function fh4(address token, uint8 upgradeClass, address aux) internal view returns (bytes32) {
        if (upgradeClass == Ref.U0) return Ref.fhU0(token.codehash);
        if (upgradeClass == Ref.U2) {
            IProxyAdmin49Reader pa = IProxyAdmin49Reader(aux);
            return Ref.fhU2(token.codehash, aux, pa.getProxyImplementation(token), pa.getProxyAdmin(token), pa.owner());
        }
        revert("LiveRef: only U0/U2 are modelled (MVP)");
    }

    /// @notice fh0..fh6 for an MVP spec (F3, F5, F6 masked; F0 not modelled by the pending suite).
    function fieldHashes(address token, uint16 fieldMask, uint8 upgradeClass, address aux)
        internal
        view
        returns (bytes32[7] memory fh)
    {
        require(fieldMask & Ref.HAS_EPOCH == 0, "LiveRef: HAS_EPOCH not modelled");
        fh[1] = (fieldMask & Ref.ADMIN_OWNABLE) != 0
            ? Ref.fhOwner(IOwnerReader(token).owner())
            : Ref.fhAddressSet(roleMembers(token, Ref.DEFAULT_ADMIN_ROLE));
        if ((fieldMask & Ref.HAS_MINTERS) != 0) fh[2] = Ref.fhAddressSet(roleMembers(token, Ref.MINTER_ROLE));
        fh[4] = fh4(token, upgradeClass, aux);
    }

    function swapHash(address token, uint16 fieldMask, uint8 upgradeClass, address aux)
        internal
        view
        returns (bytes32)
    {
        return Ref.swapHashMvp(fieldHashes(token, fieldMask, upgradeClass, aux));
    }
}
