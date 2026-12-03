import { readdirSync, readFileSync } from "node:fs";
import { encodeAbiParameters, getAddress, keccak256, toBytes } from "viem";
import { describe, expect, it } from "vitest";
import * as F from "../src/fields.ts";
import {
  computeExpected,
  EncodingError,
  emptyAddressArrayHash,
  encodeSpec,
  fieldHashes,
  parseSpec,
  SPEC_KEYS,
  SPEC_PARAMS,
  sortAddresses,
  specHash,
  swapHash,
  tripHash,
  ZERO_HASH,
} from "../src/encode.ts";
import { parseManifest } from "../src/manifest.ts";
import { isMvpDeployable, validateSpec } from "../src/validate.ts";
import type { Address, Raw, Spec, VectorCase, VectorsFile } from "../src/types.ts";
import { diffExpected, renderVectors } from "../scripts/gen-vectors.ts";

const text = readFileSync(new URL("../vectors.json", import.meta.url), "utf8");
const V = JSON.parse(text) as VectorsFile;
const byName = (n: string): VectorCase => {
  const c = V.cases.find((x) => x.name === n);
  if (c === undefined) throw new Error(`no case ${n}`);
  return c;
};
const at = (i: number): VectorCase => V.cases[i - 1] as VectorCase;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe("vectors.json file", () => {
  it("is exactly what scripts/gen-vectors.ts produces (never hand-edited, deterministic)", () => {
    expect(text).toBe(renderVectors());
  });

  it("has the §5 header", () => {
    expect(V.format).toBe("breakwater.vectors/1");
    expect(V.fpVersion).toBe("2");
    expect(V.generatedBy).toBe("packages/fingerprint/scripts/gen-vectors.ts");
    expect(Object.keys(V)).toEqual(["format", "fpVersion", "generatedBy", "constants", "cases"]);
  });

  it("has the 15 required cases, uniquely named in kebab-case, in §5 order", () => {
    expect(V.cases).toHaveLength(15);
    const names = V.cases.map((c) => c.name);
    expect(new Set(names).size).toBe(15);
    for (const n of names) expect(n).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(names).toEqual([
      "all-masked-accesscontrol-u0",
      "mvp-ankr-u2-minters",
      "mvp-ankr-unsorted-inputs",
      "empty-minter-set",
      "ownable-snapshot-u0",
      "all-optional-two-eids-u1",
      "oapp-one-eid-u3",
      "beacon-u1-minimal",
      "glass-u3-minimal",
      "timelock-u4-minimal",
      "boundaries-max-widths",
      "mvp-ankr-extra-minter",
      "all-masked-epoch-ignored",
      "mvp-ankr-implementation-swapped",
      "mvp-ankr-snapshot",
    ]);
  });

  it("uses decimal-string integers and lowercase hex everywhere", () => {
    const walk = (v: unknown, path: string): void => {
      if (typeof v === "string") {
        if (path.endsWith(".name") || path.endsWith(".description") || path.endsWith(".sameHashesAs") || path.endsWith(".manifestKey") || path.endsWith(".generatedBy") || path.endsWith(".format")) return;
        if (path.endsWith(".manifest")) return void expect(v).toMatch(/^bw1(?::0x[0-9a-f]{64}){3}$/);
        expect(v, path).toMatch(/^(?:0|[1-9][0-9]*|0x(?:[0-9a-f]{2})*)$/);
      } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
      else expect(typeof v, path).toBe("boolean");
    };
    walk(V, "$");
  });
});

