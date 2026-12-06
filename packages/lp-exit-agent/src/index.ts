/** @breakwater/lp-exit-agent: removes an agent-owned v4 position when the Breakwater hook quarantines. No LLM. */
export { SEPOLIA_V4, UNISWAP_V4_DEPLOYMENTS_URL, UNISWAP_V4_DEPLOYMENTS_URL_RESOLVED, type Address } from "./addresses.ts";
export { createLpAgent, type LpAgent, type LpAgentOptions, type LpTick } from "./agent.ts";
export { burnAmounts, fullRange, mintAmounts, type BurnAmounts, type MintAmounts, type PoolState } from "./amounts.ts";
export { ConfigError, loadConfig, parseConfig, poolIdOf, type PoolConfig, type PoolKey } from "./config.ts";
export {
  Actions,
  ERC20_ABI,
  PERMIT2_ABI,
  POSITION_MANAGER_ABI,
  decodeUnlockData,
  encodeExit,
  encodeMint,
  modifyLiquiditiesCalldata,
  type ExitMode,
  type ExitParams,
  type MintParams,
} from "./encode.ts";
export { createLpLogger, type LpLogLine, type LpLogger } from "./log.ts";
export { decideExit, type ExitDecision, type ExitPolicy } from "./policy.ts";
export { PositionRefused, STATE_VIEW_ABI, decodePositionInfo, readHookState, readPoolState, readPosition, type PositionView, type ReadClient } from "./position.ts";
export { planSetup, runSetup, type PlannedTx, type SetupPlan, type SetupRequest, type SetupResult } from "./setup.ts";
export { MAX_GAS, describeError, sendAndWait, simulate, type Receipt, type SendMode, type Signer, type TxClient } from "./tx.ts";
