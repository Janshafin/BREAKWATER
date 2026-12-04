// The committed fixtures/states/*.json must be byte-identical to what scripts/gen-fixtures.ts writes.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STATES_DIR_URL, buildStateFixtures, renderFixture } from "../scripts/fixtures-render.ts";
import { STATE_FIXTURES } from "../src/fixtures.ts";

const built = buildStateFixtures();

describe("scripts/gen-fixtures.ts output", () => {
  it("covers exactly the committed files", () => {
    const files = readdirSync(STATES_DIR_URL).filter((f) => f.endsWith(".json")).sort();
    expect(built.map((f) => `${f.id}.json`).sort()).toEqual(files);
  });

  it.each(built.map((f) => [f.id, f] as const))("%s.json is byte-identical to the generator output", (id, f) => {
    expect(readFileSync(new URL(`${id}.json`, STATES_DIR_URL), "utf8")).toBe(renderFixture(f));
  });

  it("the loader serves the same fixtures, in the same order", () => {
    expect(STATE_FIXTURES).toEqual(built);
  });
});
