import { BaseError, HttpRequestError } from "viem";
import { describe, expect, test } from "vitest";
import { revertOf, shortError } from "../src/revert.ts";
import { DEFAULT_LOG_CHUNK_BLOCKS, SnapshotShapeError, latestQuarantineField, readChainView, readHookEvents, readLive } from "../src/snapshot.ts";
import { A, B, FakeChain, HOOK, TOKEN, activeBlock, h32, hookRevert } from "./helpers/fake-chain.ts";

const target = { hook: HOOK, token: TOKEN, f7Watch: true };

function chain(): FakeChain {
  const c = new FakeChain();
  c.blocks.set(1n, activeBlock(1000n));
  c.blocks.set(10n, {
    ...activeBlock(1100n),
    state: "PENDING",
    active: h32("AA"), // mixed case from the node is lowercased
    pending: B,
    pendingFirstSeen: 1050n,
    pendingLastSeen: 1090n,
    supply: 1234n,
  });
  return c;
}

describe("readChainView()", () => {
  test("pins every read to the snapshot block and maps status()", async () => {
    const c = chain();
    const v = await readChainView(c, target, 12n);
    expect(v).toEqual({
      block: 12n,
      now: 1100n,
      state: "PENDING",
      active: A,
      pending: B,
      pendingFirstSeen: 1050n,
      pendingLastSeen: 1090n,
      quarantinedAt: 0n,
      live: { ok: true, hash: A },
      supply: 1234n,
    });
    expect(c.callsOf("getBlock")).toEqual([{ blockNumber: 12n }]);
    const reads = c.callsOf("readContract");
    expect(reads.map((r) => r.functionName).sort()).toEqual(["liveSwapHash", "status", "totalSupply"]);
    expect(reads.every((r) => r.blockNumber === 12n)).toBe(true);
    expect(reads.find((r) => r.functionName === "totalSupply")?.address).toBe(TOKEN);
    expect(reads.find((r) => r.functionName === "status")?.address).toBe(HOOK);
  });

  test("F7 watch off: no totalSupply read, supply null", async () => {
    const c = chain();
    const v = await readChainView(c, { ...target, f7Watch: false }, 12n);
    expect(v.supply).toBeNull();
    expect(c.callsOf("readContract").map((r) => r.functionName)).not.toContain("totalSupply");
  });

  test("FieldUnreadable(f) from liveSwapHash() becomes {ok: false, field}", async () => {
    const c = chain();
    c.blocks.set(20n, { ...activeBlock(1200n), live: { unreadable: 2 } });
    expect((await readChainView(c, target, 20n)).live).toEqual({ ok: false, field: 2 });
  });

  test("FieldUnreadable wrapped in a cause chain is still recognised", async () => {
    const c = chain();
    const wrapped = new BaseError("outer", { cause: hookRevert("FieldUnreadable", [1], "liveSwapHash") });
    c.blocks.set(20n, { ...activeBlock(1200n), live: { throws: wrapped } });
    expect(await readLive(c, HOOK, 20n)).toEqual({ ok: false, field: 1 });
  });

  test("another revert, or an RPC error, is thrown (the snapshot is not used)", async () => {
    const c = chain();
    c.blocks.set(20n, { ...activeBlock(1200n), live: { throws: hookRevert("PoolQuarantined", [], "liveSwapHash") } });
    await expect(readChainView(c, target, 20n)).rejects.toThrow();
    const rpc = new HttpRequestError({ url: "https://rpc.invalid/KEY123" });
    c.blocks.set(30n, { ...activeBlock(1300n), live: { throws: rpc } });
    await expect(readChainView(c, target, 30n)).rejects.toBe(rpc);
  });

  test.each<[string, Record<string, unknown>]>([
    ["an unknown state", { state: 9 }],
    ["a state that is not a number", { state: "ACTIVE" }],
    ["a non-hash active", { state: 0, activeSwapHash: "0x12", pendingSwapHash: A, pendingFirstSeen: 0n, pendingLastSeen: 0n, quarantinedAt: 0n }],
    ["a number instead of a uint64 bigint", { state: 0, activeSwapHash: A, pendingSwapHash: A, pendingFirstSeen: 0, pendingLastSeen: 0n, quarantinedAt: 0n }],
  ])("a malformed status() is refused: %s", async (_name, status) => {
    class BadStatus extends FakeChain {
      override async readContract(args: Parameters<FakeChain["readContract"]>[0]): Promise<unknown> {
        return args.functionName === "status" ? status : super.readContract(args);
      }
    }
    const c = new BadStatus();
    c.blocks.set(1n, activeBlock(1000n));
    await expect(readChainView(c, { ...target, f7Watch: false }, 12n)).rejects.toThrow(SnapshotShapeError);
  });

  test("a malformed live hash is refused", async () => {
    const c = chain();
    c.blocks.set(20n, { ...activeBlock(1200n), live: "0x1234" as never });
    await expect(readChainView(c, target, 20n)).rejects.toThrow(SnapshotShapeError);
  });
});

