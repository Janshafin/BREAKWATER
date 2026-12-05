/** Writes fixtures/states/<id>.json and fixtures/scenarios/<id>.json from the render scripts. Idempotent. */
import { mkdirSync, writeFileSync } from "node:fs";
import { STATES_DIR_URL, buildStateFixtures, renderFixture } from "./fixtures-render.ts";
import { SCENARIOS_DIR_URL, buildScenarios, renderScenario } from "./scenarios-render.ts";

mkdirSync(STATES_DIR_URL, { recursive: true });
const fixtures = buildStateFixtures();
for (const f of fixtures) {
  writeFileSync(new URL(`${f.id}.json`, STATES_DIR_URL), renderFixture(f), "utf8");
  console.log(`wrote fixtures/states/${f.id}.json`);
}

mkdirSync(SCENARIOS_DIR_URL, { recursive: true });
for (const s of buildScenarios(fixtures)) {
  writeFileSync(new URL(`${s.id}.json`, SCENARIOS_DIR_URL), renderScenario(s), "utf8");
  console.log(`wrote fixtures/scenarios/${s.id}.json`);
}
