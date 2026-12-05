/**
 * The setup script (plan and run) and both CLIs' safety gates: dry-run default, LP_PK + --yes-live for live, the key
 * deleted from the environment and never printed, chain id check, tokens never minted.
 */
import { Actions } from "@uniswap/v4-sdk";
import { decodeFunctionData, getAddress, maxUint256, type Hex } from "viem";
import { describe, expect, test } from "vitest";
import type { Deps } from "../src/cli-common.ts";
import { ERC20_ABI, PERMIT2_ABI, POSITION_MANAGER_ABI, decodeUnlockData } from "../src/encode.ts";
import { createLpLogger } from "../src/log.ts";
import { main } from "../src/main.ts";
import { planSetup, runSetup } from "../src/setup.ts";
import { setupMain } from "../src/setup-main.ts";
import { CFG, CONFIG_PATH, FakeLpChain, FakeSigner, KEY, OWNER } from "./helpers.ts";

// A syntactically valid key that exists only in this test (never funded, never used on any chain).
const KEY_HEX = `0x${"5a".repeat(32)}`;

function funded(chain: FakeLpChain, amount = 10n ** 30n): void {
  chain.balances.set(`${KEY.currency0.toLowerCase()}:${OWNER.toLowerCase()}`, amount);
  chain.balances.set(`${KEY.currency1.toLowerCase()}:${OWNER.toLowerCase()}`, amount);
}
const req = { cfg: CFG, owner: OWNER, amount0: 1_000_000_000n, amount1: 200n * 10n ** 18n, slippageBps: 100 };

