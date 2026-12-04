// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @title FlawedGateway
/// @notice TEST-ONLY. Models a cross-chain message handler that holds DEFAULT_ADMIN_ROLE on the token.
/// @dev    INTENTIONAL FLAW, for the replay only: `handle` trusts its input. It checks neither who sent the message
///         nor any signature or proof, so anyone can make the gateway grant any role to any account. Do not copy it.
contract FlawedGateway {
    IAccessControl public immutable token;

    constructor(IAccessControl token_) {
        token = token_;
    }

    /// @notice Decodes `(bytes32 role, address account)` and grants it. NO VERIFICATION (the intentional bug).
    function handle(bytes calldata forged) external {
        (bytes32 role, address account) = abi.decode(forged, (bytes32, address));
        token.grantRole(role, account); // BUG (intentional): the message is never authenticated
    }
}
