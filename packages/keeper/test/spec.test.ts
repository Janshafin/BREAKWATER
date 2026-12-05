import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { specHash, type Spec } from "@breakwater/fingerprint";
import { describe, expect, test } from "vitest";
import { MVP_TRIP_HASH, SpecInputError, SpecMismatchError, loadSpecFile, parseKeeperSpec, verifySpecOnChain, type SpecReadClient } from "../src/spec.ts";

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
const DOT_CONFIG = path("../../../contracts/config/dot.json");
const FIXTURE = path("./fixtures/dot-noepoch.filled.json");
const MANAGED_CONFIG = path("../../../contracts/config/gala-managed-sepolia.json");

const dot = JSON.parse(readFileSync(DOT_CONFIG, "utf8")) as { spec: Spec; variants: { noEpoch: Record<string, unknown> } };
const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as { spec: Spec };
const filled: Spec = fixture.spec;
const HOOK = "0x2222222222222222222222222222222222222201" as const;

describe("the test fixture", () => {
  test("is contracts/config/dot.json with variants.noEpoch applied and the placeholders filled", () => {
    const noEpoch = dot.variants.noEpoch;
    expect(noEpoch).toEqual({ fieldMask: "4" });
    expect(filled).toEqual({
      ...dot.spec,
      ...noEpoch,
      chainId: "31337",
      token: "0x1111111111111111111111111111111111111101",
      pinnedCodehashes: [`0x${"c0".repeat(32)}`, dot.spec.pinnedCodehashes[1], dot.spec.pinnedCodehashes[2]],
      velocityCap: "4000000000000000000000",
    });
  });
});

