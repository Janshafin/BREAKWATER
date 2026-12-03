// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE FIXTURES (M2 gate G5). NOT production. Every contract here is a MOCK token, a STUB of the hook's
// swap-time checks, or a test driver. None of it is BreakwaterHook.

import {AccessControlEnumerable} from "oz49/access/AccessControlEnumerable.sol";
import {UUPSUpgradeable} from "oz49/proxy/utils/UUPSUpgradeable.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {ITransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {FingerprintEncoding} from "bw/lib/FingerprintEncoding.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G5UpgradePathLib, G5BytecodeWalker} from "../src/G5UpgradePathLib.sol";

/// @notice MOCK token implementation v1 (proxy-safe: no constructor state, no immutables).
contract G5MockTokenV1 is AccessControlEnumerable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    mapping(address => uint256) public balanceOf;
    uint256 public totalSupply;
    bool internal _initialized;

    function initialize(address admin) external {
        require(!_initialized, "init");
        _initialized = true;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function version() external pure virtual returns (uint256) {
        return 1;
    }
}

/// @notice MOCK benign upgrade target (same layout).
contract G5MockTokenV2 is G5MockTokenV1 {
    function version() external pure override returns (uint256) {
        return 2;
    }
}

/// @notice MOCK MALICIOUS implementation (same layout) for T12. Runs in the proxy's storage context.
contract G5MockTokenEvil is G5MockTokenV1 {
    /// @dev ERC-1967 implementation slot.
    bytes32 internal constant IMPL_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    /// @notice T12(a): mint that DOES touch totalSupply, with no role check.
    function freeMint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    /// @notice T12(c): credit a balance WITHOUT touching totalSupply, then write the ERC-1967 implementation slot back
    ///         to `restoreImpl` from inside the proxy. Afterwards the proxy looks exactly as before the upgrade.
    function stealthCreditAndRestore(address to, uint256 amount, address restoreImpl) external {
        balanceOf[to] += amount;
        assembly {
            sstore(IMPL_SLOT, restoreImpl)
        }
    }

    function version() external pure override returns (uint256) {
        return 666;
    }
}

/// @notice MOCK UUPS implementation (OZ 4.9.6 UUPSUpgradeable): the proxy is a bare ERC1967Proxy, no ProxyAdmin.
contract G5MockUupsToken is G5MockTokenV1, UUPSUpgradeable {
    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}
}

/// @notice Exposes the G5 spike library to tests (external calls, gas measurement, deploy-time refusal mapping).
contract G5Reader {
    function readU2Raw(address token, address aux) external view returns (G5UpgradePathLib.U2Raw memory) {
        return G5UpgradePathLib.readU2Raw(token, aux);
    }

    function liveFh4U2(address token, address aux) external view returns (bytes32) {
        return G5UpgradePathLib.liveFh4U2(token, aux);
    }

    function read(uint8 cls, address token, address aux, bytes32[3] calldata pinned) external view returns (bytes32) {
        return G5UpgradePathLib.read(cls, token, aux, pinned);
    }

    /// @notice Deploy-time semantics (what the hook constructor would run): ANY failure is `UnreadableUpgradePath()`.
    /// @dev    DECIDED (jan, 2026-12-03; P15 option U2-a): the MVP accepts **U0 only**.
    ///         - U2 is refused: the ProxyAdmin owner can make every U2 read return the pinned values (S-1, S-1').
    ///         - U1, U3 and U4 stay refused, unchanged (jan: "U0 only").
    ///         - U0 must pass the P6 opcode walk plus the S-2 EIP-7702 check (`refusesU0`), so a proxy cannot be
    ///           declared U0 instead (Q4).
    function assertReadable(uint8 cls, address token, address aux, bytes32[3] calldata pinned) external view {
        if (cls != FieldIds.U0) revert IBreakwaterHook.UnreadableUpgradePath();
        // Reviewer 2 finding R2-1: an address with no code (never touched, an EOA, a precompile) passes the walk
        // trivially (0 bytes scanned), so U0 also requires code.
        if (token.code.length == 0) revert IBreakwaterHook.UnreadableUpgradePath();
        try this.read(cls, token, aux, pinned) returns (bytes32) {}
        catch {
            revert IBreakwaterHook.UnreadableUpgradePath();
        }
        if (G5BytecodeWalker.refusesU0(token)) revert IBreakwaterHook.UnreadableUpgradePath();
    }

    /// @notice Q4 candidate: the U0 opcode walk, with its gas.
    function measureScan(address target) external view returns (bool found, uint256 offset, uint256 gasUsed) {
        uint256 g0 = gasleft();
        (found, offset) = G5BytecodeWalker.scan(target);
        gasUsed = g0 - gasleft();
    }

    /// @notice Review fix S-2: the U0 refusal including the EIP-7702 designator check.
    function refusesU0(address target) external view returns (bool) {
        return G5BytecodeWalker.refusesU0(target);
    }

    function measureScanLive(address target) external view returns (bool found, uint256 offset, uint256 gasUsed) {
        uint256 g0 = gasleft();
        (found, offset) = G5BytecodeWalker.scanLive(target);
        gasUsed = g0 - gasleft();
    }
}

