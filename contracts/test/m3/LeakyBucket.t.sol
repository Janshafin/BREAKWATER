// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {LeakyBucket} from "src/lib/LeakyBucket.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";

/// @dev External wrapper so reverts from the library can be asserted.
contract LeakyBucketHarness {
    function init(uint256 supply, uint256 ts) external pure returns (uint256) {
        return LeakyBucket.init(supply, ts);
    }

    function observe(uint256 word, uint256 supply, uint256 cap, uint256 window, uint256 ts)
        external
        pure
        returns (bool, uint256, uint256)
    {
        return LeakyBucket.observe(word, supply, cap, window, ts);
    }
}

/// @title LeakyBucket (F7) unit and fuzz tests (M3)
/// @notice Properties of docs/interfaces.md §11 F7 (P17 + P23) and pending assumption A-H2.
contract LeakyBucketTest is Test {
    uint256 internal constant CAP_LIMIT = 1 << 96; // V14
    uint256 internal constant SUPPLY_LIMIT = 1 << 127; // C7

    LeakyBucketHarness internal h;

    function setUp() public {
        h = new LeakyBucketHarness();
    }

    function _bounds(uint256 cap, uint256 window) internal pure returns (uint256, uint256) {
        return (bound(cap, 0, CAP_LIMIT - 1), bound(window, 1, 365 days));
    }

    // ------------------------------------------------------------------ packing
    function testFuzz_initPacksCheckpointAndEmptyLevel(uint256 supply, uint32 ts) public pure {
        supply = bound(supply, 0, SUPPLY_LIMIT - 1);
        uint256 w = LeakyBucket.init(supply, ts);
        assertEq(w >> 255, 1, "marker");
        assertEq(LeakyBucket.checkpoint(w), supply);
        assertEq(LeakyBucket.level(w), 0);
        assertEq(uint32(w), ts);
    }

    function testFuzz_supplyAtOrAboveTwoPow127IsFieldUnreadable7(uint256 supply, uint256 cap, uint256 window) public {
        supply = bound(supply, SUPPLY_LIMIT, type(uint256).max);
        (cap, window) = _bounds(cap, window);
        bytes memory err = abi.encodeWithSelector(IBreakwaterHook.FieldUnreadable.selector, uint8(7));
        vm.expectRevert(err);
        h.init(supply, 1);
        uint256 w = LeakyBucket.init(0, 1);
        vm.expectRevert(err);
        h.observe(w, supply, cap, window, 2);
    }

    // ------------------------------------------------------------------ one observation
    /// A fresh bucket accepts a movement d iff d <= cap, whatever the elapsed time (nothing is banked), and
    /// reports minted == d (A-H2: the full movement, not the excess).
    function testFuzz_freshBucketAcceptsExactlyCapAtAnyTime(
        uint256 supply,
        uint256 d,
        uint256 cap,
        uint256 window,
        uint32 t0,
        uint32 dt
    ) public pure {
        (cap, window) = _bounds(cap, window);
        supply = bound(supply, 0, SUPPLY_LIMIT - 1);
        d = bound(d, 0, SUPPLY_LIMIT - 1 - supply);
        uint256 w = LeakyBucket.init(supply, t0);
        (bool ok, uint256 minted, uint256 nw) = LeakyBucket.observe(w, supply + d, cap, window, uint256(t0) + dt);
        assertEq(ok, d <= cap);
        assertEq(minted, d);
        if (ok) {
            assertEq(LeakyBucket.checkpoint(nw), supply + d);
            assertEq(LeakyBucket.level(nw), d);
        } else {
            assertEq(nw, w, "a failed observation returns the old word");
        }
    }

    /// No movement on an empty bucket leaves the word bit-identical (no SSTORE on the common swap path).
    function testFuzz_noMovementOnEmptyBucketKeepsTheWord(uint256 supply, uint256 cap, uint256 window, uint32 dt)
        public
        pure
    {
        (cap, window) = _bounds(cap, window);
        supply = bound(supply, 0, SUPPLY_LIMIT - 1);
        uint256 w = LeakyBucket.init(supply, 1000);
        (bool ok, uint256 minted, uint256 nw) = LeakyBucket.observe(w, supply, cap, window, uint256(1000) + dt);
        assertTrue(ok);
        assertEq(minted, 0);
        assertEq(nw, w);
    }

    /// A burn lowers the checkpoint and never lowers the level, so burn-then-mint is still counted.
    function testFuzz_burnLowersCheckpointOnly(uint256 supply, uint256 burn, uint256 cap, uint256 window) public pure {
        (cap, window) = _bounds(cap, window);
        cap = bound(cap, 1, CAP_LIMIT - 1);
        supply = bound(supply, cap, SUPPLY_LIMIT - 1);
        burn = bound(burn, 1, cap);
        uint256 w = LeakyBucket.init(supply - cap, 0);
        (bool ok,, uint256 w1) = LeakyBucket.observe(w, supply, cap, window, 0); // fill to cap
        assertTrue(ok);
        (ok,, w1) = LeakyBucket.observe(w1, supply - burn, cap, window, 0);
        assertTrue(ok);
        assertEq(LeakyBucket.checkpoint(w1), supply - burn);
        assertEq(LeakyBucket.level(w1), cap);
        (ok,,) = LeakyBucket.observe(w1, supply, cap, window, 0); // re-mint the burned amount in the same second
        assertFalse(ok, "burn-then-mint must still count");
    }

    // ------------------------------------------------------------------ leak
    /// A full bucket drains in exactly one window: at window - 1 s it still blocks one more unit (when the rate
    /// leaks less than a unit per second it blocks more), at window it accepts cap again.
    function testFuzz_fullBucketDrainsInOneWindow(uint256 cap, uint256 window) public pure {
        cap = bound(cap, 1, CAP_LIMIT - 1);
        window = bound(window, 1, 365 days);
        uint256 w = LeakyBucket.init(0, 0);
        (bool ok,, uint256 w1) = LeakyBucket.observe(w, cap, cap, window, 0);
        assertTrue(ok);
        (ok,,) = LeakyBucket.observe(w1, cap + 1, cap, window, 0);
        assertFalse(ok, "full bucket accepts nothing in the same second");
        (ok,,) = LeakyBucket.observe(w1, 2 * cap, cap, window, window);
        assertTrue(ok, "after one window the bucket accepts cap again");
    }

    /// Rate bound over a fuzzed sequence: the accepted net increase over [0, T] never exceeds cap + cap*T/window.
    function testFuzz_acceptedIncreaseIsRateBounded(uint256 cap, uint256 window, uint256[6] memory steps) public pure {
        cap = bound(cap, 1, CAP_LIMIT - 1);
        window = bound(window, 1, 30 days);
        uint256 w = LeakyBucket.init(0, 0);
        uint256 t;
        uint256 supply;
        for (uint256 i; i < steps.length; ++i) {
            t += bound(steps[i] >> 128, 0, 2 * window);
            uint256 d = bound(uint128(steps[i]), 0, 2 * cap);
            (bool ok,, uint256 nw) = LeakyBucket.observe(w, supply + d, cap, window, t);
            if (ok) {
                w = nw;
                supply += d;
            }
        }
        assertLe(supply, cap + cap * t / window, "accepted increase exceeds the rate bound");
    }

    /// Partial leak: level L, after e seconds the carry is L - floor(e*cap/window) (floored at 0).
    function testFuzz_partialLeakIsLinear(uint256 cap, uint256 window, uint256 fill, uint32 e) public pure {
        cap = bound(cap, 1, CAP_LIMIT - 1);
        window = bound(window, 1, 365 days);
        fill = bound(fill, 1, cap);
        uint256 w = LeakyBucket.init(0, 5);
        (bool ok,, uint256 w1) = LeakyBucket.observe(w, fill, cap, window, 5);
        assertTrue(ok);
        (bool ok2, uint256 minted,) = LeakyBucket.observe(w1, fill, cap, window, uint256(5) + e);
        assertTrue(ok2);
        uint256 leak = uint256(e) * cap / window;
        assertEq(minted, fill > leak ? fill - leak : 0);
    }

    /// A cap that breaks V14 is refused instead of silently truncating the 96-bit level (found by the rate-bound fuzz
    /// test while its bound still allowed caps up to 1e30).
    function testFuzz_capAtOrAboveTwoPow96IsInvalidSpec(uint256 cap) public {
        cap = bound(cap, CAP_LIMIT, type(uint256).max);
        uint256 w = LeakyBucket.init(0, 0);
        vm.expectRevert(IBreakwaterHook.InvalidSpec.selector);
        h.observe(w, 1, cap, 3600, 1);
    }

    /// velocityCap == 0 (fixed-supply token): any increase is refused, a zero movement passes.
    function test_zeroCapRefusesAnyMint() public pure {
        uint256 w = LeakyBucket.init(100, 0);
        (bool ok,,) = LeakyBucket.observe(w, 100, 0, 3600, 10_000);
        assertTrue(ok);
        (ok,,) = LeakyBucket.observe(w, 101, 0, 3600, 10_000);
        assertFalse(ok);
    }

    /// The uint32 timestamp wraps correctly across 2^32.
    function test_timestampWrapAcross2Pow32() public pure {
        uint256 cap = 3600;
        uint256 t0 = (1 << 32) - 10;
        uint256 w = LeakyBucket.init(0, t0);
        (bool ok,, uint256 w1) = LeakyBucket.observe(w, cap, cap, 3600, t0);
        assertTrue(ok);
        (bool ok2, uint256 minted,) = LeakyBucket.observe(w1, cap, cap, 3600, t0 + 20); // crosses 2^32
        assertTrue(ok2);
        assertEq(minted, cap - 20);
    }
}
