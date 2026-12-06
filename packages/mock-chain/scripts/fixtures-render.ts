/**
 * Builds the MOCK state fixtures and renders them as JSON. Shared by `scripts/gen-fixtures.ts` (writes
 * `fixtures/states/<id>.json`) and `test/gen-fixtures.test.ts` (checks the committed files are byte-identical).
 *
 * Every value comes from `src/fake.ts` and every label from `src/labels.ts`; each fixture is typed as `Fixture`,
 * so `tsc` checks it against the ABI-derived types. Demo values: docs/interfaces.md §4 (T = 300 s, P = 150 s).
 * Times are Unix seconds from 1800000000; blocks count from 7000000.
 */
import { ZERO_HASH as Z, fakeAddress as A, fakeHash as H, fakeTxHash as TX } from "../src/fake.ts";
import { CLAIM_STATUS_PLANNED, MOCK_BANNER, P23_TAG, SCENARIO_LABELS } from "../src/labels.ts";
import type { BoardRow, FieldRow, Fixture, FixtureId, HookEvent, KeeperLogLine, LastSwap, LpAgentLogLine, State } from "../src/types.ts";
import { STATE_ID } from "../src/types.ts";

export const STATES_DIR_URL = new URL("../fixtures/states/", import.meta.url);

const ts = (offset: number): string => String(1800000000 + offset);
const blk = (offset: number): string => String(7000000 + offset);
const ANNOUNCED = SCENARIO_LABELS.announcedChange;
/** A uint256 as the bytes32 word the hook emits (`Quarantined(caller, 7, bytes32(cap), bytes32(minted))`). */
const word = (n: bigint): `0x${string}` => `0x${n.toString(16).padStart(64, "0")}`;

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
const FH1_FORGED = H(0x25); // F1 after the unannounced admin change (DOT pattern)

// F7 (interfaces.md §4: velocityCap 1,000,000 tokens per 3600 s). ASSUMED: the token has 18 decimals.
export const VELOCITY_CAP = 1_000_000n * 10n ** 18n;
/** GALA pattern: 10 × cap minted at once (as in pending test S3). With an empty bucket, `minted` = the movement (A-H2). */
export const GALA_MINTED = 10n * VELOCITY_CAP;
/** ASSUMED: `totalSupply` before the GALA mint (the F7 checkpoint `reopen()` reports as `oldSupply`). */
export const SUPPLY_BEFORE_MINT = 50_000_000n * 10n ** 18n;