describe("constants (mirror FieldIds.sol)", () => {
  it("pins MANIFEST_KEY_HASH, MINTER_ROLE and the empty address[] hash (values from `cast keccak`)", () => {
    // Pinned from Foundry: `cast keccak breakwater.manifest`, `cast keccak MINTER_ROLE`,
    // `cast keccak $(cast abi-encode "f(address[])" "[]")`.
    expect(F.MANIFEST_KEY_HASH).toBe("0x583e5deb0c5dd1cd3960d01c0716ec8448afc5f512d936cbe9d07021da1bdfb3");
    expect(F.MINTER_ROLE).toBe("0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6");
    expect(emptyAddressArrayHash()).toBe("0x569e75fc77c1a856f6daaf9e69d8a9566ca34aa47f9133711ce065a571af0cfd");
    expect(F.MANIFEST_KEY_HASH).toBe(keccak256(toBytes(F.MANIFEST_KEY)));
    expect(V.constants).toEqual({
      manifestKey: F.MANIFEST_KEY,
      manifestKeyHash: F.MANIFEST_KEY_HASH,
      minterRole: F.MINTER_ROLE,
      emptyAddressArrayHash: emptyAddressArrayHash(),
    });
  });

  it("matches FieldIds.sol ids, classes, bits and caps", () => {
    expect([F.F0, F.F1, F.F2, F.F3, F.F4, F.F5, F.F6, F.F7, F.F8, F.F9, F.T1, F.T2, F.T3]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect([F.U0, F.U1, F.U2, F.U3, F.U4]).toEqual([0, 1, 2, 3, 4]);
    expect([F.HAS_EPOCH, F.ADMIN_OWNABLE, F.HAS_MINTERS, F.HAS_SAFE, F.HAS_OAPP, F.HAS_CUSTODY]).toEqual([0x01, 0x02, 0x04, 0x08, 0x10, 0x20]);
    expect(F.FIELD_MASK_ALL).toBe(0x3f);
    expect(F.FIELD_MASK_MVP).toBe(0x07);
    expect(F.SWAP_FIELD_COUNT).toBe(7);
    expect(F.TRIP_FIELD_COUNT).toBe(3);
    expect(F.FP_VERSION).toBe(2n);
    expect(F.MANIFEST_KEY).toBe("breakwater.manifest");
    expect(F.MANIFEST_LENGTH).toBe(204);
    expect(F.DEFAULT_ADMIN_ROLE).toBe(ZERO_HASH);
    expect([F.GETTER_GAS, F.ENS_GAS, F.MAX_RET, F.MAX_RET_LZ_CONFIG]).toEqual([30_000, 120_000, 1024, 2048]);
    // Expectation change (P13, 2026-12-04): MAX_ROLE_MEMBERS is 10 in total (was 8 per set).
    expect([F.MAX_ROLE_MEMBERS, F.MAX_SAFE_OWNERS, F.MAX_MODULES, F.MAX_EIDS, F.MAX_CUSTODY]).toEqual([10, 10, 10, 2, 2]);
  });

  it("AUTHORITATIVE_FIELDS (0x0C78) agrees with the §6 label table and isAuthoritative", () => {
    let bitmap = 0;
    for (const k of F.FIELD_KEYS) if (F.FIELDS[k].label === "authoritative") bitmap |= 1 << F.FIELDS[k].id;
    expect(bitmap).toBe(F.AUTHORITATIVE_FIELDS);
    expect(F.AUTHORITATIVE_FIELDS).toBe((1 << F.F3) | (1 << F.F4) | (1 << F.F5) | (1 << F.F6) | (1 << F.T1) | (1 << F.T2));
    for (let id = 0; id < 16; id++) expect(F.isAuthoritative(id)).toBe([3, 4, 5, 6, 10, 11].includes(id));
    expect(F.isAuthoritative(16)).toBe(false);
  });
});

describe.each(V.cases.map((c, i) => [i + 1, c.name, c] as const))("case %i %s", (_i, _name, c) => {
  it("recomputes every hash and the manifest", () => {
    const got = computeExpected(c.spec, c.raw);
    expect(got.fh).toEqual(c.expected.fh);
    expect(got.th).toEqual(c.expected.th);
    expect(got.swapHash).toBe(c.expected.swapHash);
    expect(got.tripHash).toBe(c.expected.tripHash);
    expect(got.specHash).toBe(c.expected.specHash);
    expect(got.manifest).toBe(c.expected.manifest);
    expect(got).toEqual(c.expected);
  });

  it("recomputes via the individual entry points", () => {
    const { fh, th } = fieldHashes(c.spec, c.raw);
    expect(swapHash(fh, c.spec.eids)).toBe(c.expected.swapHash);
    expect(tripHash(th, c.spec.eids)).toBe(c.expected.tripHash);
    expect(specHash(c.spec)).toBe(c.expected.specHash);
    expect(parseManifest(c.expected.manifest)).toEqual({
      swapHash: c.expected.swapHash,
      tripHash: c.expected.tripHash,
      specHash: c.expected.specHash,
    });
  });

  it("gives the same hashes for bigint integer inputs", () => {
    const toBig = (v: unknown): unknown =>
      typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) ? BigInt(v) : Array.isArray(v) ? v.map(toBig) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toBig(x)])) : v;
    expect(computeExpected(toBig(c.spec) as Spec, toBig(c.raw) as Raw)).toEqual(c.expected);
  });

  it("has the declared mvpDeployable flag, passes V1-V14 (boundaries: V14 only, P17) and keeps spec keys in §4 order", () => {
    expect(isMvpDeployable(c.spec)).toBe(c.mvpDeployable);
    expect(validateSpec(c.spec)).toEqual(c.name === "boundaries-max-widths" ? ["V14"] : []);
    expect(Object.keys(c.spec)).toEqual(SPEC_KEYS);
    expect(Object.keys(c.expected)).toEqual(["fh", "th", "swapHash", "tripHash", "specHash", "manifest"]);
  });

  it("sameHashesAs names an earlier case with identical hashes", () => {
    if (c.sameHashesAs === "") {
      const idx = V.cases.indexOf(c);
      for (const earlier of V.cases.slice(0, idx)) expect(diffExpected(earlier.expected, c.expected)).not.toEqual([]);
      return;
    }
    const twin = byName(c.sameHashesAs);
    expect(V.cases.indexOf(twin)).toBeLessThan(V.cases.indexOf(c));
    expect(twin.expected).toEqual(c.expected);
  });
});

