// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IBreakwaterHook} from "../interfaces/IBreakwaterHook.sol";
import {FieldIds} from "./FieldIds.sol";

/// @title LeakyBucket
/// @notice Field F7: bounds the NET `totalSupply` increase between observations (a swap or a poke) to `cap` per
///         `window` (docs/interfaces.md §11 F7, P17 + P23; pending assumption A-H2).
/// @dev    One storage word, packed:
///         bit 255 marker (always 1, so the word is never zero after deploy) | bits 128..254 checkpoint supply (127)
///         | bits 32..127 level (96) | bits 0..31 timestamp of the last fill (32).
///         - The level leaks at `cap / window` per second and never goes below zero, so unused allowance is never
///           banked (MUST-1.9). After a full window an empty bucket accepts exactly `cap`.
///         - A supply increase since the checkpoint adds to the level; a decrease lowers the checkpoint and does not
///           lower the level (conservative: burn-then-mint is counted).
///         - `minted` in `VelocityExceeded(minted, cap)` is the full level the observation would leave (the leaked
///           carry plus the movement since the checkpoint), not the excess over `cap` (A-H2). With an empty carry it
///           is exactly the movement since the checkpoint.
///         - Widths: `cap < 2^96` (V14; `observe` reverts `InvalidSpec()` otherwise) and `supply < 2^127`
///           (C7: `FieldUnreadable(7)`).
///         - The timestamp is meaningful only while the level is non-zero. An empty bucket keeps its old timestamp,
///           so an observation with no supply movement leaves the word unchanged (no SSTORE).
///         - Timestamps are stored modulo 2^32 (valid until 2106).
library LeakyBucket {
    uint256 internal constant MARKER = 1 << 255;
    uint256 internal constant SUPPLY_LIMIT = 1 << 127;
    uint256 internal constant LEVEL_MASK = (1 << 96) - 1;
    uint256 internal constant SUPPLY_MASK = (1 << 127) - 1;

    /// @notice A fresh bucket: checkpoint = `supply`, level 0. Reverts `FieldUnreadable(7)` if `supply >= 2^127`.
    function init(uint256 supply, uint256 timestamp) internal pure returns (uint256 word) {
        if (supply >= SUPPLY_LIMIT) revert IBreakwaterHook.FieldUnreadable(FieldIds.F7);
        return MARKER | (supply << 128) | uint256(uint32(timestamp));
    }

    /// @notice The checkpoint supply stored in `word`.
    function checkpoint(uint256 word) internal pure returns (uint256) {
        return (word >> 128) & SUPPLY_MASK;
    }

    /// @notice The stored (not yet leaked) level in `word`.
    function level(uint256 word) internal pure returns (uint256) {
        return (word >> 32) & LEVEL_MASK;
    }

    /// @notice Applies one observation of `supply` at `timestamp`.
    /// @param  word      The stored bucket.
    /// @param  supply    Live `totalSupply`.
    /// @param  cap       `velocityCap` (< 2^96).
    /// @param  window    `velocityWindow` (> 0).
    /// @param  timestamp `block.timestamp`.
    /// @return ok        True iff the new level is within `cap`.
    /// @return minted    The new level (leaked carry + movement since the checkpoint).
    /// @return newWord   The word to store when `ok` (equal to `word` when nothing moved and the bucket is empty).
    function observe(uint256 word, uint256 supply, uint256 cap, uint256 window, uint256 timestamp)
        internal
        pure
        returns (bool ok, uint256 minted, uint256 newWord)
    {
        if (supply >= SUPPLY_LIMIT) revert IBreakwaterHook.FieldUnreadable(FieldIds.F7);
        // V14 is checked by the constructor; checked again here so a wider cap can never truncate the level field.
        if (cap > LEVEL_MASK) revert IBreakwaterHook.InvalidSpec();
        uint256 last = (word >> 128) & SUPPLY_MASK;
        uint256 carry = (word >> 32) & LEVEL_MASK;
        uint32 ts = uint32(word);
        if (carry != 0) {
            // uint32 arithmetic wraps on purpose: the elapsed time is correct modulo 2^32.
            uint256 elapsed;
            unchecked {
                elapsed = uint32(uint32(timestamp) - ts);
            }
            uint256 leak = elapsed * cap / window; // elapsed < 2^32, cap < 2^96: no overflow
            carry = carry > leak ? carry - leak : 0;
        }
        minted = carry + (supply > last ? supply - last : 0); // both < 2^127: no overflow
        if (minted > cap) return (false, minted, word);
        ok = true;
        // minted <= cap < 2^96, so the level fits its field.
        newWord = MARKER | (supply << 128) | (minted << 32) | uint256(minted == 0 ? ts : uint32(timestamp));
    }
}
