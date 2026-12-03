// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockGetters — hostile and well-behaved getters for the BoundedCall suite (BUILD_PLAN Step 8, B1–B4)
contract MockGetters {
    uint256 public counter;

    /// @notice B1: never returns (burns every unit of gas it is given).
    function loopForever() external pure returns (uint256) {
        assembly {
            for {} 1 {} {}
        }
        return 0;
    }

    /// @notice B2: returns `n` zero bytes; the callee pays the memory expansion (≈2.2M gas for 1 MB).
    function returnBytes(uint256 n) external pure {
        assembly {
            return(0, n)
        }
    }

    /// @notice Returns `data` verbatim as raw returndata (no ABI wrapping) — exact-size and dirty-word probes.
    function returnRaw(bytes calldata data) external pure {
        assembly {
            let p := mload(0x40)
            calldatacopy(p, data.offset, data.length)
            return(p, data.length)
        }
    }

    /// @notice B3: plain revert.
    function alwaysReverts() external pure returns (uint256) {
        revert("MockGetters: getter reverted");
    }

    /// @notice Revert-data bomb: reverts with `n` zero bytes.
    function revertBytes(uint256 n) external pure {
        assembly {
            revert(0, n)
        }
    }

    /// @notice Burns at least `amount` gas, then returns 1 (proves the gas cap is a parameter, not a constant).
    function burnGas(uint256 amount) external view returns (uint256) {
        uint256 start = gasleft();
        while (start - gasleft() < amount) {}
        return 1;
    }

    /// @notice Writes state: must fail under STATICCALL.
    function writeState() external returns (uint256) {
        counter += 1;
        return counter;
    }
}
