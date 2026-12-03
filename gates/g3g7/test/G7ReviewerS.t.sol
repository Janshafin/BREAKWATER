// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Ported from reviewer S (docs/evidence/reviewer-s/poc/ReviewerS_G7.t.sol). Inherits G7GasTest for its fixtures only:
// ALWAYS run with `--match-test test_S` (gates/run-gates.sh does), or the inherited recorded FAIL runs again here.
// Finding map (reviewer-internal test id -> public finding id): S2 -> S-4 (FIXED), S3 -> S-3 (OPEN),
// S4 -> LP-exit claim (verified; now at 11 members after P13), S5 -> S-5 (OPEN). OPEN tests PASS because the gap EXISTS.

import {console2, stdStorage, StdStorage} from "forge-std/Test.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G7StubHook} from "../src/G7StubHook.sol";
import {G7GasTest} from "./G7Gas.t.sol";

interface IAC { function grantRole(bytes32, address) external; function renounceRole(bytes32, address) external; }

contract G7ReviewerSTest is G7GasTest {
    using stdStorage for StdStorage;
    bytes32 constant MINTER = keccak256("MINTER_ROLE");

    function _k() internal view returns (PoolKey memory) { return pools[_id(G7StubHook.Config.MVP, false)]; }

    function _trySwap(PoolKey memory k) internal returns (bool ok, bytes memory err) {
        try swapRouter.swap(k, SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}), ZERO_BYTES) {
            ok = true;
        } catch (bytes memory e) { err = e; }
    }

    function _contains(bytes memory hay, bytes memory needle) internal pure returns (bool) {
        if (needle.length > hay.length) return false;
        for (uint256 i; i + needle.length <= hay.length; ++i) {
            bool m = true;
            for (uint256 j; j < needle.length; ++j) if (hay[i + j] != needle[j]) { m = false; break; }
            if (m) return true;
        }
        return false;
    }

    /// FIX S-4 (was: `| 1` forced the stored timestamp odd, so at an EVEN block.timestamp a second swap in the same
    /// block underflowed -> Panic(0x11); reviewer log docs/evidence/reviewer-s/g3g7-reviewerS.log). Now both succeed.
    function test_S4_FIXED_evenTimestamp_secondSwapSameBlockOk() public {
        PoolKey memory k = _k();
        vm.warp(1_700_000_004); // even
        (bool ok1,) = _trySwap(k);
        (bool ok2, bytes memory e) = _trySwap(k);
        console2.log("S-4 even ts: swaps ok", ok1, ok2);
        if (!ok2) console2.logBytes(e);
        assertTrue(ok1 && ok2, "both same-block swaps succeed at an even timestamp");
        assertTrue(G7StubHook(hooks[_id(G7StubHook.Config.MVP, false)]).bucket() >> 255 == 1, "marker in bit 255");
    }

    /// FIX S-4 (packing): a supply that does not fit the 127-bit field is FieldUnreadable(7), not silently truncated.
    function test_S4_FIXED_supplyAbove127BitsIsUnreadable() public {
        PoolKey memory k = _k();
        stdstore.target(tokenProxy).sig("totalSupply()").checked_write(uint256(1) << 127);
        vm.warp(block.timestamp + 13);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok);
        assertTrue(_contains(e, abi.encodeWithSignature("FieldUnreadable(uint8)", uint8(7))), "FieldUnreadable(7)");
    }

    function test_S4_oddTimestamp_control_secondSwapSameBlockOk() public {
        PoolKey memory k = _k();
        vm.warp(1_700_000_005); // odd
        (bool ok1,) = _trySwap(k);
        (bool ok2,) = _trySwap(k);
        console2.log("S-4 odd ts: swaps ok", ok1, ok2);
        assertTrue(ok1 && ok2);
    }

    /// F7 stub: a mint above the cap is never forgiven by time (last checkpoint is only written by a successful swap).
    function test_S3_OPEN_f7_overCapMintBlocksSwapsForever() public {
        PoolKey memory k = _k();
        uint256 s = stdstore.target(tokenProxy).sig("totalSupply()").read_uint();
        stdstore.target(tokenProxy).sig("totalSupply()").checked_write(s + 1_000_000e18 + 1);
        vm.warp(block.timestamp + 13);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok);
        console2.logBytes(e);
        vm.warp(block.timestamp + 365 days + 1); // leak of 365d * 1e18/s = 3.15e25 >> cap, still blocked
        (ok,) = _trySwap(k);
        console2.log("S3 swap ok one year later?", ok);
        assertFalse(ok);
    }

    /// Liveness + LP-exit: above the member cap every swap reverts; removal and zero-delta still succeed (hook not called).
    /// Updated for decision P13 (total cap 10): 1 admin + 10 minters = 11 members. Before P13 the stub's per-role cap
    /// was 8, so 9 minters sufficed (reviewer S's original test).
    /// Proposal P23 (F7-trip exit), the part that holds today: while F7 is tripped, swaps revert VelocityExceeded and
    /// LP removal still succeeds, because the three-flag hook has no remove-liquidity callback.
    function test_S3_P23_f7Tripped_swapsRevertVelocityExceeded_removalStillWorks() public {
        PoolKey memory k = _k();
        uint256 s = stdstore.target(tokenProxy).sig("totalSupply()").read_uint();
        stdstore.target(tokenProxy).sig("totalSupply()").checked_write(s + 1_000_000e18 + 1);
        vm.warp(block.timestamp + 13);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok, "swap reverts while F7 is tripped");
        assertTrue(_contains(e, abi.encodePacked(IBreakwaterHook.VelocityExceeded.selector)), "VelocityExceeded");
        modifyLiquidityRouter.modifyLiquidity(k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: -1e17, salt: 0}), ZERO_BYTES);
        console2.log("P23: removal succeeded while F7 is tripped");
    }

    function test_S_LPexit_elevenMembers_swapsRevert_removalStillWorks() public {
        PoolKey memory k = _k();
        vm.startPrank(address(0xAD));
        for (uint160 i = 1; i <= 8; ++i) IAC(tokenProxy).grantRole(MINTER, address(0x9000 + i));
        vm.stopPrank();
        vm.warp(block.timestamp + 13);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok);
        console2.log("LP-exit: swap with 1+10 members reverted; data:");
        assertTrue(_contains(e, abi.encodeWithSignature("FieldUnreadable(uint8)", uint8(2))), "FieldUnreadable(2)");
        console2.logBytes(e);
        modifyLiquidityRouter.modifyLiquidity(k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: -1e17, salt: 0}), ZERO_BYTES);
        modifyLiquidityRouter.modifyLiquidity(k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: 0, salt: 0}), ZERO_BYTES);
        console2.log("LP-exit: removal (-1e17) and zero-delta succeeded with 1+10 members");
    }

    /// A single (low-privilege) minter can pause the pool by renouncing its own role.
    function test_S5_OPEN_singleMinterRenounce_pausesSwaps() public {
        PoolKey memory k = _k();
        vm.warp(block.timestamp + 13);
        (bool ok0,) = _trySwap(k);
        assertTrue(ok0, "control swap ok");
        vm.prank(address(0x111));
        IAC(tokenProxy).renounceRole(MINTER, address(0x111));
        vm.warp(block.timestamp + 12);
        (bool ok, bytes memory e) = _trySwap(k);
        console2.log("S5 swap after minter 0x111 renounced: ok?", ok);
        console2.logBytes(e);
        assertFalse(ok);
    }
}
