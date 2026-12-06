// The package entry point (plan step 10): exactly the public runtime exports, and they are the same objects as
// the modules they come from. The generator scripts are not exported.
import { describe, expect, it } from "vitest";
import * as api from "../src/index.ts";
import { STATE_FIXTURES } from "../src/fixtures.ts";
import { SCENARIOS } from "../src/scenarios.ts";

describe("src/index.ts", () => {
  it("exports exactly the public runtime values", () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        "breakwaterHookAbi",
        "FAKE_ADDRESS_RE", "FAKE_HASH_RE", "FAKE_TX_HASH_RE", "ZERO_HASH",
        "fakeAddress", "fakeHash", "fakeTxHash", "isFakeAddress", "isFakeHash", "isFakeTxHash",
        "FixtureFormatError", "STATE_FIXTURES", "getStateFixture", "parseFixture",
        "CLAIM_STATUS_PLANNED", "MOCK_BANNER", "P23_TAG", "SCENARIO_LABELS", "TRIGGER_NOTES",
        "SCENARIOS", "getScenario", "parseScenario",
        "FIXTURE_IDS", "MODES", "MODE_ID", "SCENARIO_IDS", "STATES", "STATE_ID", "SWAP_PATH_ERRORS",
      ].sort(),
    );
  });

  it("serves all 15 fixtures and 4 scenarios, the same objects as the loaders", () => {
    expect(api.STATE_FIXTURES).toBe(STATE_FIXTURES);
    expect(api.SCENARIOS).toBe(SCENARIOS);
    expect(api.STATE_FIXTURES.map((f) => f.id)).toEqual([...api.FIXTURE_IDS]);
    expect(api.SCENARIOS.map((s) => s.id)).toEqual([...api.SCENARIO_IDS]);
    expect(api.getScenario("dot-admin-change").steps.every((x) => api.getStateFixture(x.fixture).mock)).toBe(true);
  });

  it("type exports resolve (checked by tsc)", () => {
    const f: api.Fixture = api.getStateFixture("active");
    const s: api.Scenario = api.getScenario("announced-change");
    const k: api.KeeperLogLine = f.keeperLog[0]!;
    const l: api.LpAgentLogLine = f.lpAgentLog[0]!;
    expect([f.id, s.id, k.action, l.decision]).toEqual(["active", "announced-change", "poke", "hold"]);
  });
});
