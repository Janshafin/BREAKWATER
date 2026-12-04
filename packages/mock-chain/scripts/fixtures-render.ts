/**
 * Builds the MOCK state fixtures and renders them as JSON. Shared by `scripts/gen-fixtures.ts` (writes
 * `fixtures/states/<id>.json`) and `test/gen-fixtures.test.ts` (checks the committed files are byte-identical).
 *
 * Every value comes from `src/fake.ts` and every label from `src/labels.ts`; each fixture is typed as `Fixture`,
 * so `tsc` checks it against the ABI-derived types. Demo values: docs/interfaces.md §4 (T = 300 s, P = 150 s).
 * Times are Unix seconds from 1800000000; blocks count from 7000000.
 */
import { ZERO_HASH as Z, fakeAddress as A, fakeHash as H, fakeTxHash as TX } from "../src/fake.ts";
import { CLAIM_STATUS_PLANNED, MOCK_BANNER, SCENARIO_LABELS } from "../src/labels.ts";
import type { BoardRow, FieldRow, Fixture, FixtureId, HookEvent, KeeperLogLine, LastSwap, LpAgentLogLine, State } from "../src/types.ts";
import { STATE_ID } from "../src/types.ts";

export const STATES_DIR_URL = new URL("../fixtures/states/", import.meta.url);

const ts = (offset: number): string => String(1800000000 + offset);
const blk = (offset: number): string => String(7000000 + offset);
const ANNOUNCED = SCENARIO_LABELS.announcedChange;

// ------------------------------------------------------------------ fake values used across fixtures
const TOKEN = A(0x01);
const HOOK = A(0x02);
const HOOK_SNAPSHOT = A(0x03);
const KEEPER = A(0x0a);
const POOL = H(0x01);
const POOL_SNAPSHOT = H(0x02);
const M = H(0x10); // active swapHash
const TRIP = H(0x11); // MVP tripHash (constant: all trip fields masked)
const M_PRIME = H(0x12); // announced swapHash (one new minter)
const FH1 = H(0x21);
const FH2 = H(0x22);
const FH2_NEW_MINTER = H(0x23);
const FH4 = H(0x24);

// ------------------------------------------------------------------ field rows
const masked = (key: FieldRow["key"], label: FieldRow["label"], tier: FieldRow["tier"]): FieldRow => ({
  key, kind: "hash", label, tier, scope: "cut", masked: true, activeHash: Z, liveHash: Z, drift: false,
});
const present = (key: FieldRow["key"], label: FieldRow["label"], active: `0x${string}`, live: `0x${string}`): FieldRow => ({
  key, kind: "hash", label, tier: "swap", scope: "core", masked: false, activeHash: active, liveHash: live, drift: active !== live,
});
const fields = (f2Active: `0x${string}`, f2Live: `0x${string}`): FieldRow[] => [
  { key: "F0", kind: "hash", label: "self-reported", tier: "swap", scope: "optional", masked: true, activeHash: Z, liveHash: Z, drift: false },
  present("F1", "self-reported", FH1, FH1),
  present("F2", "self-reported", f2Active, f2Live),
  masked("F3", "authoritative", "swap"),
  present("F4", "authoritative", FH4, FH4),
  masked("F5", "authoritative", "swap"),
  masked("F6", "authoritative", "swap"),
  { key: "F7", kind: "rule", label: "rule", tier: "rule", scope: "core", masked: false, activeHash: null, liveHash: null, drift: false },
  masked("T1", "authoritative", "trip"),
  masked("T2", "authoritative", "trip"),
  masked("T3", "self-reported", "trip"),
];

// ------------------------------------------------------------------ status and board
const status = (state: State, active: `0x${string}`, pending?: { hash: `0x${string}`; firstSeen: string; lastSeen: string }): Fixture["status"] => ({
  state: STATE_ID[state],
  activeSwapHash: active,
  activeTripHash: TRIP,
  pendingSwapHash: pending?.hash ?? Z,
  pendingTripHash: pending ? TRIP : Z,
  pendingFirstSeen: pending?.firstSeen ?? "0",
  pendingLastSeen: pending?.lastSeen ?? "0",
  quarantinedAt: "0",
  reopenedAt: "0",
});

const board = (state: State, lastEvent: BoardRow["lastEvent"], pendingRemaining: string | null, snapshot = false): BoardRow => ({
  symbol: "MOCK",
  token: TOKEN,
  hook: snapshot ? HOOK_SNAPSHOT : HOOK,
  poolId: snapshot ? POOL_SNAPSHOT : POOL,
  state,
  mode: snapshot ? "SNAPSHOT" : "MANAGED",
  claimStatus: CLAIM_STATUS_PLANNED,
  pendingRemaining,
  lastEvent,
  quarantineField: null,
});

// ------------------------------------------------------------------ events
const evPending: HookEvent = {
  eventName: "ManifestPending",
  args: { caller: KEEPER, swapHash: M_PRIME, tripHash: TRIP, firstSeen: ts(600) },
  blockNumber: blk(50), logIndex: 0, timestamp: ts(600), txHash: TX(0x10),
};
const evCancelled: HookEvent = {
  eventName: "ManifestCancelled",
  args: { caller: KEEPER, swapHash: M_PRIME, reason: 0 },
  blockNumber: blk(58), logIndex: 0, timestamp: ts(700), txHash: TX(0x16),
};
const evActivated: HookEvent = {
  eventName: "ManifestActivated",
  args: { caller: KEEPER, swapHash: M_PRIME, tripHash: TRIP },
  blockNumber: blk(76), logIndex: 0, timestamp: ts(910), txHash: TX(0x15),
};

