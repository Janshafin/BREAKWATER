/**
 * Table tests of `decide()`: every rule of the approved D3 plan (G1–G2, Q1–Q6, D1–D8, R0) and every boundary it
 * lists. Demo timings from docs/interfaces.md §4: T = 300, P = 150, Q = 720, G = 300. Margins: heartbeatLead 30
 * (heartbeat due at now - lastSeen >= 120), deadlineMargin 24.
 */
import { describe, expect, test } from "vitest";
import { decide, decisionKey } from "../src/decide.ts";
import { ZERO32, type Hash32, type RuleId, type Snapshot } from "../src/types.ts";

const h = (n: number): Hash32 => `0x${n.toString(16).padStart(2, "0").repeat(32)}`;
const A = h(0xaa); // active
const B = h(0xbb); // announced / pending
const C = h(0xcc); // something else
const TX = `0x${"ee".repeat(32)}` as Hash32;

const base: Snapshot = {
  block: 100n,
  mode: "SNAPSHOT",
  state: "ACTIVE",
  active: A,
  pending: ZERO32,
  pendingFirstSeen: 0n,
  pendingLastSeen: 0n,
  quarantinedAt: 0n,
  quarantineField: null,
  live: { ok: true, hash: A },
  supply: null,
  timings: { T: 300n, P: 150n, Q: 720n, G: 300n },
  margins: { heartbeatLead: 30n, deadlineMargin: 24n },
  inflight: null,
  lastSent: null,
  lastPokeAt: 1_000_000n, // far in the future of most rows: no discovery poke unless a row sets it
};

/** QUARANTINED at 1000 (deadline 1720), MANAGED, with a pending manifest eligible for reopen at now = 1400. */
const qEligible: Partial<Snapshot> = {
  mode: "MANAGED",
  state: "QUARANTINED",
  quarantinedAt: 1000n,
  quarantineField: 1,
  pending: B,
  pendingFirstSeen: 1001n,
  pendingLastSeen: 1350n,
  live: { ok: true, hash: B },
  lastPokeAt: 1390n,
};

/** MANAGED, PENDING, live == active, B pending since 1000 (matures at 1300). */
const managedPending: Partial<Snapshot> = {
  mode: "MANAGED",
  state: "PENDING",
  pending: B,
  pendingFirstSeen: 1000n,
  pendingLastSeen: 1000n,
  lastPokeAt: 1000n,
};

interface Row {
  name: string;
  s: Partial<Snapshot>;
  now: bigint;
  action: "poke" | "reopen" | "none";
  rule: RuleId;
  reason?: string;
}

