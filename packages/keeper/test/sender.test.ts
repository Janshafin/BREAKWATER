import { breakwaterHookAbi } from "@breakwater/mock-chain";
import { HttpRequestError, WaitForTransactionReceiptTimeoutError, encodeFunctionData } from "viem";
import { describe, expect, test } from "vitest";
import { createSender, type SendMode } from "../src/sender.ts";
import type { Decision } from "../src/types.ts";
import { FakeChain, FakeSigner, HOOK, KEEPER, flush, hookRevert } from "./helpers/fake-chain.ts";

const poke: Decision = { action: "poke", rule: "D4", reason: "unannounced drift", key: "k1" };
const reopen: Decision = { action: "reopen", rule: "Q3", reason: "reopen eligible (A-H6)", key: "k2" };
const nothing: Decision = { action: "none", rule: "D8", reason: "in sync", key: "k0" };
const NOW = 5000n;

function setup(mode: "dry-run" | "live" = "live") {
  const c = new FakeChain();
  const signer = new FakeSigner();
  const m: SendMode = mode === "live" ? { kind: "live", signer } : { kind: "dry-run" };
  const s = createSender({ client: c, hook: HOOK, mode: m, receiptTimeoutMs: 1234 });
  return { c, signer, s };
}

describe("sender: decisions that send nothing", () => {
  test("none makes no client call", async () => {
    const { c, s } = setup();
    expect(await s.execute(nothing, NOW)).toEqual({ action: "none", reason: "in sync", sent: false });
    expect(c.calls).toHaveLength(0);
  });

  test("simulate revert → skip with the decoded error name, nothing else called, nothing signed", async () => {
    const { c, signer, s } = setup();
    c.simulateError = hookRevert("ManifestNotConfirmed", [], "reopen");
    expect(await s.execute(reopen, NOW)).toEqual({ action: "none", reason: "skip: simulate reverted ManifestNotConfirmed()", sent: false });
    expect(c.calls.map((x) => x.method)).toEqual(["simulateContract"]);
    expect(signer.sent).toHaveLength(0);
    expect(s.inflight()).toBeNull();
  });

  test("simulate failure that is not a revert → skip with the error class only (no URL)", async () => {
    const { c, s } = setup();
    c.simulateError = new HttpRequestError({ url: "https://rpc.invalid/KEY123" });
    const out = await s.execute(poke, NOW);
    expect(out).toEqual({ action: "none", reason: "skip: simulate failed HttpRequestError", sent: false });
    expect(JSON.stringify(out)).not.toContain("KEY123");
  });
});

describe("sender: dry-run (the default mode)", () => {
  test("simulates, then logs would-send; never estimates, reads a nonce or signs", async () => {
    const { c, s } = setup("dry-run");
    expect(s.mode).toBe("dry-run");
    expect(await s.execute(poke, NOW)).toEqual({ action: "poke", reason: "would send poke() to 0x2222222222222222222222222222222222222201 calldata 0x18178358: unannounced drift", sent: true });
    expect(c.calls.map((x) => x.method)).toEqual(["simulateContract"]);
    expect(c.callsOf("simulateContract")[0]).toEqual({ address: HOOK, functionName: "poke", account: undefined });
    expect(s.inflight()).toBeNull();
  });

  test("a dry-run `from` address is the simulation's account", async () => {
    const c = new FakeChain();
    const s = createSender({ client: c, hook: HOOK, mode: { kind: "dry-run", from: KEEPER } });
    await s.execute(reopen, NOW);
    expect(c.callsOf("simulateContract")[0]).toMatchObject({ functionName: "reopen", account: KEEPER });
  });

  test("a dry-run reopen that would revert is skipped too", async () => {
    const { c, s } = setup("dry-run");
    c.simulateError = hookRevert("NoEligiblePending", [], "reopen");
    expect((await s.execute(reopen, NOW)).reason).toBe("skip: simulate reverted NoEligiblePending()");
  });
});