// ------------------------------------------------------------------ keeper lines (state = the pool state after the line)
const k = (o: number, bo: number, state: State, action: KeeperLogLine["action"], reason: string, txHash: `0x${string}` | null): KeeperLogLine => ({
  ts: ts(o), block: blk(bo), state, action, reason, txHash,
});
const HEARTBEAT_PENDING = "heartbeat poke: pending manifest still on ENS (P = 150 s); live == active";
const kHeartbeat = k(500, 41, "ACTIVE", "poke", "heartbeat poke: live == active, no manifest change", TX(0x01));
const kHeartbeatSnapshot = k(500, 41, "ACTIVE", "poke", "heartbeat poke: SNAPSHOT mode never reads ENS; live == active", TX(0x02));
const kPending = k(600, 50, "PENDING", "poke", "new manifest seen on ENS: ManifestPending, notice clock T = 300 s starts", TX(0x10));
const kWatch660 = k(660, 55, "PENDING", "none", "watching: live == active, 240 s of notice left", null);
const kEarly700 = k(700, 58, "PENDING", "none", "swap reverted NoticeNotElapsed(200): live equals the pending manifest before the notice elapsed; just before a quarantine: the next poke (due by 750) quarantines (A-H4, D3 keeper policy: no holding off)", null);
const kCancel700 = k(700, 58, "ACTIVE", "poke", "ENS reverted to the active manifest: ManifestCancelled (reason 0, REVERTED_TO_ACTIVE)", TX(0x16));
const kHb740 = k(740, 62, "PENDING", "poke", HEARTBEAT_PENDING, TX(0x13));
const kHb870 = k(870, 72, "PENDING", "poke", HEARTBEAT_PENDING, TX(0x14));
const kPromReq905 = k(905, 75, "PENDING", "none", "swap reverted PromotionRequired: notice matured at 900 and the new minter was granted at or after 900 (after maturity), so live == pending; the next poke promotes", null);
const kActivate910 = k(910, 76, "ACTIVE", "poke", "poke promoted the matured manifest: ManifestActivated", TX(0x15));

// ------------------------------------------------------------------ LP agent lines
const lpHold: LpAgentLogLine = { rule: null, decision: "hold", withdrawTx: null, swapTx: null, quoteId: null, received: null, impact: null };
const lpExit: LpAgentLogLine = {
  rule: "newMinter", decision: "exit", withdrawTx: TX(0x30), swapTx: TX(0x31), quoteId: "mock-quote-0001", received: "2450000000", impact: 18,
};

// ------------------------------------------------------------------ fixtures
const fx = (
  id: FixtureId, title: string, label: string, b: BoardRow, s: Fixture["status"], f: FieldRow[],
  events: HookEvent[], lastSwap: LastSwap | null, keeperLog: KeeperLogLine[], lpAgentLog: LpAgentLogLine[],
): Fixture => ({
  mock: true, id, title, label, claimStatus: CLAIM_STATUS_PLANNED, tag: null, board: b, status: s, fields: f, events, lastSwap, keeperLog, lpAgentLog,
});

const PENDING_SINCE_600 = { hash: M_PRIME, firstSeen: ts(600), lastSeen: ts(600) };

/** State fixtures 1–7 (plan step 5), in `FIXTURE_IDS` order. */
export function buildStateFixtures(): Fixture[] {
  return [
    fx("active", "Active (MANAGED)", MOCK_BANNER,
      board("ACTIVE", null, null), status("ACTIVE", M), fields(FH2, FH2),
      [], { ok: true }, [kHeartbeat], [lpHold]),
    fx("active-snapshot", "Active (SNAPSHOT)", MOCK_BANNER,
      board("ACTIVE", null, null, true), status("ACTIVE", M), fields(FH2, FH2),
      [], { ok: true }, [kHeartbeatSnapshot], [lpHold]),
    fx("pending", "Pending: announced change, notice running", ANNOUNCED,
      board("PENDING", "ManifestPending", "240"), status("PENDING", M, PENDING_SINCE_600), fields(FH2, FH2),
      [evPending], { ok: true }, [kPending, kWatch660], [lpExit]),
    fx("pending-notice-not-elapsed", "Pending: change made before the notice elapsed", ANNOUNCED,
      board("PENDING", "ManifestPending", "200"), status("PENDING", M, PENDING_SINCE_600), fields(FH2, FH2_NEW_MINTER),
      [evPending], { ok: false, error: { errorName: "NoticeNotElapsed", args: ["200"] } }, [kPending, kEarly700], [lpExit]),
    fx("pending-promotion-required", "Pending: notice matured, promotion required", ANNOUNCED,
      board("PENDING", "ManifestPending", "0"), status("PENDING", M, { ...PENDING_SINCE_600, lastSeen: ts(870) }), fields(FH2, FH2_NEW_MINTER),
      [evPending], { ok: false, error: { errorName: "PromotionRequired", args: [] } }, [kPending, kHb740, kHb870, kPromReq905], [lpExit]),
    fx("pending-cancelled", "Pending cancelled: reverted to the active manifest", ANNOUNCED,
      board("ACTIVE", "ManifestCancelled", null), status("ACTIVE", M), fields(FH2, FH2),
      [evPending, evCancelled], { ok: true }, [kPending, kCancel700], [lpExit]),
    fx("activated", "Activated: announced change promoted", ANNOUNCED,
      board("ACTIVE", "ManifestActivated", null), status("ACTIVE", M_PRIME), fields(FH2_NEW_MINTER, FH2_NEW_MINTER),
      [evPending, evActivated], { ok: true }, [kPending, kHb740, kHb870, kPromReq905, kActivate910], [lpExit]),
  ];
}

/** The exact bytes of a fixture file: 2-space JSON plus a trailing newline. */
export function renderFixture(f: Fixture): string {
  return `${JSON.stringify(f, null, 2)}\n`;
}
