/**
 * Types for the MOCK fixtures, as they appear in the JSON files.
 *
 * JSON encoding: the value viem decodes from the ABI, with every `bigint` written as a decimal string
 * (no leading zeros, "0" for zero, as in docs/interfaces.md §5). `uint8` stays a JSON number, as viem decodes it.
 * Hex values are lowercase. Event, error and `status()` shapes are derived from the generated ABI, never retyped.
 */
import type { FieldKey, FieldLabel, FieldTier, PolicyTrigger } from "@breakwater/fingerprint";
import type {
  Address,
  ContractErrorArgs,
  ContractErrorName,
  ContractEventName,
  ContractFunctionReturnType,
  GetEventArgs,
  Hash,
} from "viem";
import type { breakwaterHookAbi } from "./abi.generated.ts";
import type { CLAIM_STATUS_PLANNED, P23_TAG } from "./labels.ts";

type HookAbi = typeof breakwaterHookAbi;

/** A uint written as a decimal string (`"0"`, `"300"`, …). */
export type DecimalString = string;

/** Recursively replaces `bigint` with `DecimalString`; keeps tuples, objects and other primitives. */
export type Json<T> = T extends bigint ? DecimalString : T extends object ? { -readonly [K in keyof T]: Json<T[K]> } : T;

// ------------------------------------------------------------------ state machine (IBreakwaterHook.sol)
/** `IBreakwaterHook.State` names. The JSON ABI carries only `uint8`; the order is from the Solidity enum. */
export const STATES = ["ACTIVE", "PENDING", "QUARANTINED", "EXIT_ONLY"] as const;
export type State = (typeof STATES)[number];
export const STATE_ID: Readonly<Record<State, number>> = { ACTIVE: 0, PENDING: 1, QUARANTINED: 2, EXIT_ONLY: 3 };

