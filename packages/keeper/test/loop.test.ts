import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { KeeperLogLine } from "@breakwater/mock-chain";
import { HttpRequestError, WaitForTransactionReceiptTimeoutError } from "viem";
import { describe, expect, test } from "vitest";
import { createLogger } from "../src/log.ts";
import { createKeeper, DEFAULT_MARGINS, type KeeperOptions } from "../src/loop.ts";
import { createSender, type SendMode } from "../src/sender.ts";
import { formatManifest } from "@breakwater/fingerprint";
import { encodeName } from "../src/ens.ts";
import { MVP_TRIP_HASH, parseKeeperSpec } from "../src/spec.ts";
import { A, C, FakeChain, FakeSigner, HOOK, ROOT, activeBlock, flush } from "./helpers/fake-chain.ts";

const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/dot-noepoch.filled.json", import.meta.url)), "utf8")) as { spec: unknown };
const spec = parseKeeperSpec(fixture); // SNAPSHOT, T 300, P 150, Q 720, token 0x1111…1101

function setup(opts: { mode?: "live" | "dry-run"; f7Watch?: boolean; lookbackBlocks?: bigint } = {}) {
  const chain = new FakeChain();
  const signer = new FakeSigner();
  const mode: SendMode = (opts.mode ?? "live") === "live" ? { kind: "live", signer } : { kind: "dry-run" };
  const sender = createSender({ client: chain, hook: HOOK, mode });
  const out: string[] = [];
  const errors: string[] = [];
  const o: KeeperOptions = {
    client: chain,
    hook: HOOK,
    spec,
    f7Watch: opts.f7Watch ?? false,
    sender,
    logger: createLogger((s) => out.push(s)),
    onError: (e) => errors.push(e),
    ...(opts.lookbackBlocks === undefined ? {} : { lookbackBlocks: opts.lookbackBlocks }),
  };
  const keeper = createKeeper(o);
  const lines = (): KeeperLogLine[] => out.map((s) => JSON.parse(s) as KeeperLogLine);
  return { chain, signer, sender, keeper, lines, errors };
}

const drifted = (timestamp: bigint) => ({ ...activeBlock(timestamp), live: C });
const quarantined = (timestamp: bigint, at: bigint) => ({ ...activeBlock(timestamp), state: "QUARANTINED" as const, quarantinedAt: at, live: C });

describe("loop: new-block detection", () => {
  test("a new block is evaluated once; the same block again is idle and reads nothing else", async () => {
    const { chain, keeper, lines } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    expect(await keeper.tick()).toMatchObject({ kind: "evaluated", block: 10n, decision: { rule: "D10" } });
    const before = chain.calls.length;
    expect(await keeper.tick()).toEqual({ kind: "idle", block: 10n });
    expect(chain.calls.slice(before).map((c) => c.method)).toEqual(["getBlockNumber"]);
    expect(lines()).toEqual([{ ts: "1000", block: "10", state: "ACTIVE", action: "none", reason: "in sync", txHash: null }]);
  });

  test("the first tick reads events from lookbackBlocks back; later ticks from lastBlock + 1", async () => {
    const { chain, keeper } = setup({ lookbackBlocks: 4n });
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    await keeper.tick();
    chain.head = 11n;
    await keeper.tick();
    expect(chain.callsOf("getContractEvents").map((c) => [c.fromBlock, c.toBlock])).toEqual([
      [6n, 10n],
      [11n, 11n],
    ]);
  });

  test("the lookback is clamped at block 0", async () => {
    const { chain, keeper } = setup();
    chain.blocks.set(0n, activeBlock(1000n));
    chain.head = 3n;
    await keeper.tick();
    expect(chain.callsOf("getContractEvents")[0]).toMatchObject({ fromBlock: 0n, toBlock: 3n });
  });

  test("a skipped block: 10 then 13 evaluates only 13, with events 11..13 and every read pinned to 13", async () => {
    const { chain, keeper, lines } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.blocks.set(12n, activeBlock(1036n));
    chain.head = 10n;
    await keeper.tick();
    const before = chain.calls.length;
    chain.head = 13n;
    await keeper.tick();
    const after = chain.calls.slice(before);
    expect(after.filter((c) => c.method === "getContractEvents").map((c) => [c.args.fromBlock, c.args.toBlock])).toEqual([[11n, 13n]]);
    expect(after.filter((c) => c.method === "readContract" || c.method === "getBlock").every((c) => c.args.blockNumber === 13n)).toBe(true);
    expect(lines().map((l) => l.block)).toEqual(["10", "13"]);
    expect(lines()[1]?.ts).toBe("1036");
  });
});

