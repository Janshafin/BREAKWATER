// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {HarnessSuite} from "../utils/PendingBase.sol";
import {IBoundedCallHarness} from "../harness/IBoundedCallHarness.sol";
import {MockGetters} from "../mocks/MockGetters.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";

/// @title BoundedCall (M3) — BUILD_PLAN Step 8 "Done when", Plan v3 §J B1–B4, §F.1
/// @notice Every test fails today with "M3: harness artifact 'BoundedCallHarness.sol:BoundedCallHarness' not found".
contract BoundedCallPendingTest is HarnessSuite {
    uint256 internal constant GETTER_GAS = 30_000; // docs §1
    uint256 internal constant MAX_RET = 1024; // docs §1
    uint256 internal constant ONE_MB = 1 << 20;

    IBoundedCallHarness internal h;
    MockGetters internal g;

    function _harnessArtifact() internal pure override returns (string memory) {
        return "BoundedCallHarness.sol:BoundedCallHarness";
    }

    function _harnessMilestone() internal pure override returns (string memory) {
        return "M3";
    }

    function setUp() public override {
        super.setUp();
        h = IBoundedCallHarness(harness);
        g = new MockGetters();
    }

    // ------------------------------------------------------------------ helpers
    function _unreadable(uint8 id) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, id);
    }

    function _raw(bytes memory payload) internal pure returns (bytes memory) {
        return abi.encodeCall(MockGetters.returnRaw, (payload));
    }

    function _filled(uint256 n, bytes1 b) internal pure returns (bytes memory out) {
        out = new bytes(n);
        for (uint256 i = 0; i < n; i++) {
            out[i] = b;
        }
    }

    // ------------------------------------------------------------------ B1: infinite loop
    function test_M3_B1_loopingGetterRevertsFieldUnreadable() public requiresHarness {
        vm.expectRevert(_unreadable(4));
        h.read(address(g), abi.encodeCall(MockGetters.loopForever, ()), GETTER_GAS, MAX_RET, 4);
    }

    /// @notice "the caller keeps at least 63/64 of its gas": with a 5M budget, a looping getter may cost the
    ///         caller at most 5M/64 (an uncapped call would burn ~63/64 of it).
    function test_M3_B1_callerKeepsAtLeast63of64OfItsGas() public view requiresHarness {
        uint256 budget = 5_000_000;
        uint256 g0 = gasleft();
        try h.read{gas: budget}(
            address(g), abi.encodeCall(MockGetters.loopForever, ()), GETTER_GAS, MAX_RET, 4
        ) returns (
            bytes memory
        ) {
            revert("B1: looping getter did not revert");
        } catch (bytes memory err) {
            assertEq(err, _unreadable(4), "B1: wrong revert");
        }
        uint256 used = g0 - gasleft();
        assertLe(used, budget / 64, "B1: caller kept less than 63/64 of its gas");
    }

    function test_M3_B1_tryReadOnLoopKeeps63of64AndDoesNotRevert() public view requiresHarness {
        uint256 budget = 5_000_000;
        uint256 g0 = gasleft();
        (bool ok,) =
            h.tryRead{gas: budget}(address(g), abi.encodeCall(MockGetters.loopForever, ()), GETTER_GAS, MAX_RET);
        uint256 used = g0 - gasleft();
        assertFalse(ok, "B1: tryRead ok on a looping getter");
        assertLe(used, budget / 64, "B1: tryRead caller kept less than 63/64 of its gas");
    }

    // ------------------------------------------------------------------ B2: 1 MB return
    function test_M3_B2_oneMegabyteReturnRevertsFieldUnreadable() public requiresHarness {
        // 3M gas lets the getter actually produce 1 MB (≈2.2M memory gas), so the size check — not OOG — must fire.
        vm.expectRevert(_unreadable(2));
        h.read(address(g), abi.encodeCall(MockGetters.returnBytes, (ONE_MB)), 3_000_000, MAX_RET, 2);
    }

    /// @notice The 1 MB returndata must never be copied into the caller's memory (another ≈2.2M gas if it were).
    function test_M3_B2_oversizedReturnIsNotCopied() public view requiresHarness {
        uint256 cap = 3_000_000;
        uint256 g0 = gasleft();
        try h.read(address(g), abi.encodeCall(MockGetters.returnBytes, (ONE_MB)), cap, MAX_RET, 2) returns (
            bytes memory
        ) {
            revert("B2: oversized return accepted");
        } catch (bytes memory err) {
            assertEq(err, _unreadable(2), "B2: wrong revert");
        }
        assertLe(g0 - gasleft(), cap + 250_000, "B2: returndata was copied before the size check");
    }

    function test_M3_B2_returnOfMaxRetPlusOneRevertsFieldUnreadable() public requiresHarness {
        vm.expectRevert(_unreadable(2));
        h.read(address(g), _raw(_filled(MAX_RET + 1, 0xab)), GETTER_GAS, MAX_RET, 2);
    }

    function test_M3_B2_returnOfExactlyMaxRetIsReturnedVerbatim() public view requiresHarness {
        bytes memory payload = _filled(MAX_RET, 0xcd);
        assertEq(h.read(address(g), _raw(payload), GETTER_GAS, MAX_RET, 2), payload);
    }

    // ------------------------------------------------------------------ B3: revert
    function test_M3_B3_revertingGetterRevertsFieldUnreadable() public requiresHarness {
        vm.expectRevert(_unreadable(1));
        h.read(address(g), abi.encodeCall(MockGetters.alwaysReverts, ()), GETTER_GAS, MAX_RET, 1);
    }

    function testFuzz_M3_B3_revertCarriesTheFieldId(uint8 fieldId) public requiresHarness {
        vm.expectRevert(_unreadable(fieldId));
        h.read(address(g), abi.encodeCall(MockGetters.alwaysReverts, ()), GETTER_GAS, MAX_RET, fieldId);
    }

    function test_M3_B3_revertDataBombIsBoundedAndNotCopied() public view requiresHarness {
        uint256 cap = 3_000_000;
        uint256 g0 = gasleft();
        (bool ok,) = h.tryRead(address(g), abi.encodeCall(MockGetters.revertBytes, (ONE_MB)), cap, MAX_RET);
        assertFalse(ok, "B3: revert bomb reported ok");
        assertLe(g0 - gasleft(), cap + 250_000, "B3: revert data was copied");
    }

    // ------------------------------------------------------------------ B4: dirty address
    function test_M3_B4_dirtyAddressBit160RevertsFieldUnreadable() public requiresHarness {
        bytes32 dirty = bytes32((uint256(1) << 160) | uint256(uint160(address(0xBEEF))));
        vm.expectRevert(_unreadable(1));
        h.readAddress(address(g), _raw(abi.encode(dirty)), GETTER_GAS, 1);
    }

    function test_M3_B4_dirtyAddressTopByteRevertsFieldUnreadable() public requiresHarness {
        bytes32 dirty = bytes32((uint256(0xff) << 248) | uint256(uint160(address(0xBEEF))));
        vm.expectRevert(_unreadable(2));
        h.readAddress(address(g), _raw(abi.encode(dirty)), GETTER_GAS, 2);
    }

    function test_M3_B4_cleanAddressDecodes() public view requiresHarness {
        address a = address(0x00000000000000000000000000000000DeaDBeef);
        assertEq(h.readAddress(address(g), _raw(abi.encode(a)), GETTER_GAS, 1), a);
    }

    function test_M3_B4_codelessTargetIsFieldUnreadableForAddress() public requiresHarness {
        // A STATICCALL to an EOA succeeds with 0 bytes; readAddress needs exactly 32.
        vm.expectRevert(_unreadable(1));
        h.readAddress(makeAddr("eoa"), abi.encodeWithSignature("owner()"), GETTER_GAS, 1);
    }

    // ------------------------------------------------------------------ helpers' exact-size rules
    function test_M3_B_readReturnsExactlyTheReturndata() public view requiresHarness {
        bytes memory payload = abi.encode(uint256(7), address(this), "breakwater");
        assertEq(h.read(address(g), _raw(payload), GETTER_GAS, MAX_RET, 0), payload);
    }

    function test_M3_B_readWordRejectsShortAndLongReturns() public requiresHarness {
        vm.expectRevert(_unreadable(3));
        h.readWord(address(g), _raw(_filled(31, 0x11)), GETTER_GAS, 3);
        vm.expectRevert(_unreadable(3));
        h.readWord(address(g), _raw(_filled(33, 0x11)), GETTER_GAS, 3);
        vm.expectRevert(_unreadable(3));
        h.readWord(address(g), _raw(_filled(64, 0x11)), GETTER_GAS, 3);
        bytes32 w = keccak256("word");
        assertEq(h.readWord(address(g), _raw(abi.encode(w)), GETTER_GAS, 3), w);
    }

    function test_M3_B_readUintAndReadBoolDecode() public view requiresHarness {
        assertEq(h.readUint(address(g), _raw(abi.encode(type(uint256).max)), GETTER_GAS, 7), type(uint256).max);
        assertTrue(h.readBool(address(g), _raw(abi.encode(true)), GETTER_GAS, 0));
        assertFalse(h.readBool(address(g), _raw(abi.encode(false)), GETTER_GAS, 0));
    }

    /// @notice Assumption A-B1 (README): a bool word other than 0/1 is unreadable (mirrors strict address decoding).
    function test_M3_B_readBoolRejectsNonCanonicalWord() public requiresHarness {
        vm.expectRevert(_unreadable(0));
        h.readBool(address(g), _raw(abi.encode(uint256(2))), GETTER_GAS, 0);
    }

    function test_M3_B_getterThatWritesStateIsFieldUnreadable() public requiresHarness {
        vm.expectRevert(_unreadable(5));
        h.readUint(address(g), abi.encodeCall(MockGetters.writeState, ()), GETTER_GAS, 5);
    }

    function test_M3_B_gasCapIsTheParameterNotAConstant() public requiresHarness {
        bytes memory cd = abi.encodeCall(MockGetters.burnGas, (50_000));
        vm.expectRevert(_unreadable(1));
        h.readUint(address(g), cd, GETTER_GAS, 1);
        assertEq(h.readUint(address(g), cd, 200_000, 1), 1, "a 200k cap must let a 50k getter finish");
    }

    // ------------------------------------------------------------------ tryRead: never reverts
    function test_M3_B_tryReadNeverRevertsOnHostileGetters() public view requiresHarness {
        bool ok;
        (ok,) = h.tryRead(address(g), abi.encodeCall(MockGetters.loopForever, ()), GETTER_GAS, MAX_RET);
        assertFalse(ok, "loop");
        (ok,) = h.tryRead(address(g), abi.encodeCall(MockGetters.returnBytes, (ONE_MB)), 3_000_000, MAX_RET);
        assertFalse(ok, "1 MB");
        (ok,) = h.tryRead(address(g), abi.encodeCall(MockGetters.alwaysReverts, ()), GETTER_GAS, MAX_RET);
        assertFalse(ok, "revert");
        (ok,) = h.tryRead(address(g), abi.encodeCall(MockGetters.writeState, ()), GETTER_GAS, MAX_RET);
        assertFalse(ok, "state write");
        (ok,) = h.tryRead(address(g), _raw(_filled(MAX_RET + 1, 0x01)), GETTER_GAS, MAX_RET);
        assertFalse(ok, "maxRet + 1");
    }

    function test_M3_B_tryReadReturnsDataOnSuccess() public view requiresHarness {
        bytes memory payload = abi.encode("bw1", uint256(204));
        (bool ok, bytes memory ret) = h.tryRead(address(g), _raw(payload), GETTER_GAS, MAX_RET);
        assertTrue(ok);
        assertEq(ret, payload);
    }

    /// @notice Literal reading of Step 8: only "call failed" or "returndatasize > maxRet" is a failure.
    function test_M3_B_tryReadOnCodelessTargetIsOkAndEmpty() public requiresHarness {
        (bool ok, bytes memory ret) = h.tryRead(makeAddr("eoa"), abi.encodeWithSignature("x()"), GETTER_GAS, MAX_RET);
        assertTrue(ok);
        assertEq(ret.length, 0);
    }

    function testFuzz_M3_B_tryReadNeverRevertsAndRespectsMaxRet(bytes calldata payload, uint16 maxRet)
        public
        view
        requiresHarness
    {
        vm.assume(payload.length <= 4096);
        (bool ok, bytes memory ret) = h.tryRead(address(g), _raw(payload), GETTER_GAS * 4, maxRet);
        assertEq(ok, payload.length <= maxRet, "ok must equal (returndatasize <= maxRet)");
        if (ok) assertEq(ret, payload);
    }
}
