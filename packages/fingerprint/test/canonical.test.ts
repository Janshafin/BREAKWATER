import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildFieldsRecord,
  canonicalFieldsJson,
  canonicalize,
  compareCodePoints,
  verifyFields,
} from "../src/canonical.ts";
import { ZERO_ADDRESS, ZERO_HASH } from "../src/encode.ts";
import type { FieldsRecord, VectorCase, VectorsFile } from "../src/types.ts";
import { buildFieldsExamples } from "../scripts/gen-vectors.ts";

const V = JSON.parse(readFileSync(new URL("../vectors.json", import.meta.url), "utf8")) as VectorsFile;
const at = (i: number): VectorCase => V.cases[i - 1] as VectorCase;
const example = (f: string): string => readFileSync(new URL(`../schemas/examples/valid/${f}`, import.meta.url), "utf8");

const CASE2_FILE = "fields.case-2-mvp-ankr-u2-minters.json";
const case2Text = example(CASE2_FILE);
const case2Manifest = at(2).expected.manifest;

type Rec = Record<string, any>;
/** Parse the case-2 record, mutate it, re-emit it canonically. */
const mutate = (fn: (r: Rec) => void): string => {
  const r = JSON.parse(case2Text) as Rec;
  fn(r);
  return canonicalize(r);
};
const reasons = (raw: string, manifest = case2Manifest): string[] => verifyFields(raw, manifest).mismatches;

describe("canonicalize", () => {
  it("sorts keys recursively and emits no whitespace", () => {
    expect(canonicalize({ b: 1, a: { d: [3, { z: true, y: null }], c: "x" } })).toBe('{"a":{"c":"x","d":[3,{"y":null,"z":true}]},"b":1}');
  });

  it("preserves array order", () => {
    expect(canonicalize(["b", "a", 2, 1])).toBe('["b","a",2,1]');
  });

  it("orders keys by code point, not UTF-16 code unit", () => {
    const obj = { "😀": 1, "￿": 2, é: 3, b: 4, a: 5, B: 6 };
    // UTF-16 order would put U+1F600 (surrogate 0xD83D) before U+FFFF.
    expect(Object.keys(obj).sort()).toEqual(["B", "a", "b", "é", "😀", "￿"]);
    expect(canonicalize(obj)).toBe('{"B":6,"a":5,"b":4,"é":3,"￿":2,"😀":1}');
    expect(compareCodePoints("￿", "😀")).toBe(-1);
    expect(compareCodePoints("ab", "a")).toBe(1);
    expect(compareCodePoints("a", "a")).toBe(0);
  });

  it("matches JSON.stringify of the key-sorted value", () => {
    const v = JSON.parse(case2Text) as unknown;
    const sortRec = (x: unknown): unknown =>
      Array.isArray(x) ? x.map(sortRec) : x !== null && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortRec((x as Rec)[k])])) : x;
    expect(canonicalize(v)).toBe(JSON.stringify(sortRec(v)));
  });

  it("keeps a parsed __proto__ key instead of dropping it", () => {
    const s = '{"__proto__":{"x":1},"a":2}';
    expect(canonicalize(JSON.parse(s))).toBe(s);
  });

  it("throws on values JSON cannot represent canonically", () => {
    for (const v of [undefined, 1n, Number.NaN, Number.POSITIVE_INFINITY, () => 1, Symbol("s"), new Date(0), new Map(), { a: undefined }, [undefined]]) {
      expect(() => canonicalize(v)).toThrow(TypeError);
    }
  });
});

