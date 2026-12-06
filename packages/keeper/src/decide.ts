/**
 * `decide(state, ens, now, spec)`: the keeper's whole policy, as a pure function. No I/O, no clock, no randomness.
 *
 * It predicts what `poke()` / `reopen()` of contracts/src/BreakwaterHook.sol would do at `now`, and picks the call
 * that moves the hook forward. Line numbers (Lnnn) are those of BreakwaterHook.sol. Rules are tried in this order and
 * the first match wins:
 *
 *   G1 a transaction of ours is in flight                                  → NONE
 *   G2 EXIT_ONLY: poke is a no-op (L239), reopen reverts (L291)            → NONE
 *   QUARANTINED
 *   Q1 now >= quarantinedAt + Q (L241)                                     → POKE   (EXIT_ONLY, L242-245)
 *   Q2 SNAPSHOT: before the deadline poke does nothing (L247) and reopen
 *      can never pass the ENS check (L301-303)                             → NONE
 *   Q3 reopen() would pass every check of L291-304                         → REOPEN
 *   Q4 the pending manifest expired (firstSeen + T + G, L374-381)          → POKE   (frees the slot)
 *   Q5 ENS names a manifest not yet in the slot (L249, L401-407; after an
 *      F7 quarantine also one equal to the active one, L249 acceptActive) → POKE   (records it: firstSeen > quarantinedAt)
 *   Q6 eligible pending (firstSeen > quarantinedAt, L295) confirmed by ENS,
 *      heartbeat due                                                      → POKE   (refreshes lastSeen, L398; no
 *                                                                                   restart while QUARANTINED, L394)
 *   Q7 otherwise                                                          → NONE   (names what blocks reopen)
 *   ACTIVE / PENDING (poke runs `_updatePending` first, L259, then compares live with active, L265)
 *   D1 a live field is unreadable                                         → POKE   (quarantines on it, L261-263)
 *   live != active, with the pending slot as `_updatePending` leaves it:
 *   D2 live == pending, now >= firstSeen + T (L266-268), ENS == pending    → POKE   (promotion, L274-278)
 *   D3 the same, but ENS does not confirm (invalid manifest)              → NONE   (poke is frozen, L274-276)
 *   D4 anything else: unannounced drift, live == an immature pending
 *      (A-H4), a heartbeat lapse that restarts T (L394-396), a pending
 *      cancelled (L383-388) or replaced (L401-404) by ENS                  → POKE   (quarantines, L269-272)
 *   live == active:
 *   D5 the pending manifest expired (L374-381)                             → POKE   (cancels it, reason 1)
 *   D6 ENS is back to the active manifest while one is pending (L383-388)  → POKE   (cancels it, reason 0)
 *   D7 ENS names a new manifest (L401-407)                                 → POKE   (PENDING; the notice T starts)
 *   D8 ENS == pending, heartbeat due (now - lastSeen >= P - heartbeatLead) → POKE   (lastSeen, L398; restarts T if
 *                                                                                   the gap is above P, L394-396)
 *   D9 F7 watch: supply above its baseline                                 → POKE   (F7 observation, L280, L448-464)
 *   D10 otherwise                                                          → NONE
 *
 * Repeat guard (R0): an action is not sent again for inputs with the same `decisionKey` within P of the last send.
 * The key covers every hook value a poke or reopen can change, and the ENS value, so an unchanged key means the last
 * send had no visible effect yet.
 */
import type { Decision, DecideSpec, EnsManifest, Hash32, RuleId, Snapshot } from "./types.ts";
import { ZERO32 } from "./types.ts";

/** Identity of the inputs: what a mined poke or reopen (or an issuer's ENS write) would change. */
export function decisionKey(s: Snapshot, ens: EnsManifest): string {
  const live = s.live.ok ? s.live.hash : `unreadable:${s.live.field}`;
  const supply = s.supply === null ? "-" : `${s.supply.now}/${s.supply.baseline}`;
  const e = ens.kind === "ok" ? `ens:${ens.swapHash}` : ens.kind === "invalid" ? "ens:invalid" : "ens:-";
  return [s.state, s.active, s.pending, s.pendingFirstSeen, s.pendingLastSeen, s.quarantinedAt, live, supply, e].join("|");
}

const short = (h: Hash32): string => `${h.slice(0, 10)}…`;

/** What `_updatePending` (L372-408) does to the slot in a poke at `now`. */
export type PendingEffect =
  | "expired" // L374-381: cancelled, reason 1 (EXPIRED); nothing else in this poke
  | "ens-invalid" // L382: no change
  | "active-noop" // L383-389: ENS == active, no pending
  | "cancel-active" // L383-388: cancelled, reason 0 (REVERTED_TO_ACTIVE)
  | "heartbeat" // L390-399: lastSeen := now
  | "restart" // L394-396 + L398: firstSeen := now, lastSeen := now
  | "replace" // L401-407: old pending cancelled (reason 2), ENS value recorded
  | "new"; // L402-407: ENS value recorded in the empty slot

export interface PendingAfter {
  effect: PendingEffect;
  pending: Hash32;
  firstSeen: bigint;
  lastSeen: bigint;
}

