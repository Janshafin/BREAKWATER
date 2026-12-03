// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {FieldIds} from "../../src/lib/FieldIds.sol";
import {FingerprintEncoding} from "../../src/lib/FingerprintEncoding.sol";

/// @notice Golden-vector check (docs/interfaces.md §5, verification leg (a)): recomputes, for EVERY case of
///         `packages/fingerprint/vectors.json`, fh0..fh6, th1..th3, swapHash, tripHash, specHash and the manifest
///         from `spec` + `raw` with `FingerprintEncoding`, and requires byte equality with `expected`.
/// @dev    Fails (never skips) when vectors.json is absent.
///         JSON access uses only typed cheatcodes on explicit key paths; whole objects are never decoded into
///         structs (struct decoding depends on alphabetical key order). Behaviour verified empirically on forge 1.9.0:
///         (a) `parseJsonUint` accepts decimal strings up to 2^256-1 and rejects 2^256 and "-1";
///         (b) every typed array cheatcode returns a zero-length array for `[]`;
///         (c) `parseJsonBytesArray` decodes "0x" to empty bytes ("" is rejected) and handles > 32-byte values.
///         Workaround: `parseJsonUint` is LENIENT. It also accepts "0x10" (hex), "007" (leading zeros) and bare
///         JSON numbers, all of which violate docs §5. Every integer is therefore pre-checked as a canonical
///         decimal string via `parseJsonString` (see `_requireDecimal`). Bare JSON numbers are NOT detected:
///         `parseJsonString` coerces them to digits, and sniffing `vm.parseJson`'s type inference would be fragile
///         across forge versions. `parseJsonAddress` likewise accepts upper/mixed case, so every hex value is
///         pre-checked as lowercase `0x` hex of the right width (`_requireLowerHex`).
///         Masked fields: their `raw` keys are never read (docs §3 / §5 "Consumers must ignore them").
contract FingerprintVectorsTest is Test {
    /// @dev Relative to the Foundry root (`contracts/`); exactly this path is allowed by foundry.toml fs_permissions.
    string internal constant VECTORS_PATH = "../packages/fingerprint/vectors.json";
    string internal constant FORMAT = "breakwater.vectors/1";
    uint256 internal constant MIN_CASES = 12;

    struct Hashes {
        bytes32[7] fh;
        bytes32[3] th; // th[0] = th1 (T1), th[1] = th2 (T2), th[2] = th3 (T3)
        bytes32 swapHash;
        bytes32 tripHash;
        bytes32 specHash;
        string manifest;
    }

    // ================================================================== entry point

    function test_goldenVectors() public view {
        // forge 1.9.0 reports a MISSING allow-listed file as "not allowed to be accessed" (it cannot canonicalise a
        // non-existent path), so the cheatcode error is wrapped with an explicit hint. Never skips: always fails.
        string memory json;
        try vm.readFile(VECTORS_PATH) returns (string memory j) {
            json = j;
        } catch (bytes memory reason) {
            revert(
                string.concat(
                    "cannot read ",
                    VECTORS_PATH,
                    " (missing? generate it with packages/fingerprint gen-vectors): ",
                    _revertReason(reason)
                )
            );
        }

        _checkHeader(json);
        uint256 n = _caseCount(json);
        assertGe(n, MIN_CASES, "vectors.json: fewer than 12 cases (docs section 5)");
        _checkUniqueNames(json, n);

        // Run every case, collect every failure (with the case name), then fail once with the full report.
        uint256 failures;
        string memory report;
        for (uint256 i; i < n; ++i) {
            try this.checkCase(json, i) {}
            catch (bytes memory reason) {
                ++failures;
                string memory name = vm.parseJsonString(json, _k(_casePath(i), "name"));
                string memory why = _revertReason(reason);
                // checkCase assertion messages already start with the case name; parse errors do not.
                if (!_startsWith(why, name)) why = string.concat(name, ": ", why);
                report = string.concat(report, "\n  case[", vm.toString(i), "] ", why);
            }
        }
        assertEq(failures, 0, string.concat("golden vector failures:", report));
    }

    /// @notice Checks one case; external so `test_goldenVectors` can collect failures across cases.
    /// @dev    Not a test (no `test` prefix). Every assertion message starts with the case name.
    function checkCase(string memory json, uint256 i) external pure {
        string memory c = _casePath(i);
        string memory name = vm.parseJsonString(json, _k(c, "name"));

        FingerprintEncoding.SpecParams memory s = _readSpec(json, _k(c, "spec"));
        string memory r = _k(c, "raw");

        Hashes memory got;
        got.fh = _swapFieldHashes(json, r, s);
        got.th = _tripFieldHashes(json, r, s);
        got.swapHash = FingerprintEncoding.swapHash(got.fh, s.eids);
        got.tripHash = FingerprintEncoding.tripHash(got.th, s.eids);
        got.specHash = FingerprintEncoding.specHash(s);
        got.manifest = string.concat(
            "bw1:", vm.toString(got.swapHash), ":", vm.toString(got.tripHash), ":", vm.toString(got.specHash)
        );
        assertEq(bytes(got.manifest).length, FieldIds.MANIFEST_LENGTH, string.concat(name, ": manifest length"));
        assertEq(bytes(got.manifest).length, 204, string.concat(name, ": manifest length"));

        Hashes memory exp = _readExpected(json, c, name);
        _assertHashesEq(got, exp, name);

        string memory same = vm.parseJsonString(json, _k(c, "sameHashesAs"));
        if (bytes(same).length != 0) {
            uint256 j = _findEarlierCase(json, same, i, name);
            _assertHashesEq(exp, _readExpected(json, _casePath(j), same), string.concat(name, ": sameHashesAs ", same));
        }
    }

    // ================================================================== top level

    function _checkHeader(string memory json) internal pure {
        assertEq(vm.parseJsonString(json, ".format"), FORMAT, "vectors.json: format");
        assertEq(_uint(json, ".fpVersion"), 2, "vectors.json: fpVersion");
        assertEq(_uint(json, ".fpVersion"), FieldIds.FP_VERSION, "vectors.json: fpVersion");
        assertEq(vm.parseJsonString(json, ".constants.manifestKey"), FieldIds.MANIFEST_KEY, "constants.manifestKey");
        assertEq(_b32(json, ".constants.manifestKeyHash"), FieldIds.MANIFEST_KEY_HASH, "constants.manifestKeyHash");
        assertEq(_b32(json, ".constants.minterRole"), FieldIds.MINTER_ROLE, "constants.minterRole");
        assertEq(
            _b32(json, ".constants.emptyAddressArrayHash"),
            keccak256(abi.encode(new address[](0))),
            "constants.emptyAddressArrayHash"
        );
    }

    /// @dev Number of cases, found by probing `.cases[i]` until it no longer exists.
    function _caseCount(string memory json) internal view returns (uint256 n) {
        while (vm.keyExistsJson(json, _casePath(n))) {
            ++n;
        }
    }

    function _checkUniqueNames(string memory json, uint256 n) internal pure {
        bytes32[] memory h = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            string memory name = vm.parseJsonString(json, _k(_casePath(i), "name"));
            assertGt(bytes(name).length, 0, string.concat("case[", vm.toString(i), "]: empty name"));
            h[i] = keccak256(bytes(name));
            for (uint256 j; j < i; ++j) {
                assertTrue(h[j] != h[i], string.concat("duplicate case name: ", name));
            }
        }
    }

    /// @dev docs §5: `sameHashesAs` names an EARLIER case.
    function _findEarlierCase(string memory json, string memory target, uint256 before, string memory name)
        internal
        pure
        returns (uint256)
    {
        bytes32 t = keccak256(bytes(target));
        for (uint256 j; j < before; ++j) {
            if (keccak256(bytes(vm.parseJsonString(json, _k(_casePath(j), "name")))) == t) return j;
        }
        revert(string.concat(name, ": sameHashesAs names no earlier case: ", target));
    }

    // ================================================================== spec (docs §4, 29 parameters)

    function _readSpec(string memory json, string memory k)
        internal
        pure
        returns (FingerprintEncoding.SpecParams memory s)
    {
        s.chainId = _uint(json, _k(k, "chainId"));
        s.rootRegistry = _addr(json, _k(k, "rootRegistry"));
        s.token = _addr(json, _k(k, "token"));
        s.oapp = _addr(json, _k(k, "oapp"));
        s.endpoint = _addr(json, _k(k, "endpoint"));
        s.eids = _u32Arr(json, _k(k, "eids"));
        s.safe = _addr(json, _k(k, "safe"));
        s.aux = _addr(json, _k(k, "aux"));
        s.T = _u64(json, _k(k, "T"));
        s.Q = _u64(json, _k(k, "Q"));
        s.P = _u64(json, _k(k, "P"));
        s.mode = _u8(json, _k(k, "mode"));
        s.upgradeClass = _u8(json, _k(k, "upgradeClass"));
        bytes32[] memory pin = _b32Arr(json, _k(k, "pinnedCodehashes"));
        assertEq(pin.length, 3, string.concat(k, ".pinnedCodehashes: length != 3"));
        s.pinnedCodehashes = [pin[0], pin[1], pin[2]];
        s.custody = _addrArr(json, _k(k, "custody"));
        s.custodyCaps = _uintArr(json, _k(k, "custodyCaps"));
        s.custodyWindow = _u64(json, _k(k, "custodyWindow"));
        s.velocityCap = _uint(json, _k(k, "velocityCap"));
        s.velocityWindow = _u64(json, _k(k, "velocityWindow"));
        s.maxDropTicks = _u24(json, _k(k, "maxDropTicks"));
        s.bandWindow = _u64(json, _k(k, "bandWindow"));
        s.G = _u64(json, _k(k, "G"));
        s.baseFeePips = _u24(json, _k(k, "baseFeePips"));
        s.reopenFeeStartPips = _u24(json, _k(k, "reopenFeeStartPips"));
        s.reopenDecaySecs = _u64(json, _k(k, "reopenDecaySecs"));
        s.ensNode = _b32(json, _k(k, "ensNode"));
        s.manifestKeyHash = _b32(json, _k(k, "manifestKeyHash"));
        s.fpVersion = _uint(json, _k(k, "fpVersion"));
        s.fieldMask = _u16(json, _k(k, "fieldMask"));
    }

    // ================================================================== swap tier (docs §3.1, §3.2)

    /// @dev Applies the fieldMask / class rules of docs §2–§3: masked => bytes32(0) and its raw keys are not read.
    function _swapFieldHashes(string memory json, string memory r, FingerprintEncoding.SpecParams memory s)
        internal
        pure
        returns (bytes32[7] memory fh)
    {
        uint16 m = s.fieldMask;
        if ((m & FieldIds.HAS_EPOCH) != 0) {
            fh[0] = FingerprintEncoding.hashF0(_uint(json, _k(r, "f0.epoch")));
        }
        // F1 is always present: owner() iff ADMIN_OWNABLE, else the (unsorted-allowed) admin set.
        fh[1] = (m & FieldIds.ADMIN_OWNABLE) != 0
            ? FingerprintEncoding.hashF1Owner(_addr(json, _k(r, "f1.owner")))
            : FingerprintEncoding.hashF1Admins(_addrArr(json, _k(r, "f1.admins")));
        if ((m & FieldIds.HAS_MINTERS) != 0) {
            fh[2] = FingerprintEncoding.hashF2(_addrArr(json, _k(r, "f2.minters")));
        }
        if ((m & FieldIds.HAS_SAFE) != 0) {
            fh[3] = _hashF3(json, _k(r, "f3"));
        }
        fh[4] = _hashF4(json, _k(r, "f4"), s.upgradeClass); // always present
        if ((m & FieldIds.HAS_OAPP) != 0) {
            fh[5] = FingerprintEncoding.hashF5(_addr(json, _k(r, "f5.delegate")));
            fh[6] = _hashF6(json, _k(r, "f6"), s.eids);
        }
    }

    function _hashF3(string memory json, string memory f3) internal pure returns (bytes32) {
        return FingerprintEncoding.hashF3(
            _b32(json, _k(f3, "singletonCodehash")),
            _addrArr(json, _k(f3, "owners")),
            _uint(json, _k(f3, "threshold")),
            _addrArr(json, _k(f3, "modules")),
            _addr(json, _k(f3, "guard")),
            _addr(json, _k(f3, "fallbackHandler")),
            _addr(json, _k(f3, "moduleGuard"))
        );
    }

    /// @dev docs §3.2 / §5 "f4 keys by class". Values come from `raw.f4` (NOT from spec.aux), per §5.
    function _hashF4(string memory json, string memory f4, uint8 cls) internal pure returns (bytes32) {
        bytes32 code = _b32(json, _k(f4, "tokenCodehash"));
        if (cls == FieldIds.U0) return FingerprintEncoding.hashF4U0(code);
        if (cls == FieldIds.U1) {
            return FingerprintEncoding.hashF4U1(
                code,
                _addr(json, _k(f4, "beacon")),
                _addr(json, _k(f4, "implementation")),
                _addr(json, _k(f4, "beaconOwner"))
            );
        }
        if (cls == FieldIds.U2) {
            return FingerprintEncoding.hashF4U2(
                code,
                _addr(json, _k(f4, "proxyAdmin")),
                _addr(json, _k(f4, "implementation")),
                _addr(json, _k(f4, "proxyAdminOfToken")),
                _addr(json, _k(f4, "proxyAdminOwner"))
            );
        }
        if (cls == FieldIds.U3) {
            return FingerprintEncoding.hashF4U3(
                code, _addr(json, _k(f4, "implementation")), _uint(json, _k(f4, "upgradeCount"))
            );
        }
        if (cls == FieldIds.U4) {
            return FingerprintEncoding.hashF4U4(code, _addr(json, _k(f4, "timelock")), _uint(json, _k(f4, "minDelay")));
        }
        revert(string.concat(f4, ": upgradeClass > 4"));
    }

    /// @dev docs §3.1 F6: arrays parallel to spec.eids (checked here with a readable message; the library would
    ///      otherwise revert ArrayLengthMismatch()).
    function _hashF6(string memory json, string memory f6, uint32[] memory eids) internal pure returns (bytes32) {
        address[] memory recvLib = _addrArr(json, _k(f6, "recvLib"));
        bool[] memory isDefault = vm.parseJsonBoolArray(json, _k(f6, "isDefault"));
        address[] memory timeoutLib = _addrArr(json, _k(f6, "timeoutLib"));
        uint256[] memory expiry = _uintArr(json, _k(f6, "expiry"));
        assertTrue(
            recvLib.length == eids.length && isDefault.length == eids.length && timeoutLib.length == eids.length
                && expiry.length == eids.length,
            string.concat(f6, ": arrays not parallel to spec.eids")
        );
        return FingerprintEncoding.hashF6(eids, recvLib, isDefault, timeoutLib, expiry);
    }

    // ================================================================== trip tier (docs §3.3)

    function _tripFieldHashes(string memory json, string memory r, FingerprintEncoding.SpecParams memory s)
        internal
        pure
        returns (bytes32[3] memory th)
    {
        if ((s.fieldMask & FieldIds.HAS_OAPP) == 0) return th; // all masked => bytes32(0)
        th[0] = _hashT1(json, _k(r, "t1"), s.eids);
        th[1] = _hashT2(json, _k(r, "t2"), s.eids);
        th[2] = _hashT3(json, _k(r, "t3"), s.eids);
    }

    function _hashT1(string memory json, string memory t1, uint32[] memory eids) internal pure returns (bytes32) {
        address[] memory sendLib = _addrArr(json, _k(t1, "sendLib"));
        bytes[] memory sendUln = _bytesArr(json, _k(t1, "sendUln"));
        address[] memory recvLib = _addrArr(json, _k(t1, "recvLib"));
        bytes[] memory recvUln = _bytesArr(json, _k(t1, "recvUln"));
        assertTrue(
            sendLib.length == eids.length && sendUln.length == eids.length && recvLib.length == eids.length
                && recvUln.length == eids.length,
            string.concat(t1, ": arrays not parallel to spec.eids")
        );
        bytes32[] memory e = new bytes32[](eids.length);
        for (uint256 j; j < e.length; ++j) {
            e[j] = FingerprintEncoding.hashT1Entry(eids[j], sendLib[j], sendUln[j], recvLib[j], recvUln[j]);
        }
        return FingerprintEncoding.hashTrip(e);
    }

    function _hashT2(string memory json, string memory t2, uint32[] memory eids) internal pure returns (bytes32) {
        bytes[] memory executorCfg = _bytesArr(json, _k(t2, "executorCfg"));
        assertEq(executorCfg.length, eids.length, string.concat(t2, ": executorCfg not parallel to spec.eids"));
        bytes32[] memory e = new bytes32[](eids.length);
        for (uint256 j; j < e.length; ++j) {
            e[j] = FingerprintEncoding.hashT2Entry(eids[j], executorCfg[j]);
        }
        return FingerprintEncoding.hashTrip(e);
    }

    function _hashT3(string memory json, string memory t3, uint32[] memory eids) internal pure returns (bytes32) {
        bytes32[] memory peer = _b32Arr(json, _k(t3, "peer"));
        assertEq(peer.length, eids.length, string.concat(t3, ": peer not parallel to spec.eids"));
        bytes32[] memory e = new bytes32[](eids.length);
        for (uint256 j; j < e.length; ++j) {
            e[j] = FingerprintEncoding.hashT3Entry(eids[j], peer[j]);
        }
        return FingerprintEncoding.hashTrip(e);
    }

    // ================================================================== expected + comparison

    function _readExpected(string memory json, string memory c, string memory name)
        internal
        pure
        returns (Hashes memory e)
    {
        string memory x = _k(c, "expected");
        bytes32[] memory fh = _b32Arr(json, _k(x, "fh"));
        assertEq(fh.length, 7, string.concat(name, ": expected.fh length != 7"));
        for (uint256 k; k < 7; ++k) {
            e.fh[k] = fh[k];
        }
        bytes32[] memory th = _b32Arr(json, _k(x, "th"));
        assertEq(th.length, 3, string.concat(name, ": expected.th length != 3"));
        for (uint256 k; k < 3; ++k) {
            e.th[k] = th[k];
        }
        e.swapHash = _b32(json, _k(x, "swapHash"));
        e.tripHash = _b32(json, _k(x, "tripHash"));
        e.specHash = _b32(json, _k(x, "specHash"));
        e.manifest = vm.parseJsonString(json, _k(x, "manifest"));
    }

    function _assertHashesEq(Hashes memory a, Hashes memory b, string memory what) internal pure {
        for (uint256 k; k < 7; ++k) {
            assertEq(a.fh[k], b.fh[k], string.concat(what, ": fh[", vm.toString(k), "]"));
        }
        for (uint256 k; k < 3; ++k) {
            assertEq(a.th[k], b.th[k], string.concat(what, ": th[", vm.toString(k), "] (th", vm.toString(k + 1), ")"));
        }
        assertEq(a.swapHash, b.swapHash, string.concat(what, ": swapHash"));
        assertEq(a.tripHash, b.tripHash, string.concat(what, ": tripHash"));
        assertEq(a.specHash, b.specHash, string.concat(what, ": specHash"));
        assertEq(a.manifest, b.manifest, string.concat(what, ": manifest"));
    }

    // ================================================================== strict typed JSON access

    function _casePath(uint256 i) internal pure returns (string memory) {
        return string.concat(".cases[", vm.toString(i), "]");
    }

    function _k(string memory base, string memory key) internal pure returns (string memory) {
        return string.concat(base, ".", key);
    }

    function _uint(string memory json, string memory key) internal pure returns (uint256) {
        _requireDecimal(vm.parseJsonString(json, key), key);
        return vm.parseJsonUint(json, key);
    }

    function _uintArr(string memory json, string memory key) internal pure returns (uint256[] memory v) {
        string[] memory raw = vm.parseJsonStringArray(json, key);
        for (uint256 i; i < raw.length; ++i) {
            _requireDecimal(raw[i], key);
        }
        v = vm.parseJsonUintArray(json, key);
        assertEq(v.length, raw.length, key);
    }

    function _u64(string memory json, string memory key) internal pure returns (uint64) {
        uint256 v = _uint(json, key);
        assertLe(v, type(uint64).max, string.concat(key, ": exceeds uint64"));
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint64(v); // range-checked on the previous line (docs §3: reject, never truncate)
    }

    function _u24(string memory json, string memory key) internal pure returns (uint24) {
        uint256 v = _uint(json, key);
        assertLe(v, type(uint24).max, string.concat(key, ": exceeds uint24"));
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint24(v); // range-checked on the previous line (docs §3: reject, never truncate)
    }

    function _u16(string memory json, string memory key) internal pure returns (uint16) {
        uint256 v = _uint(json, key);
        assertLe(v, type(uint16).max, string.concat(key, ": exceeds uint16"));
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint16(v); // range-checked on the previous line (docs §3: reject, never truncate)
    }

    function _u8(string memory json, string memory key) internal pure returns (uint8) {
        uint256 v = _uint(json, key);
        assertLe(v, type(uint8).max, string.concat(key, ": exceeds uint8"));
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint8(v); // range-checked on the previous line (docs §3: reject, never truncate)
    }

    function _u32Arr(string memory json, string memory key) internal pure returns (uint32[] memory out) {
        uint256[] memory v = _uintArr(json, key);
        out = new uint32[](v.length);
        for (uint256 i; i < v.length; ++i) {
            assertLe(v[i], type(uint32).max, string.concat(key, ": exceeds uint32"));
            // forge-lint: disable-next-line(unsafe-typecast)
            out[i] = uint32(v[i]); // range-checked on the previous line (docs §3: reject, never truncate)
        }
    }

    function _addr(string memory json, string memory key) internal pure returns (address) {
        _requireLowerHex(vm.parseJsonString(json, key), 20, key);
        return vm.parseJsonAddress(json, key);
    }

    function _addrArr(string memory json, string memory key) internal pure returns (address[] memory v) {
        string[] memory raw = vm.parseJsonStringArray(json, key);
        for (uint256 i; i < raw.length; ++i) {
            _requireLowerHex(raw[i], 20, key);
        }
        v = vm.parseJsonAddressArray(json, key);
        assertEq(v.length, raw.length, key);
    }

    function _b32(string memory json, string memory key) internal pure returns (bytes32) {
        _requireLowerHex(vm.parseJsonString(json, key), 32, key);
        return vm.parseJsonBytes32(json, key);
    }

    function _b32Arr(string memory json, string memory key) internal pure returns (bytes32[] memory v) {
        string[] memory raw = vm.parseJsonStringArray(json, key);
        for (uint256 i; i < raw.length; ++i) {
            _requireLowerHex(raw[i], 32, key);
        }
        v = vm.parseJsonBytes32Array(json, key);
        assertEq(v.length, raw.length, key);
    }

    /// @dev `bytes` values: lowercase 0x hex of any even length; "0x" is the empty value (docs §5).
    function _bytesArr(string memory json, string memory key) internal pure returns (bytes[] memory v) {
        string[] memory raw = vm.parseJsonStringArray(json, key);
        for (uint256 i; i < raw.length; ++i) {
            _requireLowerHex(raw[i], type(uint256).max, key);
        }
        v = vm.parseJsonBytesArray(json, key);
        assertEq(v.length, raw.length, key);
        for (uint256 i; i < raw.length; ++i) {
            assertEq(v[i].length, (bytes(raw[i]).length - 2) / 2, key);
        }
    }

    /// @dev docs §5: "Integers are decimal strings with no leading zeros ("0" for zero)".
    function _requireDecimal(string memory s, string memory key) internal pure {
        bytes memory b = bytes(s);
        bool ok = b.length != 0 && (b.length == 1 || b[0] != "0");
        for (uint256 i; ok && i < b.length; ++i) {
            ok = b[i] >= "0" && b[i] <= "9";
        }
        assertTrue(ok, string.concat(key, ": not a canonical decimal string: ", s));
    }

    /// @dev docs §5: "Addresses, bytes32 and bytes values are lowercase 0x hex". `byteLen` = exact byte width, or
    ///      type(uint256).max for any even length (bytes).
    function _requireLowerHex(string memory s, uint256 byteLen, string memory key) internal pure {
        bytes memory b = bytes(s);
        bool ok = b.length >= 2 && b[0] == "0" && b[1] == "x" && b.length % 2 == 0
            && (byteLen == type(uint256).max || b.length == 2 + 2 * byteLen);
        for (uint256 i = 2; ok && i < b.length; ++i) {
            ok = (b[i] >= "0" && b[i] <= "9") || (b[i] >= "a" && b[i] <= "f");
        }
        assertTrue(ok, string.concat(key, ": not lowercase 0x hex of the expected width: ", s));
    }

    function _startsWith(string memory s, string memory prefix) internal pure returns (bool) {
        bytes memory a = bytes(s);
        bytes memory p = bytes(prefix);
        if (p.length == 0 || a.length < p.length) return false;
        for (uint256 i; i < p.length; ++i) {
            if (a[i] != p[i]) return false;
        }
        return true;
    }

    /// @dev Error(string) (0x08c379a0) and forge's CheatcodeError(string) (0xeeaa9e6f = `cast sig
    ///      "CheatcodeError(string)"`, not declared in forge-std's Vm.sol) -> the message; anything else -> 0x hex.
    function _revertReason(bytes memory reason) internal pure returns (string memory) {
        if (reason.length >= 68 && (bytes4(reason) == bytes4(0x08c379a0) || bytes4(reason) == bytes4(0xeeaa9e6f))) {
            bytes memory payload = new bytes(reason.length - 4);
            for (uint256 i; i < payload.length; ++i) {
                payload[i] = reason[i + 4];
            }
            return abi.decode(payload, (string));
        }
        return vm.toString(reason);
    }
}
