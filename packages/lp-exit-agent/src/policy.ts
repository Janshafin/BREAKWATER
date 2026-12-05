/**
 * `decideExit(state, liquidity, policy)`: the LP agent's whole policy, a pure function.
 *
 * Why these states (contracts/src/BreakwaterHook.sol):
 *   - QUARANTINED: swaps revert `PoolQuarantined` (L202) and adds revert `AddsPaused` (L192); without a reopen before
 *     `quarantinedAt + Q` the pool becomes EXIT_ONLY. The position earns nothing and its exposure is to a token whose
 *     control plane changed without notice.
 *   - EXIT_ONLY: absorbing (L239); swaps and adds revert `PoolExitOnly` forever (L191, L203).
 *   - PENDING (only with `exitOnPending`): the issuer announced a control-plane change; swaps still run, adds are paused
 *     (L192). An LP who does not accept the announced change may leave before it takes effect.
 * Removal never calls the hook (no remove permission, L167-171), so the exit works in every state.
 */
import type { State } from "@breakwater/mock-chain";

export interface ExitPolicy {
  /** Also exit while PENDING (an announced change). Default false. */
  exitOnPending: boolean;
}

export type ExitDecision = { action: "exit"; reason: string } | { action: "none"; reason: string };

export function decideExit(state: State, liquidity: bigint, policy: ExitPolicy): ExitDecision {
  if (liquidity === 0n) return { action: "none", reason: `nothing to remove (liquidity 0), hook ${state}` };
  switch (state) {
    case "QUARANTINED":
      return { action: "exit", reason: "hook QUARANTINED: swaps and adds revert (L192, L202); remove liquidity" };
    case "EXIT_ONLY":
      return { action: "exit", reason: "hook EXIT_ONLY (absorbing, L239): remove liquidity" };
    case "PENDING":
      return policy.exitOnPending
        ? { action: "exit", reason: "hook PENDING and policy exitOnPending: leave before the announced change" }
        : { action: "none", reason: "hook PENDING; policy keeps the position (exitOnPending off)" };
    case "ACTIVE":
      return { action: "none", reason: "hook ACTIVE: keep the position" };
  }
}
