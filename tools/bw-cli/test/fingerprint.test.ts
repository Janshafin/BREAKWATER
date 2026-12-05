import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildFieldsRecord,
  canonicalFieldsJson,
  canonicalize,
  FIELD_KEYS,
  FIELDS,
  isMvpDeployable,
  verifyFields,
  type Expected,
  type FieldsRecordInput,
  type Hex,
  type VectorCase,
  type VectorsFile,
} from "@breakwater/fingerprint";
import vectorsJson from "@breakwater/fingerprint/vectors.json" with { type: "json" };
import { mvpReasons } from "../src/diagnostics.ts";
import { EXIT, main } from "../src/main.ts";

const vectors = vectorsJson as unknown as VectorsFile;
const MVP_CASES = vectors.cases.filter((c) => c.mvpDeployable);

async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => void out.push(s), err: (s) => void err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-fp-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes `value` as JSON into the temp dir and returns its path. */
function writeInput(name: string, value: unknown): string {
  const p = join(dir, `${name}.json`);
  writeFileSync(p, typeof value === "string" ? value : JSON.stringify(value, null, 2));
  return p;
}

const inputOf = (c: VectorCase): unknown => ({ spec: c.spec, raw: c.raw });

type Out = Record<string, string>;
const OUTPUT_KEYS = [...FIELD_KEYS, "fields", "manifest", "specHash", "swapHash", "tripHash"].sort();

/** The vectors.json `expected` shape, rebuilt from the labelled output (F0..F6 -> fh, T1..T3 -> th via FIELDS). */
function asExpected(o: Out): Expected {
  const fh: Hex[] = [];
  const th: Hex[] = [];
  for (const k of FIELD_KEYS) (FIELDS[k].tier === "swap" ? fh : th)[FIELDS[k].index] = o[k] as Hex;
  return { fh, th, swapHash: o.swapHash as Hex, tripHash: o.tripHash as Hex, specHash: o.specHash as Hex, manifest: o.manifest as string };
}

/** What `fields` must be: canonicalFieldsJson(buildFieldsRecord(...)) of the same input. */
const fieldsOf = (c: VectorCase, extra: Partial<FieldsRecordInput> = {}): string =>
  canonicalFieldsJson(buildFieldsRecord({ spec: c.spec, raw: c.raw, ...extra }));

const SCHEMA_HEADER = "bw fingerprint: warning: the breakwater.fields record is schema-invalid, so it is not printed:";
const SELFCHECK_HEADER = "bw fingerprint: warning: self-check failed: verifyFields(fields, manifest) rejects the record:";

describe("bw fingerprint: MVP-deployable vectors", () => {
  it("vectors.json has the 3 MVP-deployable cases this suite expects", () => {
    expect(MVP_CASES.map((c) => c.name)).toEqual(["all-masked-accesscontrol-u0", "ownable-snapshot-u0", "all-masked-epoch-ignored"]);
  });

  it.each(MVP_CASES.map((c) => [c.name, c] as const))("%s: F0..T3, hashes, manifest and fields; exit 0, no warning", async (_n, c) => {
    const r = await run(["fingerprint", "--from-fields", writeInput(c.name, inputOf(c))]);
    expect(r.err).toBe("");
    expect(r.code).toBe(EXIT.OK);
    const o = JSON.parse(r.out) as Out;
    expect(Object.keys(o).sort()).toEqual(OUTPUT_KEYS);
    for (const k of FIELD_KEYS) expect(o[k], k).toBe((FIELDS[k].tier === "swap" ? c.expected.fh : c.expected.th)[FIELDS[k].index]);
    expect(o.swapHash).toBe(c.expected.swapHash);
    expect(o.tripHash).toBe(c.expected.tripHash);
    expect(o.specHash).toBe(c.expected.specHash);
    expect(o.manifest).toBe(c.expected.manifest);
    expect(o.manifest).toHaveLength(204);
    expect(o.fields).toBe(fieldsOf(c));
    expect(verifyFields(o.fields as string, o.manifest as string).ok).toBe(true);
    // One line of canonical JSON.
    expect(r.out).not.toContain("\n");
    expect(r.out).toBe(canonicalize(o));
  });
});

// ------------------------------------------------------------------ step 4: all 15 cases, non-MVP warning, diagnostics

