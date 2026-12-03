// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BoundedCall} from "src/lib/BoundedCall.sol";
import {IBoundedCallHarness} from "./IBoundedCallHarness.sol";

/// @notice Test-only wrapper exposing `BoundedCall` (src/lib/BoundedCall.sol) through IBoundedCallHarness.
contract BoundedCallHarness is IBoundedCallHarness {
    function read(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet, uint8 fieldId)
        external
        view
        returns (bytes memory)
    {
        return BoundedCall.read(target, callData, gasCap, maxRet, fieldId);
    }

    function readWord(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (bytes32)
    {
        return BoundedCall.readWord(target, callData, gasCap, fieldId);
    }

    function readAddress(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (address)
    {
        return BoundedCall.readAddress(target, callData, gasCap, fieldId);
    }

    function readBool(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (bool)
    {
        return BoundedCall.readBool(target, callData, gasCap, fieldId);
    }

    function readUint(address target, bytes calldata callData, uint256 gasCap, uint8 fieldId)
        external
        view
        returns (uint256)
    {
        return BoundedCall.readUint(target, callData, gasCap, fieldId);
    }

    function tryRead(address target, bytes calldata callData, uint256 gasCap, uint256 maxRet)
        external
        view
        returns (bool ok, bytes memory ret)
    {
        return BoundedCall.tryRead(target, callData, gasCap, maxRet);
    }
}
