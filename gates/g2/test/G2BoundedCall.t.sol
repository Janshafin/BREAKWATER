// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G2ReaderProbe} from "../src/G2ReaderProbe.sol";
import {MockGetterTarget} from "./mocks/MockGetterTarget.sol";
import {G2Ref} from "./utils/G2Ref.sol";

/// @title G2BoundedCall tests (offline, MOCK getter): size check before copy, gas cap, strict helpers
contract G2BoundedCallTest is Test {
    uint256 internal constant ONE_MB = 1 << 20;

    G2ReaderProbe internal probe;
    MockGetterTarget internal g;

    function setUp() public {
        probe = new G2ReaderProbe();
        g = new MockGetterTarget();
    }

    function _raw(bytes memory payload) internal pure returns (bytes memory) {
        return abi.encodeCall(MockGetterTarget.returnRaw, (payload));
    }

    function _filled(uint256 n, bytes1 b) internal pure returns (bytes memory out) {
        out = new bytes(n);
        for (uint256 i = 0; i < n; i++) {
            out[i] = b;
        }
    }

    function _unreadable(uint8 id) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, id);
    }

    // ------------------------------------------------------------------ tryRead
    function test_G2B_tryReadReturnsExactlyTheReturndata() public view {
        bytes memory payload = abi.encode(uint256(7), address(this), "breakwater");
        (bool ok, bytes memory ret) = probe.tryRead(address(g), _raw(payload), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertTrue(ok);
        assertEq(ret, payload);
    }

    /// @notice A-B2: a codeless target answers (true, "").
    function test_G2B_tryReadOnCodelessTargetIsOkAndEmpty() public {
        (bool ok, bytes memory ret) =
            probe.tryRead(makeAddr("eoa"), abi.encodeWithSignature("owner()"), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertTrue(ok, "A-B2: codeless target");
        assertEq(ret.length, 0);
    }

    function test_G2B_tryReadRevertIsNotOk() public view {
        (bool ok, bytes memory ret) =
            probe.tryRead(address(g), abi.encodeCall(MockGetterTarget.revertBytes, (64)), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertFalse(ok);
        assertEq(ret.length, 0, "revert data must not be returned");
    }

    function test_G2B_returnOfExactlyMaxRetIsOk() public view {
        bytes memory payload = _filled(G2Ref.MAX_RET, 0xcd);
        (bool ok, bytes memory ret) = probe.tryRead(address(g), _raw(payload), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertTrue(ok, "1024 bytes must be accepted");
        assertEq(ret, payload);
    }

    function test_G2B_returnOfMaxRetPlusOneIsNotOk() public view {
        (bool ok, bytes memory ret) =
            probe.tryRead(address(g), _raw(_filled(G2Ref.MAX_RET + 1, 0xab)), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertFalse(ok, "1025 bytes must be rejected");
        assertEq(ret.length, 0);
    }

    /// @notice 1 MB of returndata under a 3M cap: the callee pays ~2.2M to return it; if the caller copied it, the
    ///         caller would pay about the same again. The size check must fire before any copy.
    function test_G2B_oneMegabyteReturnBombIsNotCopied() public view {
        uint256 cap = 3_000_000;
        uint256 g0 = gasleft();
        (bool ok, bytes memory ret) =
            probe.tryRead(address(g), abi.encodeCall(MockGetterTarget.returnBytes, (ONE_MB)), cap, G2Ref.MAX_RET);
        uint256 used = g0 - gasleft();
        console.log("G2B 1MB return bomb, cap 3M: caller gas used", used);
        assertFalse(ok);
        assertEq(ret.length, 0);
        assertLe(used, cap + 250_000, "returndata was copied before the size check");
    }

    function test_G2B_oneMegabyteRevertBombIsNotCopied() public view {
        uint256 cap = 3_000_000;
        uint256 g0 = gasleft();
        (bool ok,) =
            probe.tryRead(address(g), abi.encodeCall(MockGetterTarget.revertBytes, (ONE_MB)), cap, G2Ref.MAX_RET);
        uint256 used = g0 - gasleft();
        console.log("G2B 1MB revert bomb, cap 3M: caller gas used", used);
        assertFalse(ok);
        assertLe(used, cap + 250_000, "revert data was copied");
    }

    /// @notice A-B4 with GETTER_GAS: a looping getter costs a 5M caller at most 5M/64.
    function test_G2B_loopAtGetterGasKeeps63of64() public view {
        uint256 budget = 5_000_000;
        uint256 g0 = gasleft();
        (bool ok,) = probe.tryRead{gas: budget}(
            address(g), abi.encodeCall(MockGetterTarget.loopForever, ()), G2Ref.GETTER_GAS, G2Ref.MAX_RET
        );
        uint256 used = g0 - gasleft();
        console.log("G2B loop at GETTER_GAS, 5M budget: caller gas used", used);
        assertFalse(ok);
        assertLe(used, budget / 64, "A-B4 at GETTER_GAS");
    }

    /// @notice At ENS_GAS the loop costs ~ENS_GAS, which is MORE than 5M/64 = 78,125: A-B4's 5M/64 wording cannot
    ///         hold for ENS reads; the right bound is ENS_GAS + overhead (reported as a design note).
    ///         The bound is "cap + the fixed overhead of the same call path". The overhead is MEASURED by a control
    ///         call (an immediate 0-byte return) under identical cold-access conditions, not assumed.
    ///         M2 note: the first version asserted ENS_GAS + 10k with no control and failed at 131,606 (builder run,
    ///         unpinned warm/cold state). With both accounts explicitly cooled, the measured numbers are in
    ///         docs/gates.md §G2; the assertion is now relative to the measured control, not a guessed constant.
    function test_G2B_loopAtEnsGasCostsAboutEnsGas() public {
        uint256 budget = 5_000_000;
        // Control: same path, same cold accounts, callee returns immediately.
        vm.cool(address(probe));
        vm.cool(address(g));
        uint256 c0 = gasleft();
        (bool okControl,) = probe.tryRead{gas: budget}(
            address(g), abi.encodeCall(MockGetterTarget.returnBytes, (0)), G2Ref.ENS_GAS, G2Ref.MAX_RET
        );
        uint256 control = c0 - gasleft();
        assertTrue(okControl, "control call ok");

        vm.cool(address(probe));
        vm.cool(address(g));
        uint256 g0 = gasleft();
        (bool ok,) = probe.tryRead{gas: budget}(
            address(g), abi.encodeCall(MockGetterTarget.loopForever, ()), G2Ref.ENS_GAS, G2Ref.MAX_RET
        );
        uint256 used = g0 - gasleft();
        console.log("G2B control (cold, immediate return): caller gas used", control);
        console.log("G2B loop at ENS_GAS, 5M budget: caller gas used", used);
        console.log("G2B loop overhead above ENS_GAS", used - G2Ref.ENS_GAS);
        assertFalse(ok);
        assertGe(used, G2Ref.ENS_GAS, "the cap was not ENS_GAS");
        assertLe(used, G2Ref.ENS_GAS + control, "loop cost exceeds ENS_GAS + measured call-path overhead");
        assertGt(used, budget / 64, "documents: A-B4 (5M/64) does not apply at ENS_GAS");
    }

    function test_G2B_gasCapIsTheParameter() public view {
        bytes memory cd = abi.encodeCall(MockGetterTarget.burnThenWord, (60_000));
        (bool okLow,) = probe.tryRead(address(g), cd, G2Ref.GETTER_GAS, G2Ref.MAX_RET);
        (bool okHigh, bytes memory ret) = probe.tryRead(address(g), cd, G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertFalse(okLow, "60k getter under a 30k cap");
        assertTrue(okHigh, "60k getter under a 120k cap");
        assertEq(ret, abi.encode(keccak256("burned")));
    }

    function test_G2B_stateWritingGetterIsNotOk() public view {
        (bool ok,) =
            probe.tryRead(address(g), abi.encodeCall(MockGetterTarget.writeState, ()), G2Ref.ENS_GAS, G2Ref.MAX_RET);
        assertFalse(ok, "STATICCALL must block writes");
    }

    // ------------------------------------------------------------------ strict helpers
    function test_G2B_readRevertsFieldUnreadableOnOversize() public {
        vm.expectRevert(_unreadable(2));
        probe.boundedRead(address(g), _raw(_filled(G2Ref.MAX_RET + 1, 0xab)), G2Ref.ENS_GAS, G2Ref.MAX_RET, 2);
    }

    function test_G2B_readRevertsFieldUnreadableOnLoop() public {
        vm.expectRevert(_unreadable(4));
        probe.boundedRead(address(g), abi.encodeCall(MockGetterTarget.loopForever, ()), G2Ref.GETTER_GAS, 1024, 4);
    }

    function test_G2B_readWordRequiresExactly32Bytes() public {
        vm.expectRevert(_unreadable(3));
        probe.readWord(address(g), _raw(_filled(31, 0x11)), G2Ref.GETTER_GAS, 3);
        vm.expectRevert(_unreadable(3));
        probe.readWord(address(g), _raw(_filled(33, 0x11)), G2Ref.GETTER_GAS, 3);
        vm.expectRevert(_unreadable(3));
        probe.readWord(address(g), _raw(_filled(64, 0x11)), G2Ref.GETTER_GAS, 3);
        bytes32 w = keccak256("word");
        assertEq(probe.readWord(address(g), _raw(abi.encode(w)), G2Ref.GETTER_GAS, 3), w);
    }

    function test_G2B_readAddressRejectsDirtyBit160() public {
        bytes32 dirty = bytes32((uint256(1) << 160) | uint256(uint160(address(0xBEEF))));
        vm.expectRevert(_unreadable(1));
        probe.readAddress(address(g), _raw(abi.encode(dirty)), G2Ref.GETTER_GAS, 1);
    }

    function test_G2B_readAddressRejectsDirtyTopByte() public {
        bytes32 dirty = bytes32((uint256(0xff) << 248) | uint256(uint160(address(0xBEEF))));
        vm.expectRevert(_unreadable(2));
        probe.readAddress(address(g), _raw(abi.encode(dirty)), G2Ref.GETTER_GAS, 2);
    }

    function test_G2B_readAddressDecodesCleanWord() public view {
        address a = address(0x00000000000000000000000000000000DeaDBeef);
        assertEq(probe.readAddress(address(g), _raw(abi.encode(a)), G2Ref.GETTER_GAS, 1), a);
    }

    function test_G2B_readAddressOnCodelessTargetIsFieldUnreadable() public {
        address eoa = makeAddr("eoa");
        vm.expectRevert(_unreadable(1));
        probe.readAddress(eoa, abi.encodeWithSignature("owner()"), G2Ref.GETTER_GAS, 1);
    }
}