/**
 * Pure mirror of `_updatePending(c, m, live, acceptActive)` (L372-408). `live` is ZERO32 when the live read failed
 * (L249, L259). Not called in SNAPSHOT mode (L247, L257).
 */
export function predictUpdate(
  s: Pick<Snapshot, "state" | "active" | "pending" | "pendingFirstSeen" | "pendingLastSeen">,
  ens: EnsManifest,
  live: Hash32,
  now: bigint,
  t: DecideSpec["timings"],
  acceptActive: boolean,
): PendingAfter {
  const keep = { pending: s.pending, firstSeen: s.pendingFirstSeen, lastSeen: s.pendingLastSeen };
  const has = s.pending !== ZERO32;
  // L374-381: grace expiry first, strict `>`, only for a pending manifest that is not live.
  if (has && live !== s.pending && now > s.pendingFirstSeen + t.T + t.G) {
    return { effect: "expired", pending: ZERO32, firstSeen: 0n, lastSeen: 0n };
  }
  if (ens.kind !== "ok") return { effect: "ens-invalid", ...keep }; // L382
  if (ens.swapHash === s.active && !acceptActive) {
    // L383-389
    return has ? { effect: "cancel-active", pending: ZERO32, firstSeen: 0n, lastSeen: 0n } : { effect: "active-noop", ...keep };
  }
  if (has && ens.swapHash === s.pending) {
    // L390-399: a gap above P (strict) restarts the notice period, except while QUARANTINED (L394).
    if (s.state !== "QUARANTINED" && now - s.pendingLastSeen > t.P) return { effect: "restart", pending: s.pending, firstSeen: now, lastSeen: now };
    return { effect: "heartbeat", pending: s.pending, firstSeen: s.pendingFirstSeen, lastSeen: now };
  }
  // L401-407
  return { effect: has ? "replace" : "new", pending: ens.swapHash, firstSeen: now, lastSeen: now };
}

export function decide(s: Snapshot, ens: EnsManifest, now: bigint, spec: DecideSpec): Decision {
  const key = decisionKey(s, ens);
  const d = proposed(s, ens, now, spec);
  if (d.action === "none") return { ...d, key };

  const last = s.lastSent;
  if (last !== null && last.action === d.action && last.key === key && now - last.at < spec.timings.P) {
    return { action: "none", rule: "R0", reason: `${d.rule} already sent for this state (no effect yet); retry at ${last.at + spec.timings.P}`, key };
  }
  return { ...d, key };
}

type Proposal = { action: Decision["action"]; rule: RuleId; reason: string };

