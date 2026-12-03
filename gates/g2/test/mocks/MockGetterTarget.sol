// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockGetterTarget
/// @notice MOCK: not ENSv2. Hostile getter used to probe `G2BoundedCall` directly (sizes, loops, bombs, writes).
contract MockGetterTarget {
    uint256 public writes;

    /// @notice Returns `payload` verbatim as the whole returndata.
    function returnRaw(bytes calldata payload) external pure {
        bytes memory p = payload;
        assembly {
            return(add(p, 0x20), mload(p))
        }
    }

    /// @notice Returns `n` zero bytes (memory expansion is paid by this callee).
    function returnBytes(uint256 n) external pure {
        assembly {
            return(0x00, n)
        }
    }

    /// @notice Reverts with `n` zero bytes of revert data.
    function revertBytes(uint256 n) external pure {
        assembly {
            revert(0x00, n)
        }
    }

    /// @notice Never returns.
    function loopForever() external pure {
        assembly {
            for {} 1 {} {}
        }
    }

    /// @notice Burns about `amount` gas, then returns one word.
    function burnThenWord(uint256 amount) external view returns (bytes32) {
        uint256 start = gasleft();
        while (start - gasleft() < amount) {}
        return keccak256("burned");
    }

    /// @notice Writes state: must fail under STATICCALL.
    function writeState() external returns (uint256) {
        return ++writes;
    }
}
