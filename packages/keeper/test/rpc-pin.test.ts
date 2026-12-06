/**
 * Every read the keeper makes for block B goes out on the wire pinned to B. A real viem client is used with a recording
 * transport (nothing is sent anywhere), so this checks the request viem actually builds, which the FakeChain cannot.
 */
import { createPublicClient, custom, toHex } from "viem";
import { describe, expect, test } from "vitest";
import { encodeName, readEnsManifest } from "../src/ens.ts";
import { readChainView } from "../src/snapshot.ts";
import { HOOK, ROOT, TOKEN, h32 } from "./helpers/fake-chain.ts";

describe("wire requests are pinned to the snapshot block", () => {
  test("ENS eth_calls and the chain-view reads all carry the same block number", async () => {
    const B = 12_281_431n;
    const seen: { method: string; params: unknown[] }[] = [];
    const client = createPublicClient({
      transport: custom({
        request: async ({ method, params }: { method: string; params?: unknown }) => {
          seen.push({ method, params: (params ?? []) as unknown[] });
          throw new Error("stop"); // no node: only the request shape matters
        },
      }),
      cacheTime: 0,
    });
    const target = { rootRegistry: ROOT, name: encodeName(["breakwater-demo", "eth"]), specHash: h32("11"), tripHash: h32("22") };
    await readEnsManifest(client, target, B).catch(() => undefined);
    await readChainView(client, { hook: HOOK, token: TOKEN, f7Watch: true }, B).catch(() => undefined);

    const calls = seen.filter((r) => r.method === "eth_call");
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const c of calls) expect(c.params[1], "eth_call block parameter").toBe(toHex(B));
    for (const b of seen.filter((r) => r.method === "eth_getBlockByNumber")) expect(b.params[0]).toBe(toHex(B));
    expect(seen.every((r) => r.method === "eth_call" || r.method === "eth_getBlockByNumber")).toBe(true);
  });
});
