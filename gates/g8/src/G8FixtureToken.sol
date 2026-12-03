// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "oz49/token/ERC20/ERC20.sol";
import {AccessControlEnumerable} from "oz49/access/AccessControlEnumerable.sol";
import {Initializable} from "oz49/proxy/utils/Initializable.sol";
// Imported so forge emits artifacts for the REAL OZ 4.9.6 proxy pair that the G8 end-to-end script deploys.
import {TransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";

/// @title G8FixtureToken
/// @notice M2 gate G8 fixture (spike/gate code, NOT production). A REAL OpenZeppelin 4.9.6 ERC20 +
///         AccessControlEnumerable token implementation, meant to sit behind a REAL OZ 4.9.6
///         TransparentUpgradeableProxy administered by a REAL OZ 4.9.6 ProxyAdmin (upgrade class U2).
/// @dev    Implementation-constructor state does not live in proxy storage, so the role sets are granted by
///         `initialize`, which the proxy runs from its constructor `_data`. Roles are granted in the order given,
///         and EnumerableSet keeps insertion order, so `getRoleMember` returns members in that (unsorted) order.
contract G8FixtureToken is ERC20, AccessControlEnumerable, Initializable {
    /// @notice Same id as FieldIds.MINTER_ROLE.
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor() ERC20("Breakwater G8 Fixture", "BWG8") {
        _disableInitializers();
    }

    /// @notice Grants DEFAULT_ADMIN_ROLE to `admins` and MINTER_ROLE to `minters`, in the order given.
    function initialize(address[] calldata admins, address[] calldata minters) external initializer {
        for (uint256 i; i < admins.length; ++i) {
            _grantRole(DEFAULT_ADMIN_ROLE, admins[i]);
        }
        for (uint256 i; i < minters.length; ++i) {
            _grantRole(MINTER_ROLE, minters[i]);
        }
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}

/// @title G8OzProxyArtifacts
/// @notice Never deployed. References the oz49 proxy contracts so that their artifacts are always emitted, even
///         when tests are skipped (`forge build --skip test`).
library G8OzProxyArtifacts {
    function proxyCreationCodeHash() internal pure returns (bytes32) {
        return keccak256(type(TransparentUpgradeableProxy).creationCode);
    }

    function proxyAdminCreationCodeHash() internal pure returns (bytes32) {
        return keccak256(type(ProxyAdmin).creationCode);
    }
}
