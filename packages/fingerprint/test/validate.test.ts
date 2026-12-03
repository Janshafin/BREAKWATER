import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EncodingError, ZERO_ADDRESS, ZERO_HASH } from "../src/encode.ts";
import { checkCF4, isMvpDeployable, validateConsistency, validateSpec } from "../src/validate.ts";
import type { Raw, Spec, SpecJson, VectorCase, VectorsFile } from "../src/types.ts";

const V = JSON.parse(readFileSync(new URL("../vectors.json", import.meta.url), "utf8")) as VectorsFile;
const at = (i: number): VectorCase => V.cases[i - 1] as VectorCase;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const A1 = `0x${"11".repeat(20)}` as const;
const A2 = `0x${"22".repeat(20)}` as const;
const H1 = `0x${"aa".repeat(32)}` as const;

/** MVP base: vector case 2 (ANKR shape). */
const base = (): SpecJson => clone(at(2).spec);
const patch = (p: Partial<Record<keyof SpecJson, unknown>>, from: SpecJson = base()): Spec => ({ ...from, ...p }) as Spec;
/** Case 6: every optional bit except ADMIN_OWNABLE, valid. */
const full = (): SpecJson => clone(at(6).spec);

describe("validateSpec: valid specs", () => {
  // Expectation change (P17, 2026-12-04): boundaries-max-widths keeps velocityCap = 2^256-1 (an encoding-width case),
  // so it fails exactly V14; every other vector passes V1-V14.
  it.each(V.cases.map((c) => [c.name, c] as const))("vector case %s passes V1-V14 (boundaries: V14 only)", (_n, c) => {
    expect(validateSpec(c.spec)).toEqual(c.name === "boundaries-max-widths" ? ["V14"] : []);
  });
});

