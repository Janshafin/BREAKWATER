/** Writes fixtures/states/<id>.json from scripts/fixtures-render.ts. Idempotent. */
import { mkdirSync, writeFileSync } from "node:fs";
import { STATES_DIR_URL, buildStateFixtures, renderFixture } from "./fixtures-render.ts";

mkdirSync(STATES_DIR_URL, { recursive: true });
for (const f of buildStateFixtures()) {
  writeFileSync(new URL(`${f.id}.json`, STATES_DIR_URL), renderFixture(f), "utf8");
  console.log(`wrote fixtures/states/${f.id}.json`);
}
