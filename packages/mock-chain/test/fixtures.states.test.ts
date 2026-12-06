// State fixtures 1–12 (plan steps 5–6) and the src/fixtures.ts loader.
import { readdirSync, readFileSync } from "node:fs";
import { FIELD_KEYS, FIELDS, MVP_TRIGGERS } from "@breakwater/fingerprint";
import {
  type Abi,
  type AbiParameter,
  decodeErrorResult,
  decodeEventLog,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
} from "viem";
import { describe, expect, it } from "vitest";
import { breakwaterHookAbi } from "../src/abi.generated.ts";
import { FAKE_ADDRESS_RE, FAKE_HASH_RE, FAKE_TX_HASH_RE, ZERO_HASH } from "../src/fake.ts";
import { FixtureFormatError, STATE_FIXTURES, getStateFixture, parseFixture } from "../src/fixtures.ts";
import { MOCK_BANNER, P23_TAG, SCENARIO_LABELS } from "../src/labels.ts";
import { FIXTURE_IDS, STATES, type Fixture, type HookEvent } from "../src/types.ts";

// Demo spec values, docs/interfaces.md §4. CAP: 1,000,000 tokens, ASSUMED 18 decimals.
const T = 300n;
const P = 150n;
const Q = 720n;
const CAP = 1_000_000n * 10n ** 18n;
const KEEPER = `0x${"11".repeat(19)}0a`;

/** F7 quarantine payload: `Quarantined(caller, 7, bytes32(cap), bytes32(minted))` carries numbers, not hashes. */
const isF7Quarantined = (ev: HookEvent): boolean => ev.eventName === "Quarantined" && ev.args.field === 7;

const ABI = breakwaterHookAbi as unknown as Abi;
type AbiEntry = { type: string; name?: string; inputs?: readonly (AbiParameter & { indexed?: boolean })[] };
const entry = (type: string, name: string): AbiEntry => {
  const e = (breakwaterHookAbi as readonly AbiEntry[]).find((x) => x.type === type && x.name === name);
  if (!e) throw new Error(`${type} ${name} not in ABI`);
  return e;
};

const BUILT = [
  "active", "active-snapshot", "pending", "pending-notice-not-elapsed", "pending-promotion-required", "pending-cancelled", "activated",
  "drift-f1-swap-reverted", "quarantined-f1", "velocity-exceeded", "quarantined-f7", "restore-bounded",
  "field-unreadable", "reopened", "exit-only",
] as const;
/** The F7 quarantine/reopen tail carries the P23 tag (labels.ts, types.ts). */
const P23_TAIL: readonly string[] = ["quarantined-f7", "reopened"];
const STATES_DIR = new URL("../fixtures/states/", import.meta.url);

/** JSON form → viem form: decimal strings for uint > 48 bits become bigint. */
const toViem = (type: string, v: unknown): unknown => {
  const m = /^uint(\d+)$/.exec(type);
  return m && Number(m[1]) > 48 ? BigInt(v as string) : v;
};
/** viem form → JSON form: bigint to decimal string, hex lowercased (viem checksums decoded addresses). */
const toJson = (v: unknown): unknown => {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string" && v.startsWith("0x")) return v.toLowerCase();
  if (Array.isArray(v)) return v.map(toJson);
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJson(x)]));
  return v;
};
const clone = (f: Fixture): Record<string, unknown> => JSON.parse(JSON.stringify(f)) as Record<string, unknown>;
const now = (f: Fixture): bigint => BigInt(f.keeperLog.at(-1)!.ts);

