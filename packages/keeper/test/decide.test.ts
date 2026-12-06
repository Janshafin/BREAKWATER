/**
 * Table tests of `decide(state, ens, now, spec)`: every rule of src/decide.ts (G1-G2, Q1-Q7, D1-D10, R0) and every
 * boundary of BreakwaterHook.sol it mirrors: exactly T (L268, L296), exactly P (L302, L394 strict), G expiry
 * (L376 strict), the Q limit (L241, L293) and the EXIT_ONLY no-op (L239).
 *
 * Timings are the MANAGED Sepolia spec's (contracts/config/gala-managed-sepolia.json): T 60, P 300, G 300, Q 900.
 * Margins: heartbeatLead 30 (heartbeat due at now - lastSeen >= 270), deadlineMargin 24.
 */
import { describe, expect, test } from "vitest";
import { decide, decisionKey, predictUpdate } from "../src/decide.ts";
import { ZERO32, type DecideSpec, type EnsManifest, type Hash32, type Mode, type RuleId, type Snapshot } from "../src/types.ts";

const h = (n: number): Hash32 => `0x${n.toString(16).padStart(2, "0").repeat(32)}`;
const A = h(0xaa); // active
const B = h(0xbb); // announced / pending
const C = h(0xcc); // something else
const TRIP = h(0x77);
const TX = `0x${"ee".repeat(32)}` as Hash32;

const ok = (swapHash: Hash32): EnsManifest => ({ kind: "ok", swapHash, tripHash: TRIP });
const INVALID: EnsManifest = { kind: "invalid", why: "record unset" };
const SNAP: EnsManifest = { kind: "snapshot" };

const TIMINGS = { T: 60n, P: 300n, Q: 900n, G: 300n };
const spec = (mode: Mode): DecideSpec => ({ mode, timings: TIMINGS, margins: { heartbeatLead: 30n, deadlineMargin: 24n } });

const base: Snapshot = {
  block: 100n,
  state: "ACTIVE",
  active: A,
  pending: ZERO32,
  pendingFirstSeen: 0n,
  pendingLastSeen: 0n,
  quarantinedAt: 0n,
  quarantineField: null,
  live: { ok: true, hash: A },
  supply: null,
  inflight: null,
  lastSent: null,
};

/** PENDING, live == active, B pending since 1000: matures at 1060, heartbeat due at 1270, lapses after 1300. */
const pendingB: Partial<Snapshot> = { state: "PENDING", pending: B, pendingFirstSeen: 1000n, pendingLastSeen: 1000n };
/** The same after the issuer's live change: live == pending == B. */
const liveB: Partial<Snapshot> = { ...pendingB, live: { ok: true, hash: B } };

/** QUARANTINED at 1000 (field 2; deadline 1900) with B pending since 1001 (eligible: 1001 > 1000), live == B. */
const qEligible: Partial<Snapshot> = {
  state: "QUARANTINED",
  quarantinedAt: 1000n,
  quarantineField: 2,
  pending: B,
  pendingFirstSeen: 1001n,
  pendingLastSeen: 1100n,
  live: { ok: true, hash: B },
};
const qBare: Partial<Snapshot> = { state: "QUARANTINED", quarantinedAt: 1000n, quarantineField: 2, live: { ok: true, hash: C } };

interface Row {
  name: string;
  s: Partial<Snapshot>;
  ens?: EnsManifest;
  mode?: Mode;
  now: bigint;
  action: "poke" | "reopen" | "none";
  rule: RuleId;
  reason?: string;
}

