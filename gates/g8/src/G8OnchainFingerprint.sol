// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {FieldIds} from "bw/lib/FieldIds.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {G8DnsNamehash} from "./G8DnsNamehash.sol";
import {IG8TextProfile} from "./MockENS.sol";

/// @notice AccessControlEnumerable role getters (OZ 4.9.6 signatures).
interface IG8RoleEnumerable {
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
    function getRoleMember(bytes32 role, uint256 index) external view returns (address);
}

/// @notice OZ 4.9.x ProxyAdmin getters (docs/interfaces.md §3.2 U2 live sources).
interface IG8ProxyAdminV4 {
    function getProxyImplementation(address proxy) external view returns (address);
    function getProxyAdmin(address proxy) external view returns (address);
    function owner() external view returns (address);
}

/// @notice node -> resolver lookup (the MOCK registry's shape).
interface IG8ResolverRegistry {
    function resolver(bytes32 node) external view returns (address);
}

/// @notice ENSIP-10 extended resolver.
interface IG8ExtendedResolver {
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

/// @title G8OnchainFingerprint
/// @notice M2 gate G8 (spike/gate code, NOT production). Reads the live raw control-plane fields of a U2 token ON
///         CHAIN and hashes them with `bw/lib/FingerprintEncoding.sol`, for byte comparison against the TypeScript
///         mirror (`packages/fingerprint`) fed by the same chain state through viem.
/// @dev    Field set (docs/interfaces.md §2–§3): fieldMask = HAS_MINTERS. So
///         - F1 = sorted DEFAULT_ADMIN_ROLE members (ADMIN_OWNABLE clear);
///         - F2 = sorted MINTER_ROLE members;
///         - F4 = U2 tuple (EXTCODEHASH(token), proxyAdmin, getProxyImplementation, getProxyAdmin, owner);
///         - F0, F3, F5, F6 and T1..T3 are masked (bytes32(0)); eids = [].
///         The spec is built from this contract's OWN reads (block.chainid, EXTCODEHASH of token and ProxyAdmin, the
///         stored addresses, its own namehash of the DNS name) plus the docs §4 demo constants, never handed in.
contract G8OnchainFingerprint {
    // ------------------------------------------------------------------ demo spec constants (docs §4, Plan v3 §F.2)
    uint16 public constant FIELD_MASK = FieldIds.HAS_MINTERS;
    uint8 public constant UPGRADE_CLASS = FieldIds.U2;
    uint8 public constant MODE_MANAGED = 0;
    uint64 public constant DEMO_T = 300;
    uint64 public constant DEMO_Q = 720;
    uint64 public constant DEMO_P = 150;
    uint64 public constant DEMO_G = 300;
    uint256 public constant DEMO_VELOCITY_CAP = 1_000_000e18;
    uint64 public constant DEMO_VELOCITY_WINDOW = 3600;
    uint24 public constant DEMO_BASE_FEE_PIPS = 3000;

    address public immutable TOKEN;
    address public immutable PROXY_ADMIN;
    address public immutable REGISTRY;
    bytes32 public immutable ENS_NODE;
    bytes internal _dnsName;

    /// @notice Live raw values, as read (role members in on-chain enumeration order, NOT sorted).
    struct RawU2 {
        address[] admins;
        address[] minters;
        bytes32 tokenCodehash;
        address proxyAdmin;
        address implementation;
        address proxyAdminOfToken;
        address proxyAdminOwner;
    }

    struct Hashes {
        bytes32[7] fh;
        bytes32[3] th;
        bytes32 swapHash;
        bytes32 tripHash;
        bytes32 specHash;
    }

    /// @notice A role set has more than FieldIds.MAX_ROLE_MEMBERS members.
    error G8TooManyRoleMembers(bytes32 role, uint256 count);
    /// @notice The registry has no resolver for ENS_NODE.
    error G8NoResolver();
    /// @notice A constructor address is zero.
    error G8ZeroAddress();

    constructor(address token, address proxyAdmin, address registry, bytes memory dnsName_) {
        if (token == address(0) || proxyAdmin == address(0) || registry == address(0)) revert G8ZeroAddress();
        TOKEN = token;
        PROXY_ADMIN = proxyAdmin;
        REGISTRY = registry;
        _dnsName = dnsName_;
        ENS_NODE = G8DnsNamehash.namehash(dnsName_);
    }

    function dnsName() external view returns (bytes memory) {
        return _dnsName;
    }

    // ------------------------------------------------------------------ live raw reads

    function readRaw() public view returns (RawU2 memory r) {
        r.admins = _members(FieldIds.DEFAULT_ADMIN_ROLE);
        r.minters = _members(FieldIds.MINTER_ROLE);
        r.tokenCodehash = TOKEN.codehash;
        r.proxyAdmin = PROXY_ADMIN;
        r.implementation = IG8ProxyAdminV4(PROXY_ADMIN).getProxyImplementation(TOKEN);
        r.proxyAdminOfToken = IG8ProxyAdminV4(PROXY_ADMIN).getProxyAdmin(TOKEN);
        r.proxyAdminOwner = IG8ProxyAdminV4(PROXY_ADMIN).owner();
    }

    function _members(bytes32 role) internal view returns (address[] memory out) {
        uint256 n = IG8RoleEnumerable(TOKEN).getRoleMemberCount(role);
        if (n > FieldIds.MAX_ROLE_MEMBERS) revert G8TooManyRoleMembers(role, n);
        out = new address[](n);
        for (uint256 i; i < n; ++i) {
            // Bounded by MAX_ROLE_MEMBERS above; enumerating the set is the point of F1/F2.
            // forge-lint: disable-next-line(calls-loop)
            out[i] = IG8RoleEnumerable(TOKEN).getRoleMember(role, i);
        }
    }

    // ------------------------------------------------------------------ spec (docs §4), from own reads

    function spec() public view returns (FingerprintEncoding.SpecParams memory s) {
        s.chainId = block.chainid;
        s.rootRegistry = REGISTRY;
        s.token = TOKEN;
        // oapp, endpoint, safe = 0; eids, custody, custodyCaps = []: HAS_OAPP, HAS_SAFE, HAS_CUSTODY are off.
        s.eids = new uint32[](0);
        s.aux = PROXY_ADMIN;
        s.T = DEMO_T;
        s.Q = DEMO_Q;
        s.P = DEMO_P;
        s.mode = MODE_MANAGED;
        s.upgradeClass = UPGRADE_CLASS;
        s.pinnedCodehashes[0] = TOKEN.codehash;
        s.pinnedCodehashes[1] = PROXY_ADMIN.codehash;
        s.custody = new address[](0);
        s.custodyCaps = new uint256[](0);
        s.velocityCap = DEMO_VELOCITY_CAP;
        s.velocityWindow = DEMO_VELOCITY_WINDOW;
        s.G = DEMO_G;
        s.baseFeePips = DEMO_BASE_FEE_PIPS;
        s.ensNode = ENS_NODE;
        s.manifestKeyHash = FieldIds.MANIFEST_KEY_HASH;
        s.fpVersion = FieldIds.FP_VERSION;
        s.fieldMask = FIELD_MASK;
    }

    // ------------------------------------------------------------------ hashes (docs §3.1–§3.4)

    function hashes() external view returns (Hashes memory h) {
        RawU2 memory r = readRaw();
        // F0 masked (HAS_EPOCH is off in FIELD_MASK): fh[0] stays bytes32(0).
        // F1: AccessControl admins because ADMIN_OWNABLE is off.
        h.fh[1] = (FIELD_MASK & FieldIds.ADMIN_OWNABLE) != 0 ? bytes32(0) : FingerprintEncoding.hashF1Admins(r.admins);
        if ((FIELD_MASK & FieldIds.HAS_MINTERS) != 0) h.fh[2] = FingerprintEncoding.hashF2(r.minters);
        // F3 masked (HAS_SAFE off). F4 always present, class U2.
        h.fh[4] = FingerprintEncoding.hashF4U2(
            r.tokenCodehash, r.proxyAdmin, r.implementation, r.proxyAdminOfToken, r.proxyAdminOwner
        );
        // F5, F6, T1..T3 masked (HAS_OAPP off): fh[5], fh[6], th[0..2] stay bytes32(0).
        uint32[] memory eids = new uint32[](0);
        h.swapHash = FingerprintEncoding.swapHash(h.fh, eids);
        h.tripHash = FingerprintEncoding.tripHash(h.th, eids);
        h.specHash = FingerprintEncoding.specHash(spec());
    }

    // ------------------------------------------------------------------ manifest read (ENSIP-10, via the MOCK)

    /// @notice The raw `breakwater.manifest` string bytes served by the resolver registered for ENS_NODE.
    function readManifest() external view returns (bytes memory) {
        address r = IG8ResolverRegistry(REGISTRY).resolver(ENS_NODE);
        if (r == address(0)) revert G8NoResolver();
        bytes memory ret = IG8ExtendedResolver(r)
            .resolve(_dnsName, abi.encodeCall(IG8TextProfile.text, (ENS_NODE, FieldIds.MANIFEST_KEY)));
        return bytes(abi.decode(ret, (string)));
    }
}
