/**
 * @breakwater/mock-chain: MOCK fixtures and demo scenarios for the Breakwater UI. No contract is deployed; every
 * value is fake and every claim is PLANNED. See README.md.
 */
export { breakwaterHookAbi } from "./abi.generated.ts";
export {
  FAKE_ADDRESS_RE,
  FAKE_HASH_RE,
  FAKE_TX_HASH_RE,
  ZERO_HASH,
  fakeAddress,
  fakeHash,
  fakeTxHash,
  isFakeAddress,
  isFakeHash,
  isFakeTxHash,
} from "./fake.ts";
export { FixtureFormatError, STATE_FIXTURES, getStateFixture, parseFixture } from "./fixtures.ts";
export { CLAIM_STATUS_PLANNED, MOCK_BANNER, P23_TAG, SCENARIO_LABELS, TRIGGER_NOTES, type ScenarioKey } from "./labels.ts";
export { SCENARIOS, getScenario, parseScenario } from "./scenarios.ts";
export {
  FIXTURE_IDS,
  MODES,
  MODE_ID,
  SCENARIO_IDS,
  STATES,
  STATE_ID,
  SWAP_PATH_ERRORS,
  type BoardRow,
  type ClaimStatus,
  type DecimalString,
  type FieldRow,
  type Fixture,
  type FixtureClaimStatus,
  type FixtureId,
  type FixtureTag,
  type HookError,
  type HookEvent,
  type HookEventName,
  type KeeperLogLine,
  type LastSwap,
  type LpAgentLogLine,
  type Mode,
  type MvpTrigger,
  type Scenario,
  type ScenarioBranch,
  type ScenarioId,
  type ScenarioStep,
  type State,
  type Status,
  type SwapPathErrorName,
} from "./types.ts";