const rows: Row[] = [
  // ------------------------------------------------------------------ G1 / G2
  { name: "G1 in flight beats drift", s: { inflight: TX, live: { ok: true, hash: C } }, now: 10n, action: "none", rule: "G1", reason: TX },
  { name: "G1 in flight beats the Q deadline", s: { ...qEligible, inflight: TX }, ens: ok(B), now: 1900n, action: "none", rule: "G1" },
  { name: "G2 EXIT_ONLY no-op, even with drift (L239)", s: { state: "EXIT_ONLY", live: { ok: true, hash: C } }, now: 10n, action: "none", rule: "G2", reason: "L239" },
  { name: "G2 EXIT_ONLY no-op, even unreadable", s: { state: "EXIT_ONLY", live: { ok: false, field: 1 } }, now: 10n, action: "none", rule: "G2" },
  { name: "G2 EXIT_ONLY no-op, even with a new ENS manifest", s: { state: "EXIT_ONLY" }, ens: ok(C), now: 10n, action: "none", rule: "G2" },
  { name: "G2 EXIT_ONLY no-op, even with reopen-shaped fields", s: { ...qEligible, state: "EXIT_ONLY" }, ens: ok(B), now: 1200n, action: "none", rule: "G2" },

  // ------------------------------------------------------------------ Q1 / Q2: the Q limit
  { name: "Q1 at exactly quarantinedAt + Q (L241)", s: qBare, now: 1900n, action: "poke", rule: "Q1", reason: "EXIT_ONLY" },
  { name: "Q1 after the deadline", s: qBare, now: 5000n, action: "poke", rule: "Q1" },
  { name: "Q1 beats an otherwise eligible reopen", s: { ...qEligible, pendingLastSeen: 1850n }, ens: ok(B), now: 1900n, action: "poke", rule: "Q1" },
  { name: "Q7 one second before Q: window closing, no Q1", s: { ...qEligible, pendingLastSeen: 1850n }, ens: ok(B), now: 1899n, action: "none", rule: "Q7", reason: "window closing (deadline 1900" },
  { name: "Q1 in SNAPSHOT too", s: qBare, ens: SNAP, mode: "SNAPSHOT", now: 1900n, action: "poke", rule: "Q1" },
  { name: "Q2 SNAPSHOT one second before Q", s: qBare, ens: SNAP, mode: "SNAPSHOT", now: 1899n, action: "none", rule: "Q2", reason: "field 2; SNAPSHOT cannot reopen; exit-only at 1900" },
  { name: "Q2 SNAPSHOT never reopens, whatever ENS says", s: qEligible, ens: ok(B), mode: "SNAPSHOT", now: 1200n, action: "none", rule: "Q2" },
  { name: "Q2 unknown quarantine field", s: { ...qBare, quarantineField: null }, ens: SNAP, mode: "SNAPSHOT", now: 1100n, action: "none", rule: "Q2", reason: "field ?" },

  // ------------------------------------------------------------------ Q3 and its boundaries (L291-304)
  { name: "Q3 reopen eligible", s: qEligible, ens: ok(B), now: 1200n, action: "reopen", rule: "Q3", reason: "L291-304" },
  { name: "Q3 at exactly firstSeen + T (L296-297)", s: { ...qEligible, pendingLastSeen: 1001n }, ens: ok(B), now: 1061n, action: "reopen", rule: "Q3" },
  { name: "Q7 one second before firstSeen + T", s: { ...qEligible, pendingLastSeen: 1001n }, ens: ok(B), now: 1060n, action: "none", rule: "Q7", reason: "notice: 1s left" },
  { name: "Q3 at exactly now - lastSeen == P (L302 is strict)", s: { ...qEligible, pendingLastSeen: 1001n }, ens: ok(B), now: 1301n, action: "reopen", rule: "Q3" },
  { name: "Q6 at P + 1: reopen would revert, heartbeat poke first", s: { ...qEligible, pendingLastSeen: 1001n }, ens: ok(B), now: 1302n, action: "poke", rule: "Q6", reason: "L394, L398" },
  { name: "Q3 last second outside the deadline margin", s: { ...qEligible, pendingLastSeen: 1800n }, ens: ok(B), now: 1875n, action: "reopen", rule: "Q3" },
  { name: "Q7 inside the deadline margin (now + 24 == deadline)", s: { ...qEligible, pendingLastSeen: 1800n }, ens: ok(B), now: 1876n, action: "none", rule: "Q7", reason: "reopen window closing" },
  { name: "Q7 firstSeen == quarantinedAt is not eligible (L295)", s: { ...qEligible, pendingFirstSeen: 1000n }, ens: ok(B), now: 1200n, action: "none", rule: "Q7", reason: "pending predates quarantine" },
  { name: "Q7 a stale pending is never heartbeated", s: { ...qEligible, pendingFirstSeen: 900n, pendingLastSeen: 900n }, ens: ok(B), now: 1250n, action: "none", rule: "Q7", reason: "predates" },
  { name: "Q7 ENS does not confirm the pending (L301-303)", s: qEligible, ens: INVALID, now: 1200n, action: "none", rule: "Q7", reason: "ENS does not confirm" },
  { name: "Q7 live != pending (L300)", s: { ...qEligible, live: { ok: true, hash: C } }, ens: ok(B), now: 1200n, action: "none", rule: "Q7", reason: "live != pending" },
  { name: "Q7 live unreadable (L299)", s: { ...qEligible, live: { ok: false, field: 2 } }, ens: ok(B), now: 1200n, action: "none", rule: "Q7", reason: "live field 2 unreadable" },
  { name: "Q3 F7 quarantine: pending == active == live is eligible (P23 (4))", s: { ...qEligible, quarantineField: 7, pending: A, live: { ok: true, hash: A } }, ens: ok(A), now: 1200n, action: "reopen", rule: "Q3" },

  // ------------------------------------------------------------------ Q4 / Q5 / Q6
  { name: "Q7 G expiry: exactly firstSeen + T + G is not expired (L376 strict)", s: { ...qEligible, live: { ok: true, hash: C } }, ens: ok(B), now: 1361n, action: "none", rule: "Q7", reason: "live != pending" },
  { name: "Q4 G expiry: one second later the pending is cancelled", s: { ...qEligible, live: { ok: true, hash: C } }, ens: ok(B), now: 1362n, action: "poke", rule: "Q4", reason: "L374-381" },
  { name: "Q4 G expiry also with an unreadable live (live = 0, L249)", s: { ...qEligible, live: { ok: false, field: 1 } }, ens: INVALID, now: 1362n, action: "poke", rule: "Q4" },
  { name: "Q5 new ENS manifest recorded for reopen", s: qBare, ens: ok(B), now: 1100n, action: "poke", rule: "Q5", reason: "L249, L401-407" },
  { name: "Q5 ENS replaces a stale pending", s: { ...qEligible, pendingFirstSeen: 900n, pendingLastSeen: 900n }, ens: ok(C), now: 1100n, action: "poke", rule: "Q5" },
  { name: "Q5 after F7, ENS == active is recorded (acceptActive, L249)", s: { ...qBare, quarantineField: 7 }, ens: ok(A), now: 1100n, action: "poke", rule: "Q5" },
  { name: "Q7 after a field-2 quarantine, ENS == active is not", s: qBare, ens: ok(A), now: 1100n, action: "none", rule: "Q7", reason: "no pending manifest" },
  { name: "Q7 unknown quarantine field: ENS == active is not recorded", s: { ...qBare, quarantineField: null }, ens: ok(A), now: 1100n, action: "none", rule: "Q7" },
  { name: "Q7 nothing in ENS", s: qBare, ens: INVALID, now: 1100n, action: "none", rule: "Q7", reason: "no pending manifest" },
  { name: "Q6 heartbeat at exactly now - lastSeen == P - lead", s: { ...qEligible, pendingLastSeen: 1001n, live: { ok: true, hash: C } }, ens: ok(B), now: 1271n, action: "poke", rule: "Q6" },
  { name: "Q7 heartbeat one second early", s: { ...qEligible, pendingLastSeen: 1001n, live: { ok: true, hash: C } }, ens: ok(B), now: 1270n, action: "none", rule: "Q7" },

  // ------------------------------------------------------------------ D1 / D4 (SNAPSHOT and drift)
  { name: "D10 in sync (MANAGED, ENS == active)", s: {}, ens: ok(A), now: 10n, action: "none", rule: "D10", reason: "in sync" },
  { name: "D10 in sync (SNAPSHOT)", s: {}, ens: SNAP, mode: "SNAPSHOT", now: 10n, action: "none", rule: "D10" },
  { name: "D10 SNAPSHOT ignores an ENS value it was given", s: {}, ens: ok(C), mode: "SNAPSHOT", now: 10n, action: "none", rule: "D10" },
  { name: "D10 ENS unreadable while in sync", s: {}, ens: INVALID, now: 10n, action: "none", rule: "D10" },
  { name: "D1 unreadable field quarantines (L261-263)", s: { live: { ok: false, field: 2 } }, ens: ok(A), now: 10n, action: "poke", rule: "D1", reason: "field 2 unreadable" },
  { name: "D1 beats a promotion", s: { ...liveB, live: { ok: false, field: 2 } }, ens: ok(B), now: 1100n, action: "poke", rule: "D1" },
  { name: "D4 unannounced drift (MANAGED)", s: { live: { ok: true, hash: C } }, ens: ok(A), now: 10n, action: "poke", rule: "D4", reason: "unannounced drift" },
  { name: "D4 unannounced drift (SNAPSHOT)", s: { live: { ok: true, hash: C } }, ens: SNAP, mode: "SNAPSHOT", now: 10n, action: "poke", rule: "D4" },
  { name: "D4 drift while PENDING, live is neither", s: { ...pendingB, live: { ok: true, hash: C } }, ens: ok(B), now: 1100n, action: "poke", rule: "D4", reason: "unannounced" },
  { name: "D3 SNAPSHOT never promotes: m.ok is false, so a matured pending is frozen (L274)", s: liveB, ens: SNAP, mode: "SNAPSHOT", now: 2000n, action: "none", rule: "D3", reason: "no ENS read" },
  { name: "D4 SNAPSHOT: live == an immature pending-shaped value quarantines", s: liveB, ens: SNAP, mode: "SNAPSHOT", now: 1030n, action: "poke", rule: "D4" },
  { name: "D4 beats D9 (drift and supply growth)", s: { live: { ok: true, hash: C }, supply: { now: 10n, baseline: 5n } }, ens: ok(A), now: 10n, action: "poke", rule: "D4" },

  // ------------------------------------------------------------------ D2 / D3 / D4: promotion and its boundaries
  { name: "D4 live == immature pending, one second before T (A-H4)", s: liveB, ens: ok(B), now: 1059n, action: "poke", rule: "D4", reason: "A-H4" },
  { name: "D2 at exactly firstSeen + T (L268)", s: liveB, ens: ok(B), now: 1060n, action: "poke", rule: "D2", reason: "promote matured pending" },
  { name: "D2 at exactly now - lastSeen == P (L394 strict)", s: liveB, ens: ok(B), now: 1300n, action: "poke", rule: "D2", reason: "0s left" },
  { name: "D4 at P + 1: poke restarts T and quarantines (L394-396)", s: liveB, ens: ok(B), now: 1301n, action: "poke", rule: "D4", reason: "heartbeat lapsed" },
  { name: "D3 matured but ENS unreadable: poke is frozen (L274-276)", s: liveB, ens: INVALID, now: 1060n, action: "none", rule: "D3", reason: "record unset" },
  { name: "D4 matured but ENS back to active: cancel then quarantine (L383-388)", s: liveB, ens: ok(A), now: 1100n, action: "poke", rule: "D4", reason: "L383-388" },
  { name: "D4 matured but ENS names another value: replace then quarantine", s: liveB, ens: ok(C), now: 1100n, action: "poke", rule: "D4", reason: "replaced" },
  { name: "D2 G expiry never applies to a live pending (L375)", s: { ...liveB, pendingLastSeen: 4900n }, ens: ok(B), now: 5000n, action: "poke", rule: "D2" },
  { name: "D4 live == pending but MANAGED ENS unreadable and immature", s: liveB, ens: INVALID, now: 1030n, action: "poke", rule: "D4", reason: "A-H4" },

  // ------------------------------------------------------------------ D5 / D6 / D7 (live == active)
  { name: "D10 G expiry: exactly firstSeen + T + G is not expired", s: { ...pendingB, pendingLastSeen: 1300n }, ens: ok(B), now: 1360n, action: "none", rule: "D10", reason: "matured, waits for the live change" },
  { name: "D5 G expiry: one second later the pending is cancelled", s: { ...pendingB, pendingLastSeen: 1300n }, ens: ok(B), now: 1361n, action: "poke", rule: "D5", reason: "L374-381" },
  { name: "D5 G expiry happens whatever ENS says", s: { ...pendingB, pendingLastSeen: 1300n }, ens: INVALID, now: 1361n, action: "poke", rule: "D5" },
  { name: "D6 ENS back to active while pending", s: pendingB, ens: ok(A), now: 1100n, action: "poke", rule: "D6", reason: "L383-388" },
  { name: "D7 new ENS manifest seen → PENDING, starts T", s: {}, ens: ok(B), now: 10n, action: "poke", rule: "D7", reason: "notice T starts" },
  { name: "D7 a different manifest replaces the pending", s: pendingB, ens: ok(C), now: 1100n, action: "poke", rule: "D7", reason: "replaces" },
  { name: "D7 beats D9 (new manifest and supply growth)", s: { supply: { now: 2n, baseline: 1n } }, ens: ok(B), now: 10n, action: "poke", rule: "D7" },

  // ------------------------------------------------------------------ D8: heartbeat (exactly P, P - lead)
  { name: "D10 heartbeat one second early (now - lastSeen == 269)", s: pendingB, ens: ok(B), now: 1269n, action: "none", rule: "D10", reason: "matured" },
  { name: "D8 heartbeat at exactly P - lead", s: pendingB, ens: ok(B), now: 1270n, action: "poke", rule: "D8", reason: "L398" },
  { name: "D8 heartbeat at exactly P keeps T (no restart)", s: pendingB, ens: ok(B), now: 1300n, action: "poke", rule: "D8" },
  { name: "D8 at P + 1 the heartbeat restarts T (L394-396)", s: pendingB, ens: ok(B), now: 1301n, action: "poke", rule: "D8", reason: "restarts T" },
  { name: "D10 heartbeat not sent when ENS does not confirm", s: pendingB, ens: INVALID, now: 1290n, action: "none", rule: "D10" },
  { name: "D10 before maturity", s: pendingB, ens: ok(B), now: 1030n, action: "none", rule: "D10", reason: "matures at 1060" },

  // ------------------------------------------------------------------ D9
  { name: "D9 supply above baseline (F7)", s: { supply: { now: 105n, baseline: 100n } }, ens: ok(A), now: 10n, action: "poke", rule: "D9", reason: "supply +5" },
  { name: "D10 supply equal to baseline", s: { supply: { now: 100n, baseline: 100n } }, ens: ok(A), now: 10n, action: "none", rule: "D10" },
  { name: "D10 supply below baseline (net increase only)", s: { supply: { now: 90n, baseline: 100n } }, ens: ok(A), now: 10n, action: "none", rule: "D10" },
];