/** `IBreakwaterHook.Mode` names (MANAGED = 0, SNAPSHOT = 1). */
export const MODES = ["MANAGED", "SNAPSHOT"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_ID: Readonly<Record<Mode, number>> = { MANAGED: 0, SNAPSHOT: 1 };

/** `status()` as the chain returns it (numeric `state`), JSON-encoded. */
export type Status = Json<ContractFunctionReturnType<HookAbi, "view", "status">>;

// ------------------------------------------------------------------ events and errors (from the ABI)
export type HookEventName = ContractEventName<HookAbi>;

type EventArgs<N extends HookEventName> = Json<
  GetEventArgs<HookAbi, N, { EnableUnion: false; IndexedOnly: false; Required: true }>
>;

/** One decoded hook log, plus where it sits on the (fake) chain. */
export type HookEvent = {
  [N in HookEventName]: {
    eventName: N;
    args: EventArgs<N>;
    blockNumber: DecimalString;
    logIndex: number;
    timestamp: DecimalString;
    txHash: Hash;
  };
}[HookEventName];

/** The swap-path errors a fixture may show (IBreakwaterHook.sol "errors: swap path"). */
export const SWAP_PATH_ERRORS = [
  "ControlDrift",
  "NoticeNotElapsed",
  "PromotionRequired",
  "VelocityExceeded",
  "PoolQuarantined",
  "PoolExitOnly",
  "AddsPaused",
  "FieldUnreadable",
] as const satisfies readonly ContractErrorName<HookAbi>[];
export type SwapPathErrorName = (typeof SWAP_PATH_ERRORS)[number];

/** A decoded revert, args in ABI order (as viem `decodeErrorResult` returns them), JSON-encoded. */
export type HookError = {
  [N in SwapPathErrorName]: { errorName: N; args: Json<ContractErrorArgs<HookAbi, N>> };
}[SwapPathErrorName];

// ------------------------------------------------------------------ claims
export type ClaimStatus = "PLANNED" | "TESTED (LOCAL)" | "DEMONSTRATED (SEPOLIA)";
/** Fixtures may only claim PLANNED (README, Plan v3 N6). */
export type FixtureClaimStatus = typeof CLAIM_STATUS_PLANNED;
export type FixtureTag = typeof P23_TAG;

// ------------------------------------------------------------------ policy triggers
/** The MVP triggers (interfaces.md §7, `MVP_TRIGGERS`). */
export type MvpTrigger = Extract<PolicyTrigger, "newAdmin" | "newMinter" | "implementationChanged" | "unverifiableDiff">;

// ------------------------------------------------------------------ UI rows (approved plan §3)
/** One row of the field table. F7 is a rule (never hashed); F8 is never a core row. */
export interface FieldRow {
  key: FieldKey | "F7";
  kind: "hash" | "rule";
  label: FieldLabel | "rule";
  tier: FieldTier | "rule";
  /** core: F1, F2, F4, F7. optional: F0 (HAS_EPOCH). cut: F3, F5, F6, T1–T3 (always masked). */
  scope: "core" | "optional" | "cut";
  masked: boolean;
  /** `null` for the F7 rule row. `ZERO_HASH` when masked. */
  activeHash: Hash | null;
  liveHash: Hash | null;
  drift: boolean;
}

/** One pool on the board. */
export interface BoardRow {
  symbol: string;
  token: Address;
  hook: Address;
  poolId: Hash;
  state: State;
  mode: Mode;
  claimStatus: FixtureClaimStatus;
  /** Seconds left on the notice clock T while PENDING, else null. */
  pendingRemaining: DecimalString | null;
  lastEvent: HookEventName | null;
  /** From the `Quarantined` event (`Status` has no field for it, interfaces.md §10 Q3), else null. */
  quarantineField: number | null;
}

// ------------------------------------------------------------------ agent log lines (PROPOSED: task sheet / Figma brief)
/** PROPOSED (task sheet / Figma brief). `txHash` is null when nothing was sent. */
export interface KeeperLogLine {
  /** Unix seconds. */
  ts: DecimalString;
  block: DecimalString;
  state: State;
  action: "poke" | "trip" | "reopen" | "none";
  reason: string;
  txHash: Hash | null;
}

/** PROPOSED (task sheet / Figma brief). `withdrawTx`, `swapTx` and `quoteId` are null when nothing was sent. */
export interface LpAgentLogLine {
  /** The policy trigger that fired; null for an observation with no trigger (F7, flag for team). */
  rule: MvpTrigger | null;
  decision: "exit" | "hold";
  withdrawTx: Hash | null;
  swapTx: Hash | null;
  quoteId: string | null;
  /** Amount received, in base units; null when nothing was sent. */
  received: DecimalString | null;
  /** Price impact in basis points; null when nothing was quoted. */
  impact: number | null;
}

// ------------------------------------------------------------------ fixtures
/** One fixture per UI state (approved plan §3). */
export const FIXTURE_IDS = [
  "active",
  "active-snapshot",
  "pending",
  "pending-notice-not-elapsed",
  "pending-promotion-required",
  "pending-cancelled",
  "activated",
  "drift-f1-swap-reverted",
  "quarantined-f1",
  "velocity-exceeded",
  "quarantined-f7",
  "restore-bounded",
  "field-unreadable",
  "reopened",
  "exit-only",
] as const;
export type FixtureId = (typeof FIXTURE_IDS)[number];

export type LastSwap = { ok: true } | { ok: false; error: HookError };

export interface Fixture {
  mock: true;
  id: FixtureId;
  title: string;
  label: string;
  claimStatus: FixtureClaimStatus;
  /** Set only on the F7 quarantine/reopen tail. */
  tag: FixtureTag | null;
  board: BoardRow;
  status: Status;
  fields: FieldRow[];
  events: HookEvent[];
  lastSwap: LastSwap | null;
  keeperLog: KeeperLogLine[];
  lpAgentLog: LpAgentLogLine[];
}

// ------------------------------------------------------------------ scenarios (PROPOSED shape: the plan names the 4 scenarios only)
/** The 4 demo scenarios; each id is the kebab-case form of its `SCENARIO_LABELS` key. */
export const SCENARIO_IDS = ["dot-admin-change", "restore-before-swap", "gala-supply-velocity", "announced-change"] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

/** One frame of a scenario: a state fixture, shown at its snapshot time. Fixture data is referenced, never copied. */
export interface ScenarioStep {
  fixture: FixtureId;
  /** The fixture's snapshot time (its last keeper line's `ts`). */
  at: DecimalString;
  /** AI-worded, PROPOSED. */
  caption: string;
  /** The fixture's tag, repeated so a player can show it without loading the fixture. */
  tag: FixtureTag | null;
}

/** An alternative ending that leaves the main path after the step showing `after`. */
export interface ScenarioBranch extends ScenarioStep {
  after: FixtureId;
}

export interface Scenario {
  mock: true;
  id: ScenarioId;
  title: string;
  /** The approved label, word for word (`SCENARIO_LABELS`). */
  label: string;
  claimStatus: FixtureClaimStatus;
  steps: ScenarioStep[];
  branches: ScenarioBranch[];
}