describe("loop: one tx in flight, cleared by its receipt", () => {
  test("drift → poke sent; G1 while in flight; a receipt after the snapshot block waits; the mined line carries the txHash", async () => {
    const { chain, signer, sender, keeper, lines } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.blocks.set(10n, drifted(1100n));
    chain.head = 10n;
    await keeper.tick();
    const hash = sender.inflight();
    expect(hash).not.toBeNull();
    expect(signer.sent).toHaveLength(1);

    chain.head = 11n; // receipt not yet known
    expect(await keeper.tick()).toMatchObject({ decision: { rule: "G1" } });

    chain.blocks.set(13n, quarantined(1136n, 1136n));
    chain.events = [{ eventName: "Quarantined", blockNumber: 13n, logIndex: 0, args: { field: 1 } }];
    chain.mine(hash as `0x${string}`, 13n);
    await flush();
    chain.head = 12n; // receipt is in block 13, the snapshot is block 12: still in flight
    expect(await keeper.tick()).toMatchObject({ decision: { rule: "G1" } });

    chain.head = 13n;
    const r = await keeper.tick();
    expect(r).toMatchObject({ kind: "evaluated", decision: { rule: "Q2" } });
    expect(sender.inflight()).toBeNull();
    expect(signer.sent).toHaveLength(1); // never a second poke

    expect(lines()).toEqual([
      { ts: "1100", block: "10", state: "ACTIVE", action: "poke", reason: `sent poke(): unannounced drift live ${C.slice(0, 10)}… != active ${A.slice(0, 10)}… → quarantine (L269-272)`, txHash: null },
      { ts: "1100", block: "11", state: "ACTIVE", action: "none", reason: `tx in flight ${hash}`, txHash: null },
      { ts: "1100", block: "12", state: "ACTIVE", action: "none", reason: `tx in flight ${hash}`, txHash: null },
      { ts: "1136", block: "13", state: "QUARANTINED", action: "poke", reason: `mined in block 13: unannounced drift live ${C.slice(0, 10)}… != active ${A.slice(0, 10)}… → quarantine (L269-272)`, txHash: hash },
      { ts: "1136", block: "13", state: "QUARANTINED", action: "none", reason: "quarantined field 1; SNAPSHOT cannot reopen; exit-only at 1856", txHash: null },
    ]);
    expect(keeper.memory()).toMatchObject({ lastBlock: 13n, quarantineField: 1 });
  });

  test("a receipt timeout is logged as none with the hash, and frees the keeper", async () => {
    const { chain, sender, keeper, lines } = setup();
    chain.blocks.set(1n, drifted(1000n));
    chain.head = 10n;
    await keeper.tick();
    const hash = sender.inflight() as `0x${string}`;
    chain.failReceipt(hash, new WaitForTransactionReceiptTimeoutError({ hash }));
    await flush();
    chain.head = 11n;
    await keeper.tick();
    expect(lines()[1]).toEqual({ ts: "1000", block: "11", state: "ACTIVE", action: "none", reason: `receipt timeout for ${hash}`, txHash: null });
    expect(sender.inflight()).toBeNull();
  });
});

describe("loop: dry-run", () => {
  test("logs would-send once, then the repeat guard (R0) while nothing changes; never signs", async () => {
    const { chain, signer, keeper, lines } = setup({ mode: "dry-run" });
    chain.blocks.set(1n, drifted(1000n));
    chain.head = 10n;
    await keeper.tick();
    chain.head = 11n;
    await keeper.tick();
    expect(lines().map((l) => [l.action, l.reason.split(":")[0]])).toEqual([
      ["poke", "would send poke() to 0x2222222222222222222222222222222222222201 calldata 0x18178358"],
      ["none", "D4 already sent for this state (no effect yet); retry at 1150"],
    ]);
    expect(signer.sent).toHaveLength(0);
    expect(chain.callsOf("getTransactionCount")).toHaveLength(0);
  });
});

describe("loop: quarantineField from the logs", () => {
  test("the newest Quarantined event names the field; it is kept across ticks and reset when ACTIVE again", async () => {
    const { chain, keeper, lines } = setup({ mode: "dry-run" });
    chain.blocks.set(1n, quarantined(1000n, 990n));
    chain.events = [
      { eventName: "Quarantined", blockNumber: 5n, logIndex: 0, args: { field: 1 } },
      { eventName: "Quarantined", blockNumber: 9n, logIndex: 0, args: { field: 7 } },
    ];
    chain.head = 10n;
    await keeper.tick();
    chain.head = 11n;
    await keeper.tick(); // no new event: field 7 kept
    expect(lines().map((l) => l.reason)).toEqual([
      "quarantined field 7; SNAPSHOT cannot reopen; exit-only at 1710",
      "quarantined field 7; SNAPSHOT cannot reopen; exit-only at 1710",
    ]);
    chain.blocks.set(12n, activeBlock(1050n));
    chain.head = 12n;
    await keeper.tick();
    expect(keeper.memory().quarantineField).toBeNull();
  });
});

