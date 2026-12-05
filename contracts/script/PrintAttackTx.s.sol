// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ReplayDOTAttacker} from "src/replay/ReplayDOTAttacker.sol";
import {ReplayGALAMinter} from "src/replay/ReplayGALAMinter.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title PrintAttackTx: prints the exact target and calldata of the PROTECTED-pool attack, for `cast mktx`.
/// @notice READ-ONLY. No broadcast, no signing, no key: it only reads `deployments/<chainId>.json` and the pool state, and
///         prints `ATTACK_TO` and `ATTACK_DATA`. The bytes are built with the same code as `AttackDOT` / `AttackGALA`
///         (`abi.encodeCall` of the same function, the same pool key, the same amount), so a transaction made with
///         `cast mktx --gas-limit <L> $ATTACK_TO $ATTACK_DATA` is the transaction the attack script would send.
///         Why it exists: the N1 procedure signs the reverting attack ONCE (`cast mktx`) and publishes the same bytes to a
///         fork first and to Sepolia second (docs/sepolia-run-sheet.md). `REPLAY=DOT|GALA` selects the replay.
contract PrintAttackTx is ReplayScriptBase {
    function run() external view {
        _manager();
        string memory replay = _replay();
        address token = _tokenAddress(replay);
        address usd = _dep("mockUSD");
        bool isDot = _eq(replay, "DOT");
        (PoolKey memory k, bool tokenIs0) = _poolKey(token, usd, _dep(isDot ? "hookDOT" : "hookGALA"));
        address to;
        bytes memory data;
        uint256 amount;
        if (isDot) {
            to = _dep("dotAttacker");
            amount = DOT_ATTACK_MINT;
            data = abi.encodeCall(ReplayDOTAttacker.run, (k, amount));
        } else {
            to = _dep("galaMinter");
            amount = GALA_ATTACK_MULTIPLE * _velocityCap(tokenIs0);
            data = abi.encodeCall(ReplayGALAMinter.mintAndDump, (amount, k));
        }
        console2.log("PrintAttackTx for", replay, "(PROTECTED pool; read-only, nothing is sent)");
        console2.log("  mint amount (raw):", amount);
        console2.log("  token is currency0:", tokenIs0);
        console2.log("  ATTACK_TO=", to);
        console2.log("  ATTACK_DATA=");
        console2.logBytes(data);
    }
}