describe("buildFieldsRecord / canonicalFieldsJson", () => {
  it("the case-2 example file is exactly what the code produces from vector case 2", () => {
    const ex = buildFieldsExamples(V);
    expect(case2Text).toBe(ex.valid[CASE2_FILE]);
    const rec = buildFieldsRecord({
      spec: at(2).spec,
      raw: at(2).raw,
      policyHints: {
        note: "Demo ANKR-shaped token with synthetic addresses. Untrusted issuer text: display only.",
        relevantTriggers: ["newAdmin", "newMinter", "implementationChanged", "unverifiableDiff"],
      },
    });
    expect(canonicalFieldsJson(rec)).toBe(case2Text);
    expect(rec.hook).toBe(ZERO_ADDRESS);
    expect(rec.poolId).toBe(ZERO_HASH);
  });

  it("every generated example file on disk is up to date", () => {
    const ex = buildFieldsExamples(V);
    for (const [f, body] of Object.entries(ex.valid)) expect(example(f), f).toBe(body);
    for (const [f, body] of Object.entries(ex.invalid)) {
      expect(readFileSync(new URL(`../schemas/examples/invalid/${f}`, import.meta.url), "utf8"), f).toBe(body);
    }
  });

  it("has all ten fields; masked ones have a zero hash and no raw, present ones carry raw", () => {
    const rec = JSON.parse(case2Text) as FieldsRecord;
    expect(Object.keys(rec.fields)).toEqual(["F0", "F1", "F2", "F3", "F4", "F5", "F6", "T1", "T2", "T3"]);
    for (const k of ["F0", "F3", "F5", "F6", "T1", "T2", "T3"] as const) {
      expect(rec.fields[k]).toEqual({ hash: ZERO_HASH, label: rec.fields[k].label, masked: true, tier: rec.fields[k].tier });
    }
    for (const k of ["F1", "F2", "F4"] as const) {
      expect(rec.fields[k].masked).toBe(false);
      expect(rec.fields[k].raw).toBeDefined();
    }
    expect(rec.fields.F2.hash).toBe(at(2).expected.fh[2]);
    expect(rec.token).toBe(rec.spec.token);
  });

  it("drops raw values of masked fields (case 13 supplies raw.f0 with HAS_EPOCH off)", () => {
    const rec = buildFieldsRecord({ spec: at(13).spec, raw: at(13).raw });
    expect(rec.fields.F0).toEqual({ hash: ZERO_HASH, label: "self-reported", masked: true, tier: "swap" });
    expect(canonicalFieldsJson(rec)).toBe(canonicalFieldsJson(buildFieldsRecord({ spec: at(1).spec, raw: at(1).raw })));
  });

  it("publishes only the raw.f1 key ADMIN_OWNABLE selects (the encoder ignores the other)", () => {
    const raw2 = { ...JSON.parse(JSON.stringify(at(2).raw)), f1: { ...at(2).raw.f1, owner: at(2).spec.token } } as VectorCase["raw"];
    expect(canonicalFieldsJson(buildFieldsRecord({ spec: at(2).spec, raw: raw2 }))).toBe(canonicalFieldsJson(buildFieldsRecord({ spec: at(2).spec, raw: at(2).raw })));
    const raw5 = { ...JSON.parse(JSON.stringify(at(5).raw)), f1: { ...at(5).raw.f1, admins: [] } } as VectorCase["raw"];
    expect(buildFieldsRecord({ spec: at(5).spec, raw: raw5 }).fields.F1.raw).toEqual(at(5).raw.f1);
  });

  it("canonicalFieldsJson refuses a schema-invalid record", () => {
    const rec = JSON.parse(case2Text) as Rec;
    rec.extra = 1;
    expect(() => canonicalFieldsJson(rec as FieldsRecord)).toThrow(/schema-invalid/);
  });
});