describe("loop: F7 watch", () => {
  test("baseline at start; a supply increase pokes; after the mined poke the baseline is read at the receipt block", async () => {
    const { chain, sender, keeper, lines } = setup({ f7Watch: true });
    chain.blocks.set(1n, activeBlock(1000n)); // supply 1000
    chain.head = 10n;
    await keeper.tick();
    expect(keeper.memory().supplyBaseline).toBe(1000n);

    chain.blocks.set(11n, { ...activeBlock(1012n), supply: 1005n });
    chain.head = 11n;
    await keeper.tick();
    expect(lines()[1]).toMatchObject({ action: "poke", reason: "sent poke(): supply +5 observed (F7, L280)" });

    chain.mine(sender.inflight() as `0x${string}`, 12n);
    await flush();
    chain.head = 12n;
    await keeper.tick();
    expect(chain.callsOf("readContract").filter((c) => c.functionName === "totalSupply").map((c) => c.blockNumber)).toEqual([10n, 11n, 12n, 12n]);
    expect(keeper.memory().supplyBaseline).toBe(1005n);
    expect(lines()[3]).toMatchObject({ action: "none", reason: "in sync" });
  });

  test("a failed baseline read keeps the old baseline: at worst one extra poke", async () => {
    const { chain, sender, keeper } = setup({ f7Watch: true });
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    await keeper.tick();
    chain.blocks.set(11n, { ...activeBlock(1012n), supply: 1005n });
    chain.head = 11n;
    await keeper.tick();
    chain.supplyErrorAt = 12n;
    chain.mine(sender.inflight() as `0x${string}`, 12n);
    await flush();
    chain.head = 13n;
    const r = await keeper.tick();
    expect(keeper.memory().supplyBaseline).toBe(1000n);
    // The increase is still seen (D5), but the repeat guard holds the extra poke back until P has passed.
    expect(r).toMatchObject({ decision: { rule: "R0", reason: "D9 already sent for this state (no effect yet); retry at 1162" } });
  });
});

describe("loop: errors and run()", () => {
  test("an RPC error logs nothing, reports only the error class, and does not advance lastBlock", async () => {
    const { chain, keeper, lines, errors } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.getBlockNumberError = new HttpRequestError({ url: "https://rpc.invalid/KEY123" });
    expect(await keeper.tick()).toEqual({ kind: "error", error: "HttpRequestError" });
    expect(errors).toEqual(["HttpRequestError"]);
    expect(lines()).toEqual([]);
    expect(keeper.memory().lastBlock).toBeNull();
    chain.getBlockNumberError = null;
    chain.head = 10n;
    expect(await keeper.tick()).toMatchObject({ kind: "evaluated", block: 10n });
  });

  test("run() polls with the injected sleep and stops after maxTicks", async () => {
    const { chain, keeper } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    const sleeps: number[] = [];
    await keeper.run({ intervalMs: 250, sleep: async (ms) => void sleeps.push(ms), maxTicks: 3 });
    expect(sleeps).toEqual([250, 250]);
    expect(chain.callsOf("getBlockNumber")).toHaveLength(3);
  });

  test("run() stops when the signal is aborted", async () => {
    const { chain, keeper } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    const ac = new AbortController();
    await keeper.run({ intervalMs: 1, sleep: async () => ac.abort(), signal: ac.signal });
    expect(chain.callsOf("getBlockNumber")).toHaveLength(1);
  });

  test("DEFAULT_MARGINS", () => {
    expect(DEFAULT_MARGINS).toEqual({ heartbeatLead: 30n, deadlineMargin: 24n });
  });
});

