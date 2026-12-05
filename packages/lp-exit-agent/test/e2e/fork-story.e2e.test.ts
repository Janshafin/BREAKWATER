/**
 * Sepolia-FORK end-to-end story (TESTED (FORK)), against the MANAGED hook of contracts/deployments/11155111-managed.json:
 *
 *   BW_FORK_E2E=1 npm run test:e2e -w @breakwater/lp-exit-agent        (needs SEPOLIA_RPC_URL and anvil on PATH)
 *
 *   0. anvil --fork-url $SEPOLIA_RPC_URL --fork-block-number 12278600 on a loopback port (stdout/stderr ignored: the
 *      banner names the fork URL); every client below talks ONLY to 127.0.0.1, and before the first write the test
 *      asserts web3_clientVersion is anvil. No transaction ever reaches Sepolia.
 *   1. preconditions on the fork: hook ACTIVE / MANAGED / specHash; ENS manifest M1 read by the keeper's reader;
 *      PositionManager, Permit2, StateView have code and PositionManager.poolManager()/permit2() match the page;
 *   2. LP setup while ACTIVE: the deployer TRANSFERS tokens to the LP wallet (no mint), then lp-setup (library, live
 *      with an unlocked account) approves and mints an agent-owned position;
 *   3. the issuer publishes manifest M2 (minters + X) in ENS → keeper pokes (D7) → PENDING; a swap still works;
 *   4. after T the issuer grants X → keeper promotes (D2) inside P → ACTIVE with M2; a swap works;
 *   5. unannounced grant of Y → a swap would revert ControlDrift(2) → keeper pokes (D4) → QUARANTINED;
 *      a swap reverts PoolQuarantined (eth_call decode, and a mined tx with status 0);
 *   6. LP agent: dry-run (would send) then live → modifyLiquidities mined, position liquidity 0, LP paid out.
 *
 * Signing: anvil's unlocked default accounts (keeper, LP) and anvil_impersonateAccount (deployer = issuer = token
 * admin = ENS owner). No private key exists anywhere in this test.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { ZERO_HASH, formatManifest, hashF1Admins, hashF2, swapHash } from "@breakwater/fingerprint";
import {
  MVP_TRIP_HASH,
  createKeeper,
  createLogger,
  createSender,
  encodeName,
  loadSpecFile,
  readEnsManifest,
  verifySpecOnChain,
  type Hash32,
  type Keeper,
  type Signer as KeeperSigner,
} from "@breakwater/keeper";
import { breakwaterHookAbi, type KeeperLogLine } from "@breakwater/mock-chain";
import {
  BaseError,
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
  stringToBytes,
  type Abi,
  type Hex,
  type PublicClient,
} from "viem";
import { sepolia } from "viem/chains";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { SEPOLIA_V4, type Address } from "../../src/addresses.ts";
import { createLpAgent } from "../../src/agent.ts";
import { loadConfig } from "../../src/config.ts";
import { ERC20_ABI, POSITION_MANAGER_ABI } from "../../src/encode.ts";
import { createLpLogger, type LpLogLine } from "../../src/log.ts";
import { planSetup, runSetup } from "../../src/setup.ts";
import type { Signer as LpSigner, TxClient } from "../../src/tx.ts";

const ENABLED = process.env.BW_FORK_E2E === "1";
const FORK_BLOCK = process.env.BW_FORK_BLOCK ?? "12278600";
const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
const MANAGED = JSON.parse(readFileSync(path("../../../../contracts/deployments/11155111-managed.json"), "utf8")) as Record<string, string>;
const SPEC_FILE = path("../../../../contracts/config/gala-managed-sepolia.json");
const CFG = loadConfig(path("../../config/sepolia-managed.json"));

const HOOK = getAddress(MANAGED.hookGALA as string);
const TOKEN = getAddress(MANAGED.replayGALA as string);
const MUSD = getAddress(MANAGED.mockUSD as string);
const RESOLVER = getAddress(MANAGED.resolver as string);
/** Deployer = issuer = token admin = ENS owner of the MANAGED run (docs/evidence/m6-managed/README.md). */
const DEPLOYER = getAddress("0x575A92875ebf31A89674dD6788577572A42252c4");
// Public anvil default accounts (addresses only; unlocked on every anvil, no key in this file).
const KEEPER = getAddress("0x70997970C51812dc3A010C7d01b50e0d17dc79C8"); // #1
const LP = getAddress("0x90F79bf6EB2c4f870365E785982E1f101E93b906"); // #3
const MINTER_X = getAddress("0x00000000000000000000000000000000000a11ce"); // announced minter
const MINTER_Y = getAddress("0x0000000000000000000000000000000000000bad"); // unannounced minter
const MINTER_ROLE = keccak256(stringToBytes("MINTER_ROLE"));
const MAX_SQRT_PRICE_MINUS_1 = 1461446703485210103287273052203988822378723970342n - 1n;
const STATE = ["ACTIVE", "PENDING", "QUARANTINED", "EXIT_ONLY"] as const;