function proposed(s: Snapshot, ens: EnsManifest, now: bigint, spec: DecideSpec): Proposal {
  const { T, P, Q, G } = spec.timings;
  const { heartbeatLead } = spec.margins;
  const managed = spec.mode === "MANAGED";
  // In SNAPSHOT the hook never reads ENS; whatever was passed, the keeper does not act on ENS.
  const e: EnsManifest = managed ? ens : { kind: "snapshot" };

  if (s.inflight !== null) return { action: "none", rule: "G1", reason: `tx in flight ${s.inflight}` };
  if (s.state === "EXIT_ONLY") return { action: "none", rule: "G2", reason: "exit-only (absorbing): poke is a no-op (L239)" };

  if (s.state === "QUARANTINED") {
    const deadline = s.quarantinedAt + Q;
    const field = s.quarantineField === null ? "?" : String(s.quarantineField);
    if (now >= deadline) return { action: "poke", rule: "Q1", reason: `Q elapsed (deadline ${deadline}) → EXIT_ONLY (L241-245)` };
    if (!managed) {
      return { action: "none", rule: "Q2", reason: `quarantined field ${field}; SNAPSHOT cannot reopen; exit-only at ${deadline}` };
    }
    const blocker = reopenBlocker(s, e, now, spec, deadline);
    if (blocker === null) {
      return { action: "reopen", rule: "Q3", reason: `reopen eligible: pending ${short(s.pending)} matured, live and ENS confirm it (L291-304)` };
    }

    const live = s.live.ok ? s.live.hash : ZERO32;
    const u = predictUpdate(s, e, live, now, spec.timings, s.quarantineField === 7);
    if (u.effect === "expired") {
      return { action: "poke", rule: "Q4", reason: `pending ${short(s.pending)} expired at ${s.pendingFirstSeen + T + G} → cancel (L374-381)` };
    }
    if (u.effect === "new" || u.effect === "replace") {
      return { action: "poke", rule: "Q5", reason: `record ENS manifest ${short(u.pending)} for reopen; notice T starts (L249, L401-407)` };
    }
    const eligible = s.pending !== ZERO32 && s.pendingFirstSeen > s.quarantinedAt;
    if (u.effect === "heartbeat" && eligible && now - s.pendingLastSeen >= P - heartbeatLead) {
      return { action: "poke", rule: "Q6", reason: `heartbeat while quarantined: refresh lastSeen of ${short(s.pending)} (L394, L398)` };
    }
    return { action: "none", rule: "Q7", reason: `quarantined field ${field}; ${blocker}` };
  }

  // ACTIVE or PENDING
  if (!s.live.ok) return { action: "poke", rule: "D1", reason: `field ${s.live.field} unreadable → quarantine (L261-263)` };
  const live = s.live.hash;
  const u: PendingAfter = managed
    ? predictUpdate(s, e, live, now, spec.timings, false)
    : { effect: "ens-invalid", pending: s.pending, firstSeen: s.pendingFirstSeen, lastSeen: s.pendingLastSeen };

  if (live !== s.active) {
    const matured = u.pending !== ZERO32 && live === u.pending && now >= u.firstSeen + T; // L266-268
    if (matured) {
      if (e.kind === "ok" && e.swapHash === u.pending) {
        const left = P - (now - s.pendingLastSeen);
        return { action: "poke", rule: "D2", reason: `promote matured pending ${short(u.pending)}, ENS-confirmed, ${left}s left in the heartbeat window (L274-278)` };
      }
      const why = e.kind === "invalid" ? e.why : "no ENS read";
      return { action: "none", rule: "D3", reason: `frozen: matured pending ${short(u.pending)} not confirmed by ENS (${why}); poke would do nothing (L274-276)` };
    }
    return { action: "poke", rule: "D4", reason: `${driftCause(s, u, live, now, T)} → quarantine (L269-272)` };
  }

  if (u.effect === "expired") {
    return { action: "poke", rule: "D5", reason: `pending ${short(s.pending)} not live by ${s.pendingFirstSeen + T + G} → cancel, expired (L374-381)` };
  }
  if (u.effect === "cancel-active") {
    return { action: "poke", rule: "D6", reason: `ENS is back to the active manifest → cancel pending ${short(s.pending)} (L383-388)` };
  }
  if (u.effect === "new" || u.effect === "replace") {
    const old = u.effect === "replace" ? ` (replaces ${short(s.pending)})` : "";
    return { action: "poke", rule: "D7", reason: `new ENS manifest ${short(u.pending)}${old} → PENDING, notice T starts (L401-407)` };
  }
  if ((u.effect === "heartbeat" || u.effect === "restart") && now - s.pendingLastSeen >= P - heartbeatLead) {
    const restart = u.effect === "restart" ? "; gap above P restarts T (L394-396)" : "";
    return { action: "poke", rule: "D8", reason: `heartbeat: ENS still names pending ${short(s.pending)}, refresh lastSeen (L398)${restart}` };
  }
  if (s.supply !== null && s.supply.now > s.supply.baseline) {
    return { action: "poke", rule: "D9", reason: `supply +${s.supply.now - s.supply.baseline} observed (F7, L280)` };
  }
  if (s.pending !== ZERO32) {
    const due = s.pendingFirstSeen + T;
    const when = now >= due ? "matured, waits for the live change" : `matures at ${due}`;
    return { action: "none", rule: "D10", reason: `in sync; pending ${short(s.pending)} ${when}` };
  }
  return { action: "none", rule: "D10", reason: "in sync" };
}

/** Why a poke at `now` would quarantine while live != active (D4). */
function driftCause(s: Snapshot, u: PendingAfter, live: Hash32, now: bigint, T: bigint): string {
  const was = s.pending !== ZERO32 && live === s.pending;
  if (was && u.effect === "restart") {
    return `heartbeat lapsed (now - lastSeen ${now - s.pendingLastSeen}s): poke restarts T (L394-396), live == immature pending`;
  }
  if (was && u.effect === "cancel-active") return "ENS is back to the active manifest: poke cancels the live pending (L383-388), live matches nothing";
  if (was && u.effect === "replace") return `ENS replaced the live pending with ${short(u.pending)} (L401-404), live matches nothing`;
  if (u.pending !== ZERO32 && live === u.pending) {
    return `live == immature pending ${short(u.pending)}, ${u.firstSeen + T - now}s before maturity (A-H4)`;
  }
  return `unannounced drift live ${short(live)} != active ${short(s.active)}`;
}

/**
 * Why `reopen()` would revert now, in the hook's check order (L291-304), or null if every check passes. A margin is
 * kept before the deadline so the transaction is not mined after it.
 */
function reopenBlocker(s: Snapshot, ens: EnsManifest, now: bigint, spec: DecideSpec, deadline: bigint): string | null {
  const { T, P } = spec.timings;
  if (now + spec.margins.deadlineMargin >= deadline) return `reopen window closing (deadline ${deadline}, L292-293)`;
  if (s.pending === ZERO32) return "no pending manifest (L295)";
  if (s.pendingFirstSeen <= s.quarantinedAt) return "pending predates quarantine; the issuer must publish a new manifest (L295)";
  const due = s.pendingFirstSeen + T;
  if (now < due) return `notice: ${due - now}s left (L296-297)`;
  if (!s.live.ok) return `live field ${s.live.field} unreadable (L299)`;
  if (s.live.hash !== s.pending) return "live != pending (L300)";
  if (ens.kind !== "ok" || ens.swapHash !== s.pending) return "ENS does not confirm the pending manifest (L301-303)";
  if (now - s.pendingLastSeen > P) return "heartbeat lapsed (L302)";
  return null;
}
