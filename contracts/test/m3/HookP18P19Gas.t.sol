// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {HookGasBase} from "./HookGas.t.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @title P18 / P19 gas ESTIMATES on a PROTOTYPE copy of the hook (test/m3/proto/HookP18P19Proto.sol), REPORT ONLY.
/// @notice Same G7 method and the same worst-case cell as the gas gate: 10 minters in descending order, token not in
///         pool (claims settlement). Every number here is an ESTIMATE: a prototype, not the shipped hook. No target is
///         asserted; the method checks (twin reproducibility, the P18 shrink being accepted) are.
contract HookP18P19GasTest is HookGasBase {
    uint256 internal constant SELL_CAP = 1_000_000e18; // the demo velocityCap; the 1e15 sells are far below it

    uint256 internal real;
    uint256 internal off;
    uint256 internal p18;
    uint256 internal p19;
    uint256 internal both;
    address internal lastMinter; // the last-inserted (smallest) minter: renouncing it keeps the order descending
    bool internal shrink;

    function setUp() public {
        _baseSetUp();
        address[] memory none = new address[](0);
        address[] memory desc = _members(0xB000, 10, true);
        (address t, address m0) = _deployToken(none, desc, false);
        lastMinter = desc[9];
        address hkReal = address(_deployHook(_specFor(t, false), new string[](0), ""));
        real = _pushCell("REAL", t, hkReal, 0, 10, m0);
        off = _pushCell("PROTO-off", t, _deployProto(t, false, false), 0, 10, m0);
        p18 = _pushCell("PROTO-P18", t, _deployProto(t, true, false), 0, 10, m0);
        p19 = _pushCell("PROTO-P19", t, _deployProto(t, false, true), 0, 10, m0);
        both = _pushCell("PROTO-P18+P19", t, _deployProto(t, true, true), 0, 10, m0);
    }

    function _deployProto(address t, bool withP18, bool withP19) internal returns (address where) {
        where = _nextHookAddress();
        _deployCodeToBubbling(
            "HookP18P19Proto.sol:HookP18P19Proto",
            abi.encode(manager, _specFor(t, false), new string[](0), withP18, withP19, SELL_CAP),
            where
        );
    }

    /// @dev Adds the P18 "shrunk" state: one minter has renounced since the hook pinned the set (S-5).
    function _prepareState(Cell storage c, bool mintFirst) internal override {
        super._prepareState(c, mintFirst);
        if (shrink) {
            vm.prank(lastMinter);
            IAccessControl(c.tok).renounceRole(Ref.MINTER_ROLE, lastMinter);
        }
    }

    function _log(string memory what, uint256 v, uint256 base) internal pure {
        console2.log(string.concat("PROTO|", what, "|OVERHEAD"), v);
        console2.log(string.concat("PROTO|", what, "|minus REAL steady"), int256(v) - int256(base));
        console2.log(string.concat("PROTO|", what, "|headroom to 105,000"), int256(TARGET) - int256(v));
    }

    function test_proto_p18p19_worstCaseAtCap_logOnly() public {
        _later();
        Path p = Path.NOT_IN_POOL;
        uint256 realSteady = _measure(real, p, false).overhead;
        uint256 realWrite = _measure(real, p, true).overhead;
        _log("REAL steady", realSteady, realSteady);
        _log("REAL F7 write", realWrite, realSteady);
        _log("PROTO-off steady (copy drift)", _measure(off, p, false).overhead, realSteady);
        _log("PROTO-off F7 write (copy drift)", _measure(off, p, true).overhead, realSteady);
        _log("P18 steady (no shrink)", _measure(p18, p, false).overhead, realSteady);
        _log("P19 steady", _measure(p19, p, false).overhead, realSteady);
        _log("P19 F7 write", _measure(p19, p, true).overhead, realSteady);
        _log("P18+P19 steady", _measure(both, p, false).overhead, realSteady);
        _log("P18+P19 F7 write", _measure(both, p, true).overhead, realSteady);

        shrink = true; // one minter renounced: the REAL hook reverts ControlDrift(2); P18 accepts the strict subset
        _log("P18 shrunk (9 of 10 pinned)", _measure(p18, p, false).overhead, realSteady);
        _log("P18 shrunk + F7 write", _measure(p18, p, true).overhead, realSteady);
        _log("P18+P19 shrunk + F7 write", _measure(both, p, true).overhead, realSteady);
        shrink = false;
    }

    /// @notice Method check: in the shrunk state the REAL hook reverts (S-5, the outage P18 removes) and P18 swaps.
    function test_proto_p18_shrinkIsDriftOnTheRealHookOnly() public {
        _later();
        vm.prank(lastMinter);
        IAccessControl(cells[real].tok).renounceRole(Ref.MINTER_ROLE, lastMinter);
        Cell storage r = cells[real];
        (bool okReal,) = address(claims).call(abi.encodeCall(claims.swap, (r.hooked, _sellParams(r.tokIs0))));
        assertFalse(okReal, "the real hook must treat a shrink as drift");
        Cell storage q = cells[p18];
        claims.swap(q.hooked, _sellParams(q.tokIs0)); // must not revert
        Cell storage o = cells[p19];
        (bool okP19,) = address(claims).call(abi.encodeCall(claims.swap, (o.hooked, _sellParams(o.tokIs0))));
        assertFalse(okP19, "without P18 the prototype still treats a shrink as drift");
    }
}