const rows: Row[] = [
  // ------------------------------------------------------------------ G
  { name: "G1 in flight beats drift", s: { inflight: TX, live: { ok: true, hash: C } }, now: 10n, action: "none", rule: "G1", reason: TX },
  { name: "G1 in flight beats EXIT_ONLY", s: { inflight: TX, state: "EXIT_ONLY" }, now: 10n, action: "none", rule: "G1" },
  { name: "G1 in flight beats Q1 deadline", s: { ...qEligible, inflight: TX }, now: 1720n, action: "none", rule: "G1" },
  { name: "G2 EXIT_ONLY does nothing, even with drift", s: { state: "EXIT_ONLY", live: { ok: true, hash: C } }, now: 10n, action: "none", rule: "G2", reason: "exit-only" },
  { name: "G2 EXIT_ONLY does nothing, even unreadable", s: { state: "EXIT_ONLY", live: { ok: false, field: 1 } }, now: 10n, action: "none", rule: "G2" },

  // ------------------------------------------------------------------ Q1 / Q2
  { name: "Q1 at exactly quarantinedAt + Q (SNAPSHOT)", s: { state: "QUARANTINED", quarantinedAt: 1000n }, now: 1720n, action: "poke", rule: "Q1", reason: "EXIT_ONLY" },
  { name: "Q1 after the deadline", s: { state: "QUARANTINED", quarantinedAt: 1000n }, now: 5000n, action: "poke", rule: "Q1" },
  { name: "Q2 one second before Q (SNAPSHOT)", s: { state: "QUARANTINED", quarantinedAt: 1000n, quarantineField: 1 }, now: 1719n, action: "none", rule: "Q2", reason: "field 1; SNAPSHOT cannot reopen (A-H7); exit-only at 1720" },
  { name: "Q2 unknown quarantine field", s: { state: "QUARANTINED", quarantinedAt: 1000n }, now: 1100n, action: "none", rule: "Q2", reason: "field ?" },
  { name: "Q1 beats an otherwise eligible reopen (MANAGED)", s: qEligible, now: 1720n, action: "poke", rule: "Q1" },
  { name: "Q2 SNAPSHOT never reopens, even with reopen-shaped fields", s: { ...qEligible, mode: "SNAPSHOT" }, now: 1400n, action: "none", rule: "Q2" },
  { name: "Q2 SNAPSHOT never heartbeats", s: { ...qEligible, mode: "SNAPSHOT", pendingLastSeen: 1100n }, now: 1400n, action: "none", rule: "Q2" },
  { name: "Q2 SNAPSHOT never discovery-pokes", s: { state: "QUARANTINED", quarantinedAt: 1000n, lastPokeAt: null }, now: 1400n, action: "none", rule: "Q2" },

  // ------------------------------------------------------------------ Q3 and its boundaries
  { name: "Q3 reopen eligible", s: qEligible, now: 1400n, action: "reopen", rule: "Q3", reason: "A-H6" },
  { name: "Q3 F7 quarantine: pending == active == live is eligible (P23 (4))", s: { ...qEligible, quarantineField: 7, pending: A, live: { ok: true, hash: A } }, now: 1400n, action: "reopen", rule: "Q3" },
  { name: "Q6 firstSeen == quarantinedAt is not eligible", s: { ...qEligible, pendingFirstSeen: 1000n }, now: 1400n, action: "none", rule: "Q6", reason: "pending predates quarantine" },
  { name: "Q6 firstSeen < quarantinedAt is not eligible", s: { ...qEligible, pendingFirstSeen: 900n }, now: 1400n, action: "none", rule: "Q6", reason: "pending predates quarantine" },
  { name: "Q3 exact maturity now == firstSeen + T", s: { ...qEligible, pendingLastSeen: 1290n }, now: 1301n, action: "reopen", rule: "Q3" },
  { name: "Q6 one second before maturity", s: { ...qEligible, pendingLastSeen: 1290n, lastPokeAt: 1290n }, now: 1300n, action: "none", rule: "Q6", reason: "notice: 1s left" },
  { name: "Q3 now - lastSeen == P is allowed", s: { ...qEligible, pendingLastSeen: 1250n }, now: 1400n, action: "reopen", rule: "Q3" },
  { name: "Q4 now - lastSeen == P + 1: heartbeat poke first", s: { ...qEligible, pendingLastSeen: 1249n }, now: 1400n, action: "poke", rule: "Q4", reason: "A-H5" },
  { name: "Q3 last second outside the deadline margin", s: { ...qEligible, pendingLastSeen: 1650n, lastPokeAt: 1690n }, now: 1695n, action: "reopen", rule: "Q3" },
  { name: "Q6 inside the deadline margin (now + 24 == deadline)", s: { ...qEligible, pendingLastSeen: 1650n, lastPokeAt: 1690n }, now: 1696n, action: "none", rule: "Q6", reason: "reopen window closing (deadline 1720)" },
  { name: "Q6 unreadable live while quarantined: no reopen", s: { ...qEligible, live: { ok: false, field: 2 } }, now: 1400n, action: "none", rule: "Q6", reason: "live field 2 unreadable" },
  { name: "Q6 live != pending", s: { ...qEligible, live: { ok: true, hash: C } }, now: 1400n, action: "none", rule: "Q6", reason: "live != pending" },

  // ------------------------------------------------------------------ Q4 / Q5 / Q6
  { name: "Q4 heartbeat due at now - lastSeen == P - lead", s: { ...qEligible, pendingFirstSeen: 1100n, pendingLastSeen: 1180n }, now: 1300n, action: "poke", rule: "Q4" },
  { name: "Q6 heartbeat not yet due (P - lead - 1)", s: { ...qEligible, pendingFirstSeen: 1100n, pendingLastSeen: 1181n, lastPokeAt: 1181n }, now: 1300n, action: "none", rule: "Q6", reason: "notice: 100s left" },
  { name: "Q5 no pending, never poked: discovery", s: { ...qEligible, pending: ZERO32, pendingFirstSeen: 0n, pendingLastSeen: 0n, lastPokeAt: null }, now: 1400n, action: "poke", rule: "Q5", reason: "ENS discovery" },
  { name: "Q5 discovery at exactly P since our last poke", s: { ...qEligible, pending: ZERO32, pendingFirstSeen: 0n, pendingLastSeen: 0n, lastPokeAt: 1250n }, now: 1400n, action: "poke", rule: "Q5" },
  { name: "Q6 no pending, discovery not yet due", s: { ...qEligible, pending: ZERO32, pendingFirstSeen: 0n, pendingLastSeen: 0n, lastPokeAt: 1251n }, now: 1400n, action: "none", rule: "Q6", reason: "no pending manifest" },

  // ------------------------------------------------------------------ D1 / D2 / D4
  { name: "D8 in sync (SNAPSHOT)", s: {}, now: 10n, action: "none", rule: "D8", reason: "in sync" },
  { name: "D1 unreadable field quarantines", s: { live: { ok: false, field: 1 } }, now: 10n, action: "poke", rule: "D1", reason: "field 1 unreadable" },
  { name: "D1 unreadable beats a pending promotion", s: { ...managedPending, live: { ok: false, field: 2 } }, now: 1300n, action: "poke", rule: "D1" },
  { name: "D4 unannounced drift (SNAPSHOT)", s: { live: { ok: true, hash: C } }, now: 10n, action: "poke", rule: "D4", reason: "unannounced drift" },
  { name: "D4 unannounced drift in PENDING (live is neither)", s: { ...managedPending, live: { ok: true, hash: C } }, now: 1100n, action: "poke", rule: "D4" },
  { name: "D4 live == immature pending (A-H4), one second before maturity", s: { ...managedPending, live: { ok: true, hash: B } }, now: 1299n, action: "poke", rule: "D4", reason: "A-H4" },
  { name: "D2 exact maturity now == firstSeen + T", s: { ...managedPending, live: { ok: true, hash: B } }, now: 1300n, action: "poke", rule: "D2", reason: "promote matured pending" },
  { name: "D4 SNAPSHOT never promotes (D2 unreachable)", s: { ...managedPending, mode: "SNAPSHOT", live: { ok: true, hash: B } }, now: 2000n, action: "poke", rule: "D4" },
  { name: "D4 beats D5 (drift and supply growth)", s: { live: { ok: true, hash: C }, supply: { now: 10n, baseline: 5n } }, now: 10n, action: "poke", rule: "D4" },

  // ------------------------------------------------------------------ D5
  { name: "D5 supply above baseline", s: { supply: { now: 105n, baseline: 100n } }, now: 10n, action: "poke", rule: "D5", reason: "supply +5 observed (F7)" },
  { name: "D8 supply equal to baseline", s: { supply: { now: 100n, baseline: 100n } }, now: 10n, action: "none", rule: "D8" },
  { name: "D8 supply below baseline (net increase only)", s: { supply: { now: 90n, baseline: 100n } }, now: 10n, action: "none", rule: "D8" },
  { name: "D5 beats D6 heartbeat", s: { ...managedPending, supply: { now: 2n, baseline: 1n } }, now: 1120n, action: "poke", rule: "D5" },

  // ------------------------------------------------------------------ D6 / D7
  { name: "D6 heartbeat due at now - lastSeen == P - lead", s: managedPending, now: 1120n, action: "poke", rule: "D6", reason: "heartbeat pending" },
  { name: "D8 heartbeat one second early", s: managedPending, now: 1119n, action: "none", rule: "D8" },
  { name: "D7 MANAGED discovery, never poked", s: { mode: "MANAGED", lastPokeAt: null }, now: 10n, action: "poke", rule: "D7", reason: "ENS discovery" },
  { name: "D7 MANAGED discovery at exactly P", s: { mode: "MANAGED", lastPokeAt: 850n }, now: 1000n, action: "poke", rule: "D7" },
  { name: "D8 MANAGED discovery one second early", s: { mode: "MANAGED", lastPokeAt: 851n }, now: 1000n, action: "none", rule: "D8" },
  { name: "D8 SNAPSHOT never discovery-pokes", s: { lastPokeAt: null }, now: 10n, action: "none", rule: "D8" },
  { name: "D8 SNAPSHOT never heartbeats (pending-shaped fields)", s: { ...managedPending, mode: "SNAPSHOT", lastPokeAt: null }, now: 1500n, action: "none", rule: "D8" },
];

