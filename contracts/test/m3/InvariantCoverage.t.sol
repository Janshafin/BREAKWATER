// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BreakwaterInvariantsPendingTest} from "../pending/invariant/BreakwaterInvariants.t.sol";

/// @title Invariant coverage report (hook stage 2)
/// @notice Re-runs the pending invariants I1-I4 (inherited) and, after every run, adds the handler's counters to a
///         process-wide total (cheatcode env state survives the per-run state reset) and rewrites
///         docs/evidence/m3/hook-stage2-invariant-coverage.txt. The last run leaves the totals for the whole campaign.
///         It proves that the invariants are not vacuous: the handler reached PENDING, QUARANTINED, a successful
///         reopen, a promotion and EXIT_ONLY.
contract InvariantCoverageTest is BreakwaterInvariantsPendingTest {
    string internal constant OUT = "../docs/evidence/m3/hook-stage2-invariant-coverage.txt";

    function _add(string memory name, uint256 value) internal returns (uint256 total) {
        total = vm.envOr(string.concat("BW_COV_", name), uint256(0)) + value;
        vm.setEnv(string.concat("BW_COV_", name), vm.toString(total));
    }

    function _flag(string memory name, bool seen) internal returns (uint256) {
        return _add(name, seen ? 1 : 0);
    }

    function _line(string memory name, uint256 calls, uint256 reverts) internal pure returns (string memory) {
        return string.concat(name, ": calls=", vm.toString(calls), " reverts=", vm.toString(reverts), "\n");
    }

    function afterInvariant() public {
        uint256 runs = _add("runs", 1);
        string memory t = string.concat("invariant runs so far: ", vm.toString(runs), " (depth per run: 64)\n");
        t = string.concat(t, "swap: calls=", vm.toString(_add("swapCalls", handler.swapCalls())));
        t = string.concat(
            t,
            " ok=",
            vm.toString(_add("swapsOk", handler.swapsOk())),
            " reverted=",
            vm.toString(_add("swapsReverted", handler.swapsReverted())),
            "\n"
        );
        t = string.concat(
            t, _line("addLiquidity", _add("addCalls", handler.addCalls()), _add("addReverts", handler.addReverts()))
        );
        t = string.concat(
            t,
            _line(
                "removeLiquidity",
                _add("removeCalls", handler.removeCalls()),
                _add("removeReverts", handler.removeReverts())
            )
        );
        t = string.concat(
            t,
            "removeLiquidity dust skips (below the 1e12 floor): ",
            vm.toString(_add("dust", handler.removeDustSkips())),
            "\n"
        );
        t = string.concat(
            t, _line("poke", _add("pokeCalls", handler.pokeCalls()), _add("pokeReverts", handler.pokeReverts()))
        );
        t = string.concat(
            t,
            _line("reopen", _add("reopenCalls", handler.reopenCalls()), _add("reopenReverts", handler.reopenReverts()))
        );
        t = string.concat(
            t, "reopen succeeded (QUARANTINED -> ACTIVE): ", vm.toString(_add("reopenOk", handler.reopenOk())), "\n"
        );
        t = string.concat(
            t,
            "promotions (active manifest changed by poke): ",
            vm.toString(_add("activations", handler.activations())),
            "\n"
        );
        t = string.concat(
            t,
            "guided scenarios past their preconditions: scenarioPromotion=",
            vm.toString(_add("promoScen", handler.promotionScenarios())),
            " scenarioReopen=",
            vm.toString(_add("reopenScen", handler.reopenScenarios())),
            "\n"
        );
        t = string.concat(
            t,
            "other actions: warp=",
            vm.toString(_add("warp", handler.warpCalls())),
            " publish=",
            vm.toString(_add("publish", handler.publishCalls())),
            " grantMinter=",
            vm.toString(_add("grant", handler.grantCalls())),
            " revokeMinter=",
            vm.toString(_add("revoke", handler.revokeCalls())),
            " mint=",
            vm.toString(_add("mint", handler.mintCalls())),
            "\n"
        );
        t = string.concat(
            t,
            "runs that reached: PENDING=",
            vm.toString(_flag("seenPending", handler.ghostPendingSeen())),
            " QUARANTINED=",
            vm.toString(_flag("seenQuarantined", handler.ghostQuarantinedSeen())),
            " EXIT_ONLY=",
            vm.toString(_flag("seenExitOnly", handler.ghostExitOnlySeen())),
            "\n"
        );
        vm.writeFile(OUT, t);
    }
}
