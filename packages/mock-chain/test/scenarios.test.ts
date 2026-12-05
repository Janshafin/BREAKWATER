// The 4 demo scenarios (plan step 8), their generator and the src/scenarios.ts loader.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildScenarios, renderScenario, SCENARIOS_DIR_URL, scenarioKey } from "../scripts/scenarios-render.ts";
import { FixtureFormatError, getStateFixture, STATE_FIXTURES } from "../src/fixtures.ts";
import { MOCK_BANNER, P23_TAG, SCENARIO_LABELS } from "../src/labels.ts";
import { getScenario, parseScenario, SCENARIOS } from "../src/scenarios.ts";
import { SCENARIO_IDS, type Fixture, type FixtureId, type Scenario } from "../src/types.ts";

const built = buildScenarios();
const snapshot = (f: Fixture): string => f.keeperLog.at(-1)!.ts;
/** Keeper lines that sent a transaction; "none" lines are observations of one snapshot and may be dropped later. */
const sent = (f: Fixture) => f.keeperLog.filter((l) => l.action !== "none");
const clone = (s: Scenario): Record<string, any> => JSON.parse(JSON.stringify(s)) as Record<string, any>;

/** `next` continues `prev`'s history: same events first, same transactions first, later snapshot. */
function expectExtends(prev: Fixture, next: Fixture): void {
  expect(next.events.slice(0, prev.events.length), `${next.id} events extend ${prev.id}`).toEqual(prev.events);
  expect(sent(next).slice(0, sent(prev).length), `${next.id} keeper txs extend ${prev.id}`).toEqual(sent(prev));
  expect(BigInt(snapshot(next)) > BigInt(snapshot(prev)), `${next.id} after ${prev.id}`).toBe(true);
}

describe("scenario files", () => {
  it("covers exactly the committed files, in SCENARIO_IDS order", () => {
    const files = readdirSync(SCENARIOS_DIR_URL).filter((f) => f.endsWith(".json")).sort();
    expect(built.map((s) => `${s.id}.json`).sort()).toEqual(files);
    expect(built.map((s) => s.id)).toEqual([...SCENARIO_IDS]);
  });

  it.each(built.map((s) => [s.id, s] as const))("%s.json is byte-identical to the generator output", (id, s) => {
    expect(readFileSync(new URL(`${id}.json`, SCENARIOS_DIR_URL), "utf8")).toBe(renderScenario(s));
  });

  it("the loader serves the same scenarios, in the same order", () => {
    expect(SCENARIOS).toEqual(built);
    expect(getScenario("announced-change").id).toBe("announced-change");
    expect(() => getScenario("nope" as never)).toThrow(/unknown scenario/);
  });

  describe("rejects malformed scenarios", () => {
    const base = getScenario("announced-change");
    const cases: [string, (o: any) => void, RegExp][] = [
      ["mock false", (o) => (o.mock = false), /mock: must be true/],
      ["unknown key", (o) => (o.extra = 1), /expected keys/],
      ["unknown id", (o) => (o.id = "nope"), /\.id: expected one of/],
      ["reworded label", (o) => (o.label = `${o.label}!`), /\.label: expected one of/],
      ["claim not PLANNED", (o) => (o.claimStatus = "TESTED (LOCAL)"), /claimStatus/],
      ["no steps", (o) => (o.steps = []), /steps: expected a non-empty array/],
      ["unknown fixture", (o) => (o.steps[0].fixture = "nope"), /steps\[0\]\.fixture/],
      ["at as a number", (o) => (o.steps[0].at = 1800000500), /steps\[0\]\.at: expected a decimal string/],
      ["empty caption", (o) => (o.steps[0].caption = ""), /steps\[0\]\.caption/],
      ["unknown tag", (o) => (o.steps[0].tag = "THEORETICAL"), /steps\[0\]\.tag/],
      ["branch without after", (o) => delete o.branches[0].after, /branches\[0\]: expected keys/],
    ];
    it.each(cases)("%s", (_name, mutate, message) => {
      const o = clone(base);
      mutate(o);
      expect(() => parseScenario(o, "x")).toThrow(FixtureFormatError);
      expect(() => parseScenario(o, "x")).toThrow(message);
    });
  });
});