describe("loader", () => {
  it("loads all 15 fixtures, in FIXTURE_IDS order", () => {
    expect(STATE_FIXTURES.map((f) => f.id)).toEqual([...BUILT]);
    expect([...FIXTURE_IDS]).toEqual([...BUILT]);
  });

  it("every file in fixtures/states is loaded, and every loaded fixture has a file", () => {
    const files = readdirSync(STATES_DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
    expect(files).toEqual([...BUILT].sort());
  });

  it("getStateFixture returns a built fixture and throws for an unknown id", () => {
    expect(getStateFixture("exit-only").id).toBe("exit-only");
    expect(() => getStateFixture("nope" as never)).toThrow(/not built yet/);
  });

  it("files are 2-space JSON with a trailing newline (as the loader sees them)", () => {
    for (const id of BUILT) {
      const text = readFileSync(new URL(`${id}.json`, STATES_DIR), "utf8");
      expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    }
  });

  describe("rejects malformed fixtures", () => {
    const base = getStateFixture("pending-notice-not-elapsed");
    const cases: [string, (o: any) => void, RegExp][] = [
      ["mock false", (o) => (o.mock = false), /mock: must be true/],
      ["unknown top-level key", (o) => (o.extra = 1), /expected keys/],
      ["unknown fixture id", (o) => (o.id = "nope"), /\.id: expected one of/],
      ["claim not PLANNED", (o) => (o.claimStatus = "TESTED (LOCAL)"), /claimStatus/],
      ["unknown tag", (o) => (o.tag = "THEORETICAL"), /\.tag/],
      ["status uint64 as number", (o) => (o.status.pendingFirstSeen = 1800000600), /status\.pendingFirstSeen: expected a decimal string/],
      ["status state out of enum", (o) => (o.status.state = 4), /status\.state: expected an integer 0-3/],
      ["status missing key", (o) => delete o.status.reopenedAt, /status: expected keys/],
      ["event not in ABI", (o) => (o.events[0].eventName = "Paused"), /not an event in the ABI/],
      ["event arg renamed", (o) => ((o.events[0].args.first = o.events[0].args.firstSeen), delete o.events[0].args.firstSeen), /args: expected keys/],
      ["uppercase hex", (o) => (o.events[0].args.swapHash = o.events[0].args.swapHash.toUpperCase().replace("0X", "0x")), /swapHash: expected lowercase/],
      ["error args wrong length", (o) => (o.lastSwap.error.args = []), /expected 1 args, got 0/],
      ["error not on the swap path", (o) => (o.lastSwap.error.errorName = "InvalidSpec"), /errorName: expected one of/],
      ["leading-zero decimal", (o) => (o.lastSwap.error.args = ["0200"]), /without leading zeros/],
      ["keeper action unknown", (o) => (o.keeperLog[0].action = "pause"), /action: expected one of/],
      ["LP rule is a cut trigger", (o) => (o.lpAgentLog[0].rule = "newPeer"), /rule: expected one of/],
      ["field key F8", (o) => (o.fields[0].key = "F8"), /fields\[0\]\.key/],
      ["empty keeper log", (o) => (o.keeperLog = []), /needs at least one line/],
    ];
    it.each(cases)("%s", (_name, mutate, message) => {
      const o = clone(base);
      mutate(o);
      expect(() => parseFixture(o, "x")).toThrow(FixtureFormatError);
      expect(() => parseFixture(o, "x")).toThrow(message);
    });
  });
});

describe.each(STATE_FIXTURES.map((f) => [f.id, f] as const))("%s", (_id, f) => {
  it("is mock, PLANNED, with an approved label; only the F7 quarantine/reopen tail is tagged P23", () => {
    expect(f.mock).toBe(true);
    expect(f.claimStatus).toBe("PLANNED");
    expect(f.board.claimStatus).toBe("PLANNED");
    expect(f.tag).toBe(P23_TAIL.includes(f.id) ? P23_TAG : null);
    expect([MOCK_BANNER, ...Object.values(SCENARIO_LABELS)]).toContain(f.label);
  });

  it("every hex value is fake (or bytes32(0)); hashes and tx hashes are not mixed up", () => {
    const visit = (v: unknown, path: string): void => {
      if (typeof v === "string" && v.startsWith("0x")) {
        const ok = FAKE_ADDRESS_RE.test(v) || FAKE_HASH_RE.test(v) || FAKE_TX_HASH_RE.test(v) || v === ZERO_HASH;
        expect(ok, `${path} = ${v}`).toBe(true);
        if (/tx(Hash)?$/i.test(path)) expect(FAKE_TX_HASH_RE.test(v), `${path} must be a fake tx hash`).toBe(true);
      } else if (Array.isArray(v)) v.forEach((x, n) => visit(x, `${path}[${n}]`));
      else if (typeof v === "object" && v !== null) for (const [k, x] of Object.entries(v)) visit(x, `${path}.${k}`);
    };
    // The F7 quarantine payload is two numbers (cap, minted), not identities: checked separately, then skipped.
    const g = clone(f) as { events: Record<string, any>[] };
    g.events.forEach((ev, n) => {
      if (!isF7Quarantined(f.events[n]!)) return;
      expect(BigInt(ev.args.expected), "F7 expected = bytes32(cap)").toBe(CAP);
      expect(BigInt(ev.args.live) > CAP, "F7 live = bytes32(minted) > cap").toBe(true);
      delete ev.args.expected;
      delete ev.args.live;
    });
    visit(g, f.id);
  });

  it("events round-trip through viem against the ABI", () => {
    for (const ev of f.events) {
      const e = entry("event", ev.eventName);
      const args = ev.args as Record<string, unknown>;
      const indexed = Object.fromEntries(e.inputs!.filter((i) => i.indexed).map((i) => [i.name!, toViem(i.type, args[i.name!])]));
      const data = e.inputs!.filter((i) => !i.indexed);
      const topics = encodeEventTopics({ abi: ABI, eventName: ev.eventName, args: indexed } as never);
      const encoded = encodeAbiParameters(data, data.map((i) => toViem(i.type, args[i.name!])) as never);
      const decoded = decodeEventLog({ abi: ABI, data: encoded, topics: topics as never });
      expect(decoded.eventName).toBe(ev.eventName);
      expect(toJson(decoded.args)).toEqual(ev.args);
    }
  });

  it("the swap error round-trips through viem against the ABI", () => {
    if (f.lastSwap === null || f.lastSwap.ok) return;
    const { errorName, args } = f.lastSwap.error;
    const inputs = entry("error", errorName).inputs!;
    const data = encodeErrorResult({ abi: ABI, errorName, args: (args as unknown[]).map((a, n) => toViem(inputs[n]!.type, a)) } as never);
    const decoded = decodeErrorResult({ abi: ABI, data });
    expect(decoded.errorName).toBe(errorName);
    expect(toJson(decoded.args ?? [])).toEqual(args);
  });

  it("field rows follow the MVP field table (fingerprint FIELDS)", () => {
    expect(f.fields.map((r) => r.key)).toEqual(["F0", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "T1", "T2", "T3"]);
    for (const r of f.fields) {
      expect(r.drift, r.key).toBe(r.activeHash !== r.liveHash);
      if (r.key === "F7") {
        expect(r).toMatchObject({ kind: "rule", label: "rule", tier: "rule", scope: "core", masked: false, activeHash: null, liveHash: null });
        continue;
      }
      const info = FIELDS[r.key as (typeof FIELD_KEYS)[number]];
      expect(r.kind, r.key).toBe("hash");
      expect(r.label, r.key).toBe(info.label);
      expect(r.tier, r.key).toBe(info.tier);
      const scope = ["F1", "F2", "F4"].includes(r.key) ? "core" : r.key === "F0" ? "optional" : "cut";
      expect(r.scope, r.key).toBe(scope);
      if (scope === "cut") expect(r.masked, `${r.key} is cut, so masked`).toBe(true);
      if (r.masked) expect([r.activeHash, r.liveHash], r.key).toEqual([ZERO_HASH, ZERO_HASH]);
      else if (r.liveHash === null) {
        // ASSUMED UI form of an unreadable field: no live hash, shown as drift; only with FieldUnreadable(that field)
        const e = f.lastSwap && !f.lastSwap.ok ? f.lastSwap.error : null;
        expect(e?.errorName === "FieldUnreadable" && `F${e.args[0]}` === r.key, `${r.key} live null needs FieldUnreadable`).toBe(true);
        expect(r.activeHash !== null && r.activeHash !== ZERO_HASH, r.key).toBe(true);
      } else expect([r.activeHash, r.liveHash].every((h) => h !== null && h !== ZERO_HASH), r.key).toBe(true);
    }
  });

  it("board, status and timeline agree", () => {
    const s = f.status;
    const t = now(f);
    expect(f.board.state).toBe(STATES[s.state]);
    expect(f.keeperLog.at(-1)!.state).toBe(f.board.state);
    expect(f.board.lastEvent).toBe(f.events.at(-1)?.eventName ?? null);
    const quarantined = f.events.filter((e) => e.eventName === "Quarantined").at(-1);
    const reopenedEv = f.events.filter((e) => e.eventName === "Reopened").at(-1);
    const exitOnlyEv = f.events.find((e) => e.eventName === "ExitOnly");
    // status.quarantinedAt is the last Quarantined event's time; reopen() does NOT reset it (BreakwaterHook.reopen)
    expect(s.quarantinedAt).toBe(quarantined?.timestamp ?? "0");
    expect(s.reopenedAt).toBe(reopenedEv?.timestamp ?? "0");
    if (f.board.state === "QUARANTINED" || f.board.state === "EXIT_ONLY") {
      // the board's field comes from the Quarantined event (Status has no field for it); EXIT_ONLY keeps it (ASSUMED)
      expect(quarantined, "a quarantined pool has a Quarantined event").toBeDefined();
      expect(f.board.quarantineField).toBe(quarantined!.eventName === "Quarantined" ? quarantined!.args.field : null);
      if (f.board.state === "QUARANTINED") expect(t < BigInt(s.quarantinedAt) + Q, "still within Q").toBe(true);
      else {
        // the first poke at quarantinedAt + Q emits ExitOnly (SM01, R3)
        expect(exitOnlyEv, "EXIT_ONLY has an ExitOnly event").toBeDefined();
        expect(BigInt(exitOnlyEv!.timestamp) >= BigInt(s.quarantinedAt) + Q).toBe(true);
      }
    } else {
      expect(f.board.quarantineField).toBeNull();
      expect(exitOnlyEv).toBeUndefined();
      // ACTIVE after a quarantine only through reopen()
      if (quarantined) expect(reopenedEv, "back to ACTIVE after a quarantine needs Reopened").toBeDefined();
    }

    // the trip hash is a constant in the MVP (all trip fields masked)
    expect(s.activeTripHash).not.toBe(ZERO_HASH);
    expect([ZERO_HASH, s.activeTripHash]).toContain(s.pendingTripHash);

    if (f.board.state === "PENDING") {
      expect(s.pendingSwapHash).not.toBe(ZERO_HASH);
      expect(s.pendingSwapHash).not.toBe(s.activeSwapHash);
      const first = BigInt(s.pendingFirstSeen);
      const last = BigInt(s.pendingLastSeen);
      expect(last >= first && last <= t).toBe(true);
      expect(t - last <= P, "heartbeat P not lapsed").toBe(true);
      const remaining = first + T > t ? first + T - t : 0n;
      expect(f.board.pendingRemaining).toBe(remaining.toString());
    } else if (f.board.state === "QUARANTINED" && s.pendingSwapHash !== ZERO_HASH) {
      // A QUARANTINED pool may hold a pending slot (jan's rule 2, R1, A-H5). Its heartbeat is refreshed but its
      // firstSeen never restarts, so no `t - lastSeen <= P` check here (ASSUMED: quarantine lapse, open with jan).
      expect(f.board.pendingRemaining).toBeNull();
      expect(s.pendingTripHash).toBe(s.activeTripHash);
      const first = BigInt(s.pendingFirstSeen);
      const last = BigInt(s.pendingLastSeen);
      expect(first > 0n && last >= first && last <= t).toBe(true);
      // pending == active only as the F7 re-confirmation (P23 (4), BreakwaterHook `acceptActive`)
      if (s.pendingSwapHash === s.activeSwapHash) expect(f.board.quarantineField).toBe(7);
    } else {
      // ACTIVE, EXIT_ONLY, or QUARANTINED with nothing pending: the slot is empty. A cancel (reason 0/1, confirmed by
      // jan), a promotion and a reopen (BreakwaterHook._clearPendingSlot) zero all four values.
      expect(f.board.pendingRemaining).toBeNull();
      expect([s.pendingSwapHash, s.pendingTripHash, s.pendingFirstSeen, s.pendingLastSeen]).toEqual([ZERO_HASH, ZERO_HASH, "0", "0"]);
    }

    if (f.lastSwap && !f.lastSwap.ok) {
      const e = f.lastSwap.error;
      const drifting = f.fields.filter((r) => r.drift);
      switch (e.errorName) {
        case "NoticeNotElapsed":
        case "PromotionRequired":
          // live == pending, so a field must differ from active
          if (e.errorName === "NoticeNotElapsed") expect(e.args[0]).toBe(f.board.pendingRemaining);
          else expect(f.board.pendingRemaining).toBe("0");
          expect(drifting.length > 0).toBe(true);
          break;
        case "ControlDrift": {
          // A-H1: the field hashes of the lowest differing field
          const lowest = drifting[0]!;
          expect(e.args).toEqual([Number(lowest.key.slice(1)), lowest.activeHash, lowest.liveHash]);
          expect(f.board.state).toBe("ACTIVE");
          break;
        }
        case "VelocityExceeded":
          // A-H2: minted is the full level, above the cap; no control drift
          expect(e.args[1]).toBe(CAP.toString());
          expect(BigInt(e.args[0]) > CAP).toBe(true);
          expect(drifting).toEqual([]);
          break;
        case "PoolQuarantined":
          expect(f.board.state).toBe("QUARANTINED");
          break;
        case "PoolExitOnly":
          expect(f.board.state).toBe("EXIT_ONLY");
          break;
        case "FieldUnreadable": {
          // A-H13: the unreadable field is the only drifting row, and it has no live hash
          expect(drifting.map((r) => [r.key, r.liveHash])).toEqual([[`F${e.args[0]}`, null]]);
          expect(f.board.state).toBe("ACTIVE");
          break;
        }
        default:
          throw new Error(`no consistency rule for ${e.errorName}`);
      }
    }
  });

  it("events put the caller first and name the keeper (A-H16)", () => {
    for (const ev of f.events) {
      expect(Object.keys(ev.args)[0]).toBe("caller");
      expect((ev.args as { caller: string }).caller).toBe(KEEPER);
    }
  });

  it("a Quarantined event for a hashed field matches the field table (A-H1)", () => {
    for (const ev of f.events) {
      if (ev.eventName !== "Quarantined" || isF7Quarantined(ev)) continue;
      const row = f.fields.find((r) => r.key === `F${ev.args.field}`)!;
      expect(row.drift).toBe(true);
      expect([ev.args.expected, ev.args.live]).toEqual([row.activeHash, row.liveHash]);
      expect(f.fields.findIndex((r) => r.drift)).toBe(f.fields.indexOf(row)); // the lowest differing field
    }
  });

  it("wording: 'blocked' only as 'bounded, not blocked'", () => {
    const texts = [f.title, f.label, ...f.keeperLog.map((l) => l.reason)];
    for (const text of texts) expect(text.replaceAll("bounded, not blocked", "")).not.toMatch(/blocked/i);
  });

  it("logs and events are in order and tied together", () => {
    const keeper = f.keeperLog;
    for (let n = 1; n < keeper.length; n++) {
      expect(BigInt(keeper[n]!.ts) >= BigInt(keeper[n - 1]!.ts)).toBe(true);
      expect(BigInt(keeper[n]!.block) >= BigInt(keeper[n - 1]!.block)).toBe(true);
    }
    for (const l of keeper) expect(l.txHash === null, `${l.action} at ${l.ts}`).toBe(l.action === "none");
    for (const ev of f.events) {
      const line = keeper.find((l) => l.txHash === ev.txHash);
      expect(line, `${ev.eventName} has a keeper line`).toBeDefined();
      expect([line!.ts, line!.block]).toEqual([ev.timestamp, ev.blockNumber]);
    }
    for (const l of f.lpAgentLog) {
      if (l.rule !== null) expect(MVP_TRIGGERS).toContain(l.rule);
      expect(l.rule).not.toBe("implementationChanged"); // not reachable under U0 (P15)
      if (l.decision === "hold") expect([l.withdrawTx, l.swapTx, l.quoteId, l.received, l.impact]).toEqual([null, null, null, null, null]);
    }
  });
});

describe("storyline", () => {
  it("pending is a branch point: the later states extend its history", () => {
    const p = getStateFixture("pending");
    for (const id of ["pending-notice-not-elapsed", "pending-promotion-required", "pending-cancelled", "activated"] as const) {
      const f = getStateFixture(id);
      expect(f.events[0]).toEqual(p.events[0]);
      expect(f.keeperLog[0]).toEqual(p.keeperLog[0]);
    }
  });

  it("activated promotes exactly the hash that was pending", () => {
    const before = getStateFixture("pending-promotion-required");
    const after = getStateFixture("activated");
    expect(after.status.activeSwapHash).toBe(before.status.pendingSwapHash);
    expect(after.keeperLog.slice(0, before.keeperLog.length)).toEqual(before.keeperLog);
  });

  it("SNAPSHOT and MANAGED pools are distinct pools of the same token", () => {
    const m = getStateFixture("active");
    const s = getStateFixture("active-snapshot");
    expect([m.board.mode, s.board.mode]).toEqual(["MANAGED", "SNAPSHOT"]);
    expect(s.board.token).toBe(m.board.token);
    expect(s.board.hook).not.toBe(m.board.hook);
    expect(s.board.poolId).not.toBe(m.board.poolId);
    expect(s.events).toEqual([]);
  });

  it("fixtures 8–15 branch from active's heartbeat, and no two pokes are more than P apart", () => {
    const a = getStateFixture("active");
    for (const id of BUILT.slice(7)) {
      const f = getStateFixture(id);
      expect(f.keeperLog[0]).toEqual(a.keeperLog[0]);
      const pokes = f.keeperLog.filter((l) => l.action === "poke").map((l) => BigInt(l.ts));
      for (let n = 1; n < pokes.length; n++) expect(pokes[n]! - pokes[n - 1]! <= P, `${id}: poke gap`).toBe(true);
    }
  });

  it("each quarantine extends the swap-revert state before it", () => {
    for (const [before, after] of [["drift-f1-swap-reverted", "quarantined-f1"], ["velocity-exceeded", "quarantined-f7"]] as const) {
      const b = getStateFixture(before);
      const q = getStateFixture(after);
      expect(q.keeperLog.slice(0, b.keeperLog.length)).toEqual(b.keeperLog);
      expect(q.fields).toEqual(b.fields);
      expect(q.label).toBe(b.label);
    }
  });

  it("quarantined-f7 carries the minted level the swap reported, and an eligible re-confirmation (P23, R1)", () => {
    const v = getStateFixture("velocity-exceeded");
    const q = getStateFixture("quarantined-f7");
    const ev = q.events.find(isF7Quarantined);
    const swap = v.lastSwap;
    if (ev?.eventName !== "Quarantined" || !swap || swap.ok || swap.error.errorName !== "VelocityExceeded") throw new Error("fixture shape");
    expect(BigInt(ev.args.live)).toBe(BigInt(swap.error.args[0]));
    expect(BigInt(q.status.pendingFirstSeen) > BigInt(q.status.quarantinedAt), "firstSeen > quarantinedAt").toBe(true);
    expect(BigInt(q.status.pendingFirstSeen) + T < BigInt(q.status.quarantinedAt) + Q, "can mature before Q").toBe(true);
  });

  it("quarantined-f7: the LP agent exits (decideExit exits on every QUARANTINED pool) by withdrawal only, with no sale", () => {
    const q = getStateFixture("quarantined-f7");
    expect(q.board.state).toBe("QUARANTINED");
    expect(q.lpAgentLog).toHaveLength(1);
    const l = q.lpAgentLog[0]!;
    expect([l.rule, l.decision]).toEqual([null, "exit"]);
    expect(l.withdrawTx).toMatch(FAKE_TX_HASH_RE);
    // packages/lp-exit-agent only removes the position through the PositionManager; it never sells
    expect([l.swapTx, l.quoteId, l.impact]).toEqual([null, null, null]);
    expect(l.received).toMatch(/^[1-9][0-9]*$/);
    for (const id of ["velocity-exceeded", "reopened"] as const) {
      expect(getStateFixture(id).lpAgentLog.map((x) => [x.rule, x.decision]), id).toEqual([[null, "hold"]]);
    }
  });

  it("labels: DOT on F1, GALA on F7, restore-before-swap verbatim, and restore never credits F0", () => {
    expect(getStateFixture("drift-f1-swap-reverted").label).toBe(SCENARIO_LABELS.dotAdminChange);
    expect(getStateFixture("quarantined-f1").label).toBe(SCENARIO_LABELS.dotAdminChange);
    expect(getStateFixture("velocity-exceeded").label).toBe(SCENARIO_LABELS.galaSupplyVelocity);
    expect(getStateFixture("quarantined-f7").label).toBe(SCENARIO_LABELS.galaSupplyVelocity);
    const r = getStateFixture("restore-bounded");
    expect(r.label).toBe(SCENARIO_LABELS.restoreBeforeSwap);
    expect(r.label).toContain("bounded, not blocked");
    expect(r.fields.find((x) => x.key === "F0")).toMatchObject({ masked: true, drift: false });
    for (const text of [r.title, r.label, ...r.keeperLog.map((l) => l.reason)]) expect(text).not.toMatch(/\bF0\b|epoch/i);
    expect(r.lastSwap).toEqual({ ok: true });
    expect(r.fields.some((x) => x.drift)).toBe(false);
    // fixtures 13–15 (ASSUMED label for field-unreadable: the MOCK banner)
    expect(getStateFixture("field-unreadable").label).toBe(MOCK_BANNER);
    expect(getStateFixture("reopened").label).toBe(SCENARIO_LABELS.galaSupplyVelocity);
    expect(getStateFixture("exit-only").label).toBe(SCENARIO_LABELS.dotAdminChange);
  });

  it("field-unreadable: F2 over the 10-member cap reverts FieldUnreadable(2), and the LP agent reads it as unverifiableDiff", () => {
    const f = getStateFixture("field-unreadable");
    expect(f.lastSwap).toEqual({ ok: false, error: { errorName: "FieldUnreadable", args: [2] } });
    expect(f.fields.find((r) => r.key === "F2")).toMatchObject({ liveHash: null, drift: true });
    expect(f.events).toEqual([]);
    expect(f.lpAgentLog.map((l) => [l.rule, l.decision])).toEqual([["unverifiableDiff", "exit"]]);
  });

  it("reopened extends quarantined-f7, passes reopen()'s checks in the A-H6 order, and logs the F7 reset (A-H15)", () => {
    const q = getStateFixture("quarantined-f7");
    const r = getStateFixture("reopened");
    expect(r.keeperLog.slice(0, q.keeperLog.length)).toEqual(q.keeperLog);
    expect(r.events.slice(0, q.events.length)).toEqual(q.events);
    expect(r.fields).toEqual(q.fields);

    const ev = r.events.at(-1)!;
    if (ev.eventName !== "Reopened") throw new Error("last event must be Reopened");
    const line = r.keeperLog.find((l) => l.txHash === ev.txHash)!;
    expect(line.action).toBe("reopen");
    const at = BigInt(ev.args.at);
    expect(ev.args.at).toBe(ev.timestamp);
    // the slot before the reopen: the re-confirmation, last refreshed by the poke before it
    const lastPokeBefore = BigInt(r.keeperLog.filter((l) => l.action === "poke" && BigInt(l.ts) < at).at(-1)!.ts);
    const qAt = BigInt(q.status.quarantinedAt);
    const firstSeen = BigInt(q.status.pendingFirstSeen);
    expect(at < qAt + Q, "Q window").toBe(true);
    expect(firstSeen > qAt, "eligible: firstSeen > quarantinedAt").toBe(true);
    expect(at >= firstSeen + T, "matured").toBe(true);
    expect(at - lastPokeBefore <= P, "heartbeat within P").toBe(true);
    expect(ev.args.swapHash).toBe(q.status.pendingSwapHash); // live == pending (no control drift on this storyline)
    expect(r.fields.some((x) => x.drift)).toBe(false);

    // A-H15: the old checkpoint is the supply before the mint (the quarantining observation did not commit), the new
    // one is the live supply, so the difference is the minted amount; the next swap passes
    const v = getStateFixture("velocity-exceeded");
    if (!v.lastSwap || v.lastSwap.ok || v.lastSwap.error.errorName !== "VelocityExceeded") throw new Error("fixture shape");
    expect(BigInt(ev.args.newSupply) - BigInt(ev.args.oldSupply)).toBe(BigInt(v.lastSwap.error.args[0]));
    expect(r.lastSwap).toEqual({ ok: true });
    expect(r.status).toMatchObject({ state: 0, activeSwapHash: ev.args.swapHash, quarantinedAt: q.status.quarantinedAt, reopenedAt: ev.args.at });
  });

  it("exit-only extends quarantined-f1, and the first poke at quarantinedAt + Q emits ExitOnly", () => {
    const q = getStateFixture("quarantined-f1");
    const x = getStateFixture("exit-only");
    expect(x.keeperLog.slice(0, q.keeperLog.length)).toEqual(q.keeperLog);
    expect(x.events.slice(0, q.events.length)).toEqual(q.events);
    const ev = x.events.at(-1)!;
    expect(ev.eventName).toBe("ExitOnly");
    const deadline = BigInt(q.status.quarantinedAt) + Q;
    expect(BigInt(ev.timestamp)).toBe(deadline);
    // every poke before the deadline left the pool QUARANTINED
    for (const l of x.keeperLog.filter((l) => l.action === "poke" && BigInt(l.ts) > BigInt(q.status.quarantinedAt) && BigInt(l.ts) < deadline)) {
      expect(l.state).toBe("QUARANTINED");
    }
    expect(x.lastSwap).toEqual({ ok: false, error: { errorName: "PoolExitOnly", args: [] } });
  });
});