describe("readHookEvents() / latestQuarantineField()", () => {
  test("reads the hook's events in [from, to] with the hook ABI, oldest first, dropping malformed entries", async () => {
    const c = chain();
    c.events = [
      { eventName: "Quarantined", blockNumber: 12n, logIndex: 3, args: { field: 7 } },
      { eventName: "ManifestPending", blockNumber: 11n, logIndex: 0, args: {} },
      { eventName: "Quarantined", blockNumber: 12n, logIndex: 1, args: { field: 1 } },
      { eventName: "Quarantined", blockNumber: 99n, logIndex: 0, args: { field: 2 } },
    ];
    (c.events as unknown[]).push({ eventName: "Broken" });
    const ev = await readHookEvents(c, HOOK, 11n, 12n);
    expect(ev.map((e) => `${e.blockNumber}:${e.logIndex}`)).toEqual(["11:0", "12:1", "12:3"]);
    expect(c.callsOf("getContractEvents")).toEqual([{ address: HOOK, fromBlock: 11n, toBlock: 12n, abiIsHook: true }]);
    expect(latestQuarantineField(ev, null)).toBe(7);
  });

  test("wide ranges are read in chunks of at most chunkBlocks blocks (RPC getLogs range limits), still oldest first", async () => {
    const c = chain();
    c.events = [
      { eventName: "Quarantined", blockNumber: 30n, logIndex: 0, args: { field: 2 } },
      { eventName: "ManifestPending", blockNumber: 5n, logIndex: 0, args: {} },
    ];
    const ev = await readHookEvents(c, HOOK, 1n, 25n);
    expect(c.callsOf("getContractEvents").map((a) => [a.fromBlock, a.toBlock])).toEqual([
      [1n, 10n],
      [11n, 20n],
      [21n, 25n],
    ]);
    expect(ev.map((e) => e.blockNumber)).toEqual([5n]);
    const c2 = chain();
    await readHookEvents(c2, HOOK, 7n, 7n, DEFAULT_LOG_CHUNK_BLOCKS);
    expect(c2.callsOf("getContractEvents").map((a) => [a.fromBlock, a.toBlock])).toEqual([[7n, 7n]]);
    const c3 = chain();
    await readHookEvents(c3, HOOK, 0n, 5n, 3n);
    expect(c3.callsOf("getContractEvents").map((a) => [a.fromBlock, a.toBlock])).toEqual([
      [0n, 2n],
      [3n, 5n],
    ]);
    await expect(readHookEvents(c3, HOOK, 0n, 5n, 0n)).rejects.toThrow(RangeError);
  });

  test("an empty range makes no call", async () => {
    const c = chain();
    expect(await readHookEvents(c, HOOK, 5n, 4n)).toEqual([]);
    expect(c.callsOf("getContractEvents")).toHaveLength(0);
  });

  test("latestQuarantineField keeps the previous value when no Quarantined event is new", () => {
    expect(latestQuarantineField([{ eventName: "ExitOnly", blockNumber: 1n, logIndex: 0, args: {} }], 1)).toBe(1);
    expect(latestQuarantineField([], null)).toBeNull();
  });
});

describe("revert.ts", () => {
  test("revertOf / shortError decode a hook revert", () => {
    const e = hookRevert("FieldUnreadable", [2], "liveSwapHash");
    expect(revertOf(e)).toEqual({ name: "FieldUnreadable", args: [2] });
    expect(shortError(e)).toBe("FieldUnreadable(2)");
    expect(shortError(hookRevert("ManifestNotConfirmed", [], "reopen"))).toBe("ManifestNotConfirmed()");
    expect(shortError(hookRevert("LiveNotPending", [A, B], "reopen"))).toBe(`LiveNotPending(${A},${B})`);
  });

  test("shortError never returns a message (it may hold the RPC URL)", () => {
    const rpc = new HttpRequestError({ url: "https://rpc.invalid/KEY123" });
    expect(rpc.message).toContain("KEY123");
    expect(shortError(rpc)).toBe("HttpRequestError");
    expect(shortError(new Error("https://rpc.invalid/KEY123"))).toBe("Error");
    expect(shortError("a string")).toBe("UnknownError");
    expect(revertOf(new Error("x"))).toBeNull();
  });
});
