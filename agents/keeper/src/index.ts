/** @breakwater/keeper: the deterministic keeper for BreakwaterHook (no LLM). Steps 1–2: the pure policy only. */
export { decide, decisionKey } from "./decide.ts";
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