const MARK = "zz-marker-value";
const NON_MVP_CASES = vectors.cases.filter((c) => !c.mvpDeployable);
const byName = (n: string): VectorCase => {
  const c = vectors.cases.find((x) => x.name === n);
  if (c === undefined) throw new Error(`no vector ${n}`);
  return c;
};
const BASE = byName("all-masked-accesscontrol-u0");
const NOT_MVP_HEADER = "bw fingerprint: warning: this spec is not MVP-deployable, so bw publish --dry-run will refuse it:";
const CF4_HEADER = "bw fingerprint: warning: raw.f4 is inconsistent with the spec (rule C-F4); the hook would revert ControlDrift(F4):";

describe("bw fingerprint: all 15 vectors", () => {
  it("vectors.json has 15 cases, 12 of them not MVP-deployable", () => {
    expect(vectors.cases).toHaveLength(15);
    expect(NON_MVP_CASES).toHaveLength(12);
  });

  it.each(vectors.cases.map((c) => [c.name, c] as const))("%s: the expected hashes, manifest and fields, exit 0", async (_n, c) => {
    const r = await run(["fingerprint", "--from-fields", writeInput(`all-${c.name}`, inputOf(c))]);
    expect(r.code).toBe(EXIT.OK);
    const o = JSON.parse(r.out) as Out;
    expect(Object.keys(o).sort()).toEqual(OUTPUT_KEYS);
    expect(asExpected(o)).toEqual(c.expected);
    expect(o.fields).toBe(fieldsOf(c));
    expect(r.out).toBe(canonicalize(o));
  });

  it("verifyFields(fields, manifest) is ok for every case except boundaries-max-widths (V14)", async () => {
    for (const c of vectors.cases) {
      const r = await run(["fingerprint", "--from-fields", writeInput(`verify-${c.name}`, inputOf(c))]);
      const o = JSON.parse(r.out) as Out;
      expect(verifyFields(o.fields as string, o.manifest as string).ok, c.name).toBe(c.name !== "boundaries-max-widths");
    }
  });

  // The hashes are the same; `fields` may differ, because raw arrays are published in the order given.
  it.each(vectors.cases.filter((c) => c.sameHashesAs !== "").map((c) => [c.name, c.sameHashesAs] as const))(
    "%s prints the same hashes and manifest as %s",
    async (a, b) => {
      const ra = await run(["fingerprint", "--from-fields", writeInput(`same-a-${a}`, inputOf(byName(a)))]);
      const rb = await run(["fingerprint", "--from-fields", writeInput(`same-b-${b}`, inputOf(byName(b)))]);
      const { fields: _fa, ...oa } = JSON.parse(ra.out) as Out;
      const { fields: _fb, ...ob } = JSON.parse(rb.out) as Out;
      expect(oa).toEqual(ob);
    },
  );
});

