/**
 * The off-chain ENS manifest read (src/ens.ts) against a scripted client: the walk order of ManifestReader
 * (RootRegistry → ETHRegistry → resolver → resolve(text)), block pinning, the gas cap, the MAX_RET bound, the
 * hook's acceptance filter (BreakwaterHook.sol L561), and the split between "ENS said no" (invalid) and "the node was
 * not reached" (thrown).
 */
import { formatManifest } from "@breakwater/fingerprint";
import { HttpRequestError, decodeFunctionData, encodeAbiParameters, parseAbi, type Hex } from "viem";
import { describe, expect, test } from "vitest";
import { ENS_GAS, MANIFEST_KEY, encodeName, intrinsicGas, readEnsManifest, type EnsClient, type EnsTarget } from "../src/ens.ts";
import { MVP_TRIP_HASH } from "../src/spec.ts";
import type { Hash32 } from "../src/types.ts";
import { ETH_REGISTRY, RESOLVER, ROOT, callRevert } from "./helpers/fake-chain.ts";

const SPEC = "0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4" as Hash32;
const SWAP = "0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7" as Hash32;
const NAME = encodeName(["breakwater-demo", "eth"]);
const TARGET: EnsTarget = { rootRegistry: ROOT, name: NAME, specHash: SPEC, tripHash: MVP_TRIP_HASH };
const M1 = formatManifest(SWAP, MVP_TRIP_HASH, SPEC);

const ABI = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function resolve(bytes dnsName, bytes data) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
]);

type Answer = Hex | "revert" | Error;
const word = (a: string): Hex => encodeAbiParameters([{ type: "address" }], [a as `0x${string}`]);
const resolved = (text: string): Hex => encodeAbiParameters([{ type: "bytes" }], [encodeAbiParameters([{ type: "string" }], [text])]);

/** A client that answers each step of the walk from `answers` (default: the happy path with text M1). */
function client(answers: Partial<Record<"sub" | "res" | "resolve", Answer>> = {}) {
  const calls: { fn: string; to: string; gas: bigint; blockNumber: bigint; args: readonly unknown[] }[] = [];
  const c: EnsClient = {
    async call(a) {
      const d = decodeFunctionData({ abi: ABI, data: a.data });
      calls.push({ fn: d.functionName, to: a.to, gas: a.gas, blockNumber: a.blockNumber, args: d.args ?? [] });
      const key = d.functionName === "getSubregistry" ? "sub" : d.functionName === "getResolver" ? "res" : "resolve";
      const dflt: Record<string, Hex> = { sub: word(ETH_REGISTRY), res: word(RESOLVER), resolve: resolved(M1) };
      const ans = answers[key as "sub"] ?? (dflt[key] as Hex);
      if (ans === "revert") throw callRevert();
      if (ans instanceof Error) throw ans;
      return { data: ans };
    },
  };
  return { c, calls };
}

describe("encodeName (ManifestReader.encodeName)", () => {
  test("breakwater-demo.eth: DNS wire name and the namehash of the deployments file", () => {
    expect(NAME.dnsName).toBe("0x0f627265616b77617465722d64656d6f0365746800");
    expect(NAME.node).toBe("0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67");
  });
  test("refuses 0 or more than 3 labels, and empty or 64-byte labels (C6)", () => {
    expect(() => encodeName([])).toThrow();
    expect(() => encodeName(["a", "b", "c", "d"])).toThrow();
    expect(() => encodeName(["", "eth"])).toThrow();
    expect(() => encodeName(["x".repeat(64), "eth"])).toThrow();
    expect(encodeName(["x".repeat(63), "eth"]).labels).toHaveLength(2);
  });
});

describe("readEnsManifest", () => {
  test("ok: walks root → eth registry → resolver → resolve(text), all at the snapshot block", async () => {
    const { c, calls } = client();
    expect(await readEnsManifest(c, TARGET, 77n)).toEqual({ kind: "ok", swapHash: SWAP, tripHash: MVP_TRIP_HASH });
    expect(calls.map((x) => [x.fn, x.to])).toEqual([
      ["getSubregistry", ROOT],
      ["getResolver", ETH_REGISTRY],
      ["resolve", RESOLVER],
    ]);
    expect(calls.map((x) => x.args[0])).toEqual(["eth", "breakwater-demo", NAME.dnsName]);
    const inner = decodeFunctionData({ abi: ABI, data: calls[2]?.args[1] as Hex });
    expect(inner).toEqual({ functionName: "text", args: [NAME.node, MANIFEST_KEY] });
    for (const x of calls) expect(x.blockNumber).toBe(77n);
  });

  test("every call carries the ENS gas cap plus its intrinsic cost", async () => {
    const { c, calls } = client();
    await readEnsManifest(c, TARGET, 1n);
    for (const x of calls) {
      expect(x.gas).toBeGreaterThan(ENS_GAS + 21_000n);
      expect(x.gas).toBeLessThan(ENS_GAS + 40_000n);
    }
    expect(intrinsicGas("0x00ff")).toBe(21_000n + 4n + 16n);
  });

  test.each<[string, Partial<Record<"sub" | "res" | "resolve", Answer>>, string]>([
    ["zero subregistry", { sub: word("0x0000000000000000000000000000000000000000") }, "no subregistry"],
    ["reverting root registry", { sub: "revert" }, "no subregistry"],
    ["dirty address word", { sub: `0x${"ff".repeat(12)}${ETH_REGISTRY.slice(2)}` }, "no subregistry"],
    ["short return", { sub: "0x1234" }, "no subregistry"],
    ["zero resolver", { res: word("0x0000000000000000000000000000000000000000") }, "no resolver"],
    ["reverting resolver", { resolve: "revert" }, "resolve() failed"],
    ["return above MAX_RET (1024 bytes)", { resolve: resolved("x".repeat(1100)) }, "more than 1024 bytes"],
    ["not abi.encode(string)", { resolve: "0x1234" }, "not abi.encode(string)"],
    ["record unset", { resolve: resolved("") }, "record unset"],
    ["malformed manifest", { resolve: resolved(M1.toUpperCase()) }, "malformed"],
    ["foreign specHash", { resolve: resolved(formatManifest(SWAP, MVP_TRIP_HASH, `0x${"12".repeat(32)}`)) }, "foreign specHash"],
    ["foreign tripHash", { resolve: resolved(formatManifest(SWAP, `0x${"34".repeat(32)}`, SPEC)) }, "foreign tripHash"],
  ])("invalid (the hook's m.ok == false): %s", async (_name, answers, why) => {
    const r = await readEnsManifest(client(answers).c, TARGET, 1n);
    expect(r.kind).toBe("invalid");
    expect(r.kind === "invalid" ? r.why : "").toContain(why);
  });

  test("a transport failure is thrown, never read as an ENS answer", async () => {
    const err = new HttpRequestError({ url: "http://127.0.0.1:1" });
    await expect(readEnsManifest(client({ resolve: err }).c, TARGET, 1n)).rejects.toBe(err);
    await expect(readEnsManifest(client({ sub: new Error("socket") }).c, TARGET, 1n)).rejects.toThrow("socket");
  });
});
