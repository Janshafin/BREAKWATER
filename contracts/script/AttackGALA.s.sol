// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ReplayGALAMinter} from "src/replay/ReplayGALAMinter.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title AttackGALA: the ReplayGALA attack (a bulk mint by a minter that already holds the role) on the twin pools.
/// @notice `POOL=protected` or `POOL=hookless` (required), as TWO separate invocations (a combined run cannot work, see
///         below). ORDER: run the PROTECTED attack FIRST (it reverts, so nothing changes on chain), THEN the hookless drain
///         (`AFTER_PROTECTED=1`). F7 counts all supply growth on the token, and a hookless attack leaves the minted supply
///         in place, so a protected attack run after it sees `moved` = 10 x cap instead of 5 x cap (side observation only).
///         The amount minted is 5 x `velocityCap`, where the cap is 2% of the token reserve of the pool (same formula as the
///         tests and `DeployHook`).
///         - Hookless: the attack succeeds and drains part of the pool.
///         - Protected: the attack must REVERT with `VelocityExceeded` (F1, F2 and F4 are unchanged, so it is not ControlDrift).
///         MINING A REVERT. `forge script --broadcast` simulates every transaction first and aborts ("Simulated execution
///         failed") if one reverts. So the protected attack is sent as a LOW-LEVEL call with an explicit `GAS_LIMIT`
///         (required in broadcast mode) and the script must be run with `--skip-simulation`: the transaction is then sent
///         without gas estimation and MINED with status 0 (reverted). The N1 procedure for choosing `GAS_LIMIT` (G_min and L)
///         is NOT part of this task; the value is the operator's. The revert data is decoded from the local simulation of
///         the same call and logged.
///         The token is shared by both pools. The F7 checkpoint of the protected hook moves only on a swap through it, so
///         after the hookless attack (which mints 5 x cap without touching the hook) the protected attack's "moved" is the
///         whole supply growth since the hook's checkpoint: 10 x cap when the hookless attack ran first, 5 x cap when it did
///         not. The script reverts (nothing is sent) if the protected attack unexpectedly succeeds in the local simulation.
contract AttackGALA is ReplayScriptBase {
    function run() external {
        _manager();
        string memory pool = vm.envOr("POOL", string(""));
        require(_eq(pool, "hookless") || _eq(pool, "protected"), "POOL must be hookless or protected (one per run)");
        uint256 gasLimit = vm.envOr("GAS_LIMIT", uint256(0));
        ReplayGALAMinter attacker = ReplayGALAMinter(_dep("galaMinter"));
        address gala = _dep("replayGALA");
        address usd = _dep("mockUSD");
        uint256 amount = GALA_ATTACK_MULTIPLE * _velocityCap(gala < usd);
        console2.log("AttackGALA: velocityCap (2% of the token reserve, raw):", _velocityCap(gala < usd));
        console2.log("AttackGALA: mint amount (5 x cap, raw):", amount);

        if (_eq(pool, "hookless")) {
            _requireProtectedFirst();
            _hookless(attacker, gala, usd, amount);
        }
        if (_eq(pool, "protected")) _protected(attacker, gala, usd, amount, gasLimit);
    }

    function _hookless(ReplayGALAMinter attacker, address gala, address usd, uint256 amount) internal {
        (PoolKey memory k, bool tokenIs0) = _poolKey(gala, usd, address(0));
        (uint256 t0, uint256 u0) = _reserves(k, tokenIs0);
        console2.log("AttackGALA: HOOKLESS pool, reserves BEFORE (rGALA raw, mUSD raw):", t0, u0);
        vm.startBroadcast();
        uint256 out = attacker.mintAndDump(amount, k);
        vm.stopBroadcast();
        (uint256 t1, uint256 u1) = _reserves(k, tokenIs0);
        console2.log("AttackGALA: HOOKLESS pool, reserves AFTER  (rGALA raw, mUSD raw):", t1, u1);
        console2.log("  attacker received mUSD (raw):", out);
        console2.log("  share of the mUSD reserve taken, basis points:", out * 10_000 / u0);
        require(out > 0, "AttackGALA: the hookless attack paid nothing");
    }

    function _protected(ReplayGALAMinter attacker, address gala, address usd, uint256 amount, uint256 gasLimit)
        internal
    {
        (PoolKey memory k, bool tokenIs0) = _poolKey(gala, usd, _dep("hookGALA"));
        if (IERC20(gala).totalSupply() != INITIAL_SUPPLY) {
            console2.log(
                "  NOTE: token supply differs from the supply at hook deploy (an earlier hookless mint). F7 will count it."
            );
            console2.log("  This run is a SIDE OBSERVATION, not the headline protected result.");
        }
        _logReserves("AttackGALA: PROTECTED pool, BEFORE", k, tokenIs0);
        console2.log("  GAS_LIMIT for the call (0 = none):", gasLimit);
        (bool ok, bytes memory ret) =
            _fire(address(attacker), abi.encodeCall(ReplayGALAMinter.mintAndDump, (amount, k)), gasLimit);
        _logReserves("AttackGALA: PROTECTED pool, AFTER", k, tokenIs0);
        require(!ok, "AttackGALA: UNEXPECTED, the attack SUCCEEDED on the protected pool. Nothing further is sent.");
        console2.log("AttackGALA: the attack REVERTED on the protected pool, as expected");
        _logRevert(ret);
        console2.log(
            "  attacker mUSD balance (simulated; includes the hookless attack if it was mined first):",
            IERC20(usd).balanceOf(address(attacker))
        );
    }
}