describe("bw fingerprint: non-MVP warning", () => {
  it("mvpReasons is empty exactly for the cases isMvpDeployable and vectors.json mark MVP-deployable", () => {
    for (const c of vectors.cases) {
      expect(mvpReasons(c.spec).length === 0, c.name).toBe(isMvpDeployable(c.spec));
      expect(mvpReasons(c.spec).length === 0, c.name).toBe(c.mvpDeployable);
    }
  });

  it.each(NON_MVP_CASES.map((c) => [c.name, c] as const))("%s: warning + one line per reason on stderr, output on stdout, exit 0", async (_n, c) => {
    const r = await run(["fingerprint", "--from-fields", writeInput(`warn-${c.name}`, inputOf(c))]);
    expect(r.code).toBe(EXIT.OK);
    const selfCheck = c.name === "boundaries-max-widths" ? [SELFCHECK_HEADER, "  - spec: validity rule V14 fails"] : [];
    expect(r.err).toBe([NOT_MVP_HEADER, ...mvpReasons(c.spec).map((x) => `  - ${x}`), ...selfCheck].join("\n"));
    const o = JSON.parse(r.out) as Out;
    expect(asExpected(o)).toEqual(c.expected);
    expect(o.fields).toBe(fieldsOf(c));
  });

  it.each<[string, string[]]>([
    ["mvp-ankr-u2-minters", ["upgradeClass is not U0"]],
    ["mvp-ankr-snapshot", ["upgradeClass is not U0"]],
    ["oapp-one-eid-u3", ["fieldMask has bits outside the MVP set (HAS_EPOCH, ADMIN_OWNABLE, HAS_MINTERS): HAS_OAPP", "upgradeClass is not U0"]],
    [
      "all-optional-two-eids-u1",
      ["fieldMask has bits outside the MVP set (HAS_EPOCH, ADMIN_OWNABLE, HAS_MINTERS): HAS_SAFE, HAS_OAPP, HAS_CUSTODY", "upgradeClass is not U0"],
    ],
  ])("%s: reasons are %j", (name, want) => {
    expect(mvpReasons(byName(name).spec)).toEqual(want);
  });

  it("boundaries-max-widths: the V14 failure is listed first", () => {
    const got = mvpReasons(byName("boundaries-max-widths").spec);
    expect(got[0]).toBe("validity rule V14 fails (docs/interfaces.md §2)");
    expect(got).toContain("upgradeClass is not U0");
  });

  it.each<[string, string, string]>([
    ["maxDropTicks", "1", "maxDropTicks is not 0"],
    ["bandWindow", "1", "bandWindow is not 0"],
    ["baseFeePips", "500", "baseFeePips is not 3000"],
    ["reopenFeeStartPips", "1", "reopenFeeStartPips is not 0"],
    ["reopenDecaySecs", "1", "reopenDecaySecs is not 0"],
  ])("an MVP spec with %s = %s gets exactly the reason %j", async (key, value, reason) => {
    const spec = { ...BASE.spec, [key]: value };
    expect(mvpReasons(spec)).toEqual([reason]);
    const r = await run(["fingerprint", "--from-fields", writeInput(`mut-${key}`, { spec, raw: BASE.raw })]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.err).toBe(`${NOT_MVP_HEADER}\n  - ${reason}`);
  });

  it("a C-F4 mismatch is a separate warning, and the self-check rejects it; paths only, no value; exit 0", async () => {
    const other = `0x${"11".repeat(32)}`;
    const raw = { ...BASE.raw, f4: { tokenCodehash: other } };
    const r = await run(["fingerprint", "--from-fields", writeInput("cf4", { spec: BASE.spec, raw })]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.err).toBe(
      [CF4_HEADER, "  - raw.f4.tokenCodehash does not match spec.pinnedCodehashes[0]", SELFCHECK_HEADER, "  - C-F4: rejected"].join("\n"),
    );
    expect(r.err).not.toContain("1111");
    const o = JSON.parse(r.out) as Out;
    expect(asExpected(o)).not.toEqual(BASE.expected);
    expect(verifyFields(o.fields as string, o.manifest as string).ok).toBe(false);
  });
});

describe("bw fingerprint: schema-invalid breakwater.fields record", () => {
  it.each<[string, { note: string; relevantTriggers: string[] }, string]>([
    ["a note over 280 characters", { note: "x".repeat(281), relevantTriggers: [] }, "/policyHints/note maxLength"],
    ["an unknown trigger", { note: "", relevantTriggers: [MARK] }, "/policyHints/relevantTriggers/0 enum"],
  ])("%s: fields left out of stdout, value-free stderr warning, hashes still printed, exit 0", async (label, policyHints, reason) => {
    const r = await run(["fingerprint", "--from-fields", writeInput(`schema-${label.replace(/\W+/g, "-")}`, { ...(inputOf(BASE) as object), policyHints })]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.err).toBe(`${SCHEMA_HEADER}\n  - ${reason}`);
    expect(r.err).not.toContain(MARK);
    const o = JSON.parse(r.out) as Out;
    expect(o.fields).toBeUndefined();
    expect(Object.keys(o).sort()).toEqual(OUTPUT_KEYS.filter((k) => k !== "fields"));
    expect(asExpected(o)).toEqual(BASE.expected);
  });
});

