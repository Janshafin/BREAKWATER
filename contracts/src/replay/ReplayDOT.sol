// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControlEnumerable} from "@openzeppelin/contracts/access/extensions/AccessControlEnumerable.sol";
import {IControlEpoch} from "../interfaces/IControlEpoch.sol";

/// @title ReplayDOT
/// @notice TEST-ONLY token for the DOT replay (a bridged-token admin-forgery shape). A plain U0 token: ERC-20 plus
///         `AccessControlEnumerable`, no proxy, no DELEGATECALL, so the hook's C1 opcode walk accepts it. Only
///         `MINTER_ROLE` can mint. `controlEpoch` (F0, `IControlEpoch`) counts every role change that took effect.
/// @dev    `_grantRole` and `_revokeRole` return OpenZeppelin's bool ("the role actually changed") and bump the epoch
///         only when it is true, so a repeated grant does not move F0. Never deploy this contract anywhere real.
contract ReplayDOT is ERC20, AccessControlEnumerable, IControlEpoch {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @inheritdoc IControlEpoch
    uint256 public override controlEpoch;

    constructor(address admin, address minter) ERC20("Replay DOT (test only)", "rDOT") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }

    function _grantRole(bytes32 role, address account) internal override returns (bool granted) {
        granted = super._grantRole(role, account);
        if (granted) controlEpoch++;
    }

    function _revokeRole(bytes32 role, address account) internal override returns (bool revoked) {
        revoked = super._revokeRole(role, account);
        if (revoked) controlEpoch++;
    }
}
