// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {G3ProbeHookBase, G3ProbeHook3, G3ProbeHook4} from "../src/G3ProbeHooks.sol";

/// @title G3: HookMiner flag mining (M2 feasibility gate; SPIKE code, NOT product code)
/// @notice Mines CREATE2 salts with the pinned v4-periphery HookMiner (`src/utils/HookMiner.sol`, periphery
///         7ebd04b) for BOTH permission sets, deploys through the canonical CREATE2 deployer proxy and checks the
///         address bits, BaseHook's constructor validation, exact rejection data and a pool smoke run.
///         - FLAGS4 = BEFORE_INITIALIZE | BEFORE_ADD_LIQUIDITY | BEFORE_SWAP | AFTER_SWAP (BUILD_PLAN Step 7 wording)
///         - FLAGS3 = BEFORE_INITIALIZE | BEFORE_ADD_LIQUIDITY | BEFORE_SWAP              (Plan v3 core hook)
///         The salts are specific to the probe init code (bytecode incl. metadata hash) and to the constructor
///         argument (the local Deployers PoolManager address). They are NOT the M3 deploy salt.
contract G3HookMinerTest is Deployers {
    /// @dev Canonical CREATE2 deployer proxy ("Arachnid" deterministic-deployment-proxy), used by `forge script`.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    /// @dev Its well-known 69-byte runtime code.
    bytes internal constant CREATE2_DEPLOYER_RUNTIME =
        hex"7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";

    uint160 internal constant FLAGS3 =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;
    uint160 internal constant FLAGS4 = FLAGS3 | Hooks.AFTER_SWAP_FLAG;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();
    }

    // ------------------------------------------------------------------ canonical deployer

    function test_G3_canonicalCreate2DeployerPresentInTestEvm() public {
        bool etched = _ensureCanonicalDeployer();
        assertFalse(etched, "0x4e59 already has code in the forge test EVM (no etch needed)");
        assertEq(CREATE2_DEPLOYER.code.length, 69, "69-byte runtime");
        assertEq(CREATE2_DEPLOYER.code, CREATE2_DEPLOYER_RUNTIME, "byte-identical to the well-known runtime");
    }

    // ------------------------------------------------------------------ mine + deploy + smoke

    /// @notice BUILD_PLAN wording: the 4-flag set (includes afterSwap).
    function test_G3_flags4_mineDeployViaCanonicalDeployerAndSmoke() public {
        address hook = _mineAndDeploy("FLAGS4", FLAGS4, type(G3ProbeHook4).creationCode);
        assertEq(uint256(FLAGS4), 0x2000 | 0x0800 | 0x0080 | 0x0040, "FLAGS4 bits");
        _smoke(hook, true);
    }

    /// @notice Plan v3 core set (no afterSwap).
    function test_G3_flags3_mineDeployViaCanonicalDeployerAndSmoke() public {
        address hook = _mineAndDeploy("FLAGS3", FLAGS3, type(G3ProbeHook3).creationCode);
        assertEq(uint256(FLAGS3), 0x2000 | 0x0800 | 0x0080, "FLAGS3 bits");
        _smoke(hook, false);
    }

    /// @notice Deploying 3-flag init code with a salt mined for the 4-flag set fails closed at the canonical deployer:
    ///         the constructor reverts and the proxy reverts with EMPTY data (it does not bubble the reason).
    function test_G3_canonicalDeployerRejects3FlagCodeAt4FlagAddress() public {
        _ensureCanonicalDeployer();
        bytes memory args = abi.encode(address(manager));
        (address predicted, bytes32 salt) =
            HookMiner.find(CREATE2_DEPLOYER, FLAGS4, type(G3ProbeHook3).creationCode, args);
        assertEq(uint160(predicted) & Hooks.ALL_HOOK_MASK, FLAGS4);
        (bool ok, bytes memory ret) =
            CREATE2_DEPLOYER.call(abi.encodePacked(salt, type(G3ProbeHook3).creationCode, args));
        assertFalse(ok, "deployer call must revert");
        assertEq(ret.length, 0, "deployer reverts with empty data");
        assertEq(predicted.code.length, 0, "nothing deployed");
        console2.log("G3|reject-at-deployer|probe=G3ProbeHook3|flags=FLAGS4|salt=", uint256(salt));
    }

    // ------------------------------------------------------------------ exact rejection data (etch + constructor call)

    function test_G3_probe4_rejectsExtraBeforeRemoveLiquidity() public {
        _assertRejected(type(G3ProbeHook4).creationCode, _at(0x1001, FLAGS4 | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
    }

    function test_G3_probe4_rejectsMissingBeforeSwap() public {
        _assertRejected(type(G3ProbeHook4).creationCode, _at(0x1002, FLAGS4 & ~Hooks.BEFORE_SWAP_FLAG));
    }

    function test_G3_probe3_rejectsExtraBeforeRemoveLiquidity() public {
        _assertRejected(type(G3ProbeHook3).creationCode, _at(0x1003, FLAGS3 | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG));
    }

    function test_G3_probe3_rejectsExtraAfterSwap() public {
        _assertRejected(type(G3ProbeHook3).creationCode, _at(0x1004, FLAGS3 | Hooks.AFTER_SWAP_FLAG));
    }

    function test_G3_probe3_rejectsMissingBeforeSwap() public {
        _assertRejected(type(G3ProbeHook3).creationCode, _at(0x1005, FLAGS3 & ~Hooks.BEFORE_SWAP_FLAG));
    }

    /// @notice Positive controls for the etch technique, then every single-bit deviation (14 per probe) rejected.
    function test_G3_everySingleBitDeviationRejected_bothProbes() public {
        _assertAccepted(type(G3ProbeHook3).creationCode, _at(0x2000, FLAGS3), FLAGS3);
        _assertAccepted(type(G3ProbeHook4).creationCode, _at(0x2001, FLAGS4), FLAGS4);
        for (uint160 i; i < 14; ++i) {
            uint160 bit = uint160(1) << i;
            _assertRejected(type(G3ProbeHook3).creationCode, _at(0x3000 + i, FLAGS3 ^ bit));
            _assertRejected(type(G3ProbeHook4).creationCode, _at(0x4000 + i, FLAGS4 ^ bit));
        }
    }

    // ------------------------------------------------------------------ fuzz

    /// @notice For fuzzed addresses, construction succeeds iff the low 14 bits equal the probe's flags exactly,
    ///         checked against a bit-by-bit reference predicate. `exact` forces the low bits to the flags so the
    ///         success branch is exercised (a uniform address matches with probability 2^-14 only).
    function testFuzz_G3_constructionSucceedsIffExactFlags(uint160 high, uint16 low, bool exact, bool use4) public {
        uint160 flags = use4 ? FLAGS4 : FLAGS3;
        uint160 lowBits = exact ? flags : (uint160(low) & Hooks.ALL_HOOK_MASK);
        uint160 raw = (high & ~Hooks.ALL_HOOK_MASK) | lowBits;
        address target = address(raw);
        vm.assume(raw > type(uint24).max);
        assumeNotPrecompile(target);
        assumeNotForgeAddress(target);
        vm.assume(target.code.length == 0);

        bool expected = _referencePredicate(raw, flags);
        bytes memory creationCode = use4 ? type(G3ProbeHook4).creationCode : type(G3ProbeHook3).creationCode;
        vm.etch(target, abi.encodePacked(creationCode, abi.encode(address(manager))));
        (bool ok, bytes memory ret) = target.call("");
        assertEq(ok, expected, "constructor outcome == reference predicate");
        if (ok) {
            assertGt(ret.length, 0, "runtime code returned");
        } else {
            assertEq(ret, abi.encodeWithSelector(Hooks.HookAddressNotValid.selector, target), "exact revert data");
        }
    }

    // ------------------------------------------------------------------ helpers

    /// @dev Bit-by-bit reference: every one of the 14 permission bits of `raw` equals the corresponding flag bit.
    function _referencePredicate(uint160 raw, uint160 flags) internal pure returns (bool) {
        for (uint256 i; i < 14; ++i) {
            if (((raw >> i) & 1) != ((flags >> i) & 1)) return false;
        }
        return true;
    }

    /// @dev Returns true iff it had to etch the canonical deployer runtime (recorded in the log).
    function _ensureCanonicalDeployer() internal returns (bool etched) {
        if (CREATE2_DEPLOYER.code.length == 0) {
            vm.etch(CREATE2_DEPLOYER, CREATE2_DEPLOYER_RUNTIME);
            console2.log("G3|create2-deployer|ETCHED well-known runtime");
            return true;
        }
        assertEq(CREATE2_DEPLOYER.code, CREATE2_DEPLOYER_RUNTIME, "existing code is the well-known runtime");
        console2.log("G3|create2-deployer|PRESENT (not etched)|codeLength=", CREATE2_DEPLOYER.code.length);
    }

    function _mineAndDeploy(string memory label, uint160 flags, bytes memory creationCode)
        internal
        returns (address deployed)
    {
        bool etched = _ensureCanonicalDeployer();
        bytes memory initcode = abi.encodePacked(creationCode, abi.encode(address(manager)));
        (address predicted, bytes32 salt) = _mineLogged(label, flags, creationCode);
        console2.log(string.concat("G3|", label, "|initcodeHash="), vm.toString(keccak256(initcode)));
        console2.log(string.concat("G3|", label, "|deployerEtched="), etched);
        deployed = _deployAndCheck(predicted, salt, initcode, flags);
        console2.log(string.concat("G3|", label, "|deployed="), deployed);
    }

    /// @dev Split out of `_mineAndDeploy` only to avoid stack-too-deep without via_ir (G7 must keep M1's settings).
    function _mineLogged(string memory label, uint160 flags, bytes memory creationCode)
        internal
        returns (address predicted, bytes32 salt)
    {
        bytes memory args = abi.encode(address(manager));
        uint256 t0 = vm.unixTime();
        uint256 g0 = gasleft();
        (predicted, salt) = HookMiner.find(CREATE2_DEPLOYER, flags, creationCode, args);
        uint256 minerGas = g0 - gasleft();
        uint256 ms = vm.unixTime() - t0;
        console2.log(string.concat("G3|", label, "|flags="), uint256(flags));
        console2.log(string.concat("G3|", label, "|salt="), uint256(salt));
        console2.log(string.concat("G3|", label, "|candidatesTried(salt+1)="), uint256(salt) + 1);
        console2.log(string.concat("G3|", label, "|predicted="), predicted);
        console2.log(string.concat("G3|", label, "|minerWallMs(vm.unixTime)="), ms);
        console2.log(string.concat("G3|", label, "|minerGas="), minerGas);
        console2.log(string.concat("G3|", label, "|poolManagerArg="), address(manager));
    }

    function _deployAndCheck(address predicted, bytes32 salt, bytes memory initcode, uint160 flags)
        internal
        returns (address deployed)
    {
        assertLt(uint256(salt), 160_444, "within HookMiner.MAX_LOOP");
        address recomputed = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, salt, keccak256(initcode)))))
        );
        assertEq(recomputed, predicted, "independent CREATE2 recomputation");
        assertEq(predicted.code.length, 0, "predicted address empty before deploy");

        (bool ok, bytes memory ret) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, initcode));
        assertTrue(ok, "canonical deployer call succeeded (BaseHook validateHookAddress passed)");
        assertEq(ret.length, 20, "deployer returns 20 raw address bytes");
        deployed = address(bytes20(ret));
        assertEq(deployed, predicted, "deployed == predicted");
        assertGt(deployed.code.length, 0, "runtime code at the mined address");
        assertEq(uint160(deployed) & Hooks.ALL_HOOK_MASK, flags, "low 14 bits == flags EXACTLY");
        assertEq(address(G3ProbeHookBase(deployed).poolManager()), address(manager), "constructor arg");
        assertEq(_permissionBits(G3ProbeHookBase(deployed).getHookPermissions()), flags, "getHookPermissions == flags");
        _assertAll14(deployed, flags);
    }

    function _assertAll14(address hook, uint160 flags) internal pure {
        uint160[14] memory all = [
            Hooks.BEFORE_INITIALIZE_FLAG,
            Hooks.AFTER_INITIALIZE_FLAG,
            Hooks.BEFORE_ADD_LIQUIDITY_FLAG,
            Hooks.AFTER_ADD_LIQUIDITY_FLAG,
            Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG,
            Hooks.AFTER_REMOVE_LIQUIDITY_FLAG,
            Hooks.BEFORE_SWAP_FLAG,
            Hooks.AFTER_SWAP_FLAG,
            Hooks.BEFORE_DONATE_FLAG,
            Hooks.AFTER_DONATE_FLAG,
            Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG,
            Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG,
            Hooks.AFTER_ADD_LIQUIDITY_RETURNS_DELTA_FLAG,
            Hooks.AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA_FLAG
        ];
        uint160 seen;
        for (uint256 i; i < 14; ++i) {
            assertEq(Hooks.hasPermission(IHooks(hook), all[i]), (flags & all[i]) != 0, "hasPermission per flag");
            seen |= all[i];
        }
        assertEq(seen, Hooks.ALL_HOOK_MASK, "the 14 flags cover ALL_HOOK_MASK");
    }

    function _permissionBits(Hooks.Permissions memory p) internal pure returns (uint160 bits) {
        if (p.beforeInitialize) bits |= Hooks.BEFORE_INITIALIZE_FLAG;
        if (p.afterInitialize) bits |= Hooks.AFTER_INITIALIZE_FLAG;
        if (p.beforeAddLiquidity) bits |= Hooks.BEFORE_ADD_LIQUIDITY_FLAG;
        if (p.afterAddLiquidity) bits |= Hooks.AFTER_ADD_LIQUIDITY_FLAG;
        if (p.beforeRemoveLiquidity) bits |= Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG;
        if (p.afterRemoveLiquidity) bits |= Hooks.AFTER_REMOVE_LIQUIDITY_FLAG;
        if (p.beforeSwap) bits |= Hooks.BEFORE_SWAP_FLAG;
        if (p.afterSwap) bits |= Hooks.AFTER_SWAP_FLAG;
        if (p.beforeDonate) bits |= Hooks.BEFORE_DONATE_FLAG;
        if (p.afterDonate) bits |= Hooks.AFTER_DONATE_FLAG;
        if (p.beforeSwapReturnDelta) bits |= Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG;
        if (p.afterSwapReturnDelta) bits |= Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
        if (p.afterAddLiquidityReturnDelta) bits |= Hooks.AFTER_ADD_LIQUIDITY_RETURNS_DELTA_FLAG;
        if (p.afterRemoveLiquidityReturnDelta) bits |= Hooks.AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA_FLAG;
    }

    /// @dev A fresh empty address carrying `flags` in its low 14 bits; `tag` keeps addresses distinct per case.
    function _at(uint160 tag, uint160 flags) internal pure returns (address) {
        return address((uint160(0x4444) << 144) | (tag << 14) | flags);
    }

    /// @dev Runs the probe constructor AT `target` (same technique as contracts/test/m1/HookFlagsProbe.t.sol) so the
    ///      exact revert data is visible; forge-std deployCodeTo would replace it with a generic string.
    function _assertRejected(bytes memory creationCode, address target) internal {
        vm.etch(target, abi.encodePacked(creationCode, abi.encode(address(manager))));
        (bool ok, bytes memory ret) = target.call("");
        assertFalse(ok, "constructor must revert");
        assertEq(ret, abi.encodeWithSelector(Hooks.HookAddressNotValid.selector, target), "exact revert data");
    }

    function _assertAccepted(bytes memory creationCode, address target, uint160 flags) internal {
        vm.etch(target, abi.encodePacked(creationCode, abi.encode(address(manager))));
        (bool ok, bytes memory runtime) = target.call("");
        assertTrue(ok, "constructor must succeed");
        vm.etch(target, runtime);
        assertEq(_permissionBits(G3ProbeHookBase(target).getHookPermissions()), flags);
    }

    /// @dev Initialise a pool on the local PoolManager with `hook`, add liquidity, swap both ways, remove liquidity.
    function _smoke(address hook, bool hasAfterSwap) internal {
        G3ProbeHookBase h = G3ProbeHookBase(hook);
        (PoolKey memory k,) = initPool(currency0, currency1, IHooks(hook), 3000, SQRT_PRICE_1_1);
        assertEq(h.beforeInitializeCount(), 1, "beforeInitialize called");
        modifyLiquidityRouter.modifyLiquidity(k, LIQUIDITY_PARAMS, ZERO_BYTES);
        assertEq(h.beforeAddLiquidityCount(), 1, "beforeAddLiquidity called");
        swap(k, true, -1e15, ZERO_BYTES);
        swap(k, false, -1e15, ZERO_BYTES);
        assertEq(h.beforeSwapCount(), 2, "beforeSwap called twice");
        if (hasAfterSwap) assertEq(G3ProbeHook4(hook).afterSwapCount(), 2, "afterSwap called twice");
        // No removal flag on either probe: BaseHook's default beforeRemoveLiquidity would revert HookNotImplemented
        // if the PoolManager called it, so a successful removal shows the hook is not on the removal path.
        modifyLiquidityRouter.modifyLiquidity(k, REMOVE_LIQUIDITY_PARAMS, ZERO_BYTES);
        assertEq(h.beforeAddLiquidityCount(), 1, "removal did not call beforeAddLiquidity");
        console2.log("G3|smoke|ok|hook=", hook);
    }
}
