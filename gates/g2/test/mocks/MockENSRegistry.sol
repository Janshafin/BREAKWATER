// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MockENSRegistry
/// @notice MOCK: not ENSv2. ENSv2-shaped registry (`getSubregistry(string)`, `getResolver(string)`, labels are
///         strings, not labelhashes) with hostile modes for gate G2. An expired label returns address(0) for both
///         getters (A-MR1). Results from this mock never count toward a live gate.
contract MockENSRegistry {
    enum Mode {
        NORMAL, // stored answer
        REVERT, // revert("MockENSRegistry: down")
        LOOP, // never returns (burns the whole gas cap)
        DIRTY, // a 32-byte word with bit 160 set (not a clean address)
        SHORT, // 31 bytes
        LONG, // 64 bytes (address word + one extra word)
        RETURN_BOMB // `bombSize` bytes of returndata
    }

    Mode public mode;
    uint256 public bombSize;
    uint256 public burn; // gas burned before an honest (NORMAL) answer
    mapping(bytes32 => address) internal _subregistry;
    mapping(bytes32 => address) internal _resolver;
    mapping(bytes32 => bool) public expired;

    function setMode(Mode m) external {
        mode = m;
    }

    function setBombSize(uint256 n) external {
        bombSize = n;
    }

    function setBurn(uint256 b) external {
        burn = b;
    }

    function setSubregistry(string calldata label, address registry) external {
        _subregistry[keccak256(bytes(label))] = registry;
    }

    function setResolver(string calldata label, address resolver) external {
        _resolver[keccak256(bytes(label))] = resolver;
    }

    function setExpired(string calldata label, bool isExpired) external {
        expired[keccak256(bytes(label))] = isExpired;
    }

    function getSubregistry(string calldata label) external view returns (address) {
        _hostile();
        bytes32 h = keccak256(bytes(label));
        return expired[h] ? address(0) : _subregistry[h];
    }

    function getResolver(string calldata label) external view returns (address) {
        _hostile();
        bytes32 h = keccak256(bytes(label));
        return expired[h] ? address(0) : _resolver[h];
    }

    function _hostile() internal view {
        Mode m = mode;
        if (m == Mode.NORMAL) {
            uint256 b = burn;
            if (b != 0) {
                uint256 start = gasleft();
                while (start - gasleft() < b) {}
            }
            return;
        }
        if (m == Mode.REVERT) revert("MockENSRegistry: down");
        if (m == Mode.LOOP) {
            assembly {
                for {} 1 {} {}
            }
        }
        if (m == Mode.DIRTY) {
            assembly {
                mstore(0x00, or(shl(160, 1), 0xbeef))
                return(0x00, 0x20)
            }
        }
        if (m == Mode.SHORT) {
            assembly {
                mstore(0x00, 0xbeef)
                return(0x00, 31)
            }
        }
        if (m == Mode.LONG) {
            assembly {
                mstore(0x00, 0xbeef)
                mstore(0x20, 0)
                return(0x00, 0x40)
            }
        }
        uint256 n = bombSize;
        assembly {
            return(0x00, n)
        }
    }
}
