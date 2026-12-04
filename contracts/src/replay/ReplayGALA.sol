// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControlEnumerable} from "@openzeppelin/contracts/access/extensions/AccessControlEnumerable.sol";

/// @title ReplayGALA
/// @notice TEST-ONLY token for the GALA replay (a bulk mint by a minter that already holds the role). A plain U0 token:
///         ERC-20 plus `AccessControlEnumerable`, no proxy, no DELEGATECALL, so the hook's C1 opcode walk accepts it.
///         Only `MINTER_ROLE` can mint. There is no `controlEpoch`: in this replay no role ever changes, so the only
///         signal the hook can see is the growth of `totalSupply` (F7). Never deploy this contract anywhere real.
contract ReplayGALA is ERC20, AccessControlEnumerable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor(address admin, address minter) ERC20("Replay GALA (test only)", "rGALA") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}