const run = (r: Pick<Row, "s" | "ens" | "mode" | "now">) => decide({ ...base, ...r.s }, r.ens ?? ok(A), r.now, spec(r.mode ?? "MANAGED"));

describe("decide(): rule table", () => {
  test.each(rows)("$name", (r) => {
    const d = run(r);
    expect({ action: d.action, rule: d.rule }).toEqual({ action: r.action, rule: r.rule });
    if (r.reason !== undefined) expect(d.reason).toContain(r.reason);
  });

  test("every rule id is covered by the table or the repeat-guard tests", () => {
    const covered = new Set<RuleId>([...rows.map((r) => r.rule), "R0"]);
    const all: RuleId[] = ["G1", "G2", "Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "R0"];
    expect([...covered].sort()).toEqual([...all].sort());
  });

  test("only NONE, POKE or REOPEN (the MVP hook has no trip())", () => {
    for (const r of rows) expect(["none", "poke", "reopen"]).toContain(run(r).action);
  });

  test("REOPEN only from QUARANTINED in MANAGED mode", () => {
    for (const r of rows) if (run(r).action === "reopen") expect([r.s.state, r.mode ?? "MANAGED"]).toEqual(["QUARANTINED", "MANAGED"]);
  });

  test("is pure: same input, same output, inputs not mutated", () => {
    const s: Snapshot = { ...base, ...qEligible };
    const e = ok(B);
    const copy = structuredClone({ s, e });
    expect(decide(s, e, 1200n, spec("MANAGED"))).toEqual(decide(s, e, 1200n, spec("MANAGED")));
    expect({ s, e }).toEqual(copy);
  });
});

describe("decide(): repeat guard (R0)", () => {
  test("a drift poke already sent for this unchanged state is not repeated within P", () => {
    const drift: Snapshot = { ...base, live: { ok: true, hash: C } };
    const key = decisionKey(drift, ok(A));
    const d = decide({ ...drift, lastSent: { action: "poke", key, at: 10n } }, ok(A), 11n, spec("MANAGED"));
    expect(d).toMatchObject({ action: "none", rule: "R0" });
    expect(d.reason).toContain("D4");
    expect(d.reason).toContain("retry at 310");
  });

  test("the same poke again once P has passed since the last send", () => {
    const drift: Snapshot = { ...base, live: { ok: true, hash: C } };
    const key = decisionKey(drift, ok(A));
    expect(decide({ ...drift, lastSent: { action: "poke", key, at: 10n } }, ok(A), 310n, spec("MANAGED"))).toMatchObject({ action: "poke", rule: "D4" });
  });

  test("a new-manifest poke is not repeated while the hook has not seen it yet", () => {
    const key = decisionKey(base, ok(B));
    expect(decide({ ...base, lastSent: { action: "poke", key, at: 10n } }, ok(B), 12n, spec("MANAGED"))).toMatchObject({ action: "none", rule: "R0" });
  });

  test("a changed ENS value is a new key: the poke is sent", () => {
    const key = decisionKey(base, ok(B));
    expect(decide({ ...base, lastSent: { action: "poke", key, at: 10n } }, ok(C), 12n, spec("MANAGED"))).toMatchObject({ action: "poke", rule: "D7" });
  });

  test("a different last action does not block (reopen after a poke)", () => {
    const s: Snapshot = { ...base, ...qEligible };
    expect(decide({ ...s, lastSent: { action: "poke", key: decisionKey(s, ok(B)), at: 1199n } }, ok(B), 1200n, spec("MANAGED"))).toMatchObject({ action: "reopen" });
  });

  test("R0 also guards reopen", () => {
    const s: Snapshot = { ...base, ...qEligible };
    expect(decide({ ...s, lastSent: { action: "reopen", key: decisionKey(s, ok(B)), at: 1199n } }, ok(B), 1200n, spec("MANAGED"))).toMatchObject({ action: "none", rule: "R0" });
  });
});

describe("decisionKey()", () => {
  test("covers every hook value a poke or reopen changes, and the ENS value", () => {
    const k = decisionKey(base, ok(A));
    const variants: Partial<Snapshot>[] = [
      { state: "PENDING" },
      { active: B },
      { pending: B },
      { pendingFirstSeen: 1n },
      { pendingLastSeen: 1n },
      { quarantinedAt: 1n },
      { live: { ok: true, hash: C } },
      { live: { ok: false, field: 1 } },
      { supply: { now: 1n, baseline: 0n } },
    ];
    for (const v of variants) expect(decisionKey({ ...base, ...v }, ok(A))).not.toBe(k);
    for (const e of [ok(B), INVALID, SNAP]) expect(decisionKey(base, e)).not.toBe(k);
  });

  test("ignores the keeper's own memory and the block number", () => {
    const k = decisionKey(base, ok(A));
    expect(decisionKey({ ...base, block: 999n, inflight: TX, lastSent: { action: "poke", key: "x", at: 1n } }, ok(A))).toBe(k);
  });
});

describe("predictUpdate(): the pure mirror of _updatePending (L372-408)", () => {
  const p = (s: Partial<Snapshot>, ens: EnsManifest, live: Hash32, now: bigint, acceptActive = false) =>
    predictUpdate({ ...base, ...s }, ens, live, now, TIMINGS, acceptActive);

  test("new: empty slot, ENS names a new value", () => {
    expect(p({}, ok(B), A, 10n)).toEqual({ effect: "new", pending: B, firstSeen: 10n, lastSeen: 10n });
  });
  test("replace: ENS names a third value", () => {
    expect(p(pendingB, ok(C), A, 1100n)).toEqual({ effect: "replace", pending: C, firstSeen: 1100n, lastSeen: 1100n });
  });
  test("heartbeat at exactly P keeps firstSeen; P + 1 restarts it", () => {
    expect(p(pendingB, ok(B), A, 1300n)).toEqual({ effect: "heartbeat", pending: B, firstSeen: 1000n, lastSeen: 1300n });
    expect(p(pendingB, ok(B), A, 1301n)).toEqual({ effect: "restart", pending: B, firstSeen: 1301n, lastSeen: 1301n });
  });
  test("no restart while QUARANTINED (L394)", () => {
    expect(p({ ...pendingB, state: "QUARANTINED" }, ok(B), B, 1340n)).toEqual({ effect: "heartbeat", pending: B, firstSeen: 1000n, lastSeen: 1340n });
  });
  test("expired strictly after firstSeen + T + G, only when live != pending", () => {
    expect(p(pendingB, ok(B), A, 1360n).effect).toBe("restart");
    expect(p(pendingB, ok(B), A, 1361n)).toEqual({ effect: "expired", pending: ZERO32, firstSeen: 0n, lastSeen: 0n });
    expect(p(pendingB, ok(B), B, 9999n).effect).toBe("restart");
  });
  test("cancel-active, active-noop and acceptActive", () => {
    expect(p(pendingB, ok(A), A, 1100n).effect).toBe("cancel-active");
    expect(p({}, ok(A), A, 10n).effect).toBe("active-noop");
    expect(p({}, ok(A), A, 10n, true)).toEqual({ effect: "new", pending: A, firstSeen: 10n, lastSeen: 10n });
  });
  test("ENS not ok changes nothing", () => {
    expect(p(pendingB, INVALID, A, 1100n)).toEqual({ effect: "ens-invalid", pending: B, firstSeen: 1000n, lastSeen: 1000n });
  });
});