describe("verifyFields", () => {
  it.each([
    [CASE2_FILE, 2],
    ["fields.case-5-ownable-snapshot-u0.json", 5],
    ["fields.case-6-all-optional-two-eids-u1.json", 6],
  ] as const)("accepts the valid example %s (file bytes as-is)", (f, n) => {
    expect(verifyFields(example(f), at(n).expected.manifest)).toEqual({ ok: true, mismatches: [] });
  });

  // Expectation change (P17, 2026-12-04): boundaries-max-widths fails exactly V14, so verifyFields reports that rule.
  it("accepts every vector case built into a record (boundaries: only V14 reported)", () => {
    for (const c of V.cases) {
      const r = verifyFields(canonicalFieldsJson(buildFieldsRecord({ spec: c.spec, raw: c.raw })), c.expected.manifest);
      const want = c.name === "boundaries-max-widths" ? ["spec: validity rule V14 fails (docs/interfaces.md §2)"] : [];
      expect(r, c.name).toEqual({ ok: want.length === 0, mismatches: want });
    }
  });

  it("accepts matching opts and rejects mismatching ones", () => {
    const spec = at(2).spec;
    expect(verifyFields(case2Text, case2Manifest, { token: spec.token, chainId: 11155111n, hook: ZERO_ADDRESS, poolId: ZERO_HASH }).ok).toBe(true);
    const r = verifyFields(case2Text, case2Manifest, { token: at(1).spec.token, chainId: "1" });
    expect(r.ok).toBe(false);
    expect(r.mismatches.map((m) => m.split(":")[0])).toEqual(["opts.token", "opts.chainId"]);
  });

  it("rejects a top-level chainId or fpVersion that differs from the hashed spec (review finding)", () => {
    const rec = JSON.parse(case2Text) as FieldsRecord;
    const wrongChain = canonicalize({ ...rec, chainId: "1" });
    expect(reasons(wrongChain).map((m) => m.split(":")[0])).toEqual(["chainId"]);
    // fpVersion is pinned to "2" by the schema, so a top-level "3" is already rejected there.
    const wrongVersion = canonicalize({ ...rec, fpVersion: "3" });
    expect(reasons(wrongVersion)).toEqual(["schema: /fpVersion const: must be equal to constant"]);
    // opts.chainId is compared with the hashed spec.chainId, not the unbound top-level copy.
    expect(verifyFields(wrongChain, case2Manifest, { chainId: 11155111n }).mismatches.map((m) => m.split(":")[0])).toEqual(["chainId"]);
  });

  it("rejects a self-consistent record whose spec fails a validity rule (V11 zero notice)", () => {
    const spec = { ...at(2).spec, T: "0", P: "0", Q: "0", G: "0" };
    const rec = buildFieldsRecord({ spec, raw: at(2).raw });
    const manifest = `bw1:${rec.hashes.swapHash}:${rec.hashes.tripHash}:${rec.hashes.specHash}`;
    // Expectation change (P4, 2026-12-04): T = 0 on Sepolia also breaks V13.
    expect(reasons(canonicalFieldsJson(rec), manifest)).toEqual(["spec: validity rule V11 fails (docs/interfaces.md §2)", "spec: validity rule V13 fails (docs/interfaces.md §2)"]);
  });

  describe("canonical form (key order, whitespace, duplicate keys)", () => {
    it("rejects pretty-printed whitespace", () => {
      const pretty = JSON.stringify(JSON.parse(case2Text), null, 2);
      expect(reasons(pretty)).toEqual(["canonical: record is not byte-identical to its canonical form"]);
    });
    it("rejects a trailing newline", () => {
      expect(reasons(`${case2Text}\n`)).toEqual(["canonical: record is not byte-identical to its canonical form"]);
    });
    it("rejects unsorted keys", () => {
      const r = JSON.parse(case2Text) as Rec;
      const unsorted = JSON.stringify({ token: r.token, ...r }); // token moved first
      expect(unsorted).not.toBe(case2Text);
      expect(reasons(unsorted)).toEqual(["canonical: record is not byte-identical to its canonical form"]);
    });
    it("rejects a duplicate key (JSON.parse keeps the last; the bytes no longer round-trip)", () => {
      const dup = `{"chainId":"1",${case2Text.slice(1)}`;
      expect(JSON.parse(dup).chainId).toBe("11155111");
      expect(reasons(dup)).toContain("canonical: record is not byte-identical to its canonical form");
    });
    it("rejects an escaped-but-equivalent string", () => {
      const esc = case2Text.replace('"format":"breakwater.fields/1"', '"format":"breakwater.fields\\/1"');
      expect(esc).not.toBe(case2Text);
      expect(reasons(esc)).toEqual(["canonical: record is not byte-identical to its canonical form"]);
    });
    it("rejects non-JSON", () => {
      expect(reasons(case2Text.slice(0, -1))[0]).toMatch(/^json: /);
    });
  });

  describe("schema", () => {
    it("rejects an unknown key, even in canonical form", () => {
      const r = reasons(mutate((x) => (x.extra = "1")));
      expect(r).toHaveLength(1);
      expect(r[0]).toMatch(/^schema: \/ additionalProperties/);
    });
    it("rejects an unknown key inside a field's raw", () => {
      expect(reasons(mutate((x) => (x.fields.F2.raw.extra = [])))[0]).toMatch(/^schema: \/fields\/F2\/raw additionalProperties/);
    });
    it("rejects an uppercase address", () => {
      expect(reasons(mutate((x) => (x.hook = `0x${"A".repeat(40)}`)))[0]).toMatch(/^schema: \/hook pattern/);
    });
  });

  describe("recomputation", () => {
    it("detects a raw value that does not match its stated hash (and the swapHash built from the recomputed fh)", () => {
      const r = reasons(mutate((x) => x.fields.F2.raw.minters.pop()));
      expect(r).toHaveLength(2);
      expect(r[0]).toMatch(/^fields\.F2\.hash: stated 0x[0-9a-f]{64}, recomputed 0x[0-9a-f]{64}$/);
      expect(r[1]).toMatch(/^hashes\.swapHash: stated /);
    });
    it("detects a stated field hash that does not match its raw value (and the swapHash built on it stays correct)", () => {
      const r = reasons(mutate((x) => (x.fields.F4.hash = x.fields.F1.hash)));
      expect(r).toEqual([expect.stringMatching(/^fields\.F4\.hash: /)]);
    });
    it("detects the ANKR implementation swap hidden behind a stale hash", () => {
      const r = reasons(mutate((x) => (x.fields.F4.raw.implementation = `0x${"ab".repeat(20)}`)));
      expect(r.map((m) => m.split(":")[0])).toEqual(["fields.F4.hash", "hashes.swapHash"]);
    });
    it("detects a spec change (specHash no longer recomputes)", () => {
      const r = reasons(mutate((x) => (x.spec.T = "301")));
      expect(r).toEqual([expect.stringMatching(/^hashes\.specHash: stated /)]);
    });
    it("detects a stated top-level hash that differs from the recomputed one and from the manifest", () => {
      const r = reasons(mutate((x) => (x.hashes.swapHash = ZERO_HASH)));
      expect(r.map((m) => m.split(":")[0])).toEqual(["hashes.swapHash", "manifest.swapHash"]);
    });
    it("detects a masked flag that disagrees with spec.fieldMask", () => {
      const r = reasons(
        mutate((x) => {
          x.fields.F2 = { hash: ZERO_HASH, label: "self-reported", masked: true, tier: "swap" };
        }),
      );
      expect(r.map((m) => m.split(":")[0])).toEqual(["fields.F2.masked", "fields.F2.raw"]);
    });
    it("detects a field marked present that spec.fieldMask masks", () => {
      const r = reasons(mutate((x) => (x.fields.F0 = { hash: ZERO_HASH, label: "self-reported", masked: false, raw: { epoch: "1" }, tier: "swap" })));
      expect(r.map((m) => m.split(":")[0])).toEqual(["fields.F0.masked"]);
    });
    it("reports (does not throw) an out-of-width integer the schema cannot see", () => {
      const r = reasons(mutate((x) => (x.spec.T = (1n << 64n).toString())));
      expect(r.some((m) => /^spec: spec\.T: .* out of range for uint64$/.test(m))).toBe(true);
    });
    it("rejects F4 raw keys that do not match spec.upgradeClass", () => {
      const r = reasons(mutate((x) => (x.spec.upgradeClass = "0")));
      expect(r.some((m) => /^fields\.F4\.raw: raw\.f4\.\w+: unexpected key$/.test(m))).toBe(true);
    });
    it("enforces C-F4: raw.f4.tokenCodehash must equal spec.pinnedCodehashes[0]", () => {
      // Stale hash too: both the recompute and C-F4 fail.
      const r = reasons(mutate((x) => (x.fields.F4.raw.tokenCodehash = ZERO_HASH)));
      expect(r.map((m) => m.split(":")[0]).sort()).toEqual(["C-F4", "fields.F4.hash", "hashes.swapHash"]);
      expect(r).toContainEqual(expect.stringMatching(/^C-F4: raw\.f4\.tokenCodehash 0x0{64} != spec\.pinnedCodehashes\[0\] /));
    });
    it("enforces C-F4 even when every hash is consistent (generated invalid examples)", () => {
      for (const [f, key] of [
        ["fields.cf4-token-codehash-not-pinned.json", "tokenCodehash"],
        ["fields.cf4-proxy-admin-not-aux.json", "proxyAdmin"],
      ] as const) {
        const text = readFileSync(new URL(`../schemas/examples/invalid/${f}`, import.meta.url), "utf8");
        const rec = JSON.parse(text) as FieldsRecord;
        const manifest = `bw1:${rec.hashes.swapHash}:${rec.hashes.tripHash}:${rec.hashes.specHash}`;
        const r = verifyFields(text, manifest);
        expect(r.ok, f).toBe(false);
        expect(r.mismatches, f).toEqual([expect.stringMatching(new RegExp(`^C-F4: raw\\.f4\\.${key} `))]);
      }
    });
    it("enforces C-F4 for U1 beacon and U4 timelock against spec.aux", () => {
      for (const [n, key] of [
        [8, "beacon"],
        [10, "timelock"],
      ] as const) {
        const c = at(n);
        const raw = JSON.parse(JSON.stringify(c.raw)) as Rec;
        raw.f4[key] = `0x${"cd".repeat(20)}`;
        const rec = buildFieldsRecord({ spec: c.spec, raw: raw as VectorCase["raw"] });
        const text = canonicalFieldsJson(rec);
        const r = verifyFields(text, `bw1:${rec.hashes.swapHash}:${rec.hashes.tripHash}:${rec.hashes.specHash}`);
        expect(r.mismatches, c.name).toEqual([`C-F4: raw.f4.${key} 0x${"cd".repeat(20)} != spec.aux ${c.spec.aux}`]);
      }
    });
    it("rejects token != spec.token", () => {
      const r = reasons(mutate((x) => (x.token = `0x${"1".repeat(40)}`)));
      expect(r).toEqual([expect.stringMatching(/^token: /)]);
    });
  });

  describe("manifest", () => {
    it("rejects a malformed manifest", () => {
      expect(reasons(case2Text, case2Manifest.toUpperCase())).toEqual(["manifest: not a valid bw1 manifest (§3.5)"]);
      expect(reasons(case2Text, "")).toEqual(["manifest: not a valid bw1 manifest (§3.5)"]);
    });
    it("rejects a valid record against another case's manifest", () => {
      const r = reasons(case2Text, at(14).expected.manifest);
      expect(r).toEqual([expect.stringMatching(/^manifest\.swapHash: /)]);
      const r2 = reasons(case2Text, at(15).expected.manifest);
      expect(r2).toEqual([expect.stringMatching(/^manifest\.specHash: /)]);
    });
  });
});
