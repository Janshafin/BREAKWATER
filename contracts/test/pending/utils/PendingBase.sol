// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";

/// @title PendingBase — shared plumbing for the tests-first `pending` profile (BUILD_PLAN Step 21 / Plan v3 §J)
/// @notice Pending suites never import not-yet-existing sources. Library suites deploy a harness by artifact name
///         (`deployCode`), so the profile compiles today and each test fails with an explicit, labelled reason
///         until the milestone adds the harness. `vm.skip` is never used.
abstract contract PendingBase is Test {
    /// @notice Deploys `artifact` (e.g. "BoundedCallHarness.sol:BoundedCallHarness") or returns why it could not.
    function _tryDeployArtifact(string memory artifact) internal returns (address deployed, string memory why) {
        try this.pendingDeployArtifact(artifact) returns (address a) {
            return (a, "");
        } catch (bytes memory err) {
            return (address(0), _revertReason(err));
        }
    }

    /// @dev External so a missing artifact (a cheatcode revert) can be caught. Only callable by this contract.
    function pendingDeployArtifact(string calldata artifact) external returns (address) {
        require(msg.sender == address(this), "PendingBase: self only");
        return deployCode(artifact);
    }

    /// @notice Best-effort human-readable revert reason: `Error(string)` and forge's `CheatcodeError(string)`
    ///         (selector 0xeeaa9e6f, e.g. a missing artifact) are decoded; anything else is shown as hex.
    function _revertReason(bytes memory err) internal pure returns (string memory) {
        if (err.length >= 68 && (bytes4(err) == bytes4(0x08c379a0) || bytes4(err) == bytes4(0xeeaa9e6f))) {
            bytes memory body = new bytes(err.length - 4);
            for (uint256 i = 4; i < err.length; i++) {
                body[i - 4] = err[i];
            }
            return abi.decode(body, (string));
        }
        return vm.toString(err);
    }
}

/// @title HarnessSuite — a suite that exercises one library through a harness contract added at a milestone
abstract contract HarnessSuite is PendingBase {
    address internal harness;
    string internal harnessMissing;

    /// @notice Fully-qualified artifact, e.g. "BoundedCallHarness.sol:BoundedCallHarness".
    function _harnessArtifact() internal pure virtual returns (string memory);

    /// @notice Milestone that must add the harness, e.g. "M3".
    function _harnessMilestone() internal pure virtual returns (string memory);

    function setUp() public virtual {
        string memory why;
        (harness, why) = _tryDeployArtifact(_harnessArtifact());
        if (harness == address(0)) {
            harnessMissing = string.concat(
                _harnessMilestone(),
                ": harness artifact '",
                _harnessArtifact(),
                "' not found/deployable - add it under test/pending/harness/ (see test/pending/README.md). cause: ",
                why
            );
        }
    }

    /// @notice Every test in a harness suite carries this modifier: no harness, explicit labelled failure.
    modifier requiresHarness() {
        if (harness == address(0)) revert(harnessMissing);
        _;
    }
}
