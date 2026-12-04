// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSD
/// @notice TESTNET AND LOCAL TESTS ONLY. A 6-decimal stand-in for a stablecoin with an OPEN MINT: anyone can mint any
///         amount. It has no value and must never be deployed anywhere real. It is the paired asset of the replay pools.
contract MockUSD is ERC20 {
    constructor() ERC20("Mock USD (test only, open mint)", "mUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Open mint (intentional, test only).
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
