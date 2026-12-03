// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {FieldIds} from "../../src/lib/FieldIds.sol";
import {FingerprintEncoding} from "../../src/lib/FingerprintEncoding.sol";

/// @dev External wrapper so reverts happen one call-depth below the test (vm.expectRevert needs that).
contract FingerprintEncodingHarness {
    function hashF6(
        uint32[] memory eids,
        address[] memory recvLib,
        bool[] memory isDefault,
        address[] memory timeoutLib,
        uint256[] memory expiry
    ) external pure returns (bytes32) {
        return FingerprintEncoding.hashF6(eids, recvLib, isDefault, timeoutLib, expiry);
    }
}

/// @notice Unit + fuzz tests for `src/lib/FingerprintEncoding.sol` (docs/interfaces.md §3–§4) that do not need
///         `packages/fingerprint/vectors.json`.
/// @dev    Every hard-coded hash literal below was produced by Foundry `cast` 1.9.0 (`cast abi-encode` with the
///         parameter list as a tuple and no selector, then `cast keccak`). The exact commands are in the comments
///         ("cast oracle literals" block); they are runnable as written.
contract FingerprintEncodingTest is Test {
    // ------------------------------------------------------------------ fixtures
    address internal constant A1 = 0x1111111111111111111111111111111111111111;
    address internal constant A2 = 0x2222222222222222222222222222222222222222;
    address internal constant A3 = 0x3333333333333333333333333333333333333333;
    address internal constant A4 = 0x4444444444444444444444444444444444444444;
    address internal constant A5 = 0x5555555555555555555555555555555555555555;
    address internal constant A6 = 0x6666666666666666666666666666666666666666;
    address internal constant A7 = 0x7777777777777777777777777777777777777777;
    address internal constant A8 = 0x8888888888888888888888888888888888888888;
    bytes32 internal constant B1 = 0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;
    bytes32 internal constant B2 = 0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb;
    bytes32 internal constant B3 = 0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc;
    bytes32 internal constant ENS_NODE = 0x9999999999999999999999999999999999999999999999999999999999999999;

    // ------------------------------------------------------------------ cast oracle literals
    // Reproduce with bash + cast 1.9.0: comment lines starting with `$ ` are exact commands (a trailing `\` continues
    // onto the next comment line). Run these variable assignments first:
    // $ MAX=115792089237316195423570985008687907853269984665640564039457584007913129639935
    // $ A1=0x1111111111111111111111111111111111111111; A2=0x2222222222222222222222222222222222222222
    // $ A3=0x3333333333333333333333333333333333333333; A4=0x4444444444444444444444444444444444444444
    // $ A5=0x5555555555555555555555555555555555555555; A6=0x6666666666666666666666666666666666666666
    // $ A7=0x7777777777777777777777777777777777777777; A8=0x8888888888888888888888888888888888888888
    // $ C1=0x0000000000000000000000000000000000000001; CB=0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
    // $ CF=0xffffffffffffffffffffffffffffffffffffffff; ZA=0x0000000000000000000000000000000000000000
    // $ B1=0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    // $ B2=0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
    // $ B3=0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc
    // $ N=0x9999999999999999999999999999999999999999999999999999999999999999
    // $ Z=0x0000000000000000000000000000000000000000000000000000000000000000
    // $ W1=0x0000000000000000000000000000000000000000000000000000000000000001
    // $ W3=0x0000000000000000000000000000000000000000000000000000000000000003
    // $ W7=0x0000000000000000000000000000000000000000000000000000000000000007
    // $ MKH=$(cast keccak 'breakwater.manifest')
    // $ SIG_A='f(uint256,address,address,address,address,uint32[],address,address,uint64,uint64,uint64,uint8,uint8,'
    // $ SIG_B='bytes32[3],address[],uint256[],uint64,uint256,uint64,uint24,uint64,uint64,uint24,uint24,uint64,'
    // $ SIG_C='bytes32,bytes32,uint256,uint16)'
    // $ SIG="$SIG_A$SIG_B$SIG_C"   # the flat 29-parameter specHash list of docs §4

    /// @dev $ cast keccak $(cast abi-encode 'f(address[])' '[]')
    bytes32 internal constant CAST_EMPTY_ADDRESS_ARRAY =
        0x569e75fc77c1a856f6daaf9e69d8a9566ca34aa47f9133711ce065a571af0cfd;
    /// @dev $ cast keccak $(cast abi-encode 'f(uint256)' $MAX)
    bytes32 internal constant CAST_F0_MAX = 0xa9c584056064687e149968cbab758a3376d22aedc6a55823d1b3ecbee81b8fb9;
    /// @dev Sorted input:
    ///      $ cast keccak $(cast abi-encode 'f(address[])' "[$C1,$CB,$CF]")
    bytes32 internal constant CAST_F1_ADMINS_SORTED =
        0x3b6f0015f503561ce75e1d5d3b7bbe86e1bf18d2d96f3f452ee5dc32fa8fea9a;
    /// @dev Sorted owners and modules:
    ///      $ cast keccak $(cast abi-encode 'f(bytes32,address[],uint256,address[],address,address,address)' \
    ///        $B1 "[$A1,$A2,$A3]" 2 "[$A4,$A5]" $A6 $A7 $A8)
    bytes32 internal constant CAST_F3 = 0xe3914c6387acd6f23491b3bbb91567b22469c7a9824373a1551580429cfaf532;
    /// @dev $ cast keccak $(cast abi-encode 'f(bytes32,address,address,address,address)' $B1 $A1 $A2 $A3 $A4)
    bytes32 internal constant CAST_F4U2 = 0x9c431a97d0f06100e8b757045b8b8132a81bd9d9531305346d946fca2e627517;
    /// @dev $ cast keccak $(cast abi-encode 'f(uint32[],address[],bool[],address[],uint256[])' '[1,4294967295]' \
    ///        "[$A1,$A2]" '[true,false]' "[$A3,$A4]" "[0,$MAX]")
    bytes32 internal constant CAST_F6 = 0x0b59fbf041c68f4f53e5b6a8f97bd63e03124a37cba2d57b0a3e01dcff19709d;
    /// @dev Empty bytes and 33-byte bytes:
    ///      $ cast keccak $(cast abi-encode 'f(uint32,address,bytes,address,bytes)' 30101 $A1 0x $A2 \
    ///        0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20)
    bytes32 internal constant CAST_T1_ENTRY = 0x485205d5f0e8914d088a54e93d27263588cfff2586ce3391d15e75794b44ca32;
    /// @dev The MVP constant tripHash (all trip fields masked, eids = []):
    ///      $ cast keccak $(cast abi-encode 'f(uint256,bytes32,bytes32,bytes32,uint32[])' 2 $Z $Z $Z '[]')
    bytes32 internal constant CAST_TRIP_MVP = 0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf;
    /// @dev $ cast keccak $(cast abi-encode 'f(uint256,bytes32,bytes32,bytes32,bytes32,bytes32,bytes32,bytes32,uint32[])' \
    ///        2 $W1 $Z $W3 $Z $B1 $Z $W7 '[7,9]')
    bytes32 internal constant CAST_SWAP = 0x6a1692432dcdd0c86eb9492cc9d2164df4354e486b9d080f866d12c26f29225e;
    /// @dev $ cast keccak $(cast abi-encode "$SIG" 11155111 $A1 $A2 $A3 $A4 '[30101,4294967295]' $A5 $A6 300 720 150 1 2 \
    ///        "[$B1,$B2,$B3]" "[$A7]" "[$MAX]" 86400 1000000000000000000000000 3600 8388607 18446744073709551615 \
    ///        300 3000 10000 600 $N $MKH 2 63)
    bytes32 internal constant CAST_SPEC_FULL = 0x9a5a3cd91b39a7d68ac7ccf2af1ac80da66eb00530832c04ad4c9a92f5616638;
    /// @dev $ cast keccak $(cast abi-encode "$SIG" 11155111 $A1 $A2 $ZA $ZA '[]' $ZA $A6 300 720 150 0 2 \
    ///        "[$B1,$B2,$Z]" '[]' '[]' 0 1000000000000000000000000 3600 0 0 300 3000 0 0 $N $MKH 2 5)
    bytes32 internal constant CAST_SPEC_MVP = 0x9bd9b6702c9ca8decf82d293e86337b021973b5729dc241a5240c62320f2af78;

    FingerprintEncodingHarness internal harness;

    function setUp() public {
        harness = new FingerprintEncodingHarness();
    }

    // ------------------------------------------------------------------ masked vs empty (docs §3 general rules)

    function test_emptySetHashIsNonZeroAndCanonical() public pure {
        address[] memory empty = new address[](0);
        bytes32 h = FingerprintEncoding.hashF2(empty);
        assertEq(h, keccak256(abi.encode(new address[](0))));
        assertEq(h, CAST_EMPTY_ADDRESS_ARRAY);
        assertEq(FingerprintEncoding.hashF1Admins(empty), h);
        // masked == bytes32(0) is always distinguishable from a present empty set
        assertTrue(h != bytes32(0));
    }

    // ------------------------------------------------------------------ cast oracle spot checks

    function test_cast_hashF0Max() public pure {
        assertEq(FingerprintEncoding.hashF0(type(uint256).max), CAST_F0_MAX);
    }

    /// @dev Unsorted input must hash like the sorted cast input, and the caller's array must stay unsorted.
    function test_cast_hashF1AdminsSortsCopy() public pure {
        address[] memory admins = new address[](3);
        admins[0] = 0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF;
        admins[1] = address(1);
        admins[2] = 0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB;
        assertEq(FingerprintEncoding.hashF1Admins(admins), CAST_F1_ADMINS_SORTED);
        assertEq(FingerprintEncoding.hashF2(admins), CAST_F1_ADMINS_SORTED);
        assertEq(admins[0], 0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF);
        assertEq(admins[1], address(1));
        assertEq(admins[2], 0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB);
    }

    function test_cast_hashF3SortsOwnersAndModules() public pure {
        address[] memory owners = new address[](3);
        (owners[0], owners[1], owners[2]) = (A3, A1, A2);
        address[] memory modules = new address[](2);
        (modules[0], modules[1]) = (A5, A4);
        assertEq(FingerprintEncoding.hashF3(B1, owners, 2, modules, A6, A7, A8), CAST_F3);
        assertEq(owners[0], A3); // caller memory untouched
        assertEq(modules[0], A5);
    }

    function test_cast_hashF4U2() public pure {
        assertEq(FingerprintEncoding.hashF4U2(B1, A1, A2, A3, A4), CAST_F4U2);
    }

    function test_cast_hashF6() public pure {
        uint32[] memory eids = new uint32[](2);
        (eids[0], eids[1]) = (1, type(uint32).max);
        address[] memory recvLib = new address[](2);
        (recvLib[0], recvLib[1]) = (A1, A2);
        bool[] memory isDefault = new bool[](2);
        (isDefault[0], isDefault[1]) = (true, false);
        address[] memory timeoutLib = new address[](2);
        (timeoutLib[0], timeoutLib[1]) = (A3, A4);
        uint256[] memory expiry = new uint256[](2);
        (expiry[0], expiry[1]) = (0, type(uint256).max);
        assertEq(FingerprintEncoding.hashF6(eids, recvLib, isDefault, timeoutLib, expiry), CAST_F6);
    }

    /// @dev Empty `bytes` and a 33-byte (longer than one word) `bytes` value.
    function test_cast_hashT1Entry() public pure {
        bytes memory longCfg = hex"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20";
        assertEq(longCfg.length, 33);
        assertEq(FingerprintEncoding.hashT1Entry(30101, A1, "", A2, longCfg), CAST_T1_ENTRY);
    }

    /// @dev docs §3.4: in the MVP the tripHash is a non-zero constant.
    function test_cast_tripHashMvpConstant() public pure {
        bytes32[3] memory th;
        bytes32 h = FingerprintEncoding.tripHash(th, new uint32[](0));
        assertEq(h, CAST_TRIP_MVP);
        assertTrue(h != bytes32(0));
    }

    function test_cast_swapHash() public pure {
        bytes32[7] memory fh;
        fh[0] = bytes32(uint256(1));
        fh[2] = bytes32(uint256(3));
        fh[4] = B1;
        fh[6] = bytes32(uint256(7));
        uint32[] memory eids = new uint32[](2);
        (eids[0], eids[1]) = (7, 9);
        assertEq(FingerprintEncoding.swapHash(fh, eids), CAST_SWAP);
    }

    /// @dev The real proof of the struct-skip-first-word method (docs §3.4): every static field non-zero, all
    ///      three dynamic arrays non-empty with eids.length (2) != custody.length (1), checked against cast's FLAT
    ///      29-parameter encoding. (Validity rules V1–V10 are deliberately not respected; encoders never check them.)
    function test_cast_specHashFull() public pure {
        FingerprintEncoding.SpecParams memory s = _specFull();
        assertEq(_firstWord(abi.encode(s)), bytes32(uint256(0x20)));
        assertEq(FingerprintEncoding.specHash(s), CAST_SPEC_FULL);
    }

    /// @dev MVP-shaped spec with all dynamic arrays empty, against cast's flat encoding.
    function test_cast_specHashMvp() public pure {
        FingerprintEncoding.SpecParams memory s = _specMvp();
        bytes memory enc = abi.encode(s);
        assertEq(_firstWord(enc), bytes32(uint256(0x20)));
        // flat encoding = 31 head words (bytes32[3] inline) + 3 empty-array length words = 1088 bytes; +1 offset word
        assertEq(enc.length, 32 + 1088);
        assertEq(FingerprintEncoding.specHash(s), CAST_SPEC_MVP);
    }

    // ------------------------------------------------------------------ specHash method (docs §3.4)

    /// @dev For any content, abi.encode(SpecParams) starts with the 0x20 offset and specHash hashes the remainder.
    function testFuzz_specHashSkipsOnlyTheOffsetWord(
        uint32[] memory eids,
        address[] memory custody,
        uint256[] memory custodyCaps,
        uint256 chainId,
        uint16 fieldMask
    ) public pure {
        FingerprintEncoding.SpecParams memory s;
        s.chainId = chainId;
        s.eids = eids;
        s.custody = custody;
        s.custodyCaps = custodyCaps;
        s.fieldMask = fieldMask;
        bytes memory enc = abi.encode(s);
        assertEq(_firstWord(enc), bytes32(uint256(0x20)));
        assertEq(FingerprintEncoding.specHash(s), keccak256(_dropFirstWord(enc)));
    }

    /// @dev A struct with ONLY static members is encoded inline (no offset word): tuple == flat list exactly.
    ///      This is why the skip-first-word method is only valid because SpecParams is dynamic.
    function testFuzz_staticTupleEncodesInline(uint256 a, address b, bytes32[3] memory c, uint16 d) public pure {
        StaticTuple memory t = StaticTuple(a, b, c, d);
        assertEq(abi.encode(t), abi.encode(a, b, c, d));
    }

    /// @dev A small DYNAMIC struct (same member kinds as SpecParams: uint, dynamic arrays, bytes32[3], uint16):
    ///      abi.encode(struct) == [0x20] ++ abi.encode(flat members). Small enough for a flat encode on the stack.
    function testFuzz_dynamicTupleIsOffsetPlusFlat(
        uint256 a,
        uint32[] memory b,
        address c,
        bytes32[3] memory d,
        address[] memory e
    ) public pure {
        DynTuple memory t = DynTuple(a, b, c, d, e);
        bytes memory flat = abi.encode(a, b, c, d, e);
        assertEq(abi.encode(t), bytes.concat(bytes32(uint256(0x20)), flat));
        assertEq(keccak256(_dropFirstWord(abi.encode(t))), keccak256(flat));
    }

    // ------------------------------------------------------------------ address sets (docs §3 general rules)

    /// @dev Permuting an address array (n <= 8) never changes hashF1Admins / hashF2 / hashF3.
    function testFuzz_addressSetHashesArePermutationInvariant(address[8] memory pool, uint256 n, uint256 seed)
        public
        pure
    {
        n = bound(n, 0, 8);
        address[] memory a = new address[](n);
        for (uint256 i; i < n; ++i) {
            a[i] = pool[i];
        }
        address[] memory p = _permute(a, seed);
        assertEq(FingerprintEncoding.hashF1Admins(p), FingerprintEncoding.hashF1Admins(a));
        assertEq(FingerprintEncoding.hashF2(p), FingerprintEncoding.hashF2(a));
        assertEq(
            FingerprintEncoding.hashF3(B1, p, 1, a, A1, A2, A3), FingerprintEncoding.hashF3(B1, a, 1, p, A1, A2, A3)
        );
    }

    /// @dev Same, with a 4-value address domain so duplicates are frequent (duplicates are preserved).
    function testFuzz_addressSetHashesArePermutationInvariantWithDuplicates(uint8[8] memory raw, uint256 seed)
        public
        pure
    {
        address[] memory a = _smallDomain(raw);
        address[] memory p = _permute(a, seed);
        assertEq(FingerprintEncoding.hashF1Admins(p), FingerprintEncoding.hashF1Admins(a));
        assertEq(FingerprintEncoding.hashF2(p), FingerprintEncoding.hashF2(a));
    }

    /// @dev sortAddresses: ascending, a permutation of the input (multiset equality, duplicates kept), input untouched.
    function testFuzz_sortAddressesIsAscendingPermutation(address[8] memory pool, uint256 n) public pure {
        n = bound(n, 0, 8);
        address[] memory a = new address[](n);
        for (uint256 i; i < n; ++i) {
            a[i] = pool[i];
        }
        _assertSortedPermutation(a);
    }

    function testFuzz_sortAddressesKeepsDuplicates(uint8[8] memory raw) public pure {
        _assertSortedPermutation(_smallDomain(raw));
    }

    function test_sortAddressesKeepsDuplicatesAndReturnsFreshArray() public pure {
        address[] memory a = new address[](4);
        (a[0], a[1], a[2], a[3]) = (A2, A1, A2, A1);
        address[] memory s = FingerprintEncoding.sortAddresses(a);
        assertEq(s.length, 4);
        assertEq(s[0], A1);
        assertEq(s[1], A1);
        assertEq(s[2], A2);
        assertEq(s[3], A2);
        s[0] = A8; // writing the result must not alias the input
        assertEq(a[0], A2);
        assertEq(a[1], A1);
        assertEq(FingerprintEncoding.sortAddresses(new address[](0)).length, 0);
    }

    // ------------------------------------------------------------------ F6 length check (docs §3.1)

    function test_hashF6RevertsOnLengthMismatch() public {
        uint32[] memory eids = new uint32[](2);
        address[] memory a2 = new address[](2);
        address[] memory a1 = new address[](1);
        bool[] memory b2 = new bool[](2);
        bool[] memory b1 = new bool[](1);
        uint256[] memory u2 = new uint256[](2);
        uint256[] memory u3 = new uint256[](3);

        harness.hashF6(eids, a2, b2, a2, u2); // equal lengths: ok

        vm.expectRevert(FingerprintEncoding.ArrayLengthMismatch.selector);
        harness.hashF6(eids, a1, b2, a2, u2);
        vm.expectRevert(FingerprintEncoding.ArrayLengthMismatch.selector);
        harness.hashF6(eids, a2, b1, a2, u2);
        vm.expectRevert(FingerprintEncoding.ArrayLengthMismatch.selector);
        harness.hashF6(eids, a2, b2, a1, u2);
        vm.expectRevert(FingerprintEncoding.ArrayLengthMismatch.selector);
        harness.hashF6(eids, a2, b2, a2, u3);
    }

    // ------------------------------------------------------------------ F4 classes are distinct tuples (docs §3.2)

    /// @dev The class id is not hashed (docs §3.2), but the tuples differ in shape, so the same codehash under
    ///      U0 vs U3 with zero extras still differs (different encodings), and each matches its plain abi.encode.
    function test_hashF4TuplesMatchDocsParameterLists() public pure {
        assertEq(FingerprintEncoding.hashF4U0(B1), keccak256(abi.encode(B1)));
        assertEq(FingerprintEncoding.hashF4U1(B1, A1, A2, A3), keccak256(abi.encode(B1, A1, A2, A3)));
        assertEq(FingerprintEncoding.hashF4U3(B1, A1, 5), keccak256(abi.encode(B1, A1, uint256(5))));
        assertEq(FingerprintEncoding.hashF4U4(B1, A1, 86400), keccak256(abi.encode(B1, A1, uint256(86400))));
        assertTrue(FingerprintEncoding.hashF4U0(B1) != FingerprintEncoding.hashF4U3(B1, address(0), 0));
    }

    // ------------------------------------------------------------------ helpers

    struct StaticTuple {
        uint256 a;
        address b;
        bytes32[3] c;
        uint16 d;
    }

    struct DynTuple {
        uint256 a;
        uint32[] b;
        address c;
        bytes32[3] d;
        address[] e;
    }

    function _specFull() internal pure returns (FingerprintEncoding.SpecParams memory s) {
        s.chainId = 11155111;
        s.rootRegistry = A1;
        s.token = A2;
        s.oapp = A3;
        s.endpoint = A4;
        s.eids = new uint32[](2);
        (s.eids[0], s.eids[1]) = (30101, type(uint32).max);
        s.safe = A5;
        s.aux = A6;
        s.T = 300;
        s.Q = 720;
        s.P = 150;
        s.mode = 1;
        s.upgradeClass = 2;
        s.pinnedCodehashes = [B1, B2, B3];
        s.custody = new address[](1);
        s.custody[0] = A7;
        s.custodyCaps = new uint256[](1);
        s.custodyCaps[0] = type(uint256).max;
        s.custodyWindow = 86400;
        s.velocityCap = 1_000_000e18;
        s.velocityWindow = 3600;
        s.maxDropTicks = type(uint24).max >> 1; // 8388607
        s.bandWindow = type(uint64).max;
        s.G = 300;
        s.baseFeePips = 3000;
        s.reopenFeeStartPips = 10000;
        s.reopenDecaySecs = 600;
        s.ensNode = ENS_NODE;
        s.manifestKeyHash = FieldIds.MANIFEST_KEY_HASH;
        s.fpVersion = FieldIds.FP_VERSION;
        s.fieldMask = FieldIds.FIELD_MASK_ALL; // 63
    }

    function _specMvp() internal pure returns (FingerprintEncoding.SpecParams memory s) {
        s.chainId = 11155111;
        s.rootRegistry = A1;
        s.token = A2;
        s.aux = A6;
        s.T = 300;
        s.Q = 720;
        s.P = 150;
        s.mode = 0;
        s.upgradeClass = 2;
        s.pinnedCodehashes = [B1, B2, bytes32(0)];
        s.velocityCap = 1_000_000e18;
        s.velocityWindow = 3600;
        s.G = 300;
        s.baseFeePips = 3000;
        s.ensNode = ENS_NODE;
        s.manifestKeyHash = FieldIds.MANIFEST_KEY_HASH;
        s.fpVersion = FieldIds.FP_VERSION;
        s.fieldMask = FieldIds.HAS_EPOCH | FieldIds.HAS_MINTERS; // 5
    }

    function _firstWord(bytes memory b) internal pure returns (bytes32 w) {
        assertGe(b.length, 32);
        assembly ("memory-safe") {
            w := mload(add(b, 0x20))
        }
    }

    function _dropFirstWord(bytes memory b) internal pure returns (bytes memory out) {
        out = new bytes(b.length - 32);
        for (uint256 i; i < out.length; ++i) {
            out[i] = b[i + 32];
        }
    }

    /// @dev Fisher–Yates on a copy, driven by `seed`.
    function _permute(address[] memory a, uint256 seed) internal pure returns (address[] memory p) {
        p = new address[](a.length);
        for (uint256 i; i < a.length; ++i) {
            p[i] = a[i];
        }
        for (uint256 i = p.length; i > 1; --i) {
            uint256 j = uint256(keccak256(abi.encode(seed, i))) % i;
            (p[i - 1], p[j]) = (p[j], p[i - 1]);
        }
    }

    /// @dev Up to 8 addresses drawn from {0x0, 0x1, 0x2, 0x3}; length = raw[0] % 9.
    function _smallDomain(uint8[8] memory raw) internal pure returns (address[] memory a) {
        uint256 n = raw[0] % 9;
        a = new address[](n);
        for (uint256 i; i < n; ++i) {
            a[i] = address(uint160(raw[i] % 4));
        }
    }

    function _count(address[] memory a, address x) internal pure returns (uint256 c) {
        for (uint256 i; i < a.length; ++i) {
            if (a[i] == x) ++c;
        }
    }

    function _assertSortedPermutation(address[] memory a) internal pure {
        address[] memory before = new address[](a.length);
        for (uint256 i; i < a.length; ++i) {
            before[i] = a[i];
        }
        address[] memory s = FingerprintEncoding.sortAddresses(a);
        assertEq(s.length, a.length, "length");
        for (uint256 i = 1; i < s.length; ++i) {
            assertLe(uint160(s[i - 1]), uint160(s[i]), "ascending");
        }
        for (uint256 i; i < s.length; ++i) {
            assertEq(_count(s, s[i]), _count(a, s[i]), "multiset");
        }
        for (uint256 i; i < a.length; ++i) {
            assertEq(a[i], before[i], "input mutated");
        }
    }
}
