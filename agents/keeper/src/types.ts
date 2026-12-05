/**
 * Keeper types. The keeper is deterministic: one `Snapshot` read at one block goes into the pure `decide()`, and
 * one `Decision` comes out. No LLM anywhere.
 *
 * Every time value is Unix seconds as a `bigint`. `now` is the snapshot block's timestamp, never the wall clock.
 * State and mode names are the ones of `@breakwater/mock-chain` (the order of IBreakwaterHook.sol).
 */
import type { Mode, State } from "@breakwater/mock-chain";

export type { Mode, State };

/** A 32-byte hash, lowercase `0x` + 64 hex digits. */
export type Hash32 = `0x${string}`;

/** bytes32(0): the empty pending slot. */
export const ZERO32: Hash32 = `0x${"0".repeat(64)}`;

/** The actions a keeper takes. `trip` is in `KeeperLogLine` for the UI but is never produced: the MVP hook has no `trip()`. */
export type Action = "poke" | "reopen" | "none";

/**
 * The live swap hash at the snapshot block: `hook.liveSwapHash()`, or the field of its `FieldUnreadable(field)`
 * revert (a `poke()` would quarantine on that field).
 */
export type LiveRead = { ok: true; hash: Hash32 } | { ok: false; field: number };

/** The spec's timing parameters (docs/interfaces.md §4). The hook has no getters for them. */
export interface Timings {
  /** Notice period. */
  T: bigint;
  /** Heartbeat. */
  P: bigint;
  /** Quarantine window before EXIT_ONLY. */
  Q: bigint;
  /** Grace after `firstSeen + T`. Not used by any rule: grace expiry happens inside `poke()` on its own. */
  G: bigint;
}

/** Keeper safety margins (seconds). */
export interface Margins {
  /** Send the heartbeat poke once `now - lastSeen >= P - heartbeatLead`, so it is mined before the heartbeat lapses. */
  heartbeatLead: bigint;
  /** Do not send `reopen()` unless `now + deadlineMargin < quarantinedAt + Q`, so it is not mined after the deadline. */
  deadlineMargin: bigint;
}

/** The last action this keeper sent (mined or not), for the repeat guard. */
export interface LastSent {
  action: Exclude<Action, "none">;
  /** `decisionKey()` of the snapshot it was sent for. */
  key: string;
  /** `now` of that snapshot. */
  at: bigint;
}

/** Everything `decide()` needs, read at one block, plus the keeper's own memory. */
export interface Snapshot {
  block: bigint;
  mode: Mode;
  /** From `status()`. */
  state: State;
  active: Hash32;
  pending: Hash32;
  pendingFirstSeen: bigint;
  pendingLastSeen: bigint;
  quarantinedAt: bigint;
  /** From the newest `Quarantined` log (`status()` has none: interfaces.md §10 Q3). Null if unknown. Reasons only. */
  quarantineField: number | null;
  live: LiveRead;
  /**
   * F7 watch: the token's `totalSupply()` now, and the baseline it is compared with (the supply when this keeper's
   * last poke was mined, or at start-up). Null when the F7 watch is off.
   */
  supply: { now: bigint; baseline: bigint } | null;
  timings: Timings;
  margins: Margins;
  /** Hash of this keeper's transaction that is sent but not yet mined, else null. */
  inflight: Hash32 | null;
  lastSent: LastSent | null;
  /** `now` of this keeper's last mined poke, or null if none (used by the MANAGED discovery poke). */
  lastPokeAt: bigint | null;
}

/** Rule ids, in the order of the decide table (README / approved plan). `R0` is the cross-cutting repeat guard. */
export type RuleId =
  | "G1"
  | "G2"
  | "Q1"
  | "Q2"
  | "Q3"
  | "Q4"
  | "Q5"
  | "Q6"
  | "D1"
  | "D2"
  | "D3"
  | "D4"
  | "D5"
  | "D6"
  | "D7"
  | "D8"
  | "R0";

export interface Decision {
  action: Action;
  rule: RuleId;
  /** Human-readable reason; goes into `KeeperLogLine.reason`. */
  reason: string;
  /** `decisionKey()` of the snapshot; stored as `LastSent.key` when the action is sent. */
  key: string;
}
