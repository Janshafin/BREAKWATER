// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {G5Reader} from "./G5Fixtures.sol";

contract LogicV1 { function version() external pure returns (uint256) { return 1; } }
contract LogicEvil { function version() external pure returns (uint256) { return 666; } }

/// Delegate target for an EIP-7702 account: a UUPS-like dispatcher whose logic pointer lives in the account's storage.
contract DispatcherTarget {
    bytes32 internal constant LOGIC_SLOT = keccak256("reviewerS.logic");
    function setLogic(address l) external {
        require(msg.sender == address(this), "self only");
        bytes32 s = LOGIC_SLOT;
        assembly { sstore(s, l) }
    }
    fallback() external payable {
        bytes32 s = LOGIC_SLOT;
        assembly {
            let l := sload(s)
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), l, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) { revert(0, returndatasize()) }
            return(0, returndatasize())
        }
    }
}

interface IV { function version() external view returns (uint256); function setLogic(address) external; }

contract ReviewerS_G5_7702 is Test {
    function test_S9_eip7702Account_passesU0WalkAndUpgradesWithConstantCodehash() public {
        vm.setEvmVersion("prague");
        G5Reader reader = new G5Reader();
        DispatcherTarget target = new DispatcherTarget();
        LogicV1 l1 = new LogicV1(); LogicEvil le = new LogicEvil();
        (address token, uint256 pk) = makeAddrAndKey("eoaToken");

        vm.signAndAttachDelegation(address(target), pk);
        vm.prank(token);
        IV(token).setLogic(address(l1));
        console.log("S9 token code length", token.code.length);
        console.logBytes(token.code);
        assertEq(IV(token).version(), 1);
        bytes32 pinned = token.codehash;
        bytes32[3] memory p; p[0] = pinned;
        bytes32 fh4Pinned = reader.read(FieldIds.U0, token, address(0), p);

        (bool foundTok,, uint256 gTok) = reader.measureScan(token);
        (bool foundTarget, uint256 offT,) = reader.measureScan(address(target));
        console.log("S9 walker on 7702 token: DELEGATECALL found?", foundTok, gTok);
        console.log("S9 walker on its delegate target: found?", foundTarget, offT);
        assertFalse(foundTok, "P6 walk accepts the 7702 account as U0");
        assertTrue(foundTarget, "but the code that actually runs contains DELEGATECALL");

        vm.prank(token);
        IV(token).setLogic(address(le)); // 'upgrade' with no codehash change, no re-delegation
        console.log("S9 version after upgrade", IV(token).version());
        assertEq(IV(token).version(), 666);
        assertEq(token.codehash, pinned, "EXTCODEHASH unchanged");
        assertEq(reader.read(FieldIds.U0, token, address(0), p), fh4Pinned, "U0 fh4 unchanged");
    }
}
