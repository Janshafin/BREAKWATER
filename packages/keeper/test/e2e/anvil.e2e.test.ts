/**
 * Anvil end-to-end test (the approved D3 plan, step 10, "Anvil e2e test plan" items 1-10).
 *
 *   BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper
 *
 * Prerequisites: Foundry (`anvil` and `forge` on PATH), the vendored Solidity deps (`bash scripts/vendor-deps.sh`),
 * and `npm ci` at the repo root. It is never part of `npm test` (vitest.config.ts excludes test/e2e/**), and without
 * `BW_ANVIL_E2E=1` the suite is skipped before anything is spawned. With the variable set but `anvil` or `forge`
 * missing, it fails loudly instead of skipping.
 *
 * What it proves: unannounced drift on the token (an admin grant with no manifest) is turned into a quarantine by the
 * keeper's poke within 2 blocks, on a chain that mines a block every second without the keeper's help.
 *
 * It holds NO key. The live keeper signs with UNLOCKED anvil account #1 (eth_sendTransaction) through the library
 * API; the CLI gate (`KEEPER_PK` + `--yes-live`) is covered by test/cli.test.ts. The addresses below are the public,
 * well-known anvil default accounts.
 *
 * Side effects (local only, all git-ignored): contracts/deployments/31337.json is deleted before and after the run (as
 * scripts/local-dryrun.sh does), and forge writes contracts/broadcast/<script>/31337/ and contracts/out-script/.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { breakwaterHookAbi, type KeeperLogLine } from "@breakwater/mock-chain";
import { createPublicClient, createWalletClient, http, keccak256, parseAbi, type PublicClient } from "viem";
import { foundry } from "viem/chains";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createLogger } from "../../src/log.ts";
import { createKeeper, type Keeper } from "../../src/loop.ts";
import { createSender, type Signer } from "../../src/sender.ts";
import { parseKeeperSpec, verifySpecOnChain, type KeeperSpec } from "../../src/spec.ts";
import type { Hash32 } from "../../src/types.ts";

type Address = `0x${string}`;

const ENABLED = process.env.BW_ANVIL_E2E === "1";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const CONTRACTS = resolve(ROOT, "contracts");
const DEPLOYMENTS = resolve(CONTRACTS, "deployments/31337.json");

// Public anvil default accounts (addresses only; no key anywhere).
const DEPLOYER: Address = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"; // #0: deploys, and is the ReplayDOT admin
const KEEPER_LIVE: Address = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8"; // #1: the live keeper
const KEEPER_DRY: Address = "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc"; // #2: the dry-run keeper (never signs)
const DEAD: Address = "0x000000000000000000000000000000000000dead";
const ZERO32 = `0x${"0".repeat(64)}` as const;
const DEFAULT_ADMIN_ROLE = ZERO32;
const STATE_NAMES = ["ACTIVE", "PENDING", "QUARANTINED", "EXIT_ONLY"] as const;

const tokenAbi = parseAbi(["function grantRole(bytes32 role, address account)"]);

function onPath(cmd: string): boolean {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore", timeout: 30_000 });
  return r.status === 0;
}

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

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Reads contracts/deployments/31337.json (written by the forge scripts under --broadcast). */
function dep(key: string): Address {
  const j = JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) as Record<string, string>;
  const v = j[key];
  if (v === undefined) throw new Error(`deployments/31337.json has no "${key}"`);
  return v.toLowerCase() as Address;
}