describe("case relations (§5)", () => {
  it("case 3 equals case 2, from genuinely unsorted inputs", () => {
    expect(at(3).sameHashesAs).toBe(at(2).name);
    const raw3 = at(3).raw as { f1: { admins: Address[] }; f2: { minters: Address[] } };
    expect(raw3.f1.admins).not.toEqual(sortAddresses(raw3.f1.admins));
    expect(raw3.f2.minters).not.toEqual(sortAddresses(raw3.f2.minters));
  });
  it("case 4: a present empty minter set hashes to emptyAddressArrayHash, not zero", () => {
    expect(at(4).expected.fh[2]).toBe(V.constants.emptyAddressArrayHash);
    expect(at(4).expected.fh[2]).not.toBe(ZERO_HASH);
  });
  it("case 12 (extra minter): only fh2, swapHash and the manifest change", () => {
    expect(diffExpected(at(2).expected, at(12).expected)).toEqual(["fh[2]", "swapHash", "manifest"]);
  });
  it("case 13 (masked raw supplied): hashes equal case 1", () => {
    expect(at(13).raw.f0).toBeDefined();
    expect(at(13).sameHashesAs).toBe(at(1).name);
  });
  it("case 14 (ANKR implementation swap): only fh4 changes (and so swapHash and the manifest)", () => {
    expect(diffExpected(at(2).expected, at(14).expected)).toEqual(["fh[4]", "swapHash", "manifest"]);
  });
  it("case 15 (SNAPSHOT): only specHash (and so the manifest) changes", () => {
    expect(diffExpected(at(2).expected, at(15).expected)).toEqual(["specHash", "manifest"]);
  });
  it("tripHash is the same non-zero constant for every case without HAS_OAPP", () => {
    const noOapp = V.cases.filter((c) => (Number(c.spec.fieldMask) & F.HAS_OAPP) === 0);
    expect(noOapp.length).toBeGreaterThan(5);
    expect(new Set(noOapp.map((c) => c.expected.tripHash)).size).toBe(1);
    expect(noOapp[0]?.expected.tripHash).not.toBe(ZERO_HASH);
  });
  it("masked fields hash to zero and present fields do not", () => {
    for (const c of V.cases) {
      const m = Number(c.spec.fieldMask);
      for (const k of F.FIELD_KEYS) {
        const info = F.FIELDS[k];
        const h = (info.tier === "swap" ? c.expected.fh : c.expected.th)[info.index];
        if (F.isFieldPresent(k, m)) expect(h, `${c.name} ${k}`).not.toBe(ZERO_HASH);
        else expect(h, `${c.name} ${k}`).toBe(ZERO_HASH);
      }
    }
  });
});