describe("validateSpec: each rule fails on its own", () => {
  it.each([
    // V1: fieldMask & ~0x3f == 0
    ["V1 bit 6 set", patch({ fieldMask: String(0x04 | 0x40) }), ["V1"]],
    ["V1 bit 15 set", patch({ fieldMask: String(0x04 | 0x8000) }), ["V1"]],
    // V2: ADMIN_OWNABLE => !HAS_MINTERS
    ["V2 ownable with minters", patch({ fieldMask: String(0x02 | 0x04) }), ["V2"]],
    // V3: HAS_OAPP <=> 1 <= eids.length <= 2; !HAS_OAPP => oapp == endpoint == 0, eids == []
    ["V3 HAS_OAPP with no eids", patch({ fieldMask: "16", oapp: A1, endpoint: A2 }), ["V3"]],
    ["V3 HAS_OAPP with 3 eids", patch({ eids: ["1", "2", "3"] }, full()), ["V3"]],
    ["V3 eids without HAS_OAPP", patch({ eids: ["30101"] }), ["V3"]],
    ["V3 oapp set without HAS_OAPP", patch({ oapp: A1 }), ["V3"]],
    ["V3 endpoint set without HAS_OAPP", patch({ endpoint: A1 }), ["V3"]],
    // V4: eids strictly ascending
    ["V4 eids descending", patch({ eids: ["30184", "30101"] }, full()), ["V4"]],
    ["V4 duplicate eid", patch({ eids: ["30101", "30101"] }, full()), ["V4"]],
    // V5: !HAS_SAFE => safe == 0 and pinnedCodehashes[2] == 0
    ["V5 safe set without HAS_SAFE", patch({ safe: A1 }), ["V5"]],
    ["V5 singleton codehash pinned without HAS_SAFE", patch({ pinnedCodehashes: [base().pinnedCodehashes[0], base().pinnedCodehashes[1], H1] }), ["V5"]],
    // V6: HAS_CUSTODY <=> 1 <= custody.length <= 2; caps parallel; !HAS_CUSTODY => [], [], 0
    ["V6 HAS_CUSTODY with no custody", patch({ fieldMask: String(0x04 | 0x20), custodyWindow: "60" }), ["V6"]],
    ["V6 three custody addresses", patch({ custody: [A1, A2, `0x${"33".repeat(20)}`], custodyCaps: ["1", "2", "3"] }, full()), ["V6"]],
    ["V6 custodyCaps not parallel", patch({ custodyCaps: ["1"] }, full()), ["V6"]],
    ["V6 custody without HAS_CUSTODY", patch({ custody: [A1], custodyCaps: ["1"] }), ["V6"]],
    ["V6 custodyWindow without HAS_CUSTODY", patch({ custodyWindow: "60" }), ["V6"]],
    // V7: upgradeClass <= 4; U0/U3 => aux == 0 and pinnedCodehashes[1] == 0
    ["V7 upgradeClass 5", patch({ upgradeClass: "5" }), ["V7"]],
    ["V7 U0 with aux", patch({ upgradeClass: "0", pinnedCodehashes: [H1, ZERO_HASH, ZERO_HASH] }), ["V7"]],
    ["V7 U3 with pinnedCodehashes[1]", patch({ upgradeClass: "3", aux: ZERO_ADDRESS }), ["V7"]],
    // V8: SNAPSHOT <=> ensNode == 0; SNAPSHOT => rootRegistry == 0; MANAGED => both non-zero
    ["V8 SNAPSHOT with ensNode", patch({ mode: "1", rootRegistry: ZERO_ADDRESS }), ["V8"]],
    ["V8 SNAPSHOT with rootRegistry", patch({ mode: "1", ensNode: ZERO_HASH }), ["V8"]],
    ["V8 MANAGED without ensNode", patch({ ensNode: ZERO_HASH }), ["V8"]],
    ["V8 MANAGED without rootRegistry", patch({ rootRegistry: ZERO_ADDRESS }), ["V8"]],
    ["V8 mode 2", patch({ mode: "2" }), ["V8"]],
    // V9: Q >= T + 2P; velocityWindow > 0
    ["V9 Q < T + 2P", patch({ Q: "599" }), ["V9"]],
    ["V9 velocityWindow 0", patch({ velocityWindow: "0" }), ["V9"]],
    // V10: manifestKeyHash == MANIFEST_KEY_HASH and fpVersion == FP_VERSION
    ["V10 wrong manifestKeyHash", patch({ manifestKeyHash: H1 }), ["V10"]],
    ["V10 fpVersion 1", patch({ fpVersion: "1" }), ["V10"]],
    // V11 (liveness): T > 0 and P > 0
    // Expectation change (P4, 2026-12-04): T = 0 on Sepolia also breaks V13 (T >= 60 on testnets).
    ["V11 T = 0", patch({ T: "0" }), ["V11", "V13"]],
    ["V11 P = 0", patch({ P: "0" }), ["V11"]],
    ["V11 T = P = Q = G = 0 (zero notice)", patch({ T: "0", P: "0", Q: "0", G: "0" }), ["V11", "V13"]],
    // V13 (P4): T >= 3600 and P >= 600, except on chains 11155111 / 31337 (T >= 60)
    ["V13 Sepolia T = 59", patch({ T: "59" }), ["V13"]],
    ["V13 chain 1, demo T = 300", patch({ chainId: "1" }), ["V13"]],
    ["V13 chain 1, T = 3600 but P = 599", patch({ chainId: "1", T: "3600", P: "599", Q: "7200" }), ["V13"]],
    // V14 (P17): velocityCap < 2^96
    ["V14 velocityCap = 2^96", patch({ velocityCap: (1n << 96n).toString() }), ["V14"]],
    // V12 (non-zero bindings)
    ["V12 U2 with aux = 0", patch({ aux: ZERO_ADDRESS }), ["V12"]],
    ["V12 U2 with pinned[1] = 0", patch({ pinnedCodehashes: [base().pinnedCodehashes[0], ZERO_HASH, ZERO_HASH] }), ["V12"]],
    ["V12 token = 0", patch({ token: ZERO_ADDRESS }), ["V12"]],
    ["V12 pinned[0] = 0", patch({ pinnedCodehashes: [ZERO_HASH, base().pinnedCodehashes[1], ZERO_HASH] }), ["V12"]],
    ["V12 HAS_SAFE with safe = 0", patch({ fieldMask: String(0x04 | 0x08), pinnedCodehashes: [base().pinnedCodehashes[0], base().pinnedCodehashes[1], H1] }), ["V12"]],
    ["V12 HAS_CUSTODY with custodyWindow = 0", patch({ fieldMask: String(0x04 | 0x20), custody: [A1], custodyCaps: ["1"] }), ["V12"]],
  ] as const)("%s", (_label, spec, want) => {
    expect(validateSpec(spec)).toEqual(want);
    expect(isMvpDeployable(spec)).toBe(false);
  });

  it("V13 boundaries pass: Sepolia T = 60, local 31337 T = 60, chain 1 T = 3600 and P = 600", () => {
    expect(validateSpec(patch({ T: "60" }))).toEqual([]);
    expect(validateSpec(patch({ chainId: "31337", T: "60" }))).toEqual([]);
    expect(validateSpec(patch({ chainId: "1", T: "3600", P: "600", Q: "4800" }))).toEqual([]);
  });

  it("V14 boundary: velocityCap = 2^96 - 1 passes", () => {
    expect(validateSpec(patch({ velocityCap: ((1n << 96n) - 1n).toString() }))).toEqual([]);
  });

  it("V9 boundary: Q == T + 2P passes", () => {
    expect(validateSpec(patch({ Q: "600" }))).toEqual([]);
  });

  it("reports several failures in rule order", () => {
    expect(validateSpec(patch({ fieldMask: String(0x02 | 0x04 | 0x40), Q: "0", fpVersion: "3" }))).toEqual(["V1", "V2", "V9", "V10"]);
  });

  it("throws EncodingError on a malformed spec instead of reporting a rule", () => {
    expect(() => validateSpec(patch({ T: "0300" }))).toThrow(EncodingError);
    expect(() => validateSpec(patch({ eids: ["4294967296"] }))).toThrow(EncodingError);
    expect(() => validateSpec(patch({ token: `0x${"AB".repeat(20)}` }))).toThrow(EncodingError);
  });
});

