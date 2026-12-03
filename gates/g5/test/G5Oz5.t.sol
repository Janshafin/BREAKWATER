// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy as TUP5} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Multicall} from "@openzeppelin/contracts/utils/Multicall.sol";
import {FieldIds} from "bw/lib/FieldIds.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G5MockTokenV1, G5Reader} from "./G5Fixtures.sol";

/// @notice MOCK plain (non-proxy) OZ 5.5.0 token that inherits Multicall (delegatecall to itself).
contract G5MockMulticallToken is ERC20, Multicall {
    constructor() ERC20("Mock", "MOCK") {}
}

/// @title G5 OZ 5.5.0 cases: the OZ 5 transparent proxy is refused as U2; Multicall is a Q4 false refusal.
contract G5Oz5Test is Test {
    bytes32 internal constant ADMIN_SLOT = 0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103;

    G5Reader internal reader;

    function setUp() public {
        reader = new G5Reader();
    }

    /// @notice OZ 5 TransparentUpgradeableProxy deploys its own ProxyAdmin, which has NO getProxyImplementation/
    ///         getProxyAdmin. Declared as U2, it is refused at deploy with the designed error.
    function test_G5_refuse_oz5TransparentDeclaredU2() public {
        G5MockTokenV1 impl = new G5MockTokenV1();
        address proxy = address(new TUP5(address(impl), address(this), abi.encodeCall(G5MockTokenV1.initialize, (address(this)))));
        address admin5 = address(uint160(uint256(vm.load(proxy, ADMIN_SLOT))));
        assertGt(admin5.code.length, 0, "OZ 5 created its own ProxyAdmin");
        bytes32[3] memory p;
        p[0] = proxy.codehash;
        p[1] = admin5.codehash;
        vm.expectRevert(IBreakwaterHook.UnreadableUpgradePath.selector);
        reader.assertReadable(FieldIds.U2, proxy, admin5, p);
        // At read time (if it had been accepted) the getter fails: FieldUnreadable(4).
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, FieldIds.F4));
        reader.liveFh4U2(proxy, admin5);
    }

    /// @notice Q4 cost of the candidate fix: a plain token with OZ Multicall contains DELEGATECALL (to itself) and
    ///         would be refused as U0 by the opcode walk. Fail-safe, but it shrinks coverage.
    function test_G5_Q4_multicallTokenIsAFalseRefusal() public {
        G5MockMulticallToken t = new G5MockMulticallToken();
        (bool found, uint256 off, uint256 g) = reader.measureScan(address(t));
        (bool foundLive,,) = reader.measureScanLive(address(t));
        console.log("G5 Q4 Multicall token: code size", address(t).code.length);
        console.log("G5 Q4 Multicall token: scan found at offset", off);
        console.log("G5 Q4 Multicall token: scan gas", g);
        assertTrue(found, "Multicall's delegatecall is found");
        assertTrue(foundLive, "and it is reachable, so scanLive refuses it too");
    }
}
