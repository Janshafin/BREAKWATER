/**
 * `decide(snapshot, now)`: the keeper's whole policy, as a pure function. No I/O, no clock, no randomness.
 *
 * It mirrors the rules of `contracts/src/BreakwaterHook.sol` (`poke`, `reopen`, `_updatePending`). Rules are tried
 * in this order and the first match wins (the approved D3 plan):
 *
 *   G1 a transaction of ours is in flight              → none
 *   G2 EXIT_ONLY (absorbing)                           → none
 *   QUARANTINED
 *   Q1 now >= quarantinedAt + Q                        → poke   (the hook moves to EXIT_ONLY; reopen is already closed)
 *   Q2 SNAPSHOT                                        → none   (reopen impossible, A-H7)
 *   Q3 MANAGED and reopen eligible (A-H6 order)        → reopen
 *   Q4 MANAGED, pending, heartbeat due                 → poke   (A-H5 keeps the heartbeat)
 *   Q5 MANAGED, no poke of ours for P                  → poke   (ENS discovery)
 *   Q6 otherwise                                       → none   (names what blocks reopen)
 *   ACTIVE / PENDING
 *   D1 live field unreadable                           → poke   (quarantines on that field)
 *   D2 MANAGED, live == pending != active, matured     → poke   (promotion)
 *   D4 live != active, anything else                   → poke   (quarantines; includes an immature pending, A-H4)
 *   D5 F7 watch: supply above its baseline             → poke   (F7 observation)
 *   D6 MANAGED, pending, heartbeat due                 → poke
 *   D7 MANAGED, no poke of ours for P                  → poke   (ENS discovery)
 *   D8 otherwise                                       → none
 *
 * Repeat guard (R0, and D3 for a D2 promotion): an action is not sent again for a snapshot with the same key within
 * P of the last send. The key covers every hook value a poke or reopen can change, so an unchanged key means the
 * last send had no effect (for D2: ENS did not confirm the pending manifest, A-H14, and `poke()` returned silently).
 */
import type { Decision, Hash32, RuleId, Snapshot } from "./types.ts";
import { ZERO32 } from "./types.ts";

/** Identity of the hook-visible state: what a mined poke or reopen would change. */
export function decisionKey(s: Snapshot): string {
  const live = s.live.ok ? s.live.hash : `unreadable:${s.live.field}`;
  const supply = s.supply === null ? "-" : `${s.supply.now}/${s.supply.baseline}`;
  return [
    s.state,
    s.active,
    s.pending,
    s.pendingFirstSeen,
    s.pendingLastSeen,
    s.quarantinedAt,
    live,
    supply,
  ].join("|");
}

const short = (h: Hash32): string => `${h.slice(0, 10)}…`;

export function decide(s: Snapshot, now: bigint): Decision {
  const key = decisionKey(s);
  const d = proposed(s, now);
  if (d.action === "none") return { ...d, key };

  const last = s.lastSent;
  if (last !== null && last.action === d.action && last.key === key && now - last.at < s.timings.P) {
    const retry = last.at + s.timings.P;
    if (d.rule === "D2") {
      return { action: "none", rule: "D3", reason: `frozen: ENS did not confirm the matured pending (A-H14); retry at ${retry}`, key };
    }
    return { action: "none", rule: "R0", reason: `${d.rule} already sent for this state (no effect yet); retry at ${retry}`, key };
  }
  return { ...d, key };
}

type Proposal = { action: Decision["action"]; rule: RuleId; reason: string };

function proposed(s: Snapshot, now: bigint): Proposal {
  const { T, P, Q } = s.timings;
  const { heartbeatLead } = s.margins;
  const managed = s.mode === "MANAGED";
  const hasPending = s.pending !== ZERO32;
  const heartbeatDue = hasPending && now - s.pendingLastSeen >= P - heartbeatLead;
  const discoveryDue = managed && (s.lastPokeAt === null || now - s.lastPokeAt >= P);

  if (s.inflight !== null) return { action: "none", rule: "G1", reason: `tx in flight ${s.inflight}` };
  if (s.state === "EXIT_ONLY") return { action: "none", rule: "G2", reason: "exit-only (absorbing)" };

  if (s.state === "QUARANTINED") {
    const deadline = s.quarantinedAt + Q;
    const field = s.quarantineField === null ? "?" : String(s.quarantineField);
    if (now >= deadline) return { action: "poke", rule: "Q1", reason: `Q elapsed (deadline ${deadline}) → EXIT_ONLY` };
    if (!managed) {
      return { action: "none", rule: "Q2", reason: `quarantined field ${field}; SNAPSHOT cannot reopen (A-H7); exit-only at ${deadline}` };
    }

    const blocker = reopenBlocker(s, now, deadline);
    if (blocker === null) return { action: "reopen", rule: "Q3", reason: "reopen eligible (A-H6)" };
    if (heartbeatDue) return { action: "poke", rule: "Q4", reason: "heartbeat while quarantined (A-H5)" };
    if (discoveryDue) return { action: "poke", rule: "Q5", reason: "ENS discovery while quarantined" };
    return { action: "none", rule: "Q6", reason: `quarantined field ${field}; ${blocker}` };
  }

  // ACTIVE or PENDING
  if (!s.live.ok) return { action: "poke", rule: "D1", reason: `field ${s.live.field} unreadable → quarantine` };
  const live = s.live.hash;
  if (live !== s.active) {
    if (managed && hasPending && live === s.pending && now >= s.pendingFirstSeen + T) {
      return { action: "poke", rule: "D2", reason: `promote matured pending ${short(s.pending)}` };
    }
    const immature = hasPending && live === s.pending ? " (live == immature pending, A-H4)" : "";
    return { action: "poke", rule: "D4", reason: `unannounced drift live ${short(live)} != active ${short(s.active)}${immature} → quarantine` };
  }
  if (s.supply !== null && s.supply.now > s.supply.baseline) {
    return { action: "poke", rule: "D5", reason: `supply +${s.supply.now - s.supply.baseline} observed (F7)` };
  }
  if (managed && heartbeatDue) return { action: "poke", rule: "D6", reason: "heartbeat pending (keeps notice clock)" };
  if (discoveryDue) return { action: "poke", rule: "D7", reason: "ENS discovery" };
  return { action: "none", rule: "D8", reason: "in sync" };
}

/**
 * Why `reopen()` would not succeed now, in the hook's check order (A-H6), or null if every rule the keeper can see
 * holds. The ENS check itself is left to the simulation that precedes any send.
 */
function reopenBlocker(s: Snapshot, now: bigint, deadline: bigint): string | null {
  const { T, P } = s.timings;
  if (now + s.margins.deadlineMargin >= deadline) return `reopen window closing (deadline ${deadline})`;
  if (s.pending === ZERO32) return "no pending manifest";
  if (s.pendingFirstSeen <= s.quarantinedAt) return "pending predates quarantine";
  const due = s.pendingFirstSeen + T;
  if (now < due) return `notice: ${due - now}s left`;
  if (!s.live.ok) return `live field ${s.live.field} unreadable`;
  if (s.live.hash !== s.pending) return "live != pending";
  if (now - s.pendingLastSeen > P) return "heartbeat lapsed";
  return null;
}