describe("planSetup", () => {
  test("refused unless the hook is ACTIVE (adds revert, L189-192)", async () => {
    for (const s of ["PENDING", "QUARANTINED", "EXIT_ONLY"] as const) {
      const chain = new FakeLpChain();
      funded(chain);
      chain.state = s;
      expect(await planSetup(chain, req)).toMatchObject({ ok: false, reason: expect.stringContaining("L189-192") });
    }
  });

  test("refused when the LP wallet is short: tells to TRANSFER from the deployer, never mint", async () => {
    const chain = new FakeLpChain();
    const p = await planSetup(chain, req);
    expect(p.ok).toBe(false);
    const reason = p.ok ? "" : p.reason;
    expect(reason).toContain("TRANSFER");
    expect(reason).toContain("never mint");
    expect(reason).toContain('"transfer(address,uint256)"');
    expect(reason).not.toMatch(/"mint\(/);
  });

  test("fresh wallet: approve both to Permit2, Permit2-approve both to the PositionManager, then mint", async () => {
    const chain = new FakeLpChain();
    funded(chain);
    const p = await planSetup(chain, req);
    if (!p.ok) throw new Error(p.reason);
    expect(p.txs.map((t) => t.to)).toEqual([KEY.currency0, KEY.currency1, CFG.permit2, CFG.permit2, CFG.positionManager]);
    expect(decodeFunctionData({ abi: ERC20_ABI, data: p.txs[0]?.data as Hex })).toEqual({ functionName: "approve", args: [CFG.permit2, maxUint256] });
    const p2 = decodeFunctionData({ abi: PERMIT2_ABI, data: p.txs[2]?.data as Hex });
    expect(p2.args?.slice(0, 2)).toEqual([KEY.currency0, CFG.positionManager]);
    expect(p2.args?.[3]).toBe(Number(chain.timestamp + 86_400n));
    const mint = decodeFunctionData({ abi: POSITION_MANAGER_ABI, data: p.txs[4]?.data as Hex });
    expect(decodeUnlockData(mint.args?.[0] as Hex).actions).toEqual([Actions.MINT_POSITION, Actions.SETTLE_PAIR]);
    expect(p).toMatchObject({ approvalsPending: true, expectedTokenId: 77n, tickLower: -887220, tickUpper: 887220 });
  });

  test("approvals already in place: only the mint", async () => {
    const chain = new FakeLpChain();
    funded(chain);
    for (const c of [KEY.currency0, KEY.currency1]) {
      chain.allowances.set(`${c.toLowerCase()}:${CFG.permit2.toLowerCase()}`, maxUint256);
      chain.permit2.set(`${c.toLowerCase()}:${CFG.positionManager.toLowerCase()}`, [2n ** 160n - 1n, Number(chain.timestamp + 86_400n)]);
    }
    const p = await planSetup(chain, req);
    if (!p.ok) throw new Error(p.reason);
    expect(p.txs.map((t) => t.to)).toEqual([CFG.positionManager]);
    expect(p.approvalsPending).toBe(false);
  });

  test("dry-run run: approvals simulated, mint not simulated while approvals are pending, nothing sent", async () => {
    const chain = new FakeLpChain();
    funded(chain);
    const out: string[] = [];
    const p = await planSetup(chain, req);
    const r = await runSetup(chain, p, OWNER, { kind: "dry-run" }, createLpLogger((s) => out.push(s)));
    expect(r).toEqual({ ok: true, tokenId: null, hashes: [] });
    expect(chain.callsOf("call")).toHaveLength(4);
    expect(out.at(-1)).toContain("not simulated: the approvals above must be mined first");
    expect(chain.callsOf("estimateGas")).toEqual([]);
  });

  test("live run: sends all five in order and confirms the minted token's owner", async () => {
    const chain = new FakeLpChain();
    funded(chain);
    const signer = new FakeSigner();
    const p = await planSetup(chain, req);
    const r = await runSetup(chain, p, OWNER, { kind: "live", signer }, createLpLogger(() => {}));
    expect(signer.sent.map((t) => t.to)).toEqual([KEY.currency0, KEY.currency1, CFG.permit2, CFG.permit2, CFG.positionManager]);
    expect(r).toMatchObject({ ok: true, tokenId: 77n });
  });
});

/** CLI harness: fake chain, fake signer factory that records whether a key was ever used. */
function cli(env: Record<string, string | undefined> = {}) {
  const chain = new FakeLpChain();
  funded(chain);
  chain.state = "QUARANTINED";
  const out: string[] = [];
  const err: string[] = [];
  const signers: string[] = [];
  const deps: Deps = {
    makeClient: () => chain,
    makeSigner: (k) => {
      signers.push(k);
      return new FakeSigner(OWNER);
    },
    sleep: async () => {},
  };
  const io = { out: (s: string) => out.push(s), err: (s: string) => err.push(s) };
  const fullEnv: Record<string, string | undefined> = { LP_RPC_URL: "http://127.0.0.1:8545", ...env };
  return { chain, out, err, signers, deps, io, env: fullEnv };
}

describe("lp-exit-agent CLI", () => {
  const args = ["--config", CONFIG_PATH, "--token-id", "4242", "--once"];

  test("dry-run by default: would-send line, no signer built", async () => {
    const t = cli();
    expect(await main(args, t.env, t.io, t.deps)).toBe(0);
    expect(t.signers).toEqual([]);
    expect(JSON.parse(t.out[0] as string)).toMatchObject({ action: "exit", state: "QUARANTINED" });
    expect(t.out[0]).toContain("would send modifyLiquidities");
  });

  test("--yes-live without LP_PK is refused and nothing is sent", async () => {
    const t = cli();
    expect(await main([...args, "--yes-live"], t.env, t.io, t.deps)).toBe(1);
    expect(t.err.join("\n")).toContain("--yes-live needs the LP_PK environment variable");
    expect(t.chain.callsOf("call")).toEqual([]);
  });

  test("LP_PK without --yes-live is ignored (dry-run), deleted from the environment and never printed", async () => {
    const t = cli({ LP_PK: KEY_HEX });
    expect(await main(args, t.env, t.io, t.deps)).toBe(0);
    expect(t.env.LP_PK).toBeUndefined();
    expect(t.signers).toEqual([]);
    expect(t.err.join("\n")).toContain("dry-run, the key is not used");
    const all = [...t.out, ...t.err].join("\n").toLowerCase();
    expect(all).not.toContain(KEY_HEX.slice(2).toLowerCase());
  });

  test("LP_PK + --yes-live: live, the key goes only to the signer factory and is never printed", async () => {
    const t = cli({ LP_PK: KEY_HEX });
    expect(await main([...args, "--yes-live"], t.env, t.io, t.deps)).toBe(0);
    expect(t.signers).toEqual([KEY_HEX]);
    expect(t.env.LP_PK).toBeUndefined();
    expect(t.err[0]).toContain(`LIVE as ${OWNER}`);
    expect(JSON.parse(t.out[0] as string)).toMatchObject({ action: "exit", txHash: expect.stringMatching(/^0x/) });
    expect([...t.out, ...t.err].join("\n").toLowerCase()).not.toContain(KEY_HEX.slice(2).toLowerCase());
  });

  test("a malformed LP_PK is refused without echoing it", async () => {
    const t = cli({ LP_PK: "0xnot-a-key-but-long-enough-to-redact" });
    expect(await main([...args, "--yes-live"], t.env, t.io, t.deps)).toBe(1);
    expect(t.err.join("\n")).not.toContain("not-a-key");
  });

  test("a chain id other than the config's is refused", async () => {
    const t = cli();
    t.chain.chainId = 1;
    expect(await main(args, t.env, t.io, t.deps)).toBe(1);
    expect(t.err.join("\n")).toContain("chain id 1 is not the config's 11155111");
  });

  test("usage errors never echo argv values, and the RPC URL is never printed", async () => {
    const t = cli();
    expect(await main(["--config", CONFIG_PATH, "--token-id", "secret-ish-value"], t.env, t.io, t.deps)).toBe(2);
    expect(t.err.join("\n")).not.toContain("secret-ish-value");
    const t2 = cli();
    await main(args, t2.env, t2.io, t2.deps);
    expect([...t2.out, ...t2.err].join("\n")).not.toContain("127.0.0.1:8545");
  });
});

describe("lp-setup CLI", () => {
  const base = ["--config", CONFIG_PATH, "--amount0", "1000000000", "--amount1", "200000000000000000000"];

  test("dry-run needs --owner and sends nothing", async () => {
    const t = cli();
    t.chain.state = "ACTIVE";
    expect(await setupMain(base, t.env, t.io, t.deps)).toBe(2);
    expect(await setupMain([...base, "--owner", OWNER], t.env, t.io, t.deps)).toBe(0);
    expect(t.signers).toEqual([]);
    expect(t.out).toHaveLength(5);
    expect(t.err.at(-1)).toContain("dry-run; nothing was sent");
  });

  test("live needs LP_PK + --yes-live; --owner must be LP_PK's address", async () => {
    const t = cli();
    t.chain.state = "ACTIVE";
    expect(await setupMain([...base, "--yes-live"], t.env, t.io, t.deps)).toBe(1);
    const t2 = cli({ LP_PK: KEY_HEX });
    t2.chain.state = "ACTIVE";
    expect(await setupMain([...base, "--yes-live", "--owner", getAddress("0x6666666666666666666666666666666666666601")], t2.env, t2.io, t2.deps)).toBe(1);
    expect(t2.err.join("\n")).toContain("--owner is not LP_PK's address");
    const t3 = cli({ LP_PK: KEY_HEX });
    t3.chain.state = "ACTIVE";
    expect(await setupMain([...base, "--yes-live"], t3.env, t3.io, t3.deps)).toBe(0);
    expect(t3.err.at(-1)).toContain("minted position 77");
    expect([...t3.out, ...t3.err].join("\n").toLowerCase()).not.toContain(KEY_HEX.slice(2).toLowerCase());
  });

  test("refused while the hook is not ACTIVE", async () => {
    const t = cli();
    expect(await setupMain([...base, "--owner", OWNER], t.env, t.io, t.deps)).toBe(1);
    expect(t.err.join("\n")).toContain("adds revert outside ACTIVE");
  });
});
