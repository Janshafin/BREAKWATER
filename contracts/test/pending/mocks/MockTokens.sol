// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControlEnumerable} from "@openzeppelin/contracts/access/extensions/AccessControlEnumerable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";

/// @notice Minimal mint surface shared by every mock token.
interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @title MockAccessControlToken — OZ 5.5 ERC20 + AccessControlEnumerable, fixed MINTER_ROLE (Plan v3 §F.1)
contract MockAccessControlToken is ERC20, AccessControlEnumerable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor(address admin, address minter) ERC20("Mock AccessControl Token", "MACT") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}

/// @title MockOwnableToken — OZ 5.5 ERC20 + Ownable (F1 = owner(), F2 masked)
contract MockOwnableToken is ERC20, Ownable {
    constructor(address owner_) ERC20("Mock Ownable Token", "MOWN") Ownable(owner_) {}

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}

/// @title MockPausableAccessControlToken — A3: a token whose transfers can be paused (LP exit limitation)
contract MockPausableAccessControlToken is ERC20, AccessControlEnumerable, Pausable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor(address admin, address minter) ERC20("Mock Pausable Token", "MPAU") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function _update(address from, address to, uint256 value) internal override whenNotPaused {
        super._update(from, to, value);
    }
}

/// @title ProxiedAccessControlTokenV1 — implementation behind an OZ 4.9.6 TransparentUpgradeableProxy (U2, "ANKR")
/// @dev Plain (non-namespaced) OZ 5.5 storage; initialised through the proxy constructor data.
contract ProxiedAccessControlTokenV1 is ERC20, AccessControlEnumerable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bool private _initialized;

    constructor() ERC20("Proxied AccessControl Token", "PACT") {}

    function initialize(address admin, address minter) external {
        require(!_initialized, "already initialized");
        _initialized = true;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}

/// @title MaliciousTokenImplV2 — the ANKR-style upgrade target: same layout plus an unguarded mint
contract MaliciousTokenImplV2 is ProxiedAccessControlTokenV1 {
    function exploitMint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @title MockUUPSToken — a UUPS implementation (OZ 5.5); behind an ERC1967Proxy it must be refused for U2
contract MockUUPSToken is ERC20, AccessControlEnumerable, Initializable, UUPSUpgradeable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor() ERC20("Mock UUPS Token", "MUUPS") {
        _disableInitializers();
    }

    function initialize(address admin, address minter) external initializer {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}
}