/// @title G5StubSwapGuard: STUB of the hook's swap-time checks (NOT the hook; Plan v3 MVP subset only)
/// @notice Pins, at construction, F4 (U2 tuple via the spike library), F2 (sorted MINTER_ROLE members via the M1
///         `FingerprintEncoding.hashF2`) and the supply. `checkSwap()` is what `beforeSwap` would evaluate:
///         - F4 drift -> ControlDrift(4, pinned, live)   (field hashes)
///         - F2 drift -> ControlDrift(2, pinned, live)
///         - F7 STUB: minted = totalSupply - pinnedSupply; minted > cap -> VelocityExceeded(minted, cap)
///         The real F7 is a leaky bucket with time decay; inside ONE transaction no time passes, so the bucket
///         reduces to this cap. F8 (afterSwap output bound) and F9 are CUT from the v3 MVP and are absent here.
contract G5StubSwapGuard {
    G5Reader public immutable reader;
    address public immutable token;
    address public immutable aux;
    uint256 public immutable cap;
    bytes32 public pinnedFh4;
    bytes32 public pinnedFh2;
    uint256 public pinnedSupply;

    constructor(G5Reader r, address t, address a, uint256 c) {
        reader = r;
        token = t;
        aux = a;
        cap = c;
        pinnedFh4 = r.liveFh4U2(t, a);
        pinnedFh2 = liveFh2();
        pinnedSupply = G5MockTokenV1(t).totalSupply();
    }

    function liveFh2() public view returns (bytes32) {
        G5MockTokenV1 tk = G5MockTokenV1(token);
        bytes32 role = tk.MINTER_ROLE();
        uint256 n = tk.getRoleMemberCount(role);
        address[] memory m = new address[](n);
        for (uint256 i; i < n; ++i) {
            m[i] = tk.getRoleMember(role, i);
        }
        return FingerprintEncoding.hashF2(m);
    }

    function checkSwap() public view {
        bytes32 f4 = reader.liveFh4U2(token, aux);
        if (f4 != pinnedFh4) revert IBreakwaterHook.ControlDrift(FieldIds.F4, pinnedFh4, f4);
        bytes32 f2 = liveFh2();
        if (f2 != pinnedFh2) revert IBreakwaterHook.ControlDrift(FieldIds.F2, pinnedFh2, f2);
        uint256 supply = G5MockTokenV1(token).totalSupply();
        uint256 minted = supply > pinnedSupply ? supply - pinnedSupply : 0;
        if (minted > cap) revert IBreakwaterHook.VelocityExceeded(minted, cap);
    }
}

/// @title G5Attacker: holds BOTH keys (ProxyAdmin owner AND token DEFAULT_ADMIN_ROLE) - the T12 premise.
/// @notice Each `case*` runs the whole attack and then the swap-time check in ONE transaction.
contract G5Attacker {
    ProxyAdmin public admin;
    address public proxy;
    G5StubSwapGuard public guard;

    function wire(ProxyAdmin a, address p, G5StubSwapGuard g) external {
        admin = a;
        proxy = p;
        guard = g;
    }

    /// T12(a): upgrade, mint, swap (no restore). F4 sees the new implementation.
    function caseA_upgradeMintSwap(address evil, uint256 amount) external {
        admin.upgrade(ITransparentUpgradeableProxy(proxy), evil);
        G5MockTokenEvil(proxy).freeMint(address(this), amount);
        guard.checkSwap();
    }

    /// T12(a'): upgrade, mint (supply touched), DOWNGRADE back, swap. F4 restored; only F7 sees the mint.
    function caseA2_upgradeMintRestoreSwap(address evil, address v1, uint256 amount) external {
        admin.upgrade(ITransparentUpgradeableProxy(proxy), evil);
        G5MockTokenEvil(proxy).freeMint(address(this), amount);
        admin.upgrade(ITransparentUpgradeableProxy(proxy), v1);
        guard.checkSwap();
    }

    /// T12(b): grant minter, mint, revoke, swap. F2 restored; only F7 sees the mint.
    function caseB_grantMintRevokeSwap(uint256 amount) external {
        G5MockTokenV1 t = G5MockTokenV1(proxy);
        t.grantRole(t.MINTER_ROLE(), address(this));
        t.mint(address(this), amount);
        t.revokeRole(t.MINTER_ROLE(), address(this));
        guard.checkSwap();
    }

    /// T12(c): upgrade to an implementation that credits a balance WITHOUT touching totalSupply and restores the
    ///         ERC-1967 slot itself, then swap. F4, F2 and F7 all read their pinned values.
    function caseC_stealthCreditRestoreSwap(address evil, address v1, uint256 amount) external {
        admin.upgrade(ITransparentUpgradeableProxy(proxy), evil);
        G5MockTokenEvil(proxy).stealthCreditAndRestore(address(this), amount, v1);
        guard.checkSwap();
    }

    /// Same-transaction read property (MUST-1.10): read, upgrade, read - all inside one call.
    function readUpgradeRead(G5Reader r, address newImpl) external returns (bytes32 before, bytes32 afterUp) {
        before = r.liveFh4U2(proxy, address(admin));
        admin.upgrade(ITransparentUpgradeableProxy(proxy), newImpl);
        afterUp = r.liveFh4U2(proxy, address(admin));
    }
}
