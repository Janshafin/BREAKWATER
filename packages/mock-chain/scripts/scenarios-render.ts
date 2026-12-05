/**
 * Builds the 4 MOCK demo scenarios and renders them as JSON. Shared by `scripts/gen-fixtures.ts` (writes
 * `fixtures/scenarios/<id>.json`) and `test/scenarios.test.ts` (checks the committed files are byte-identical).
 *
 * A scenario is an ordered list of state fixtures (by id), each shown at its snapshot time, with a caption.
 * The shape and every caption are PROPOSED (AI-worded): the plan names the 4 scenarios but not their format.
 * Labels are the approved `SCENARIO_LABELS`, word for word. `at` and `tag` are copied from the fixture.
 */
import { CLAIM_STATUS_PLANNED, SCENARIO_LABELS, type ScenarioKey } from "../src/labels.ts";
import type { Fixture, FixtureId, Scenario, ScenarioBranch, ScenarioId, ScenarioStep } from "../src/types.ts";
import { buildStateFixtures } from "./fixtures-render.ts";

export const SCENARIOS_DIR_URL = new URL("../fixtures/scenarios/", import.meta.url);

/** `dot-admin-change` → `dotAdminChange`. */
export const scenarioKey = (id: ScenarioId): ScenarioKey =>
  id.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()) as ScenarioKey;

export function buildScenarios(fixtures: readonly Fixture[] = buildStateFixtures()): Scenario[] {
  const byId = new Map(fixtures.map((f) => [f.id, f]));
  const step = (fixture: FixtureId, caption: string): ScenarioStep => {
    const f = byId.get(fixture);
    if (!f) throw new Error(`scenario step names an unknown fixture: ${fixture}`);
    return { fixture, at: f.keeperLog.at(-1)!.ts, caption, tag: f.tag };
  };
  const branch = (after: FixtureId, fixture: FixtureId, caption: string): ScenarioBranch => ({ after, ...step(fixture, caption) });
  const scenario = (id: ScenarioId, title: string, steps: ScenarioStep[], branches: ScenarioBranch[] = []): Scenario => ({
    mock: true, id, title, label: SCENARIO_LABELS[scenarioKey(id)], claimStatus: CLAIM_STATUS_PLANNED, steps, branches,
  });

  return [
    scenario("dot-admin-change", "DOT pattern: admin changed without notice", [
      step("active", "The pool trades: the live control plane equals the active manifest."),
      step("drift-f1-swap-reverted", "The admin is replaced without notice. The next swap reverts ControlDrift on F1."),
      step("quarantined-f1", "A poke sees the drift and quarantines the pool. Swaps and adds pause; LP removal stays open."),
      step("exit-only", "Nobody acknowledges the change within Q. The pool becomes exit-only for good; LP removal stays open."),
    ]),
    scenario("restore-before-swap", "Restore-before-swap: bounded, not blocked", [
      step("active", "The pool trades: the live control plane equals the active manifest."),
      step("restore-bounded", "A minter is granted, mints exactly the F7 cap and is revoked before the next observation. The swap passes: the supply increase is bounded, not blocked."),
    ]),
    scenario("gala-supply-velocity", "GALA pattern: mint above the F7 cap", [
      step("active", "The pool trades: the live control plane equals the active manifest."),
      step("velocity-exceeded", "An existing minter mints 10x the F7 cap. The next swap reverts VelocityExceeded; LP removal is unaffected."),
      step("quarantined-f7", "A poke quarantines the pool on F7. The issuer re-confirms the active control plane on ENS."),
      step("reopened", "Once the re-confirmation has matured, reopen() restores trading and resets the F7 checkpoint to the live supply."),
    ]),
    scenario("announced-change", "Announced change: notice, then promotion", [
      step("active", "The pool trades: the live control plane equals the active manifest."),
      step("pending", "The issuer announces a new minter on ENS. A poke records it and the notice clock T starts; adds pause."),
      step("pending-promotion-required", "The notice has matured and the new minter is live. Swaps wait for a poke to promote the manifest."),
      step("activated", "A poke promotes the announced manifest. Swaps follow the new control plane."),
    ], [
      branch("pending", "pending-notice-not-elapsed", "Alternative: the minter is granted before the notice elapses. Swaps revert NoticeNotElapsed, and the next poke quarantines."),
      branch("pending", "pending-cancelled", "Alternative: the issuer reverts the ENS record. A poke cancels the pending manifest and the pool is active again."),
    ]),
  ];
}

/** The exact bytes of a scenario file: 2-space JSON plus a trailing newline. */
export function renderScenario(s: Scenario): string {
  return `${JSON.stringify(s, null, 2)}\n`;
}
