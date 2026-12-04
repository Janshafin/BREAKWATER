// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {BreakwaterHook} from "src/BreakwaterHook.sol";
import {FingerprintEncoding} from "src/lib/FingerprintEncoding.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";
import {GitBlobHash} from "./lib/GitBlobHash.sol";

/// @title MineHookSalt: pure compute, NO broadcast. Mines the CREATE2 salt of the real hook deploy.
/// @notice For `REPLAY=DOT|GALA` it builds the hook init code EXACTLY as `DeployHook` will (creation code plus the
///         abi-encoded constructor arguments: PoolManager, the §4 spec with the deployed token, its codehash and
///         `velocityCap`, and the labels), then mines with v4-periphery `HookMiner` against the canonical CREATE2 deployer
///         0x4e59b44847b379578588920cA78FbF26c0B4956C and the PoolManager given by POOL_MANAGER, for EXACTLY
///         BEFORE_INITIALIZE | BEFORE_ADD_LIQUIDITY | BEFORE_SWAP. It prints the salt, the predicted address, the init-code
///         hash and the git blob id of `src/BreakwaterHook.sol` (the same value as `git hash-object`), and it recomputes the
///         address by hand from keccak256(0xff ‖ deployer ‖ salt ‖ initCodeHash).
/// @dev    The salt depends on the token address, the spec and the PoolManager (all in the init code), so it must be mined
///         AFTER the token is deployed, and again for every hook. It needs a node to read the token's codehash: run it
///         with `--rpc-url` (a local anvil in the dry-run). It sends no transaction.
contract MineHookSalt is ReplayScriptBase {
    function run() external view {
        string memory replay = _replay();
        (FingerprintEncoding.SpecParams memory s, string[] memory labels) = _spec(replay);
        (bytes32 salt, address predicted, bytes32 initCodeHash, bytes32 argsHash) = _mine(s, labels);

        console2.log("MineHookSalt (no broadcast) for", replay);
        console2.log("  chain id               :", block.chainid);
        console2.log("  mode (1 SNAPSHOT/0 MANAGED):", uint256(s.mode));
        console2.log("  token                  :", s.token);
        console2.log("  PoolManager            :", address(_manager()));
        console2.log("  CREATE2 deployer       :", CREATE2_DEPLOYER);
        console2.log("  flags (required)       :", uint256(HOOK_FLAGS));
        console2.log("  velocityCap (2% of the token reserve):", s.velocityCap);
        console2.log("  fieldMask              :", uint256(s.fieldMask));
        console2.log("  salt (bytes32):");
        console2.logBytes32(salt);
        console2.log("  salt (decimal)         :", uint256(salt));
        console2.log("  predicted hook address :", predicted);
        console2.log("  address low 14 bits    :", uint256(uint160(predicted) & Hooks.ALL_HOOK_MASK));
        console2.log("  init-code hash (creation code + constructor args):");
        console2.logBytes32(initCodeHash);
        console2.log("  constructor-args hash:");
        console2.logBytes32(argsHash);
        console2.log("  creation-code hash (no args):");
        console2.logBytes32(keccak256(type(BreakwaterHook).creationCode));
        console2.log("  git blob id of src/BreakwaterHook.sol:");
        console2.logBytes20(GitBlobHash.blobId(bytes(vm.readFile("src/BreakwaterHook.sol"))));
        console2.log("  independent recomputation matched the miner: yes (the script reverts otherwise)");
    }
}
