// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {UpgradePath} from "src/lib/UpgradePath.sol";
import {IUpgradePathHarness} from "./IUpgradePathHarness.sol";

/// @notice Test-only wrapper exposing `UpgradePath` (src/lib/UpgradePath.sol) through IUpgradePathHarness.
contract UpgradePathHarness is IUpgradePathHarness {
    function read(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned)
        external
        view
        returns (bytes32)
    {
        return UpgradePath.read(upgradeClass, token, aux, pinned);
    }

    function assertReadable(uint8 upgradeClass, address token, address aux, bytes32[3] calldata pinned)
        external
        view
    {
        UpgradePath.assertReadable(upgradeClass, token, aux, pinned);
    }

    /// @notice Extra (not in the interface): the raw walk result, for the ported G5 tests.
    function scan(address target) external view returns (bool found, uint256 offset) {
        return UpgradePath.scan(target);
    }

    /// @notice Extra (not in the interface): the full U0 refusal rule.
    function refusesU0(address target) external view returns (bool) {
        return UpgradePath.refusesU0(target);
    }
}
