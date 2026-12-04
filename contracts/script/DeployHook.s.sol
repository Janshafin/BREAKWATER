// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {BreakwaterHook} from "src/BreakwaterHook.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {ManifestReader} from "src/lib/ManifestReader.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title DeployHook: deploys the real BreakwaterHook at its mined CREATE2 address.
/// @notice For `REPLAY=DOT|GALA`: reads the spec config (`config/dot.json` `variants.noEpoch` for the headline DOT hook,
///         `config/gala.json` for GALA; `SPEC_FILE` can name another file under `config/`), fills in the deployed token,
///         its codehash, `chainId` (= block.chainid) and `velocityCap` = 2% of the token liquidity that `CreateTwinPools` will
///         add (the formula of the tests), mines the salt (same code as `MineHookSalt`), deploys with that salt through the
///         canonical CREATE2 deployer, and ASSERTS that the deployed address equals the mined one.
///         `mode` (config `.spec.mode`): 1 = SNAPSHOT (default), 0 = MANAGED. In MANAGED mode the manifest must already be
///         published on chain: the constructor is strict, so this script checks first and ABORTS, before any transaction,
///         with a clear message if it is not.
contract DeployHook is ReplayScriptBase {
    function run() external {
        string memory replay = _replay();
        IPoolManager manager = _manager();
        (FingerprintEncoding.SpecParams memory s, string[] memory labels) = _spec(replay);
        // MANAGED: the constructor is strict, so check the published manifest FIRST and abort before anything else.
        if (s.mode == 0) _requireManifestPublished(s, labels);
        string memory depKey = _eq(replay, "DOT") ? "hookDOT" : "hookGALA";
        address existing = _depOr(depKey);
        require(
            existing == address(0) || existing.code.length == 0,
            string.concat(
                depKey,
                " is already deployed in ",
                _depPath(),
                ". One hook protects one pool: remove the entry to deploy another."
            )
        );

        (bytes32 salt, address predicted, bytes32 initCodeHash,) = _mine(s, labels);

        vm.startBroadcast();
        BreakwaterHook hook = new BreakwaterHook{salt: salt}(manager, s, labels);
        vm.stopBroadcast();

        require(address(hook) == predicted, "DeployHook: deployed address != mined address");
        require(
            uint160(address(hook)) & Hooks.ALL_HOOK_MASK == HOOK_FLAGS,
            "DeployHook: deployed address bits != exactly the 3 flags"
        );
        require(uint8(hook.status().state) == uint8(IBreakwaterHook.State.ACTIVE), "DeployHook: hook is not ACTIVE");

        console2.log("DeployHook for", replay);
        console2.log("  hook address (== mined):", address(hook));
        console2.log("  salt (bytes32):");
        console2.logBytes32(salt);
        console2.log("  init-code hash:");
        console2.logBytes32(initCodeHash);
        console2.log("  address low 14 bits:", uint256(uint160(address(hook)) & Hooks.ALL_HOOK_MASK));
        console2.log("  required flags     :", uint256(HOOK_FLAGS));
        console2.log("  velocityCap (raw)  :", s.velocityCap);
        console2.log("  hook specHash:");
        console2.logBytes32(hook.specHash());
        _setDep(depKey, address(hook));
    }

    /// @dev MANAGED only. Aborts before any transaction if the issuer's manifest is not readable on this chain or names
    ///      another spec. (The constructor also checks the live swap hash; that check is the constructor's.)
    function _requireManifestPublished(FingerprintEncoding.SpecParams memory s, string[] memory labels) internal view {
        (bool ok,,, bytes32 mSpec) = ManifestReader.read(s.rootRegistry, labels);
        require(
            ok,
            "DeployHook ABORTED (MANAGED): the breakwater.manifest record is NOT published (or is malformed) for the issuer name in config .labels on this chain. The hook constructor is strict: publish the manifest first. Nothing was sent."
        );
        require(
            mSpec == FingerprintEncoding.specHash(s),
            "DeployHook ABORTED (MANAGED): the published manifest names a different specHash than this spec. Nothing was sent."
        );
    }
}