// ------------------------------------------------------------------ field rows
const masked = (key: FieldRow["key"], label: FieldRow["label"], tier: FieldRow["tier"]): FieldRow => ({
  key, kind: "hash", label, tier, scope: "cut", masked: true, activeHash: Z, liveHash: Z, drift: false,
});
/** `live` null = the field could not be read (ASSUMED UI form of `FieldUnreadable`; the hook has no live hash). */
const present = (key: FieldRow["key"], label: FieldRow["label"], active: `0x${string}`, live: `0x${string}` | null): FieldRow => ({
  key, kind: "hash", label, tier: "swap", scope: "core", masked: false, activeHash: active, liveHash: live, drift: active !== live,
});
const fields = (f2Active: `0x${string}`, f2Live: `0x${string}` | null, f1Live: `0x${string}` = FH1): FieldRow[] => [
  { key: "F0", kind: "hash", label: "self-reported", tier: "swap", scope: "optional", masked: true, activeHash: Z, liveHash: Z, drift: false },
  present("F1", "self-reported", FH1, f1Live),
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
type Pending = { hash: `0x${string}`; firstSeen: string; lastSeen: string };
const status = (state: State, active: `0x${string}`, pending?: Pending, quarantinedAt = "0", reopenedAt = "0"): Fixture["status"] => ({
  state: STATE_ID[state],
  activeSwapHash: active,
  activeTripHash: TRIP,
  pendingSwapHash: pending?.hash ?? Z,
  pendingTripHash: pending ? TRIP : Z,
  pendingFirstSeen: pending?.firstSeen ?? "0",
  pendingLastSeen: pending?.lastSeen ?? "0",
  quarantinedAt,
  reopenedAt,
});

const board = (state: State, lastEvent: BoardRow["lastEvent"], pendingRemaining: string | null, snapshot = false, quarantineField: number | null = null): BoardRow => ({
  symbol: "MOCK",
  token: TOKEN,
  hook: snapshot ? HOOK_SNAPSHOT : HOOK,
  poolId: snapshot ? POOL_SNAPSHOT : POOL,
  state,
  mode: snapshot ? "SNAPSHOT" : "MANAGED",
  claimStatus: CLAIM_STATUS_PLANNED,
  pendingRemaining,
  lastEvent,
  quarantineField,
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
// Unannounced drift seen by poke: Quarantined(caller, field, expected, live) with the field hashes of the lowest
// differing field (A-H1, BreakwaterHook._firstDiff).
const evQuarantinedF1: HookEvent = {
  eventName: "Quarantined",
  args: { caller: KEEPER, field: 1, expected: FH1, live: FH1_FORGED },
  blockNumber: blk(48), logIndex: 0, timestamp: ts(580), txHash: TX(0x20),
};
// F7 over the cap seen by poke: the payload is bytes32(cap) and bytes32(minted), not hashes (BreakwaterHook._pokeF7).
const evQuarantinedF7: HookEvent = {
  eventName: "Quarantined",
  args: { caller: KEEPER, field: 7, expected: word(VELOCITY_CAP), live: word(GALA_MINTED) },
  blockNumber: blk(48), logIndex: 0, timestamp: ts(580), txHash: TX(0x21),
};
// After an F7 quarantine a poke records a manifest equal to the active one: the re-confirmation reopen() needs
// (P23 (4), BreakwaterHook.poke `acceptActive`). firstSeen 730 > quarantinedAt 580, so it is eligible (R1).
const evReconfirmF7: HookEvent = {
  eventName: "ManifestPending",
  args: { caller: KEEPER, swapHash: M, tripHash: TRIP, firstSeen: ts(730) },
  blockNumber: blk(61), logIndex: 0, timestamp: ts(730), txHash: TX(0x22),
};
// reopen() after the F7 quarantine (A-H6 order passes; A-H15): Reopened(caller, pendingSwapHash, now, oldCheckpoint,
// newSupply). The F7 observation that quarantined did not commit, so the old checkpoint is the supply before the mint.
const evReopened: HookEvent = {
  eventName: "Reopened",
  args: { caller: KEEPER, swapHash: M, at: ts(1030), oldSupply: SUPPLY_BEFORE_MINT.toString(), newSupply: (SUPPLY_BEFORE_MINT + GALA_MINTED).toString() },
  blockNumber: blk(86), logIndex: 0, timestamp: ts(1030), txHash: TX(0x24),
};
// The first poke at quarantinedAt + Q: EXIT_ONLY, absorbing (MUST-1.5, R3, R5).
const evExitOnly: HookEvent = {
  eventName: "ExitOnly",
  args: { caller: KEEPER },
  blockNumber: blk(108), logIndex: 0, timestamp: ts(1300), txHash: TX(0x29),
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
const kDrift570 = k(570, 47, "ACTIVE", "none", "swap reverted ControlDrift(1): admin changed without notice; the next poke (due by 650) quarantines", null);
const kQuarF1580 = k(580, 48, "QUARANTINED", "poke", "poke saw unannounced drift on F1: Quarantined(1); swaps and adds paused, LP removal open; EXIT_ONLY at 1300 unless reopened", TX(0x20));
const kVelocity570 = k(570, 47, "ACTIVE", "none", "swap reverted VelocityExceeded: totalSupply rose 10x the F7 cap since the last observation; the next poke (due by 650) quarantines with field 7", null);
const kQuarF7580 = k(580, 48, "QUARANTINED", "poke", "poke saw the F7 cap exceeded: Quarantined(7); swaps and adds paused, LP removal open; EXIT_ONLY at 1300 unless reopened", TX(0x21));
const kReconfirm730 = k(730, 61, "QUARANTINED", "poke", "heartbeat poke: the issuer's manifest re-confirms the active control plane (ManifestPending); reopen() is possible from 1030 until 1300", TX(0x22));
const kUnreadable570 = k(570, 47, "ACTIVE", "none", "swap reverted FieldUnreadable(2): admins + minters now exceed the 10-member cap (P13), so F2 cannot be read; the next poke (due by 650) quarantines with field 2 (A-H13)", null);
const kReconfirmHb880 = k(880, 73, "QUARANTINED", "poke", "heartbeat poke: re-confirmation still on ENS; lastSeen refreshed, firstSeen kept (A-H5)", TX(0x23));
const kReopen1030 = k(1030, 86, "ACTIVE", "reopen", "reopen(): the re-confirmation matured (730 + 300), live == pending, ENS confirms, last seen 150 s ago (within P), before the deadline 1300; F7 checkpoint reset to the live totalSupply", TX(0x24));
const QUARANTINE_HB = "heartbeat poke: QUARANTINED, nothing acknowledged on ENS; quarantinedAt unchanged";
const kQuarHb730 = k(730, 61, "QUARANTINED", "poke", QUARANTINE_HB, TX(0x25));
const kQuarHb880 = k(880, 73, "QUARANTINED", "poke", QUARANTINE_HB, TX(0x26));
const kQuarHb1030 = k(1030, 86, "QUARANTINED", "poke", QUARANTINE_HB, TX(0x27));
const kQuarHb1180 = k(1180, 98, "QUARANTINED", "poke", QUARANTINE_HB, TX(0x28));
const kExitOnly1300 = k(1300, 108, "EXIT_ONLY", "poke", "poke at quarantinedAt + Q (580 + 720): ExitOnly; swaps and adds closed for good, LP removal open", TX(0x29));
const kRestore570 = k(570, 47, "ACTIVE", "none","swap passed: a minter was granted, used and revoked before this observation, so no control drift is seen; the net totalSupply increase (exactly the F7 cap) is bounded, not blocked: one more token this window reverts VelocityExceeded", null);

// ------------------------------------------------------------------ LP agent lines
const lpHold: LpAgentLogLine = { rule: null, decision: "hold", withdrawTx: null, swapTx: null, quoteId: null, received: null, impact: null };
const lpExit: LpAgentLogLine = {
  rule: "newMinter", decision: "exit", withdrawTx: TX(0x30), swapTx: TX(0x31), quoteId: "mock-quote-0001", received: "2450000000", impact: 18,
};
const lpExitAdmin: LpAgentLogLine = {
  rule: "newAdmin", decision: "exit", withdrawTx: TX(0x32), swapTx: TX(0x33), quoteId: "mock-quote-0002", received: "2380000000", impact: 21,
};
// PROPOSED mapping (decision 3): FieldUnreadable -> unverifiableDiff.
const lpExitUnreadable: LpAgentLogLine = {
  rule: "unverifiableDiff", decision: "exit", withdrawTx: TX(0x34), swapTx: TX(0x35), quoteId: "mock-quote-0003", received: "2410000000", impact: 19,
};
// F7 quarantine: the LP agent exits on every QUARANTINED pool, whatever the field
// (packages/lp-exit-agent/src/policy.ts, decideExit). No MVP trigger covers F7, so `rule` stays null. The agent only
// removes the position through the PositionManager and never sells: no swapTx, quoteId or impact. `received` is the
// made-up amount of the withdrawn paired asset.
const lpExitF7Quarantine: LpAgentLogLine = {
  rule: null, decision: "exit", withdrawTx: TX(0x36), swapTx: null, quoteId: null, received: "2420000000", impact: null,
};

// ------------------------------------------------------------------ fixtures
const fx = (
  id: FixtureId, title: string, label: string, b: BoardRow, s: Fixture["status"], f: FieldRow[],
  events: HookEvent[], lastSwap: LastSwap | null, keeperLog: KeeperLogLine[], lpAgentLog: LpAgentLogLine[],
  tag: Fixture["tag"] = null,
): Fixture => ({
  mock: true, id, title, label, claimStatus: CLAIM_STATUS_PLANNED, tag, board: b, status: s, fields: f, events, lastSwap, keeperLog, lpAgentLog,
});

const PENDING_SINCE_600 = { hash: M_PRIME, firstSeen: ts(600), lastSeen: ts(600) };
const RECONFIRMED_AT_730 = { hash: M, firstSeen: ts(730), lastSeen: ts(730) };
const POOL_QUARANTINED: LastSwap = { ok: false, error: { errorName: "PoolQuarantined", args: [] } };
const DOT = SCENARIO_LABELS.dotAdminChange;
const GALA = SCENARIO_LABELS.galaSupplyVelocity;

/**
 * State fixtures 1–15 (plan steps 5–7), in `FIXTURE_IDS` order. Fixtures 8–15 branch from the heartbeat at 500, and
 * no two pokes are more than P apart (D3 keeper policy: the keeper pokes on schedule). `reopened` extends
 * `quarantined-f7`; `exit-only` extends `quarantined-f1`.
 */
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
    fx("drift-f1-swap-reverted", "Drift on F1: swap reverted", DOT,
      board("ACTIVE", null, null), status("ACTIVE", M), fields(FH2, FH2, FH1_FORGED),
      [], { ok: false, error: { errorName: "ControlDrift", args: [1, FH1, FH1_FORGED] } }, [kHeartbeat, kDrift570], [lpExitAdmin]),
    fx("quarantined-f1", "Quarantined on F1", DOT,
      board("QUARANTINED", "Quarantined", null, false, 1), status("QUARANTINED", M, undefined, ts(580)), fields(FH2, FH2, FH1_FORGED),
      [evQuarantinedF1], POOL_QUARANTINED, [kHeartbeat, kDrift570, kQuarF1580], [lpExitAdmin]),
    fx("velocity-exceeded", "F7: swap reverted VelocityExceeded", GALA,
      board("ACTIVE", null, null), status("ACTIVE", M), fields(FH2, FH2),
      [], { ok: false, error: { errorName: "VelocityExceeded", args: [GALA_MINTED.toString(), VELOCITY_CAP.toString()] } }, [kHeartbeat, kVelocity570], [lpHold]),
    fx("quarantined-f7", "Quarantined on F7, re-confirmed by the issuer", GALA,
      board("QUARANTINED", "ManifestPending", null, false, 7), status("QUARANTINED", M, RECONFIRMED_AT_730, ts(580)), fields(FH2, FH2),
      [evQuarantinedF7, evReconfirmF7], POOL_QUARANTINED, [kHeartbeat, kVelocity570, kQuarF7580, kReconfirm730], [lpExitF7Quarantine], P23_TAG),
    fx("restore-bounded", "Restore-before-swap: bounded, not blocked", SCENARIO_LABELS.restoreBeforeSwap,
      board("ACTIVE", null, null), status("ACTIVE", M), fields(FH2, FH2),
      [], { ok: true }, [kHeartbeat, kRestore570], [lpHold]),
    fx("field-unreadable", "F2 unreadable: swap reverted", MOCK_BANNER,
      board("ACTIVE", null, null), status("ACTIVE", M), fields(FH2, null),
      [], { ok: false, error: { errorName: "FieldUnreadable", args: [2] } }, [kHeartbeat, kUnreadable570], [lpExitUnreadable]),
    fx("reopened", "Reopened after the F7 quarantine", GALA,
      board("ACTIVE", "Reopened", null), status("ACTIVE", M, undefined, ts(580), ts(1030)), fields(FH2, FH2),
      [evQuarantinedF7, evReconfirmF7, evReopened], { ok: true },
      [kHeartbeat, kVelocity570, kQuarF7580, kReconfirm730, kReconfirmHb880, kReopen1030], [lpHold], P23_TAG),
    fx("exit-only", "Exit-only: quarantine limit Q reached", DOT,
      board("EXIT_ONLY", "ExitOnly", null, false, 1), status("EXIT_ONLY", M, undefined, ts(580)), fields(FH2, FH2, FH1_FORGED),
      [evQuarantinedF1, evExitOnly], { ok: false, error: { errorName: "PoolExitOnly", args: [] } },
      [kHeartbeat, kDrift570, kQuarF1580, kQuarHb730, kQuarHb880, kQuarHb1030, kQuarHb1180, kExitOnly1300], [lpExitAdmin]),
  ];
}

/** The exact bytes of a fixture file: 2-space JSON plus a trailing newline. */
export function renderFixture(f: Fixture): string {
  return `${JSON.stringify(f, null, 2)}\n`;
}
