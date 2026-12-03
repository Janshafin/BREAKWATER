// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2, stdStorage, StdStorage} from "forge-std/Test.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {G7StubHook} from "../src/G7StubHook.sol";
import {G7GasTest} from "./G7Gas.t.sol";

interface IAC { function grantRole(bytes32, address) external; function renounceRole(bytes32, address) external; }

contract ReviewerS_G7 is G7GasTest {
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

    /// F7 stub: `| 1` forces the stored timestamp odd; at an EVEN block.timestamp a second swap in the same block
    /// computes block.timestamp - (block.timestamp | 1) and underflows -> Panic(0x11).
    function test_S2_evenTimestamp_secondSwapSameBlockPanics() public {
        PoolKey memory k = _k();
        vm.warp(1_700_000_004); // even
        (bool ok1,) = _trySwap(k);
        assertTrue(ok1, "first swap ok");
        (bool ok2, bytes memory e) = _trySwap(k);
        console2.log("S2 even ts: second same-block swap ok?", ok2);
        console2.logBytes(e);
        assertFalse(ok2);
        assertTrue(_contains(e, abi.encodeWithSignature("Panic(uint256)", 0x11)), "Panic(0x11) inside the wrapped error");
    }

    function test_S2_oddTimestamp_control_secondSwapSameBlockOk() public {
        PoolKey memory k = _k();
        vm.warp(1_700_000_005); // odd
        (bool ok1,) = _trySwap(k);
        (bool ok2,) = _trySwap(k);
        console2.log("S2 odd ts: swaps ok", ok1, ok2);
        assertTrue(ok1 && ok2);
    }

    /// F7 stub: a mint above the cap is never forgiven by time (last checkpoint is only written by a successful swap).
    function test_S3_f7_overCapMintBlocksSwapsForever() public {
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

    /// Liveness + LP-exit: 9 minters -> every swap reverts; removal and zero-delta still succeed (hook not called).
    function test_S4_nineMinters_swapsRevert_removalStillWorks() public {
        PoolKey memory k = _k();
        vm.startPrank(address(0xAD));
        for (uint160 i = 1; i <= 7; ++i) IAC(tokenProxy).grantRole(MINTER, address(0x9000 + i));
        vm.stopPrank();
        vm.warp(block.timestamp + 13);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok);
        console2.log("S4 swap with 9 minters reverted; data:");
        console2.logBytes(e);
        modifyLiquidityRouter.modifyLiquidity(k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: -1e17, salt: 0}), ZERO_BYTES);
        modifyLiquidityRouter.modifyLiquidity(k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: 0, salt: 0}), ZERO_BYTES);
        console2.log("S4 removal (-1e17) and zero-delta succeeded with 9 minters");
    }

    /// A single (low-privilege) minter can pause the pool by renouncing its own role.
    function test_S5_singleMinterRenounce_pausesSwaps() public {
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