describe("specHash §3.4: struct-encode-skip-offset equals the flat encoding", () => {
  it.each(V.cases.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    const p = parseSpec(c.spec);
    const tuple = encodeAbiParameters(
      [{ type: "tuple", components: SPEC_PARAMS.map(([name, type]) => ({ name, type })) }],
      [p] as never,
    );
    expect(tuple.slice(2, 66)).toBe(`${"0".repeat(62)}20`);
    expect(`0x${tuple.slice(66)}`).toBe(encodeSpec(c.spec));
  });
});

describe("encoder input validation (strict, never truncates)", () => {
  const c2 = at(2);
  const withSpec = (patch: Record<string, unknown>): Spec => ({ ...clone(c2.spec), ...patch }) as Spec;

  it.each([
    ["uppercase address", { token: c2.spec.token.toUpperCase().replace("0X", "0x") }],
    ["checksummed address", { token: getAddress(c2.spec.token) }],
    ["short address", { token: c2.spec.token.slice(0, 40) }],
    ["leading-zero decimal", { T: "0300" }],
    ["empty decimal", { T: "" }],
    ["whitespace decimal", { T: " 300" }],
    ["hex integer", { T: "0x12c" }],
    ["negative decimal", { T: "-1" }],
    ["fractional decimal", { T: "300.0" }],
    ["JS number", { T: 300 }],
    ["negative bigint", { T: -1n }],
    ["uint64 overflow", { T: (1n << 64n).toString() }],
    ["uint8 overflow (mode)", { mode: "256" }],
    ["uint16 overflow (fieldMask)", { fieldMask: "65536" }],
    ["uint24 overflow (baseFeePips)", { baseFeePips: "16777216" }],
    ["uint32 overflow (eid)", { eids: ["4294967296"] }],
    ["uint256 overflow (velocityCap)", { velocityCap: (1n << 256n).toString() }],
    ["short bytes32", { ensNode: "0x1234" }],
    ["uppercase bytes32", { ensNode: c2.spec.ensNode.toUpperCase().replace("0X", "0x") }],
    ["pinnedCodehashes of length 2", { pinnedCodehashes: [ZERO_HASH, ZERO_HASH] }],
    ["unknown spec key", { extra: "1" }],
  ])("rejects %s", (_label, patch) => {
    expect(() => specHash(withSpec(patch))).toThrow(EncodingError);
    expect(() => fieldHashes(withSpec(patch), c2.raw)).toThrow(EncodingError);
  });

  it("rejects a missing spec key", () => {
    const s = clone(c2.spec) as Partial<Spec>;
    delete s.velocityCap;
    expect(() => specHash(s as Spec)).toThrow(/spec\.velocityCap: missing/);
  });

  it("rejects malformed raw values of present fields", () => {
    const bad = (mut: (r: Record<string, any>) => void): Raw => {
      const r = clone(c2.raw) as Record<string, any>;
      mut(r);
      return r as Raw;
    };
    expect(() => fieldHashes(c2.spec, bad((r) => delete r.f2))).toThrow(/raw\.f2: required/);
    expect(() => fieldHashes(c2.spec, bad((r) => (r.f2.minters = [getAddress(r.f2.minters[0])])))).toThrow(EncodingError);
    expect(() => fieldHashes(c2.spec, bad((r) => (r.f1 = { owner: r.f1.admins[0] })))).toThrow(/raw\.f1\.admins: missing/);
    expect(() => fieldHashes(c2.spec, bad((r) => delete r.f4.proxyAdminOwner))).toThrow(/raw\.f4\.proxyAdminOwner: missing/);
    expect(() => fieldHashes(c2.spec, bad((r) => (r.f4.beacon = r.f4.proxyAdmin)))).toThrow(/raw\.f4\.beacon: unexpected key/);
    expect(() => fieldHashes(c2.spec, bad((r) => (r.f9 = {})))).toThrow(/raw\.f9: unexpected key/);
    expect(() => fieldHashes(withSpec({ upgradeClass: "5" }), c2.raw)).toThrow(/no F4 encoding/);
  });

  it("raw.f1: reads only the key ADMIN_OWNABLE selects and ignores the other (§5)", () => {
    const r = clone(c2.raw) as Record<string, any>;
    r.f1.owner = "not even an address"; // AccessControl case: owner is ignored, not validated
    expect(computeExpected(c2.spec, r as Raw)).toEqual(c2.expected);
    const c5 = at(5);
    const r5 = clone(c5.raw) as Record<string, any>;
    r5.f1.admins = ["junk"]; // Ownable case: admins is ignored
    expect(computeExpected(c5.spec, r5 as Raw)).toEqual(c5.expected);
  });

  it("hashes raw values only: the encoder does not enforce C-F4 (raw.f4 vs spec.pinnedCodehashes/aux)", () => {
    const r = clone(c2.raw) as Record<string, any>;
    r.f4.proxyAdmin = `0x${"ab".repeat(20)}`;
    const got = computeExpected(c2.spec, r as Raw);
    expect(diffExpected(c2.expected, got)).toEqual(["fh[4]", "swapHash", "manifest"]);
  });

  it("swapHash/tripHash bind the FP_VERSION constant; specHash encodes spec.fpVersion as given", () => {
    const s3 = withSpec({ fpVersion: "3" });
    const got = computeExpected(s3, c2.raw);
    expect(diffExpected(c2.expected, got)).toEqual(["specHash", "manifest"]);
    expect(validateSpec(s3)).toEqual(["V10"]);
  });

  it("rejects F6/T1-T3 arrays that are not parallel to spec.eids", () => {
    const c6 = at(6);
    const r = clone(c6.raw) as Record<string, any>;
    r.f6.expiry = r.f6.expiry.slice(0, 1);
    expect(() => fieldHashes(c6.spec, r as Raw)).toThrow(/raw\.f6\.expiry: length 1 is not parallel/);
    const r2 = clone(c6.raw) as Record<string, any>;
    r2.t3.peer = [...r2.t3.peer, ZERO_HASH];
    expect(() => fieldHashes(c6.spec, r2 as Raw)).toThrow(/raw\.t3\.peer: length 3 is not parallel/);
    const r3 = clone(c6.raw) as Record<string, any>;
    r3.t1.sendUln[0] = "0xabc";
    expect(() => fieldHashes(c6.spec, r3 as Raw)).toThrow(/even-length hex bytes/);
  });

  it("ignores raw values of masked fields entirely, even malformed ones", () => {
    const c1 = at(1);
    const raw = { ...clone(c1.raw), f0: { epoch: "not a number" }, f2: { minters: ["junk"] }, t3: "junk" } as unknown as Raw;
    expect(computeExpected(c1.spec, raw)).toEqual(c1.expected);
  });

  it("sortAddresses: numeric ascending, keeps duplicates, returns a new array, rejects non-lowercase", () => {
    const a = "0x00000000000000000000000000000000000000ff" as Address;
    const b = "0x0000000000000000000000000000000000000100" as Address;
    const c = "0xf000000000000000000000000000000000000000" as Address;
    const input = [c, b, a, b];
    const out = sortAddresses(input);
    expect(out).toEqual([a, b, b, c]);
    expect(out).not.toBe(input);
    expect(input).toEqual([c, b, a, b]);
    expect(out.map((x) => BigInt(x))).toEqual([...out.map((x) => BigInt(x))].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    const checksummed = getAddress(c2.spec.token);
    expect(checksummed).not.toBe(c2.spec.token);
    expect(() => sortAddresses([checksummed])).toThrow(EncodingError);
  });

  it("never uses node:crypto (its sha3-256 is NIST SHA3, not Keccak-256)", () => {
    const dir = new URL("../src/", import.meta.url);
    for (const f of readdirSync(dir)) {
      const src = readFileSync(new URL(f, dir), "utf8");
      expect(src, f).not.toMatch(/(?:from|import|require\()\s*["'](?:node:)?crypto["']|createHash\(/);
    }
  });
});