/** Runs one forge script exactly as scripts/local-dryrun.sh `fs` does; returns its stdout. Throws on a non-zero exit. */
function forgeScript(rpc: string, script: string, env: Record<string, string>, broadcast: boolean): string {
  const chainEnv: Record<string, string> = {};
  try {
    chainEnv.POOL_MANAGER = dep("poolManager");
    chainEnv.POOL_SWAP_TEST = dep("poolSwapTest");
    chainEnv.POOL_MODIFY_LIQUIDITY_TEST = dep("poolModifyLiquidityTest");
  } catch {
    // before LocalBootstrap: no deployments file yet
  }
  const args = ["script", script, "--disable-code-size-limit", "--rpc-url", rpc];
  if (broadcast) args.push("--unlocked", "--sender", DEPLOYER, "--broadcast");
  const r = spawnSync("forge", args, {
    cwd: CONTRACTS,
    env: { ...process.env, FOUNDRY_PROFILE: "script", ...chainEnv, ...env },
    encoding: "utf8",
    timeout: 900_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.status !== 0) throw new Error(`forge script ${script} failed (exit ${r.status}):\n${out.slice(-4000)}`);
  return out;
}

/** Collects the JSON lines one keeper writes. */
function captureLogger() {
  const lines: KeeperLogLine[] = [];
  const logger = createLogger((chunk) => {
    for (const s of chunk.split("\n")) if (s.trim() !== "") lines.push(JSON.parse(s) as KeeperLogLine);
  });
  return { lines, logger };
}

describe.skipIf(!ENABLED)("anvil e2e: unannounced drift → keeper poke → QUARANTINED within 2 blocks", () => {
  let anvil: ChildProcess | null = null;
  let rpc = "";
  let client: PublicClient;
  let hook: Address;
  let token: Address;
  let ks: KeeperSpec;
  let live: Keeper;
  let dry: Keeper;
  const liveLog = captureLogger();
  const dryLog = captureLogger();
  let lastStepBlock = 0n;
  let nonceLive0 = 0;
  let nonceDry0 = 0;
  let driftBlock = 0n;

  const nonceOf = (a: Address) => client.getTransactionCount({ address: a, blockTag: "latest" });
  const stateOf = async () => STATE_NAMES[Number((await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "status" })).state)];

  /** Waits for a block newer than the last step, then ticks the dry-run keeper FIRST and the live keeper second. */
  async function step(): Promise<bigint> {
    const deadline = Date.now() + 15_000;
    let b = await client.getBlockNumber({ cacheTime: 0 });
    while (b <= lastStepBlock) {
      if (Date.now() > deadline) throw new Error("no new block within 15 s (is interval mining on?)");
      await pause(100);
      b = await client.getBlockNumber({ cacheTime: 0 });
    }
    lastStepBlock = b;
    await dry.tick();
    await live.tick();
    return b;
  }

  beforeAll(async () => {
    // Item 1: anvil and forge must exist; a fresh loopback anvil on a free port.
    const missing = ["anvil", "forge"].filter((c) => !onPath(c));
    if (missing.length > 0) {
      throw new Error(`BW_ANVIL_E2E=1 but ${missing.join(" and ")} not on PATH: install Foundry (https://book.getfoundry.sh) first`);
    }
    const port = await freePort();
    rpc = `http://127.0.0.1:${port}`;
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(rpc)) throw new Error("REFUSED: the RPC must be loopback");
    anvil = spawn("anvil", ["--disable-code-size-limit", "--host", "127.0.0.1", "--port", String(port)], { stdio: "ignore" });

    client = createPublicClient({ chain: foundry, transport: http(rpc), pollingInterval: 100 });
    const ready = Date.now() + 30_000;
    for (;;) {
      try {
        if ((await client.getChainId()) === 31337) break;
      } catch {
        // not listening yet
      }
      if (Date.now() > ready) throw new Error("anvil did not answer within 30 s");
      await pause(200);
    }
    expect(await client.getBlockNumber()).toBe(0n); // fresh chain, as local-dryrun.sh requires

    // Item 2: deploy as local-dryrun.sh steps 1-3, DOT only (SNAPSHOT noEpoch hook, fieldMask 4).
    rmSync(DEPLOYMENTS, { force: true });
    forgeScript(rpc, "script/LocalBootstrap.s.sol", {}, true);
    forgeScript(rpc, "script/DeployReplays.s.sol", {}, true);
    forgeScript(rpc, "script/MineHookSalt.s.sol", { REPLAY: "DOT" }, false);
    const deployOut = forgeScript(rpc, "script/DeployHook.s.sol", { REPLAY: "DOT" }, true);
    forgeScript(rpc, "script/CreateTwinPools.s.sol", { REPLAY: "DOT" }, true);
    hook = dep("hookDOT");
    token = dep("replayDOT");

    // Item 3: the filled spec, built like ReplayScriptBase._spec, must hash to hook.specHash().
    const cap = /velocityCap \(raw\)\s*:\s*(\d+)/.exec(deployOut)?.[1];
    if (cap === undefined) throw new Error("DeployHook did not print velocityCap (raw)");
    const code = await client.getCode({ address: token });
    if (code === undefined || code === "0x") throw new Error("ReplayDOT has no code");
    const cfg = JSON.parse(readFileSync(resolve(CONTRACTS, "config/dot.json"), "utf8")) as {
      spec: Record<string, unknown>;
      variants: { noEpoch: { fieldMask: string } };
    };
    ks = parseKeeperSpec({
      spec: {
        ...cfg.spec,
        chainId: "31337",
        token,
        pinnedCodehashes: [keccak256(code), ZERO32, ZERO32],
        velocityCap: cap,
        fieldMask: cfg.variants.noEpoch.fieldMask,
      },
    });
    await verifySpecOnChain(client, hook, ks); // throws SpecMismatchError on any difference
    expect(await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "specHash" })).toBe(ks.specHash);
    expect(ks.mode).toBe("SNAPSHOT");

    // Item 4: interval mining, so blocks advance without the keeper.
    await client.request({ method: "evm_setAutomine", params: [false] } as never);
    await client.request({ method: "evm_setIntervalMining", params: [1] } as never);

    // Item 5: a live keeper (unlocked #1) and a dry-run keeper (#2), in-process.
    const wallet = createWalletClient({ account: KEEPER_LIVE, chain: foundry, transport: http(rpc) });
    const signer: Signer = {
      address: KEEPER_LIVE,
      send: async (tx) => (await wallet.sendTransaction({ ...tx, account: KEEPER_LIVE, chain: foundry })) as Hash32,
    };
    const common = { client, hook, spec: ks, f7Watch: true } as const;
    live = createKeeper({ ...common, logger: liveLog.logger, sender: createSender({ client, hook, mode: { kind: "live", signer }, receiptTimeoutMs: 30_000 }) });
    dry = createKeeper({ ...common, logger: dryLog.logger, sender: createSender({ client, hook, mode: { kind: "dry-run", from: KEEPER_DRY } }) });
    nonceLive0 = await nonceOf(KEEPER_LIVE);
    nonceDry0 = await nonceOf(KEEPER_DRY);
  }, 1_200_000);

  afterAll(() => {
    // Item 10: teardown.
    anvil?.kill();
    rmSync(DEPLOYMENTS, { force: true });
  });

  test("item 6: baseline: 3 blocks of `none: in sync`, no transaction from the live keeper", async () => {
    for (let i = 0; i < 3; i++) await step();
    expect(liveLog.lines.length).toBeGreaterThanOrEqual(3);
    for (const l of liveLog.lines) expect([l.action, l.reason, l.state]).toEqual(["none", "in sync", "ACTIVE"]);
    expect(await nonceOf(KEEPER_LIVE)).toBe(nonceLive0);
  }, 60_000);

  test("items 7-8: an admin grant with no manifest is quarantined by the keeper's poke within 2 blocks", async () => {
    const admin = createWalletClient({ account: DEPLOYER, chain: foundry, transport: http(rpc) });
    const driftTx = await admin.writeContract({ address: token, abi: tokenAbi, functionName: "grantRole", args: [DEFAULT_ADMIN_ROLE, DEAD], account: DEPLOYER, chain: foundry });

    const mark = liveLog.lines.length;
    let minedPoke: KeeperLogLine | undefined;
    for (let i = 0; i < 10 && minedPoke === undefined; i++) {
      await step();
      if (driftBlock === 0n) {
        const r = await client.getTransactionReceipt({ hash: driftTx }).catch(() => null);
        if (r !== null) {
          expect(r.status).toBe("success");
          driftBlock = r.blockNumber;
        }
      }
      minedPoke = liveLog.lines.slice(mark).find((l) => l.action === "poke" && l.txHash !== null);
    }
    expect(driftBlock).toBeGreaterThan(0n);
    expect(minedPoke, "the live keeper logged a mined poke").toBeDefined();
    const pokeHash = minedPoke?.txHash as Hash32;

    const logs = await client.getContractEvents({ address: hook, abi: breakwaterHookAbi, eventName: "Quarantined", fromBlock: driftBlock, toBlock: "latest" });
    expect(logs).toHaveLength(1);
    const q = logs[0]!;
    expect((q.args.caller as string).toLowerCase()).toBe(KEEPER_LIVE);
    expect(q.args.field).toBe(1); // ADMIN_SET
    expect(q.blockNumber).toBeLessThanOrEqual(driftBlock + 2n);
    expect(q.transactionHash).toBe(pokeHash);
    console.log(`[e2e] drift mined in block ${driftBlock}; Quarantined(caller #1, field 1) in block ${q.blockNumber}; poke tx ${pokeHash}`);

    expect(await stateOf()).toBe("QUARANTINED");
    expect(await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "isQuarantined" })).toBe(true);

    // Exactly one poke: a few more blocks, still one transaction from #1 (QUARANTINED in SNAPSHOT is rule Q2: none).
    for (let i = 0; i < 3; i++) await step();
    expect(await nonceOf(KEEPER_LIVE)).toBe(nonceLive0 + 1);
    expect(liveLog.lines.filter((l) => l.txHash !== null)).toHaveLength(1);

    // The dry-run keeper saw the same drift, said what it would send, and signed nothing.
    // The dry-run line carries the exact calldata a live run would sign: "would send poke() to <hook> calldata 0x…: <decide reason>".
    const wouldSend = new RegExp(`^would send poke\\(\\) to ${hook} calldata 0x[0-9a-f]+: unannounced drift live `, "i");
    expect(dryLog.lines.some((l) => l.action === "poke" && l.txHash === null && wouldSend.test(l.reason))).toBe(true);
    expect(dryLog.lines.every((l) => l.txHash === null)).toBe(true);
    expect(await nonceOf(KEEPER_DRY)).toBe(nonceDry0);
    for (const l of [...liveLog.lines, ...dryLog.lines]) console.log(`[e2e] ${JSON.stringify(l)}`);
  }, 120_000);

  test("item 9 (tail): after Q the keeper pokes the pool to EXIT_ONLY, then logs only `none: exit-only`", async () => {
    await client.request({ method: "evm_increaseTime", params: [Number(ks.timings.Q)] } as never);
    for (let i = 0; i < 10 && (await stateOf()) !== "EXIT_ONLY"; i++) await step();
    expect(await stateOf()).toBe("EXIT_ONLY");
    const exits = await client.getContractEvents({ address: hook, abi: breakwaterHookAbi, eventName: "ExitOnly", fromBlock: driftBlock, toBlock: "latest" });
    expect(exits).toHaveLength(1);
    expect((exits[0]!.args.caller as string).toLowerCase()).toBe(KEEPER_LIVE);

    const mark = liveLog.lines.length;
    for (let i = 0; i < 3; i++) await step();
    const after = liveLog.lines.slice(mark).filter((l) => l.txHash === null);
    expect(after.length).toBeGreaterThanOrEqual(2);
    for (const l of after.slice(-2)) expect([l.action, l.reason, l.state]).toEqual(["none", "exit-only (absorbing): poke is a no-op (L239)", "EXIT_ONLY"]);
    expect(await nonceOf(KEEPER_LIVE)).toBe(nonceLive0 + 2);
  }, 120_000);
});