describe.each(SCENARIOS.map((s) => [s.id, s] as const))("%s", (_id, s) => {
  const steps = s.steps.map((x) => getStateFixture(x.fixture));

  it("is mock, PLANNED, with its approved label word for word", () => {
    expect(s.mock).toBe(true);
    expect(s.claimStatus).toBe("PLANNED");
    expect(s.label).toBe(SCENARIO_LABELS[scenarioKey(s.id)]);
  });

  it("starts from active, and every later step and branch carries the scenario's label", () => {
    expect(s.steps[0]!.fixture).toBe("active");
    expect(steps[0]!.label).toBe(MOCK_BANNER);
    for (const f of [...steps.slice(1), ...s.branches.map((b) => getStateFixture(b.fixture))]) expect(f.label, f.id).toBe(s.label);
  });

  it("each step and branch repeats its fixture's snapshot time and tag", () => {
    for (const x of [...s.steps, ...s.branches]) {
      const f = getStateFixture(x.fixture);
      expect(x.at, x.fixture).toBe(snapshot(f));
      expect(x.tag, x.fixture).toBe(f.tag);
    }
  });

  it("each step continues the previous one's history (the opening active step only comes first in time)", () => {
    for (let n = 1; n < steps.length; n++) {
      const prev = steps[n - 1]!;
      const next = steps[n]!;
      if (prev.id === "active" && sent(next)[0]?.ts !== sent(prev)[0]?.ts) {
        expect(BigInt(next.keeperLog[0]!.ts) > BigInt(snapshot(prev)), `${next.id} after active`).toBe(true);
      } else expectExtends(prev, next);
    }
  });

  it("each branch leaves the main path after a step it extends", () => {
    for (const b of s.branches) {
      expect(s.steps.map((x) => x.fixture), `${b.fixture}.after`).toContain(b.after);
      expectExtends(getStateFixture(b.after), getStateFixture(b.fixture));
    }
  });

  it("no fixture appears twice", () => {
    const ids = [...s.steps, ...s.branches].map((x) => x.fixture);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("wording: 'blocked' only as 'bounded, not blocked'", () => {
    for (const t of [s.title, s.label, ...s.steps.map((x) => x.caption), ...s.branches.map((x) => x.caption)]) {
      expect(t.replaceAll("bounded, not blocked", "")).not.toMatch(/blocked/i);
    }
  });
});

describe("scenario content", () => {
  const path = (id: (typeof SCENARIO_IDS)[number]): FixtureId[] => getScenario(id).steps.map((x) => x.fixture);

  it("DOT: drift on F1, quarantine, then exit-only after Q", () => {
    expect(path("dot-admin-change")).toEqual(["active", "drift-f1-swap-reverted", "quarantined-f1", "exit-only"]);
  });

  it("restore-before-swap: one passing swap, bounded, not blocked, and F0 is never credited", () => {
    const s = getScenario("restore-before-swap");
    expect(path("restore-before-swap")).toEqual(["active", "restore-bounded"]);
    expect(s.steps.at(-1)!.caption).toContain("bounded, not blocked");
    for (const t of [s.title, ...s.steps.map((x) => x.caption)]) expect(t).not.toMatch(/\bF0\b|epoch/i);
  });

  it("GALA: VelocityExceeded, then the F7 tail, and only the tail is tagged P23", () => {
    const s = getScenario("gala-supply-velocity");
    expect(path("gala-supply-velocity")).toEqual(["active", "velocity-exceeded", "quarantined-f7", "reopened"]);
    expect(s.steps.filter((x) => x.tag === P23_TAG).map((x) => x.fixture)).toEqual(["quarantined-f7", "reopened"]);
  });

  it("announced change: notice, promotion required, activated; early grant and cancel are branches after pending", () => {
    const s = getScenario("announced-change");
    expect(path("announced-change")).toEqual(["active", "pending", "pending-promotion-required", "activated"]);
    expect(s.branches.map((b) => [b.after, b.fixture])).toEqual([["pending", "pending-notice-not-elapsed"], ["pending", "pending-cancelled"]]);
  });

  it("only active-snapshot and field-unreadable are in no scenario (no approved scenario label covers them)", () => {
    const used = new Set(SCENARIOS.flatMap((s) => [...s.steps, ...s.branches].map((x) => x.fixture)));
    expect(STATE_FIXTURES.map((f) => f.id).filter((id) => !used.has(id))).toEqual(["active-snapshot", "field-unreadable"]);
  });
});