describe("sender: live", () => {
  test("simulate, estimate, fees, balance, guard, pending nonce, then one signed send", async () => {
    const { c, signer, s } = setup();
    const out = await s.execute(poke, NOW);
    expect(out).toEqual({ action: "poke", reason: "sent poke(): unannounced drift", sent: true });
    expect(c.calls.map((x) => x.method)).toEqual([
      "simulateContract",
      "estimateContractGas",
      "estimateFeesPerGas",
      "getBalance",
      "getTransactionCount",
      "waitForTransactionReceipt",
    ]);
    expect(c.callsOf("simulateContract")[0]).toMatchObject({ account: KEEPER });
    expect(c.callsOf("getTransactionCount")[0]).toEqual({ address: KEEPER, blockTag: "pending" });
    expect(signer.sent).toEqual([
      { to: HOOK, data: encodeFunctionData({ abi: breakwaterHookAbi, functionName: "poke" }), gas: 120_000n, maxFeePerGas: 2_000_000_000n, nonce: 7 },
    ]);
    expect(s.inflight()).toBe(`0x${"ee".repeat(31)}01`);
    expect(s.guardState().sentAt).toEqual([NOW]);
    expect(c.receiptWaits).toEqual([{ hash: `0x${"ee".repeat(31)}01`, timeout: 1234 }]);
  });

  test("reopen encodes reopen()", async () => {
    const { signer, s } = setup();
    await s.execute(reopen, NOW);
    expect(signer.sent[0]?.data).toBe(encodeFunctionData({ abi: breakwaterHookAbi, functionName: "reopen" }));
  });

  test("one tx in flight: a second action sends nothing and calls nothing", async () => {
    const { c, signer, s } = setup();
    await s.execute(poke, NOW);
    const before = c.calls.length;
    expect(await s.execute(reopen, NOW + 1n)).toEqual({ action: "none", reason: `tx in flight 0x${"ee".repeat(31)}01`, sent: false });
    expect(c.calls.length).toBe(before);
    expect(signer.sent).toHaveLength(1);
  });

  test("the spend guard blocks before the nonce is read or anything is signed", async () => {
    const { c, signer, s } = setup();
    c.balance = 0n;
    const out = await s.execute(poke, NOW);
    expect(out.action).toBe("none");
    expect(out.reason).toMatch(/^spend guard: balance \(/);
    expect(c.callsOf("getTransactionCount")).toHaveLength(0);
    expect(signer.sent).toHaveLength(0);
    expect(s.inflight()).toBeNull();
  });

  test("the guard checks the gas limit with headroom: 500 000 → 600 000 passes, 500 001 → 600 001 is blocked", async () => {
    const a = setup();
    a.c.gasEstimate = 500_000n;
    expect((await a.s.execute(poke, NOW)).sent).toBe(true);
    const b = setup();
    b.c.gasEstimate = 500_001n;
    expect((await b.s.execute(poke, NOW)).reason).toMatch(/^spend guard: gasPerTx \(estimate 600001 > 600000\)/);
  });

  test("the hourly limit counts this sender's own sends", async () => {
    const c = new FakeChain();
    const s = createSender({ client: c, hook: HOOK, mode: { kind: "live", signer: new FakeSigner() }, limits: { maxTxPerHour: 1, maxGasPerTx: 10n ** 6n, maxTotalWei: 10n ** 18n, minBalanceWei: 0n } });
    await s.execute(poke, NOW);
    c.mine(s.inflight() as `0x${string}`, 10n);
    await flush();
    s.takeSettled(10n);
    expect((await s.execute(poke, NOW + 10n)).reason).toMatch(/^spend guard: txPerHour/);
  });

  test("legacy fee fallback (gasPrice) and no fee at all", async () => {
    const a = setup();
    a.c.fees = { gasPrice: 3n };
    await a.s.execute(poke, NOW);
    expect(a.signer.sent[0]?.maxFeePerGas).toBe(3n);
    const b = setup();
    b.c.fees = {};
    expect(await b.s.execute(poke, NOW)).toEqual({ action: "none", reason: "send failed: no fee estimate", sent: false });
  });

  test("a failing send leaves nothing in flight and the guard unchanged", async () => {
    const { signer, s } = setup();
    signer.error = new HttpRequestError({ url: "https://rpc.invalid/KEY123" });
    expect(await s.execute(poke, NOW)).toEqual({ action: "none", reason: "send failed: HttpRequestError", sent: false });
    expect(s.inflight()).toBeNull();
    expect(s.guardState().sentAt).toEqual([]);
  });
});

describe("sender: receipts", () => {
  test("a mined receipt is taken once, clears inflight and adds its cost to the guard", async () => {
    const { c, s } = setup();
    await s.execute(poke, NOW);
    const hash = s.inflight() as `0x${string}`;
    expect(s.takeSettled(100n)).toBeNull(); // not mined yet
    c.mine(hash, 12n);
    await s.drain();
    const settled = s.takeSettled(12n);
    expect(settled).toMatchObject({ hash, action: "poke", reason: "unannounced drift", kind: "mined", receipt: { status: "success", blockNumber: 12n } });
    expect(s.inflight()).toBeNull();
    expect(s.takeSettled(12n)).toBeNull();
    expect(s.guardState().spentWei).toBe(50_000n * 2_000_000_000n);
  });

  test("a receipt mined after the snapshot block is kept for a later tick (inflight stays)", async () => {
    const { c, s } = setup();
    await s.execute(poke, NOW);
    const hash = s.inflight() as `0x${string}`;
    c.mine(hash, 13n);
    await s.drain();
    expect(s.takeSettled(12n)).toBeNull();
    expect(s.inflight()).toBe(hash);
    expect(s.takeSettled(13n)).toMatchObject({ kind: "mined" });
  });

  test("a reverted receipt is reported as mined with status reverted", async () => {
    const { c, s } = setup();
    await s.execute(poke, NOW);
    c.mine(s.inflight() as `0x${string}`, 12n, "reverted");
    await s.drain();
    expect(s.takeSettled(12n)).toMatchObject({ kind: "mined", receipt: { status: "reverted" } });
  });

  test("a receipt timeout ends the wait: kind timeout, inflight cleared, sending possible again", async () => {
    const { c, signer, s } = setup();
    await s.execute(poke, NOW);
    const hash = s.inflight() as `0x${string}`;
    c.failReceipt(hash, new WaitForTransactionReceiptTimeoutError({ hash }));
    await s.drain();
    expect(s.takeSettled(0n)).toMatchObject({ hash, kind: "timeout", detail: "WaitForTransactionReceiptTimeoutError" });
    expect(s.inflight()).toBeNull();
    c.nonce = 8;
    await s.execute(poke, NOW + 100n);
    expect(signer.sent.map((t) => t.nonce)).toEqual([7, 8]);
  });

  test("another receipt error is kind error with the short name", async () => {
    const { c, s } = setup();
    await s.execute(poke, NOW);
    c.failReceipt(s.inflight() as `0x${string}`, new HttpRequestError({ url: "https://rpc.invalid/KEY123" }));
    await s.drain();
    expect(s.takeSettled(0n)).toMatchObject({ kind: "error", detail: "HttpRequestError" });
  });

  test("drain() with nothing in flight resolves at once", async () => {
    await expect(setup().s.drain()).resolves.toBeUndefined();
  });
});
