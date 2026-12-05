/** @breakwater/keeper: the deterministic keeper for BreakwaterHook (no LLM). Steps 1–5: policy, spend guard, log, spec. */
export { decide, decisionKey } from "./decide.ts";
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
  type Decision,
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