const TOKEN_ABI = parseAbi(["function grantRole(bytes32 role, address account)", "function transfer(address to, uint256 amount) returns (bool)"]);
const RESOLVER_ABI = parseAbi(["function setText(bytes name, string key, string value)"]);
const SWAP_ABI = parseAbi([
  "function swap((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key, (bool zeroForOne,int256 amountSpecified,uint160 sqrtPriceLimitX96) params, (bool takeClaims,bool settleUsingBurn) testSettings, bytes hookData) payable returns (int256)",
]);
const WRAPPED_ABI = parseAbi(["error WrappedError(address target, bytes4 selector, bytes reason, bytes details)"]);

const transcript: string[] = [];
const say = (s: string): void => {
  transcript.push(s);
};

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      const port = typeof a === "object" && a !== null ? a.port : 0;
      s.close(() => (port > 0 ? ok(port) : fail(new Error("no free port"))));
    });
  });
}

/** The hook error inside a reverted call (v4 wraps hook reverts in WrappedError), as `Name(args)`. */
function revertName(err: unknown): string {
  if (!(err instanceof BaseError)) return "non-viem error";
  const hit = err.walk((e) => typeof (e as { data?: unknown }).data === "string" && /^0x[0-9a-f]{8}/i.test((e as { data: string }).data));
  const data = (hit as { data?: string } | null)?.data as Hex | undefined;
  if (data === undefined) return "no revert data";
  const fmt = (d: { errorName: string; args?: readonly unknown[] | undefined }): string => `${d.errorName}(${(d.args ?? []).map((a) => String(a)).join(",")})`;
  try {
    const w = decodeErrorResult({ abi: WRAPPED_ABI, data });
    const reason = w.args[2] as Hex;
    try {
      return fmt(decodeErrorResult({ abi: breakwaterHookAbi as Abi, data: reason }));
    } catch {
      return `WrappedError(reason ${reason.slice(0, 10)})`;
    }
  } catch {
    try {
      return fmt(decodeErrorResult({ abi: breakwaterHookAbi as Abi, data }));
    } catch {
      return `revert ${data.slice(0, 10)}`;
    }
  }
}

