/** The LP agent tick against a fake chain: when it exits, what it sends, what it refuses. */
import { Actions } from "@uniswap/v4-sdk";
import { decodeFunctionData, getAddress, type Hex } from "viem";
import { describe, expect, test } from "vitest";
import { createLpAgent } from "../src/agent.ts";
import { POSITION_MANAGER_ABI, decodeUnlockData } from "../src/encode.ts";
import { createLpLogger, type LpLogLine } from "../src/log.ts";
import { CFG, FakeLpChain, FakeSigner, KEY, OTHER, OWNER } from "./helpers.ts";

function setup(o: { live?: boolean; signer?: FakeSigner; exitOnPending?: boolean; mode?: "decrease" | "burn" } = {}) {
  const chain = new FakeLpChain();
  const signer = o.signer ?? new FakeSigner();
  const out: string[] = [];
  const errors: string[] = [];
  const agent = createLpAgent({
    client: chain,
    cfg: CFG,
    tokenId: 4242n,
    policy: { exitOnPending: o.exitOnPending ?? false },
    exitMode: o.mode ?? "decrease",
    slippageBps: 50,
    send: o.live === true ? { kind: "live", signer } : { kind: "dry-run" },
    logger: createLpLogger((s) => out.push(s)),
    onError: (e) => errors.push(e),
  });
  return { chain, signer, agent, errors, lines: () => out.map((s) => JSON.parse(s) as LpLogLine) };
}

describe("LP agent tick", () => {
  test("ACTIVE: none, nothing simulated or sent", async () => {
    const { chain, agent, lines } = setup({ live: true });
    expect(await agent.tick()).toMatchObject({ kind: "evaluated", action: "none", state: "ACTIVE" });
    expect(chain.callsOf("call")).toEqual([]);
    expect(lines()[0]).toMatchObject({ action: "none", state: "ACTIVE", txHash: null });
  });

  test("QUARANTINED, dry-run: simulates from the owner and logs the exact calldata; never sends", async () => {
    const { chain, agent, lines } = setup();
    chain.state = "QUARANTINED";
    const r = await agent.tick();
    expect(r).toMatchObject({ kind: "evaluated", action: "exit", txHash: null });
    const data = (r as { calldata: Hex }).calldata;
    expect(chain.callsOf("call")).toEqual([{ account: OWNER, to: getAddress(CFG.positionManager), data }]);
    expect(chain.callsOf("estimateGas")).toEqual([]);
    expect(lines()[0]).toMatchObject({ to: CFG.positionManager, calldata: data });
    expect(lines()[0]?.reason).toContain(`would send modifyLiquidities to ${CFG.positionManager}`);
    const call = decodeFunctionData({ abi: POSITION_MANAGER_ABI, data });
    expect(call.args?.[1]).toBe(chain.timestamp + 600n);
    const u = decodeUnlockData(call.args?.[0] as Hex);
    expect(u.actions).toEqual([Actions.DECREASE_LIQUIDITY, Actions.TAKE_PAIR]);
  });

  test("EXIT_ONLY, live: sends to the PositionManager and logs the mined tx", async () => {
    const { chain, signer, agent, lines } = setup({ live: true, mode: "burn" });
    chain.state = "EXIT_ONLY";
    const r = await agent.tick();
    expect(signer.sent).toHaveLength(1);
    expect(signer.sent[0]?.to).toBe(CFG.positionManager);
    expect(signer.sent[0]?.gas).toBe(360_000n); // estimate 300k + 20 %
    expect(decodeUnlockData(decodeFunctionData({ abi: POSITION_MANAGER_ABI, data: signer.sent[0]?.data as Hex }).args?.[0] as Hex).actions).toEqual([Actions.BURN_POSITION, Actions.TAKE_PAIR]);
    expect(r).toMatchObject({ action: "exit", txHash: expect.stringMatching(/^0xab/) });
    expect(lines()[0]?.reason).toMatch(/^mined in block 101/);
  });

  test("PENDING: kept by default, exited with exitOnPending", async () => {
    const a = setup();
    a.chain.state = "PENDING";
    expect(await a.agent.tick()).toMatchObject({ action: "none" });
    const b = setup({ exitOnPending: true });
    b.chain.state = "PENDING";
    expect(await b.agent.tick()).toMatchObject({ action: "exit" });
  });

  test("the same block is evaluated once", async () => {
    const { chain, agent } = setup();
    chain.state = "QUARANTINED";
    await agent.tick();
    expect(await agent.tick()).toEqual({ kind: "idle", block: 100n });
  });

  test("after the exit (liquidity 0) the agent does nothing", async () => {
    const { chain, signer, agent } = setup({ live: true });
    chain.state = "QUARANTINED";
    chain.liquidity = 0n;
    expect(await agent.tick()).toMatchObject({ action: "none" });
    expect(signer.sent).toHaveLength(0);
  });

  test("refused: live signer does not own the position", async () => {
    const { chain, signer, agent, lines } = setup({ live: true, signer: new FakeSigner(OTHER) });
    chain.state = "QUARANTINED";
    expect(await agent.tick()).toMatchObject({ action: "none" });
    expect(lines()[0]?.reason).toContain("refused: position 4242 is owned by");
    expect(signer.sent).toHaveLength(0);
  });

  test("refused: the position is in another pool (another hook)", async () => {
    const { chain, signer, agent, lines } = setup({ live: true });
    chain.state = "QUARANTINED";
    chain.positionKey = { ...KEY, hooks: getAddress("0x0000000000000000000000000000000000000000") };
    expect(await agent.tick()).toMatchObject({ action: "none" });
    expect(lines()[0]?.reason).toContain("is not the configured hook");
    expect(signer.sent).toHaveLength(0);
  });

  test("refused: a burned token id", async () => {
    const { chain, agent, lines } = setup();
    chain.state = "QUARANTINED";
    chain.owner = null;
    expect(await agent.tick()).toMatchObject({ action: "none" });
    expect(lines()[0]?.reason).toContain("ownerOf reverted");
  });

  test("a simulate revert sends nothing", async () => {
    const { chain, signer, agent, lines } = setup({ live: true });
    chain.state = "QUARANTINED";
    chain.callError = new Error("boom");
    expect(await agent.tick()).toMatchObject({ action: "none" });
    expect(lines()[0]?.reason).toContain("skip: simulate reverted");
    expect(signer.sent).toHaveLength(0);
  });
});