describe("loop: MANAGED reads ENS at the snapshot block", () => {
  const managed = parseKeeperSpec({
    spec: { ...(fixture.spec as Record<string, unknown>), mode: "0", rootRegistry: ROOT, ensNode: encodeName(["breakwater-demo", "eth"]).node },
    labels: ["breakwater-demo", "eth"],
  });
  function managedSetup() {
    const chain = new FakeChain();
    const signer = new FakeSigner();
    const out: string[] = [];
    const keeper = createKeeper({
      client: chain,
      hook: HOOK,
      spec: managed,
      f7Watch: false,
      sender: createSender({ client: chain, hook: HOOK, mode: { kind: "live", signer } }),
      logger: createLogger((s) => out.push(s)),
    });
    return { chain, signer, keeper, lines: () => out.map((s) => JSON.parse(s) as KeeperLogLine) };
  }

  test("a new manifest in ENS → D7 poke; every ENS call is pinned to the block", async () => {
    const { chain, signer, keeper, lines } = managedSetup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    chain.ensText = formatManifest(C, MVP_TRIP_HASH, managed.specHash);
    const r = await keeper.tick();
    expect(r).toMatchObject({ kind: "evaluated", decision: { action: "poke", rule: "D7" }, ens: { kind: "ok", swapHash: C } });
    expect(signer.sent).toHaveLength(1);
    expect(chain.callsOf("call").map((c) => c.blockNumber)).toEqual([10n, 10n, 10n]);
    expect(lines()[0]?.reason).toContain("new ENS manifest 0xcccccccc…");
  });

  test("ENS equal to the active manifest: in sync, nothing sent", async () => {
    const { chain, signer, keeper } = managedSetup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    chain.ensText = formatManifest(A, MVP_TRIP_HASH, managed.specHash);
    expect(await keeper.tick()).toMatchObject({ decision: { action: "none", rule: "D10" } });
    expect(signer.sent).toHaveLength(0);
  });

  test("a reverting resolver is an invalid manifest (fail-frozen), not a tick error", async () => {
    const { chain, keeper } = managedSetup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    chain.ensText = { revert: true };
    expect(await keeper.tick()).toMatchObject({ kind: "evaluated", ens: { kind: "invalid" }, decision: { rule: "D10" } });
  });

  // The A1-6 shape (docs/evidence/m7-live-demo/README.md): active A, pending C (the issuer's M2, heartbeat not due), live == active.
  // The issuer's M1 record (ENS back to A) is mined in block 11. The keeper evaluates block 10.
  function pendingThenWithdrawn() {
    const s = managedSetup();
    s.chain.blocks.set(1n, { ...activeBlock(1010n), state: "PENDING", pending: C, pendingFirstSeen: 1000n, pendingLastSeen: 1000n });
    s.chain.head = 10n;
    s.chain.ensHistory.set(1n, formatManifest(C, MVP_TRIP_HASH, managed.specHash));
    s.chain.ensHistory.set(11n, formatManifest(A, MVP_TRIP_HASH, managed.specHash));
    return s;
  }

  test("ENS and the chain are read at the same block: a record changed in block 11 is not seen at block 10", async () => {
    const { chain, signer, keeper } = pendingThenWithdrawn();
    const r = await keeper.tick();
    expect(r).toMatchObject({ kind: "evaluated", block: 10n, decision: { action: "none", rule: "D10" }, ens: { kind: "ok", swapHash: C } });
    expect(signer.sent).toHaveLength(0);
    expect(chain.callsOf("call").every((c) => c.blockNumber === 10n)).toBe(true);
    // One block later the record has changed, and the keeper (correctly) cancels the pending manifest.
    chain.head = 11n;
    chain.blocks.set(11n, { ...activeBlock(1022n), state: "PENDING", pending: C, pendingFirstSeen: 1000n, pendingLastSeen: 1000n });
    expect(await keeper.tick()).toMatchObject({ block: 11n, decision: { action: "poke", rule: "D6" }, ens: { kind: "ok", swapHash: A } });
  });

  // KNOWN ISSUE, not fixed in this branch. On Sepolia (tx A1-6) the keeper acted on an ENS record that was mined one block
  // after the block it was evaluating, although every ENS eth_call carries the pinned block number (test/rpc-pin.test.ts) and
  // the keeper reads both at the same block. If the node answers a pinned call with a later state, the keeper cannot see it:
  // a fix needs block-hash pinning (EIP-1898) or a post-send re-check, which is a redesign. This test models that node fault.
  test.skip("KNOWN ISSUE (A1-6): a node that answers ENS from block + 1 makes the keeper send a poke for the block it is evaluating", async () => {
    const { chain, signer, keeper } = pendingThenWithdrawn();
    chain.ensServedLead = 1n;
    await keeper.tick();
    expect(signer.sent, "the keeper must not poke on ENS state from a later block").toHaveLength(0);
  });

  test("SNAPSHOT never calls ENS", async () => {
    const { chain, keeper } = setup();
    chain.blocks.set(1n, activeBlock(1000n));
    chain.head = 10n;
    expect(await keeper.tick()).toMatchObject({ ens: { kind: "snapshot" } });
    expect(chain.callsOf("call")).toEqual([]);
  });
});
