// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE CODE (M2 gate G7). Proposal P22 (reviewer S finding S-9) applied to the G7 stub's strict read:
// G7Read.call on a codeless target used to return 0 bytes as success. F3 (Safe getOwners) decodes that return
// directly, so a codeless Safe made the swap revert with a raw abi.decode failure instead of FieldUnreadable(3).

import {Test} from "forge-std/Test.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G7Read} from "../src/G7StubHook.sol";

contract G7StrictReadHarness {
    function call(address t, uint8 f) external view returns (bytes memory) {
        return G7Read.call(t, abi.encodeWithSignature("getOwners()"), f);
    }
}

contract G7HasCode {
    function getOwners() external pure returns (address[] memory o) {
        o = new address[](1);
        o[0] = address(0xA1);
    }
}

contract G7StrictReadTest is Test {
    G7StrictReadHarness internal h = new G7StrictReadHarness();

    function test_P22_strictCallOnCodelessTargetIsUnreadable() public {
        address codeless = makeAddr("codelessSafe");
        assertEq(codeless.code.length, 0);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, FieldIds.F3));
        h.call(codeless, FieldIds.F3);
    }

    function test_P22_positiveControl_contractTargetStillReads() public {
        bytes memory r = h.call(address(new G7HasCode()), FieldIds.F3);
        assertEq(abi.decode(r, (address[]))[0], address(0xA1));
    }
}