describe("bw fingerprint: invalid input exits 1 with a value-free message", () => {
  const spec = BASE.spec as unknown as Record<string, unknown>;
  const raw = BASE.raw as unknown as Record<string, unknown>;
  const without = (o: Record<string, unknown>, k: string): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

  it.each<[string, unknown, string]>([
    // input.ts: file shape
    ["not JSON", `{"spec": ${MARK}`, "input: not valid JSON"],
    ["top-level array", [MARK], "input: expected a JSON object {spec, raw, hook?, poolId?, policyHints?}"],
    ["unknown top-level key", { spec, raw, [MARK]: 1 }, "input: unexpected top-level key (allowed: spec, raw, hook, poolId, policyHints)"],
    ["missing spec", { raw }, "input.spec: missing"],
    ["missing raw", { spec }, "input.raw: missing"],
    ["spec not an object", { spec: MARK, raw }, "input.spec: expected an object"],
    ["raw is an array", { spec, raw: [MARK] }, "input.raw: expected an object"],
    ["hook not an address", { spec, raw, hook: MARK }, "input.hook: not a lowercase 0x-prefixed 20-byte address"],
    ["hook checksummed", { spec, raw, hook: "0x52EAA22ADCBE2A81D0D33033868DEE1A6E551CF5" }, "input.hook: not a lowercase 0x-prefixed 20-byte address"],
    ["poolId not bytes32", { spec, raw, poolId: MARK }, "input.poolId: not a lowercase 0x-prefixed bytes32"],
    ["policyHints wrong keys", { spec, raw, policyHints: { note: MARK } }, "input.policyHints: expected exactly the keys note and relevantTriggers"],
    ["policyHints note not a string", { spec, raw, policyHints: { note: 1, relevantTriggers: [] } }, "input.policyHints.note: expected a string"],
    [
      "policyHints triggers not strings",
      { spec, raw, policyHints: { note: "", relevantTriggers: [1] } },
      "input.policyHints.relevantTriggers: expected an array of strings",
    ],
    // encoder errors, rewritten by diagnostics.ts
    ["spec.token not an address", { spec: { ...spec, token: MARK }, raw }, "spec.token: not a lowercase 0x-prefixed 20-byte address"],
    ["spec.T as a JSON number", { spec: { ...spec, T: 300 }, raw }, "spec.T: expected a decimal string, got a number"],
    ["spec.mode out of range", { spec: { ...spec, mode: "256" }, raw }, "spec.mode: out of range for uint8"],
    ["spec.Q leading zero", { spec: { ...spec, Q: "0720" }, raw }, "spec.Q: not a canonical decimal string (digits only, no sign, no leading zeros)"],
    ["spec unknown key", { spec: { ...spec, [MARK]: "1" }, raw }, "spec: unexpected key"],
    ["spec missing G", { spec: without(spec, "G"), raw }, "spec.G: missing"],
    ["raw.f1.admins[0] not an address", { spec, raw: { ...raw, f1: { admins: [MARK] } } }, "raw.f1.admins[0]: not a lowercase 0x-prefixed 20-byte address"],
    ["raw unknown key", { spec, raw: { ...raw, [MARK]: {} } }, "raw: unexpected key"],
    ["raw.f4 missing", { spec, raw: without(raw, "f4") }, "raw.f4: required because the field is present under spec.fieldMask"],
    ["raw.f4 unknown key", { spec, raw: { ...raw, f4: { tokenCodehash: BASE.spec.pinnedCodehashes[0], [MARK]: "x" } } }, "raw.f4: unexpected key"],
  ])("%s", async (label, value, message) => {
    const r = await run(["fingerprint", "--from-fields", writeInput(`bad-${label.replace(/[^a-z0-9]+/gi, "-")}`, value)]);
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe(`bw fingerprint: ${message}`);
    expect(r.err).not.toContain(MARK);
  });

  it("a missing file: exit 1, errno code only, never the path", async () => {
    const p = join(dir, `${MARK}.json`);
    const r = await run(["fingerprint", "--from-fields", p]);
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe("bw fingerprint: input: cannot read the --from-fields file (ENOENT)");
    expect(r.err).not.toContain(dir);
  });

  it("a directory: exit 1, errno code only", async () => {
    const r = await run(["fingerprint", "--from-fields", dir]);
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.err).toMatch(/^bw fingerprint: input: cannot read the --from-fields file \([A-Z]+\)$/);
    expect(r.err).not.toContain(dir);
  });

  it("valid optional hook, poolId and policyHints: same hashes, and they appear in the fields record", async () => {
    const extra = {
      hook: "0x52eaa22adcbe2a81d0d33033868dee1a6e551cf5" as Hex,
      poolId: `0x${"ab".repeat(32)}` as Hex,
      policyHints: { note: "n", relevantTriggers: [] as string[] },
    };
    const r = await run(["fingerprint", "--from-fields", writeInput("optional-keys", { spec, raw, ...extra })]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.err).toBe("");
    const o = JSON.parse(r.out) as Out;
    expect(asExpected(o)).toEqual(BASE.expected);
    expect(o.fields).toBe(fieldsOf(BASE, extra));
    const rec = JSON.parse(o.fields as string) as Record<string, unknown>;
    expect(rec.hook).toBe(extra.hook);
    expect(rec.poolId).toBe(extra.poolId);
    expect(rec.policyHints).toEqual(extra.policyHints);
    expect(verifyFields(o.fields as string, o.manifest as string).ok).toBe(true);
  });
});