describe("isMvpDeployable", () => {
  it("matches the generated mvpDeployable flags", () => {
    expect(V.cases.map((c) => [c.name, isMvpDeployable(c.spec)])).toEqual(V.cases.map((c) => [c.name, c.mvpDeployable]));
    // Expectation change (P15, 2026-12-04): the six U2 cases are no longer MVP-deployable.
    expect(V.cases.filter((c) => c.mvpDeployable).map((c) => c.name)).toEqual([
      "all-masked-accesscontrol-u0",
      "ownable-snapshot-u0",
      "all-masked-epoch-ignored",
    ]);
  });

  // Expectation change (P15, 2026-12-04): the base (case 2) is U2, so the combinations are checked on its U0 twin.
  const u0 = (p: Partial<Record<keyof SpecJson, unknown>> = {}): Spec =>
    patch({ upgradeClass: "0", aux: ZERO_ADDRESS, pinnedCodehashes: [base().pinnedCodehashes[0], ZERO_HASH, ZERO_HASH], ...p });

  it("accepts HAS_EPOCH, ADMIN_OWNABLE and HAS_MINTERS combinations (U0)", () => {
    expect(isMvpDeployable(u0({ fieldMask: String(0x01 | 0x04) }))).toBe(true);
    expect(isMvpDeployable(u0({ fieldMask: String(0x01 | 0x02) }))).toBe(true);
  });

  it("P15: a valid U2 spec is not MVP-deployable, its U0 twin is", () => {
    expect(validateSpec(base())).toEqual([]);
    expect(isMvpDeployable(base())).toBe(false);
    expect(isMvpDeployable(u0())).toBe(true);
  });

  it.each([
    ["HAS_SAFE", patch({ fieldMask: String(0x04 | 0x08), safe: A1, pinnedCodehashes: [base().pinnedCodehashes[0], base().pinnedCodehashes[1], H1] })],
    ["U1", patch({ upgradeClass: "1" })],
    ["U4", patch({ upgradeClass: "4" })],
    ["U3", patch({ upgradeClass: "3", aux: ZERO_ADDRESS, pinnedCodehashes: [H1, ZERO_HASH, ZERO_HASH] })],
    ["maxDropTicks != 0", patch({ maxDropTicks: "1" })],
    ["bandWindow != 0", patch({ bandWindow: "1" })],
    ["baseFeePips != 3000", patch({ baseFeePips: "500" })],
    ["reopenFeeStartPips != 0", patch({ reopenFeeStartPips: "1" })],
    ["reopenDecaySecs != 0", patch({ reopenDecaySecs: "1" })],
  ] as const)("rejects a V-valid spec with %s", (_label, spec) => {
    expect(validateSpec(spec)).toEqual([]);
    expect(isMvpDeployable(spec)).toBe(false);
  });
});

describe("consistency rule C-F4 (§5)", () => {
  it.each(V.cases.map((c) => [c.name, c] as const))("vector case %s is consistent", (_n, c) => {
    expect(checkCF4(c.spec, c.raw)).toEqual([]);
    expect(validateConsistency(c.spec, c.raw)).toEqual([]);
  });

  const breakF4 = (n: number, key: string, value: string): [Spec, Raw] => {
    const c = at(n);
    const raw = clone(c.raw) as Record<string, any>;
    raw.f4[key] = value;
    return [c.spec, raw as Raw];
  };

  it.each([
    ["U0 tokenCodehash != pinnedCodehashes[0]", 1, "tokenCodehash", H1, `raw.f4.tokenCodehash ${H1} != spec.pinnedCodehashes[0] `],
    ["U2 tokenCodehash != pinnedCodehashes[0]", 2, "tokenCodehash", H1, `raw.f4.tokenCodehash ${H1} != spec.pinnedCodehashes[0] `],
    ["U1 beacon != aux", 8, "beacon", A1, `raw.f4.beacon ${A1} != spec.aux `],
    ["U2 proxyAdmin != aux", 2, "proxyAdmin", A1, `raw.f4.proxyAdmin ${A1} != spec.aux `],
    ["U4 timelock != aux", 10, "timelock", A1, `raw.f4.timelock ${A1} != spec.aux `],
  ] as const)("fails: %s", (_label, n, key, value, msg) => {
    const [spec, raw] = breakF4(n, key, value);
    expect(validateConsistency(spec, raw)).toEqual(["C-F4"]);
    const v = checkCF4(spec, raw);
    expect(v).toHaveLength(1);
    expect(v[0]?.startsWith(msg)).toBe(true);
  });

  it("does not compare U3 implementation (no aux binding for U0/U3)", () => {
    const [spec, raw] = breakF4(9, "implementation", A1);
    expect(validateConsistency(spec, raw)).toEqual([]);
  });

  it("a missing raw.f4 fails C-F4", () => {
    const raw = clone(at(2).raw) as Record<string, any>;
    delete raw.f4;
    expect(validateConsistency(at(2).spec, raw as Raw)).toEqual(["C-F4"]);
  });
});
