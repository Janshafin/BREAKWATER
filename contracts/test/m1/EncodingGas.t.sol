// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {FingerprintEncoding as FE} from "../../src/lib/FingerprintEncoding.sol";

/// @notice M1 performance baseline for the pure encoding functions the hook's swap path will call (F1/F2 set hash
///         with insertion sort, F4 U2 tuple, swapHash). Methodology: `gasleft()` delta around one internal call,
///         solc 0.8.26, optimizer 1,000,000 runs, via_ir off; includes memory expansion, excludes the external reads
///         (BoundedCall, M3) that dominate the real swap-path cost. Bounds are regression guards (about 2x measured),
///         not targets; the real budget (Plan v3 / FI §8: <=105k swap overhead without F3/F9) is measured at M3/M4
///         against the hookless twin pool.
contract EncodingGasTest is Test {
    function _set(uint256 n, bool descending) internal pure returns (address[] memory a) {
        a = new address[](n);
        for (uint256 i; i < n; ++i) {
            a[i] = address(uint160(descending ? (0x1000 + n - i) : (0x1000 + i)));
        }
    }

    function _measureSet(uint256 n, bool descending) internal view returns (uint256 used) {
        address[] memory a = _set(n, descending);
        uint256 g = gasleft();
        FE.hashF1Admins(a);
        used = g - gasleft();
    }

    function test_gas_setHash() public {
        uint256 s3 = _measureSet(3, false);
        uint256 s8 = _measureSet(8, false);
        uint256 w8 = _measureSet(8, true); // insertion-sort worst case at MAX_ROLE_MEMBERS
        emit log_named_uint("hashF1Admins n=3 sorted", s3);
        emit log_named_uint("hashF1Admins n=8 sorted", s8);
        emit log_named_uint("hashF1Admins n=8 reverse (worst)", w8);
        assertLt(w8, 20_000, "8-member worst-case set hash regressed");
    }

    function test_gas_f4U2_and_swapHash() public {
        uint256 g = gasleft();
        bytes32 f4 = FE.hashF4U2(bytes32(uint256(1)), address(2), address(3), address(4), address(5));
        uint256 f4Gas = g - gasleft();

        bytes32[7] memory fh;
        fh[1] = keccak256("a");
        fh[2] = keccak256("b");
        fh[4] = f4;
        uint32[] memory eids = new uint32[](0);
        g = gasleft();
        FE.swapHash(fh, eids);
        uint256 swapGas = g - gasleft();

        emit log_named_uint("hashF4U2", f4Gas);
        emit log_named_uint("swapHash (eids = [])", swapGas);
        assertLt(f4Gas, 3_000, "F4 U2 hash regressed");
        assertLt(swapGas, 5_000, "swapHash regressed");
    }
}