describe("parseKeeperSpec()", () => {
  test("extracts token, mode, timings and the fingerprint specHash", () => {
    const ks = parseKeeperSpec(filled);
    expect(ks.token).toBe("0x1111111111111111111111111111111111111101");
    expect(ks.mode).toBe("SNAPSHOT");
    expect(ks.timings).toEqual({ T: 300n, P: 150n, Q: 720n, G: 300n });
    expect(ks.specHash).toBe(specHash(filled));
    expect(ks.specHash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("the wrapped form {spec, _comment} gives the same result", () => {
    expect(parseKeeperSpec({ _comment: "x", spec: filled })).toEqual(parseKeeperSpec(filled));
  });

  test("mode 0 without labels is refused: a MANAGED keeper must know the issuer name", () => {
    expect(() => parseKeeperSpec({ ...filled, mode: "0" })).toThrow(/needs "labels"/);
  });

  test("the MANAGED Sepolia config (contracts/config/gala-managed-sepolia.json) is accepted with its labels", () => {
    const managed = JSON.parse(readFileSync(MANAGED_CONFIG, "utf8")) as { spec: Spec; labels: string[] };
    const ks = loadSpecFile(MANAGED_CONFIG);
    expect(ks.mode).toBe("MANAGED");
    expect(ks.timings).toEqual({ T: 60n, P: 300n, Q: 900n, G: 300n });
    // The specHash and namehash recorded in docs/evidence/m6-managed/README.md (C1 and the deployments file).
    expect(ks.specHash).toBe("0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4");
    expect(ks.ens?.rootRegistry).toBe("0xb458d6a3a77919449d03e7a6903c26827c1ec43f");
    expect(ks.ens?.name.labels).toEqual(managed.labels);
    expect(ks.ens?.name.node).toBe("0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67");
    expect(ks.ens?.name.dnsName).toBe("0x0f627265616b77617465722d64656d6f0365746800");
  });

  test("MANAGED labels whose namehash is not spec.ensNode are refused (C5)", () => {
    const managed = JSON.parse(readFileSync(MANAGED_CONFIG, "utf8")) as { spec: Spec; labels: string[] };
    expect(() => parseKeeperSpec({ spec: managed.spec, labels: ["other-name", "eth"] })).toThrow(/namehash\(labels\) != spec.ensNode/);
    expect(() => parseKeeperSpec({ spec: managed.spec, labels: [] })).toThrow(/labels/);
    expect(() => parseKeeperSpec({ spec: managed.spec, labels: ["a", "b", "c", "d"] })).toThrow(/labels/);
    expect(() => parseKeeperSpec({ spec: managed.spec, labels: "breakwater-demo.eth" })).toThrow(/needs "labels"/);
  });

  test("labels on a SNAPSHOT spec are refused", () => {
    expect(() => parseKeeperSpec({ spec: filled, labels: ["x", "eth"] })).toThrow(/SNAPSHOT/);
  });

  test("MVP_TRIP_HASH is the tripHash the MANAGED hook stores (docs/evidence/m6-managed C1)", () => {
    expect(MVP_TRIP_HASH).toBe("0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf");
  });

  test("the variant changes the hash: dot.json's own spec is a different hook", () => {
    expect(parseKeeperSpec(dot.spec).specHash).not.toBe(parseKeeperSpec(filled).specHash);
  });

  test("refuses a config file with variants (they must be applied first, never skipped)", () => {
    expect(() => parseKeeperSpec(dot)).toThrow(/unexpected top-level key "variants"/);
  });

  test.each<[string, unknown]>([
    ["not an object", "spec"],
    ["an array", [filled]],
    ["spec not an object", { spec: 1 }],
    ["a missing key", (({ G: _g, ...rest }) => rest)(filled)],
    ["an extra key", { ...filled, extra: "1" }],
    ["a mixed-case token address", { ...filled, token: "0x1111111111111111111111111111111111111aBc" }],
    ["a non-canonical integer", { ...filled, T: "0300" }],
    ["mode 2", { ...filled, mode: "2" }],
    ["the zero token", { ...filled, token: `0x${"0".repeat(40)}` }],
    ["T = 0", { ...filled, T: "0" }],
    ["P = 0", { ...filled, P: "0" }],
    ["Q = 0", { ...filled, Q: "0" }],
  ])("refuses %s", (_name, value) => {
    expect(() => parseKeeperSpec(value)).toThrow(SpecInputError);
  });
});

describe("loadSpecFile()", () => {
  test("loads the fixture", () => {
    expect(loadSpecFile(FIXTURE)).toEqual(parseKeeperSpec(filled));
  });

  test("refuses contracts/config/dot.json as is", () => {
    expect(() => loadSpecFile(DOT_CONFIG)).toThrow(SpecInputError);
  });

  test("refuses a missing file and a non-JSON file", () => {
    expect(() => loadSpecFile(path("./fixtures/does-not-exist.json"))).toThrow(/cannot read/);
    expect(() => loadSpecFile(path("../vitest.config.ts"))).toThrow(/not valid JSON/);
  });
});

describe("verifySpecOnChain() with a mocked client", () => {
  const ks = parseKeeperSpec(filled);

  function client(answers: { specHash: unknown; mode: unknown }) {
    const calls: { address: string; functionName: string }[] = [];
    const c: SpecReadClient = {
      readContract: async ({ address, functionName }) => {
        calls.push({ address, functionName });
        return answers[functionName as keyof typeof answers];
      },
    };
    return { c, calls };
  }

  test("accepts the hook's own spec, reading specHash() then mode() from the hook address", async () => {
    const { c, calls } = client({ specHash: ks.specHash, mode: 1 });
    await expect(verifySpecOnChain(c, HOOK, ks)).resolves.toBeUndefined();
    expect(calls).toEqual([
      { address: HOOK, functionName: "specHash" },
      { address: HOOK, functionName: "mode" },
    ]);
  });

  test("hash comparison ignores hex case", async () => {
    const { c } = client({ specHash: ks.specHash.toUpperCase().replace("0X", "0x"), mode: 1 });
    await expect(verifySpecOnChain(c, HOOK, ks)).resolves.toBeUndefined();
  });

  test("refuses another spec's hash, naming both, and does not read mode()", async () => {
    const other = parseKeeperSpec(dot.spec).specHash;
    const { c, calls } = client({ specHash: other, mode: 1 });
    await expect(verifySpecOnChain(c, HOOK, ks)).rejects.toThrow(SpecMismatchError);
    await expect(verifySpecOnChain(c, HOOK, ks)).rejects.toThrow(`spec ${ks.specHash}, hook ${other}`);
    expect(calls.every((x) => x.functionName === "specHash")).toBe(true);
  });

  test("refuses a mode mismatch", async () => {
    const { c } = client({ specHash: ks.specHash, mode: 0 });
    await expect(verifySpecOnChain(c, HOOK, ks)).rejects.toThrow(/mode mismatch: spec SNAPSHOT, hook 0/);
  });

  test("refuses malformed answers", async () => {
    await expect(verifySpecOnChain(client({ specHash: 1n, mode: 1 }).c, HOOK, ks)).rejects.toThrow(SpecMismatchError);
    await expect(verifySpecOnChain(client({ specHash: ks.specHash, mode: "1" }).c, HOOK, ks)).rejects.toThrow(SpecMismatchError);
    await expect(verifySpecOnChain(client({ specHash: ks.specHash, mode: 7 }).c, HOOK, ks)).rejects.toThrow(SpecMismatchError);
  });

  test("an RPC failure passes through unchanged", async () => {
    const boom = new Error("rpc down");
    const c: SpecReadClient = { readContract: async () => Promise.reject(boom) };
    await expect(verifySpecOnChain(c, HOOK, ks)).rejects.toBe(boom);
  });
});
