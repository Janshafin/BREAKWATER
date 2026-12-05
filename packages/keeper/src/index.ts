/** @breakwater/keeper: the deterministic keeper for BreakwaterHook (no LLM). Steps 1–8: policy, guard, log, spec, reads, sender, loop. */
export { createKeeper, DEFAULT_LOOKBACK_BLOCKS, DEFAULT_MARGINS, type Keeper, type KeeperClient, type KeeperMemory, type KeeperOptions, type RunOptions, type TickResult } from "./loop.ts";
export { revertOf, shortError, type Revert } from "./revert.ts";
export { createSender, type Outcome, type Receipt, type SendClient, type Sender, type SenderOptions, type SendMode, type Settled, type Signer } from "./sender.ts";
export {
  SnapshotShapeError,
  latestQuarantineField,
  readChainView,
  DEFAULT_LOG_CHUNK_BLOCKS,
  readHookEvents,
  readLive,
  readSupply,
  type ChainView,
  type EventsClient,
  type HookEventLite,
  type SnapshotClient,
  type ViewTarget,
} from "./snapshot.ts";
export { decide, decisionKey, predictUpdate, type PendingAfter, type PendingEffect } from "./decide.ts";
export { ENS_GAS, EnsNameError, MANIFEST_KEY, MAX_RET, encodeName, intrinsicGas, isTransportError, readEnsManifest, type EnsClient, type EnsName, type EnsTarget } from "./ens.ts";
export {
  DEFAULT_LIMITS,
  EMPTY_GUARD_STATE,
  checkSpend,
  recordReceipt,
  recordSend,
  sendsInLastHour,
  type GuardLimit,
  type GuardLimits,
  type GuardResult,
  type GuardState,
  type SendRequest,
} from "./guard.ts";
export { LogLineError, createLogger, formatLogLine, toLogLine, type LogInput, type Logger } from "./log.ts";
export {
  MVP_TRIP_HASH,
  SpecInputError,
  SpecMismatchError,
  loadSpecFile,
  parseKeeperSpec,
  verifySpecOnChain,
  type KeeperSpec,
  type SpecReadClient,
} from "./spec.ts";
export {
  ZERO32,
  type Action,
  type DecideSpec,
  type Decision,
  type EnsManifest,
  type Hash32,
  type LastSent,
  type LiveRead,
  type Margins,
  type Mode,
  type RuleId,
  type Snapshot,
  type State,
  type Timings,
} from "./types.ts";
