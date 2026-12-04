// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ReplayDOT} from "src/replay/ReplayDOT.sol";
import {ReplayDOTAttacker} from "src/replay/ReplayDOTAttacker.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title AttackDOT: the ReplayDOT attack (forged admin, self-granted minter, mint, swap) on the twin pools.
/// @notice `POOL=protected` or `POOL=hookless` (required), as TWO separate invocations (a combined run cannot work, see
///         below). ORDER: run the PROTECTED attack FIRST (it reverts, so nothing changes on chain), THEN the hookless drain
///         (`AFTER_PROTECTED=1`). F7 counts all supply growth on the token, and a hookless attack leaves the token changed
///         (the attacker keeps the admin and minter roles), so a protected attack run after it is only a side observation.
///         - Hookless: the attack succeeds and drains the pool.
///         - Protected: the attack must REVERT in the hook's `beforeSwap` (ControlDrift, field 1 with the no-epoch hook).
///         MINING A REVERT. `forge script --broadcast` simulates every transaction first and aborts ("Simulated execution
///         failed") if one reverts, which would also discard the other transactions of that run. So the protected attack is
///         sent as a LOW-LEVEL call with an explicit `GAS_LIMIT` (required in broadcast mode) and the script must be run with
///         `--skip-simulation`: the transaction is then sent without gas estimation and MINED with status 0 (reverted). The
///         N1 procedure for choosing `GAS_LIMIT` (G_min and L) is NOT part of this task; the value is the operator's. The
///         revert data is decoded from the local simulation of the same call and logged.
///         The token is shared by both pools: after the hookless attack the attacker already holds the admin and minter
///         roles on the token, so the protected pool sees drift against the control plane it pinned at deploy.
///         The script reverts (nothing is sent) if the protected attack unexpectedly succeeds in the local simulation.
contract AttackDOT is ReplayScriptBase {
    function run() external {
        _manager();
        string memory pool = vm.envOr("POOL", string(""));
        require(_eq(pool, "hookless") || _eq(pool, "protected"), "POOL must be hookless or protected (one per run)");
        uint256 gasLimit = vm.envOr("GAS_LIMIT", uint256(0));
        ReplayDOTAttacker attacker = ReplayDOTAttacker(_dep("dotAttacker"));
        address dot = _dep("replayDOT");
        address usd = _dep("mockUSD");

        if (_eq(pool, "hookless")) {
            _requireProtectedFirst();
            _hookless(attacker, dot, usd);
        }
        if (_eq(pool, "protected")) _protected(attacker, dot, usd, gasLimit);
    }

    function _hookless(ReplayDOTAttacker attacker, address dot, address usd) internal {
        (PoolKey memory k, bool tokenIs0) = _poolKey(dot, usd, address(0));
        (uint256 t0, uint256 u0) = _reserves(k, tokenIs0);
        console2.log("AttackDOT: HOOKLESS pool, reserves BEFORE (rDOT raw, mUSD raw):", t0, u0);
        vm.startBroadcast();
        uint256 out = attacker.run(k, DOT_ATTACK_MINT);
        vm.stopBroadcast();
        (uint256 t1, uint256 u1) = _reserves(k, tokenIs0);
        console2.log("AttackDOT: HOOKLESS pool, reserves AFTER  (rDOT raw, mUSD raw):", t1, u1);
        console2.log("  rDOT minted (raw):", DOT_ATTACK_MINT);
        console2.log("  attacker received mUSD (raw):", out);
        console2.log("  share of the mUSD reserve taken, basis points:", out * 10_000 / u0);
        require(out > 0, "AttackDOT: the hookless attack paid nothing");
    }

    function _protected(ReplayDOTAttacker attacker, address dot, address usd, uint256 gasLimit) internal {
        (PoolKey memory k, bool tokenIs0) = _poolKey(dot, usd, _dep("hookDOT"));
        if (ReplayDOT(dot).hasRole(DEFAULT_ADMIN_ROLE, address(attacker))) {
            console2.log(
                "  NOTE: the attacker already holds the admin role (an earlier hookless attack changed the token)."
            );
            console2.log("  This run is a SIDE OBSERVATION, not the headline protected result.");
        }
        _logReserves("AttackDOT: PROTECTED pool, BEFORE", k, tokenIs0);
        console2.log("  GAS_LIMIT for the call (0 = none):", gasLimit);
        (bool ok, bytes memory ret) =
            _fire(address(attacker), abi.encodeCall(ReplayDOTAttacker.run, (k, DOT_ATTACK_MINT)), gasLimit);
        _logReserves("AttackDOT: PROTECTED pool, AFTER", k, tokenIs0);
        require(!ok, "AttackDOT: UNEXPECTED, the attack SUCCEEDED on the protected pool. Nothing further is sent.");
        console2.log("AttackDOT: the attack REVERTED on the protected pool, as expected");
        _logRevert(ret);
        console2.log(
            "  attacker mUSD balance (simulated; includes the hookless attack if it was mined first):",
            IERC20(usd).balanceOf(address(attacker))
        );
    }
}
