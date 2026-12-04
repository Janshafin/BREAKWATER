// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {BreakwaterHook} from "src/BreakwaterHook.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {ManifestReader} from "src/lib/ManifestReader.sol";

/// @title ReplayScriptBase
/// @notice Shared pieces of the deploy scripts (docs/deploy-runbook.md). SCRIPT-ONLY: nothing here is part of `src/`.
/// @dev    Rules every script built on this base follows:
///         - NO private key, mnemonic or API key anywhere. Broadcast scripts call `vm.startBroadcast()` with NO
///           argument: the signer comes from the command line (`--account <keystore>` typed by the operator, or
///           `--unlocked --sender <address>` on a local anvil).
///         - Chain addresses come from environment variable NAMES only (`POOL_MANAGER`, `POOL_SWAP_TEST`,
///           `POOL_MODIFY_LIQUIDITY_TEST`); nothing is hard-coded and a missing `POOL_MANAGER` is refused.
///         - `deployments/<chainId>.json` holds public addresses only and is written only under `--broadcast`.
///         - The pool shape and the cap formula are the ones of `test/integration/ReplayDOT.t.sol` and
///           `ReplayGALA.t.sol`, so a script run is comparable with the tests.
abstract contract ReplayScriptBase is Script {
    using PoolIdLibrary for PoolKey;

    /// @dev The canonical CREATE2 deployer proxy that `forge script` uses for `new X{salt: s}()`.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    /// @dev EXACTLY these three flags, no others (docs/interfaces.md §10 item 6).
    uint160 internal constant HOOK_FLAGS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;

    uint24 internal constant FEE = 3000;
    int24 internal constant TICK_SPACING = 60;

    // Pool shape: copied from test/integration/ReplayDOT.t.sol and ReplayGALA.t.sol.
    uint256 internal constant POOL_TOKEN = 210_000e18; // funding per pool (about 196,000 tokens go into the position)
    uint256 internal constant POOL_USD = 1_100_000e6;
    uint256 internal constant EXTRA_TOKEN = 10_000e18;
    uint256 internal constant EXTRA_USD = 100_000e6;
    int256 internal constant LIQUIDITY = 4.4e17; // full range
    int24 internal constant PRICE_TICK = 260_160; // |tick|
    /// @dev `velocityCap` = this percent of the token reserve of the pool (Jan's default for GALA; DOT uses it too).
    uint256 internal constant CAP_PERCENT = 2;
    /// @dev ReplayDOT.t.sol ATTACK_MINT.
    uint256 internal constant DOT_ATTACK_MINT = 5_000_000e18;
    /// @dev ReplayGALA.t.sol: the above-cap attack mints this multiple of the cap.
    uint256 internal constant GALA_ATTACK_MULTIPLE = 5;

    bytes32 internal constant DEFAULT_ADMIN_ROLE = 0x00;
    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");

    string internal constant DEP_OBJ = "deployments";

    // ------------------------------------------------------------------ environment (NAMES only)
    function _envAddress(string memory name, string memory hint) internal view returns (address a) {
        a = vm.envOr(name, address(0));
        require(a != address(0), string.concat(name, " is not set. ", hint));
        require(
            a.code.length > 0,
            string.concat(name, " has no code on this chain (chain id ", vm.toString(block.chainid), ")")
        );
    }

    function _manager() internal view returns (IPoolManager) {
        return IPoolManager(
            _envAddress(
                "POOL_MANAGER",
                "Set it to the Uniswap v4 PoolManager of this chain (official Uniswap v4 deployments page). Nothing is hard-coded."
            )
        );
    }

    /// @dev The swap router; refused if it belongs to another PoolManager.
    function _swapRouter() internal view returns (address a) {
        a = _envAddress(
            "POOL_SWAP_TEST", "Set it to the PoolSwapTest of this chain (official Uniswap v4 deployments page)."
        );
        require(
            address(PoolSwapTest(payable(a)).manager()) == address(_manager()),
            "POOL_SWAP_TEST belongs to another PoolManager than POOL_MANAGER"
        );
    }

    function _modifyLiquidityRouter() internal view returns (address a) {
        a = _envAddress(
            "POOL_MODIFY_LIQUIDITY_TEST",
            "Set it to the PoolModifyLiquidityTest of this chain (official Uniswap v4 deployments page)."
        );
    }

    /// @dev `REPLAY=DOT` or `REPLAY=GALA`.
    function _replay() internal view returns (string memory r) {
        r = vm.envOr("REPLAY", string(""));
        require(_eq(r, "DOT") || _eq(r, "GALA"), "REPLAY must be DOT or GALA");
    }

    function _eq(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    /// @dev The account that signs under `vm.startBroadcast()` with no argument (the CLI sender).
    function _broadcaster() internal view returns (address who) {
        (, who,) = vm.readCallers();
    }

    // ------------------------------------------------------------------ deployments/<chainId>.json (public addresses)
    function _depPath() internal view returns (string memory) {
        return string.concat("deployments/", vm.toString(block.chainid), ".json");
    }

    function _depKeys() internal pure returns (string[] memory k) {
        k = new string[](12);
        k[0] = "poolManager";
        k[1] = "poolSwapTest";
        k[2] = "poolModifyLiquidityTest";
        k[3] = "mockUSD";
        k[4] = "replayDOT";
        k[5] = "flawedGateway";
        k[6] = "dotAttacker";
        k[7] = "replayGALA";
        k[8] = "galaMinter";
        k[9] = "hookDOT";
        k[10] = "hookGALA";
        k[11] = "deployer";
    }

    function _dep(string memory key) internal view returns (address) {
        string memory path = _depPath();
        require(
            vm.exists(path), string.concat(path, " not found. Run the earlier scripts first (docs/deploy-runbook.md).")
        );
        string memory j = vm.readFile(path);
        string memory k = string.concat(".", key);
        require(
            vm.keyExistsJson(j, k),
            string.concat("key '", key, "' is missing in ", path, ". Run the earlier scripts first.")
        );
        return vm.parseJsonAddress(j, k);
    }

    function _depOr(string memory key) internal view returns (address) {
        string memory path = _depPath();
        if (!vm.exists(path)) return address(0);
        string memory j = vm.readFile(path);
        string memory k = string.concat(".", key);
        return vm.keyExistsJson(j, k) ? vm.parseJsonAddress(j, k) : address(0);
    }

    function _isBroadcast() internal view returns (bool) {
        return vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) || vm.isContext(VmSafe.ForgeContext.ScriptResume);
    }

    /// @dev Records `key = a` in deployments/<chainId>.json, keeping the other keys. Only under `--broadcast`: a dry run
    ///      must not write addresses that were never deployed.
    function _setDep(string memory key, address a) internal {
        if (!_isBroadcast()) {
            console2.log("  (not broadcasting: deployments file NOT written) ", key, a);
            return;
        }
        string memory path = _depPath();
        if (!vm.exists(path)) vm.writeFile(path, "{}");
        string memory old = vm.readFile(path);
        vm.serializeJson(DEP_OBJ, "{}");
        string memory out = "{}";
        string[] memory keys = _depKeys();
        for (uint256 i; i < keys.length; ++i) {
            address v = _eq(keys[i], key) ? a : _depOrFrom(old, keys[i]);
            if (v != address(0)) out = vm.serializeAddress(DEP_OBJ, keys[i], v);
        }
        vm.writeJson(out, path);
    }

    function _depOrFrom(string memory json, string memory key) private view returns (address) {
        string memory k = string.concat(".", key);
        return vm.keyExistsJson(json, k) ? vm.parseJsonAddress(json, k) : address(0);
    }

    // ------------------------------------------------------------------ pool math (same formulas as the tests)
    function _sqrtPrice(bool tokenIs0) internal pure returns (uint160) {
        return TickMath.getSqrtPriceAtTick(tokenIs0 ? -PRICE_TICK : PRICE_TICK);
    }

    /// @dev Token reserve of ONE full-range pool at its initial price: the formula of the tests' `_reserves`.
    function _tokenReserve(bool tokenIs0) internal pure returns (uint256) {
        uint160 sqrtP = _sqrtPrice(tokenIs0);
        int24 minTick = TickMath.minUsableTick(TICK_SPACING);
        int24 maxTick = TickMath.maxUsableTick(TICK_SPACING);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 liq = uint128(uint256(LIQUIDITY));
        if (tokenIs0) return SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(maxTick), liq, false);
        return SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(minTick), sqrtP, liq, false);
    }

    function _velocityCap(bool tokenIs0) internal pure returns (uint256) {
        return _tokenReserve(tokenIs0) * CAP_PERCENT / 100;
    }

    function _tokenAddress(string memory replay) internal view returns (address) {
        return _dep(_eq(replay, "DOT") ? "replayDOT" : "replayGALA");
    }

    /// @dev Sorted pool key for the replay's token and mUSD; `hooks` is the hook (or 0 for the hookless pool).
    function _poolKey(address token, address usd, address hooks)
        internal
        pure
        returns (PoolKey memory k, bool tokenIs0)
    {
        tokenIs0 = token < usd;
        (address a, address b) = tokenIs0 ? (token, usd) : (usd, token);
        k = PoolKey({
            currency0: Currency.wrap(a),
            currency1: Currency.wrap(b),
            fee: FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(hooks)
        });
    }

    /// @dev Position reserves (token, mUSD) of a full-range pool at its current price, without unclaimed fees (the
    ///      tests' `_reserves`).
    function _reserves(PoolKey memory k, bool tokenIs0) internal view returns (uint256 tokenR, uint256 usdR) {
        IPoolManager m = _manager();
        PoolId id = k.toId();
        (uint160 sqrtP,,,) = StateLibrary.getSlot0(m, id);
        uint128 liq = StateLibrary.getLiquidity(m, id);
        uint256 a0 = SqrtPriceMath.getAmount0Delta(
            sqrtP, TickMath.getSqrtPriceAtTick(TickMath.maxUsableTick(TICK_SPACING)), liq, false
        );
        uint256 a1 = SqrtPriceMath.getAmount1Delta(
            TickMath.getSqrtPriceAtTick(TickMath.minUsableTick(TICK_SPACING)), sqrtP, liq, false
        );
        (tokenR, usdR) = tokenIs0 ? (a0, a1) : (a1, a0);
    }

    /// @dev Supply minted by `DeployReplays` for each token (LP funding for both pools, before any hook exists). It is
    ///      the F7 checkpoint of the hook; any supply above it is growth the hook has not seen yet.
    uint256 internal constant INITIAL_SUPPLY = 2 * POOL_TOKEN + EXTRA_TOKEN;

    /// @dev ORDERING RULE (docs/deploy-runbook.md): run the PROTECTED-pool attack FIRST, THEN the hookless drain.
    ///      F7 counts ALL supply growth on the token, and a hookless attack leaves the token changed (for DOT the attacker
    ///      keeps the admin and minter roles, for GALA the minted supply stays), so a protected attack run after it
    ///      is not the headline result. The protected attack reverts, so running it first changes nothing on chain.
    ///      The hookless run therefore refuses unless the operator confirms with `AFTER_PROTECTED=1` that the protected attack
    ///      already ran.
    function _requireProtectedFirst() internal view {
        require(
            vm.envOr("AFTER_PROTECTED", false),
            "ORDER: run the PROTECTED attack first (POOL=protected: it reverts, so it changes nothing), then this hookless drain with AFTER_PROTECTED=1. A hookless attack changes the shared token and would distort a later protected run."
        );
    }

    /// @dev Sends `data` to `target` inside a broadcast with a LOW-LEVEL call, so a call that reverts does not revert the
    ///      script. `gasLimit` 0 = no cap. In broadcast mode a gas limit is REQUIRED: forge cannot estimate gas for a
    ///      transaction that reverts, and it is only sent (and mined with status 0) under `--skip-simulation` with an
    ///      explicit gas. Returns the result of the local execution of the call (where the revert is decoded from).
    function _fire(address target, bytes memory data, uint256 gasLimit) internal returns (bool ok, bytes memory ret) {
        if (_isBroadcast()) {
            require(gasLimit != 0, "GAS_LIMIT is required to mine a reverting transaction (run with --skip-simulation)");
        }
        vm.startBroadcast();
        (ok, ret) = gasLimit == 0 ? target.call(data) : target.call{gas: gasLimit}(data);
        vm.stopBroadcast();
    }

    function _logReserves(string memory label, PoolKey memory k, bool tokenIs0) internal view {
        (uint256 t, uint256 u) = _reserves(k, tokenIs0);
        console2.log(label);
        console2.log("  reserves (token raw, mUSD raw):", t, u);
    }

    // ------------------------------------------------------------------ the hook spec and the salt
    function _configPath(string memory replay) internal view returns (string memory) {
        string memory def = _eq(replay, "DOT") ? "config/dot.json" : "config/gala.json";
        return vm.envOr("SPEC_FILE", def);
    }

    /// @notice The §4 spec for `replay`, from config/dot.json (`variants.noEpoch`, the headline hook) or config/gala.json,
    ///         with the token, its codehash, `chainId` (= block.chainid) and `velocityCap` filled in from the chain and
    ///         the pool formula. `mode` comes from the config: 1 SNAPSHOT (default) or 0 MANAGED.
    function _spec(string memory replay)
        internal
        view
        returns (FingerprintEncoding.SpecParams memory s, string[] memory labels)
    {
        string memory j = vm.readFile(_configPath(replay));
        address token = _tokenAddress(replay);
        address usd = _dep("mockUSD");
        s.chainId = block.chainid;
        s.rootRegistry = vm.parseJsonAddress(j, ".spec.rootRegistry");
        s.token = token;
        s.T = uint64(vm.parseJsonUint(j, ".spec.T"));
        s.Q = uint64(vm.parseJsonUint(j, ".spec.Q"));
        s.P = uint64(vm.parseJsonUint(j, ".spec.P"));
        s.mode = uint8(vm.parseJsonUint(j, ".spec.mode"));
        s.upgradeClass = uint8(vm.parseJsonUint(j, ".spec.upgradeClass"));
        s.pinnedCodehashes[0] = token.codehash;
        s.velocityCap = _velocityCap(token < usd);
        s.velocityWindow = uint64(vm.parseJsonUint(j, ".spec.velocityWindow"));
        s.G = uint64(vm.parseJsonUint(j, ".spec.G"));
        s.baseFeePips = uint24(vm.parseJsonUint(j, ".spec.baseFeePips"));
        s.ensNode = vm.parseJsonBytes32(j, ".spec.ensNode");
        s.manifestKeyHash = vm.parseJsonBytes32(j, ".spec.manifestKeyHash");
        s.fpVersion = vm.parseJsonUint(j, ".spec.fpVersion");
        s.fieldMask =
            uint16(vm.parseJsonUint(j, _eq(replay, "DOT") ? ".variants.noEpoch.fieldMask" : ".spec.fieldMask"));
        // eids, custody, custodyCaps, oapp, endpoint, safe, aux, maxDropTicks, bandWindow, reopen*: zero or empty (MVP).

        if (s.mode == 0) {
            labels = vm.parseJsonStringArray(j, ".labels");
            (bool nameOk,, bytes32 node) = ManifestReader.encodeName(labels);
            require(nameOk && node == s.ensNode, "config: .spec.ensNode is not namehash(.labels) (MANAGED)");
        } else {
            require(s.mode == 1, "config: .spec.mode must be 1 (SNAPSHOT) or 0 (MANAGED)");
            labels = new string[](0);
        }
    }

    /// @notice The hook init code exactly as the real deploy builds it (creation code plus the abi-encoded constructor
    ///         arguments), the mined CREATE2 salt and the predicted address. The address is also recomputed here, by
    ///         hand, from keccak256(0xff ‖ deployer ‖ salt ‖ initCodeHash) and compared.
    function _mine(FingerprintEncoding.SpecParams memory s, string[] memory labels)
        internal
        view
        returns (bytes32 salt, address predicted, bytes32 initCodeHash, bytes32 argsHash)
    {
        bytes memory args = abi.encode(_manager(), s, labels);
        (predicted, salt) = HookMiner.find(CREATE2_DEPLOYER, HOOK_FLAGS, type(BreakwaterHook).creationCode, args);
        initCodeHash = keccak256(abi.encodePacked(type(BreakwaterHook).creationCode, args));
        argsHash = keccak256(args);
        address again =
            address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, salt, initCodeHash)))));
        require(again == predicted, "miner address != independent keccak256(0xff,deployer,salt,initCodeHash)");
        require(
            uint160(predicted) & Hooks.ALL_HOOK_MASK == HOOK_FLAGS, "mined address does not carry exactly the 3 flags"
        );
    }

    // ------------------------------------------------------------------ revert decoding
    function _slice(bytes memory b, uint256 from) internal pure returns (bytes memory out) {
        out = new bytes(b.length - from);
        for (uint256 i; i < out.length; ++i) {
            out[i] = b[from + i];
        }
    }

    /// @dev Decodes a PoolManager `WrappedError(target, selector, reason, details)` and logs the inner hook error.
    function _logRevert(bytes memory ret) internal pure {
        console2.log("  revert data (raw):");
        console2.logBytes(ret);
        if (ret.length < 4 || bytes4(ret) != CustomRevert.WrappedError.selector) {
            console2.log("  not a PoolManager WrappedError; not decoded");
            return;
        }
        (address target, bytes4 sel, bytes memory reason,) = abi.decode(_slice(ret, 4), (address, bytes4, bytes, bytes));
        console2.log("  WrappedError: target (the hook) =", target);
        console2.log("  wrapped selector:");
        console2.logBytes4(sel);
        bytes4 inner = bytes4(reason);
        if (inner == IBreakwaterHook.ControlDrift.selector) {
            (uint8 field, bytes32 expected, bytes32 live) = abi.decode(_slice(reason, 4), (uint8, bytes32, bytes32));
            console2.log("  inner error: ControlDrift, field =", uint256(field));
            console2.log("  expected field hash:");
            console2.logBytes32(expected);
            console2.log("  live field hash:");
            console2.logBytes32(live);
        } else if (inner == IBreakwaterHook.VelocityExceeded.selector) {
            (uint256 moved, uint256 cap) = abi.decode(_slice(reason, 4), (uint256, uint256));
            console2.log("  inner error: VelocityExceeded, moved =", moved);
            console2.log("  cap                                  =", cap);
        } else {
            console2.log("  inner error selector (not decoded):");
            console2.logBytes4(inner);
        }
    }
}
