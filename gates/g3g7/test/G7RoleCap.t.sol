// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// SPIKE / GATE CODE (M2 gate G7). Decision P13 (jan 2026-12-03): admins + minters <= 10 in total.
// Inherits G7GasRevisedTest for its fixtures (settings 1+2, 1+8 = 9, 2+8 = 10). ALWAYS run with
// `--match-test test_Cap` (gates/run-gates.sh does), or the inherited matrix runs again here.

import {console2} from "forge-std/Test.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {IBreakwaterHook} from "bw/interfaces/IBreakwaterHook.sol";
import {G7StubHook} from "../src/G7StubHook.sol";
import {G7GasRevisedTest, G7MockTokenERC20} from "./G7GasRevised.t.sol";

interface IG7Roles {
    function grantRole(bytes32, address) external;
}

contract G7RoleCapTest is G7GasRevisedTest {
    bytes32 internal constant MINTER = keccak256("MINTER_ROLE");

    function _members(uint256 nA, uint256 nM, uint256 tag)
        internal
        pure
        returns (address[] memory a, address[] memory m)
    {
        a = new address[](nA);
        m = new address[](nM);
        for (uint256 i; i < nA; ++i) {
            a[i] = address(uint160(0xE000 + 0x100 * tag + i));
        }
        for (uint256 i; i < nM; ++i) {
            m[i] = address(uint160(0xF000 + 0x100 * tag + i));
        }
    }

    /// A fresh non-proxy (U0) token and a MVP_U0 stub hook on it, NOT pinned yet.
    function _freshU0Hook(uint256 nA, uint256 nM, uint256 tag) internal returns (G7StubHook hook, address token) {
        (address[] memory a, address[] memory m) = _members(nA, nM, tag);
        G7MockTokenERC20 t = new G7MockTokenERC20();
        t.init(a, m, address(this), address(0xC1), address(0xC2));
        token = address(t);
        salt += 1;
        address at = address((salt << 144) | FLAGS3);
        deployCodeTo(
            "G7StubHook.sol:G7StubHook",
            abi.encode(
                manager, G7StubHook.Config.MVP_U0, token, address(pa), address(safe), address(ep), address(0xC1),
                address(0xC2), 30101, 30184
            ),
            at
        );
        hook = G7StubHook(at);
    }

    function _trySwap(PoolKey memory k) internal returns (bool ok, bytes memory err) {
        try swapRouter.swap(
            k,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        ) {
            ok = true;
        } catch (bytes memory e) {
            err = e;
        }
    }

    function _contains(bytes memory hay, bytes memory needle) internal pure returns (bool) {
        if (needle.length > hay.length) return false;
        for (uint256 i; i + needle.length <= hay.length; ++i) {
            bool hit = true;
            for (uint256 j; j < needle.length; ++j) {
                if (hay[i + j] != needle[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit) return true;
        }
        return false;
    }

    /// 9 and 10 members (fixtures m = 1, 2): accepted at deploy (pin() ran in setUp) and swaps succeed, on both paths.
    function test_Cap_9and10MembersAccepted_swapsSucceed() public {
        vm.warp(block.timestamp + 12);
        for (uint256 m = 1; m < NM; ++m) {
            assertEq(ADMINS[m] + MINTERS[m], m == 1 ? 9 : 10);
            for (uint256 p; p < 2; ++p) {
                (bool ok, bytes memory e) = _trySwap(pools[_id(m, p == 1, G7StubHook.Config.MVP_U0)]);
                if (!ok) console2.logBytes(e);
                assertTrue(ok, "swap at 9/10 members succeeds");
            }
        }
    }

    /// 1 admin + 9 minters = 10: a single role may hold 9 as long as the TOTAL is within the cap.
    function test_Cap_1plus9Accepted() public {
        (G7StubHook hook, address token) = _freshU0Hook(1, 9, 1);
        hook.pin();
        (Currency a, Currency b) = _sorted(token, Currency.unwrap(currency1));
        G7MockTokenERC20(token).approve(address(swapRouter), type(uint256).max);
        G7MockTokenERC20(token).approve(address(modifyLiquidityRouter), type(uint256).max);
        (PoolKey memory k,) = initPoolAndAddLiquidity(a, b, IHooks(address(hook)), 3000, SQRT_PRICE_1_1);
        vm.warp(block.timestamp + 12);
        (bool ok,) = _trySwap(k);
        assertTrue(ok, "1+9 swap succeeds");
    }

    /// 11 members are refused at deploy (pin() = what the constructor would read): 2+9 and 1+10.
    function test_Cap_11MembersRefusedAtDeploy() public {
        (G7StubHook h1,) = _freshU0Hook(2, 9, 2);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(2)));
        h1.pin();
        (G7StubHook h2,) = _freshU0Hook(1, 10, 3);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(2)));
        h2.pin();
    }

    /// Grown from 10 to 11 after deploy (the token's own admin grants one more minter): every swap reverts
    /// FieldUnreadable(2) (fail-closed), and LP removal still succeeds because removal never calls the hook.
    function test_Cap_grownTo11_swapsRevert_removalStillWorks() public {
        uint256 m = 2; // 2 + 8 = 10
        PoolKey memory k = pools[_id(m, false, G7StubHook.Config.MVP_U0)];
        address admin0 = address(uint160(0xA000 + 0x100 * m)); // first admin of setting m (see setUp)
        vm.prank(admin0);
        IG7Roles(tokensU0[m]).grantRole(MINTER, address(0xF11));
        vm.warp(block.timestamp + 12);
        (bool ok, bytes memory e) = _trySwap(k);
        assertFalse(ok, "swap at 11 members reverts");
        assertTrue(_contains(e, abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(2))), "FieldUnreadable(2)");
        modifyLiquidityRouter.modifyLiquidity(
            k, ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: -1e17, salt: 0}), ZERO_BYTES
        );
        console2.log("G7 cap: removal succeeded at 11 members");
    }

    /// Reviewer 2 (ported): boundaries per role. 10+0 and 0+10 are accepted; 10+1 and 0+11 are refused with F2.
    function test_Cap_R2_singleRoleBoundaries() public {
        (G7StubHook a,) = _freshU0Hook(10, 0, 8);
        a.pin();
        (G7StubHook b,) = _freshU0Hook(0, 10, 9);
        b.pin();
        (G7StubHook c,) = _freshU0Hook(10, 1, 10);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(2)));
        c.pin();
        (G7StubHook d,) = _freshU0Hook(0, 11, 11);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(2)));
        d.pin();
    }

    /// Reviewer 2 finding R2-4 (documented, not changed): 11 ADMINS are refused with FieldUnreadable(1), because the
    /// per-role bound in G7Read.roleMembers trips on F1 before the total check. Above the cap the error is therefore
    /// FieldUnreadable(1) or (2); both fail closed.
    function test_Cap_R2_4_elevenAdminsRefusedWithF1() public {
        (G7StubHook h,) = _freshU0Hook(11, 0, 7);
        vm.expectRevert(abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(1)));
        h.pin();
    }
}