describe.skipIf(!ENABLED)("Sepolia fork: manifest → poke → promote → swap → unannounced drift → quarantine → LP exit", () => {
  let anvil: ChildProcess | null = null;
  let rpc = "";
  let pub: PublicClient;
  let test_: ReturnType<typeof createTestClient>;
  const send = async (from: Address, to: Address, data: Hex, gas?: bigint): Promise<{ hash: Hex; status: "success" | "reverted"; block: bigint }> => {
    const w = createWalletClient({ account: from, chain: sepolia, transport: http(rpc) });
    const hash = await w.sendTransaction({ account: from, chain: sepolia, to, data, ...(gas === undefined ? {} : { gas }) });
    const r = await pub.waitForTransactionReceipt({ hash });
    return { hash, status: r.status, block: r.blockNumber };
  };
  const status = async () => {
    const s = (await pub.readContract({ address: HOOK, abi: breakwaterHookAbi as Abi, functionName: "status" })) as {
      state: number;
      activeSwapHash: Hex;
      pendingSwapHash: Hex;
      pendingFirstSeen: bigint;
      pendingLastSeen: bigint;
      quarantinedAt: bigint;
    };
    return { ...s, name: STATE[s.state] };
  };
  const live = async (): Promise<Hex> => (await pub.readContract({ address: HOOK, abi: breakwaterHookAbi as Abi, functionName: "liveSwapHash" })) as Hex;
  const swapData = (amountIn: bigint): Hex =>
    encodeFunctionData({
      abi: SWAP_ABI,
      functionName: "swap",
      args: [CFG.poolKey, { zeroForOne: false, amountSpecified: -amountIn, sqrtPriceLimitX96: MAX_SQRT_PRICE_MINUS_1 }, { takeClaims: false, settleUsingBurn: false }, "0x"],
    });
  /** Swap 1 token → mUSD from the deployer through PoolSwapTest (approved in step G3 of the MANAGED run). */
  const trySwap = async (): Promise<{ ok: true; musdOut: bigint; hash: Hex } | { ok: false; error: string }> => {
    const data = swapData(10n ** 18n);
    try {
      await pub.call({ account: DEPLOYER, to: SEPOLIA_V4.poolSwapTest, data });
    } catch (err) {
      return { ok: false, error: revertName(err) };
    }
    const before = (await pub.readContract({ address: MUSD, abi: ERC20_ABI, functionName: "balanceOf", args: [DEPLOYER] })) as bigint;
    const r = await send(DEPLOYER, SEPOLIA_V4.poolSwapTest, data);
    expect(r.status).toBe("success");
    const after = (await pub.readContract({ address: MUSD, abi: ERC20_ABI, functionName: "balanceOf", args: [DEPLOYER] })) as bigint;
    return { ok: true, musdOut: after - before, hash: r.hash };
  };

  let keeper: Keeper;
  const keeperLines: KeeperLogLine[] = [];
  /** One keeper tick on the newest block, then wait for its tx (if any) and log the mined line. */
  const keeperTick = async (label: string) => {
    const r = await keeper.tick();
    if (r.kind !== "evaluated") throw new Error(`keeper tick ${label}: ${r.kind === "error" ? r.error : "idle"}`);
    const mined = await keeper.settle();
    say(`  keeper [${r.decision.rule}] ${r.decision.action.toUpperCase()}: ${r.decision.reason}`);
    if (mined !== null) say(`  keeper tx ${mined.txHash} → ${mined.reason.slice(0, 60)}…`);
    return { decision: r.decision, mined };
  };

  beforeAll(async () => {
    const url = process.env.SEPOLIA_RPC_URL;
    if (url === undefined || url === "") throw new Error("BW_FORK_E2E=1 needs SEPOLIA_RPC_URL in the environment");
    if (spawnSync("anvil", ["--version"], { stdio: "ignore" }).status !== 0) throw new Error("anvil is not on PATH");
    const port = await freePort();
    rpc = `http://127.0.0.1:${port}`;
    // stdio ignored: anvil's banner prints the fork endpoint. The URL is only in anvil's argv, never in a message.
    anvil = spawn("anvil", ["--fork-url", url, "--fork-block-number", FORK_BLOCK, "--host", "127.0.0.1", "--port", String(port), "--chain-id", "11155111"], { stdio: "ignore" });
    anvil.on("error", () => {
      /* reported below as "anvil did not answer" (the error object carries argv) */
    });
    pub = createPublicClient({ chain: sepolia, transport: http(rpc), cacheTime: 0 }) as PublicClient; // no 4 s block-number cache
    test_ = createTestClient({ mode: "anvil", chain: sepolia, transport: http(rpc) });
    const deadline = Date.now() + 60_000;
    for (;;) {
      try {
        await pub.getBlockNumber();
        break;
      } catch {
        if (Date.now() > deadline) throw new Error("anvil fork did not answer within 60 s");
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    const version = (await pub.request({ method: "web3_clientVersion" as never })) as string;
    expect(version.toLowerCase()).toContain("anvil"); // the only node any write below can reach
    expect(new URL(rpc).hostname).toBe("127.0.0.1");
    say(`fork: anvil (${version.split("/")[0] ?? version}) on 127.0.0.1, Sepolia block ${FORK_BLOCK}, chain id ${await pub.getChainId()}`);

    await test_.impersonateAccount({ address: DEPLOYER });
    await test_.setBalance({ address: DEPLOYER, value: 10n ** 19n });

    const ks = loadSpecFile(SPEC_FILE);
    await verifySpecOnChain(pub as never, HOOK, ks);
    const keeperSigner: KeeperSigner = {
      address: KEEPER.toLowerCase() as Address,
      send: async (tx) => {
        const w = createWalletClient({ account: KEEPER, chain: sepolia, transport: http(rpc) });
        return (await w.sendTransaction({ account: KEEPER, chain: sepolia, to: tx.to, data: tx.data, gas: tx.gas, maxFeePerGas: tx.maxFeePerGas, nonce: tx.nonce })) as Hash32;
      },
    };
    keeper = createKeeper({
      client: pub as never,
      hook: HOOK.toLowerCase() as Address,
      spec: ks,
      f7Watch: true,
      sender: createSender({ client: pub as never, hook: HOOK.toLowerCase() as Address, mode: { kind: "live", signer: keeperSigner } }),
      logger: createLogger((s) => keeperLines.push(JSON.parse(s) as KeeperLogLine)),
      lookbackBlocks: 50n,
    });
  }, 300_000);

  afterAll(() => {
    anvil?.kill("SIGKILL");
    const summary = transcript.join("\n");
    console.log(`\n===== fork e2e transcript =====\n${summary}\n===============================`);
    const out = process.env.BW_FORK_TRANSCRIPT;
    if (out !== undefined && out !== "") writeFileSync(out, `${summary}\n`);
  });

  test("the whole story", async () => {
    // ---------------------------------------------------------------- 1. preconditions
    say("1. preconditions");
    const s0 = await status();
    expect(s0.name).toBe("ACTIVE");
    expect(await live()).toBe(s0.activeSwapHash);
    for (const a of [SEPOLIA_V4.positionManager, SEPOLIA_V4.permit2, SEPOLIA_V4.stateView, SEPOLIA_V4.poolSwapTest]) {
      expect(((await pub.getCode({ address: a })) ?? "0x").length).toBeGreaterThan(2);
    }
    expect(getAddress((await pub.readContract({ address: CFG.positionManager, abi: POSITION_MANAGER_ABI, functionName: "poolManager" })) as string)).toBe(SEPOLIA_V4.poolManager);
    expect(getAddress((await pub.readContract({ address: CFG.positionManager, abi: POSITION_MANAGER_ABI, functionName: "permit2" })) as string)).toBe(getAddress(SEPOLIA_V4.permit2));
    const ks = loadSpecFile(SPEC_FILE);
    const ensTarget = { rootRegistry: ks.ens?.rootRegistry as Address, name: encodeName(["breakwater-demo", "eth"]), specHash: ks.specHash as Hash32, tripHash: MVP_TRIP_HASH };
    const m1 = await readEnsManifest(pub as never, ensTarget, await pub.getBlockNumber());
    expect(m1).toEqual({ kind: "ok", swapHash: s0.activeSwapHash, tripHash: MVP_TRIP_HASH });
    say(`  hook ${HOOK} ACTIVE, active == live == ENS M1 ${s0.activeSwapHash.slice(0, 10)}… (read RootRegistry → ETHRegistry → resolver → resolve(text))`);
    say(`  PositionManager.poolManager() == ${SEPOLIA_V4.poolManager}, permit2() == ${SEPOLIA_V4.permit2}`);
    const t0 = await keeperTick("baseline");
    expect(t0.decision).toMatchObject({ action: "none", rule: "D10" });

    // ---------------------------------------------------------------- 2. LP setup while ACTIVE (transfer, never mint)
    say("2. LP setup while ACTIVE");
    const supplyBefore = (await pub.readContract({ address: TOKEN, abi: parseAbi(["function totalSupply() view returns (uint256)"]), functionName: "totalSupply" })) as bigint;
    await send(DEPLOYER, MUSD, encodeFunctionData({ abi: TOKEN_ABI, functionName: "transfer", args: [LP, 5_200n * 10n ** 6n] }));
    await send(DEPLOYER, TOKEN, encodeFunctionData({ abi: TOKEN_ABI, functionName: "transfer", args: [LP, 1_020n * 10n ** 18n] }));
    say("  deployer TRANSFERRED 5200 mUSD and 1020 tokens to the LP wallet (no mint)");
    const lpSigner: LpSigner = {
      address: LP,
      send: async (tx) => createWalletClient({ account: LP, chain: sepolia, transport: http(rpc) }).sendTransaction({ account: LP, chain: sepolia, to: tx.to, data: tx.data, gas: tx.gas }),
    };
    const lpClient = pub as unknown as TxClient;
    const plan = await planSetup(lpClient, { cfg: CFG, owner: LP, amount0: 5_100n * 10n ** 6n, amount1: 1_000n * 10n ** 18n, slippageBps: 100 });
    if (!plan.ok) throw new Error(plan.reason);
    const setupLines: LpLogLine[] = [];
    const setup = await runSetup(lpClient, plan, LP, { kind: "live", signer: lpSigner }, createLpLogger((s) => setupLines.push(JSON.parse(s) as LpLogLine)));
    if (!setup.ok) throw new Error(setup.reason);
    const tokenId = setup.tokenId as bigint;
    expect(tokenId).toBe(plan.expectedTokenId);
    const liqMinted = (await pub.readContract({ address: CFG.positionManager, abi: POSITION_MANAGER_ABI, functionName: "getPositionLiquidity", args: [tokenId] })) as bigint;
    expect(liqMinted).toBe(plan.liquidity);
    const supplyAfter = (await pub.readContract({ address: TOKEN, abi: parseAbi(["function totalSupply() view returns (uint256)"]), functionName: "totalSupply" })) as bigint;
    expect(supplyAfter).toBe(supplyBefore); // nothing minted
    say(`  lp-setup (live, LP wallet): ${setup.hashes.length} txs (2 ERC-20 approve, 2 Permit2 approve, 1 MINT_POSITION+SETTLE_PAIR); position #${tokenId}, liquidity ${liqMinted}, full range; token totalSupply unchanged`);

    const lpLines: LpLogLine[] = [];
    const lpAgent = createLpAgent({ client: lpClient, cfg: CFG, tokenId, policy: { exitOnPending: false }, exitMode: "decrease", slippageBps: 50, send: { kind: "live", signer: lpSigner }, logger: createLpLogger((s) => lpLines.push(JSON.parse(s) as LpLogLine)) });
    const a0 = await lpAgent.tick();
    expect(a0).toMatchObject({ kind: "evaluated", state: "ACTIVE", action: "none" });
    say(`  LP agent: ${a0.kind === "evaluated" ? a0.line.reason : ""}`);
    const sw0 = await trySwap();
    expect(sw0.ok).toBe(true);
    say(`  swap 1 token → mUSD on the protected pool: ok (${sw0.ok ? sw0.musdOut : 0n} raw mUSD out)`);

    // ---------------------------------------------------------------- 3. issuer publishes M2 → keeper poke → PENDING
    say("3. issuer publishes manifest M2 (minters = deployer + X) in ENS");
    const F1 = hashF1Admins([DEPLOYER.toLowerCase() as Address]);
    const F4 = "0xb0f0d7292cfb989c3dcc446f8be6ce735f2b2d6ef310c0d23236bd3acd362c70"; // docs/evidence/m6-managed C1
    const swapOf = (minters: Address[]) => swapHash([ZERO_HASH, F1, hashF2(minters.map((m) => m.toLowerCase() as Address)), ZERO_HASH, F4, ZERO_HASH, ZERO_HASH], []);
    expect(swapOf([DEPLOYER])).toBe(s0.activeSwapHash); // the construction reproduces M1
    const swap2 = swapOf([DEPLOYER, MINTER_X]);
    const m2 = formatManifest(swap2, MVP_TRIP_HASH, ks.specHash);
    const pub2 = await send(DEPLOYER, RESOLVER, encodeFunctionData({ abi: RESOLVER_ABI, functionName: "setText", args: [encodeName(["breakwater-demo", "eth"]).dnsName, "breakwater.manifest", m2] }));
    expect(pub2.status).toBe("success");
    say(`  setText(breakwater-demo.eth, breakwater.manifest, M2) by the ENS owner: swapHash ${swap2.slice(0, 10)}…`);
    const k1 = await keeperTick("new manifest");
    expect(k1.decision).toMatchObject({ action: "poke", rule: "D7" });
    const s1 = await status();
    expect(s1.name).toBe("PENDING");
    expect(s1.pendingSwapHash).toBe(swap2);
    say(`  hook → PENDING, pending ${swap2.slice(0, 10)}…, firstSeen ${s1.pendingFirstSeen}`);
    const sw1 = await trySwap();
    expect(sw1.ok).toBe(true);
    say("  swap while PENDING (live == active): ok");

    // ---------------------------------------------------------------- 4. after T: the announced change → promote
    say("4. after T = 60 s the issuer grants MINTER_ROLE to X (the announced change)");
    await test_.increaseTime({ seconds: 61 });
    await test_.mine({ blocks: 1 });
    const k1b = await keeperTick("matured, before the change");
    expect(k1b.decision).toMatchObject({ action: "none", rule: "D10" });
    await send(DEPLOYER, TOKEN, encodeFunctionData({ abi: TOKEN_ABI, functionName: "grantRole", args: [MINTER_ROLE, MINTER_X] }));
    expect(await live()).toBe(swap2);
    const sw2 = await trySwap();
    expect(sw2).toEqual({ ok: false, error: "PromotionRequired()" });
    say(`  live == pending == M2; a swap now reverts ${sw2.ok ? "" : sw2.error} until someone pokes`);
    const k2 = await keeperTick("promote");
    expect(k2.decision).toMatchObject({ action: "poke", rule: "D2" });
    const s2 = await status();
    expect(s2.name).toBe("ACTIVE");
    expect(s2.activeSwapHash).toBe(swap2);
    say(`  hook → ACTIVE, active = M2 ${swap2.slice(0, 10)}… (promoted ${(await pub.getBlock()).timestamp - s1.pendingLastSeen}s after lastSeen, inside P = 300)`);
    const sw3 = await trySwap();
    expect(sw3.ok).toBe(true);
    say("  swap after promotion: ok");

    // ---------------------------------------------------------------- 5. unannounced change → quarantine
    say("5. unannounced change: MINTER_ROLE granted to Y with no manifest");
    await send(DEPLOYER, TOKEN, encodeFunctionData({ abi: TOKEN_ABI, functionName: "grantRole", args: [MINTER_ROLE, MINTER_Y] }));
    const sw4 = await trySwap();
    expect(sw4.ok).toBe(false);
    expect(sw4.ok ? "" : sw4.error).toMatch(/^ControlDrift\(2,/);
    say(`  swap reverts ${sw4.ok ? "" : sw4.error.slice(0, 22)}…) before any poke`);
    const k3 = await keeperTick("unannounced drift");
    expect(k3.decision).toMatchObject({ action: "poke", rule: "D4" });
    const s3 = await status();
    expect(s3.name).toBe("QUARANTINED");
    expect(keeperLines.some((l) => l.state === "QUARANTINED")).toBe(true);
    const sw5 = await trySwap();
    expect(sw5).toEqual({ ok: false, error: "PoolQuarantined()" });
    const mined = await send(DEPLOYER, SEPOLIA_V4.poolSwapTest, swapData(10n ** 18n), 1_000_000n);
    expect(mined.status).toBe("reverted");
    say(`  hook → QUARANTINED at ${s3.quarantinedAt}; swap eth_call reverts PoolQuarantined(); a mined swap tx has status 0 (${mined.hash.slice(0, 10)}…)`);

    // ---------------------------------------------------------------- 6. LP agent removes the liquidity
    say("6. LP exit agent");
    const dry = createLpAgent({ client: lpClient, cfg: CFG, tokenId, policy: { exitOnPending: false }, exitMode: "decrease", slippageBps: 50, send: { kind: "dry-run" }, logger: createLpLogger(() => {}) });
    const d1 = await dry.tick();
    expect(d1).toMatchObject({ kind: "evaluated", action: "exit", txHash: null });
    say(`  dry-run: ${d1.kind === "evaluated" ? d1.line.reason.slice(0, 120) : ""}…`);
    const bal = async (t: Address) => (await pub.readContract({ address: t, abi: ERC20_ABI, functionName: "balanceOf", args: [LP] })) as bigint;
    const [b0, b1] = [await bal(MUSD), await bal(TOKEN)];
    await test_.mine({ blocks: 1 });
    const x = await lpAgent.tick();
    expect(x).toMatchObject({ kind: "evaluated", state: "QUARANTINED", action: "exit", txHash: expect.stringMatching(/^0x/) });
    const liqAfter = (await pub.readContract({ address: CFG.positionManager, abi: POSITION_MANAGER_ABI, functionName: "getPositionLiquidity", args: [tokenId] })) as bigint;
    expect(liqAfter).toBe(0n);
    const [g0, g1] = [(await bal(MUSD)) - b0, (await bal(TOKEN)) - b1];
    expect(g0).toBeGreaterThan(0n);
    expect(g1).toBeGreaterThan(0n);
    say(`  live: modifyLiquidities(DECREASE_LIQUIDITY+TAKE_PAIR) mined ${x.kind === "evaluated" ? x.txHash : ""}; position #${tokenId} liquidity ${liqMinted} → 0; LP received ${g0} raw mUSD and ${g1} raw tokens`);
    await test_.mine({ blocks: 1 });
    const x2 = await lpAgent.tick();
    expect(x2).toMatchObject({ action: "none" });
    const k4 = await keeperTick("after quarantine");
    expect(k4.decision).toMatchObject({ action: "none", rule: "Q7" });
    say("PASS: every step above was asserted on the fork; no transaction was sent to Sepolia");
  });
});