describe("decide(): rule table", () => {
  test.each(rows)("$name", ({ s, now, action, rule, reason }) => {
    const d = decide({ ...base, ...s }, now);
    expect({ action: d.action, rule: d.rule }).toEqual({ action, rule });
    if (reason !== undefined) expect(d.reason).toContain(reason);
  });

  test("every rule id is covered by the table or the repeat-guard tests", () => {
    const covered = new Set<RuleId>([...rows.map((r) => r.rule), "D3", "R0"]);
    const all: RuleId[] = ["G1", "G2", "Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "R0"];
    expect([...covered].sort()).toEqual([...all].sort());
  });

  test("never produces trip (the MVP hook has no trip())", () => {
    for (const r of rows) expect(decide({ ...base, ...r.s }, r.now).action).not.toBe("trip");
  });

  test("is pure: same input, same output, input not mutated", () => {
    const s: Snapshot = { ...base, ...qEligible };
    const copy = structuredClone(s);
    expect(decide(s, 1400n)).toEqual(decide(s, 1400n));
    expect(s).toEqual(copy);
  });
});

describe("decide(): repeat guard (D3 and R0)", () => {
  const matured: Snapshot = { ...base, ...managedPending, live: { ok: true, hash: B } };
  const key = decisionKey(matured);

  test("D3: a promotion poke already sent for this state within P is frozen", () => {
    const d = decide({ ...matured, lastSent: { action: "poke", key, at: 1300n } }, 1449n);
    expect(d).toMatchObject({ action: "none", rule: "D3" });
    expect(d.reason).toContain("A-H14");
    expect(d.reason).toContain("retry at 1450");
  });

  test("D2 again once P has passed since the last send", () => {
    expect(decide({ ...matured, lastSent: { action: "poke", key, at: 1300n } }, 1450n)).toMatchObject({ action: "poke", rule: "D2" });
  });

  test("D2 again when the hook state changed (different key)", () => {
    expect(decide({ ...matured, lastSent: { action: "poke", key: "other", at: 1300n } }, 1301n)).toMatchObject({ action: "poke", rule: "D2" });
  });

  test("R0: a drift poke already sent for this unchanged state is not repeated", () => {
    const drift: Snapshot = { ...base, live: { ok: true, hash: C } };
    const d = decide({ ...drift, lastSent: { action: "poke", key: decisionKey(drift), at: 10n } }, 11n);
    expect(d).toMatchObject({ action: "none", rule: "R0" });
    expect(d.reason).toContain("D4");
  });

  test("a different last action does not block (reopen after a poke)", () => {
    const s: Snapshot = { ...base, ...qEligible };
    expect(decide({ ...s, lastSent: { action: "poke", key: decisionKey(s), at: 1399n } }, 1400n)).toMatchObject({ action: "reopen", rule: "Q3" });
  });

  test("R0 also guards reopen: a reopen that changed nothing is not resent within P", () => {
    const s: Snapshot = { ...base, ...qEligible };
    expect(decide({ ...s, lastSent: { action: "reopen", key: decisionKey(s), at: 1399n } }, 1400n)).toMatchObject({ action: "none", rule: "R0" });
  });
});

describe("decisionKey()", () => {
  test("covers every hook value a poke or reopen changes", () => {
    const k = decisionKey(base);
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
    for (const v of variants) expect(decisionKey({ ...base, ...v })).not.toBe(k);
  });

  test("ignores the keeper's own memory and the block number", () => {
    const k = decisionKey(base);
    expect(decisionKey({ ...base, block: 999n, lastPokeAt: 5n, inflight: TX, lastSent: { action: "poke", key: "x", at: 1n } })).toBe(k);
  });
});
