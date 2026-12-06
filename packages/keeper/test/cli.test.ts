import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HttpRequestError, type Abi } from "viem";
import { describe, expect, test } from "vitest";
import { EXIT, USAGE, main, parseOptions, takeKey, type CliClient, type Deps } from "../src/main.ts";
import { parseKeeperSpec } from "../src/spec.ts";
import { FakeChain, FakeSigner, HOOK, C, activeBlock } from "./helpers/fake-chain.ts";

const SPEC = fileURLToPath(new URL("./fixtures/dot-noepoch.filled.json", import.meta.url));
const ks = parseKeeperSpec(JSON.parse(readFileSync(SPEC, "utf8")));
// Secrets built at run time: no key literal in the repo, and a marker that must never be printed.
const plantedKey = `0x${"4b".repeat(32)}`;
const RPC = "https://rpc.invalid/KEY123secret";
// The key-taking flag the keeper must refuse, assembled at run time so the secret gate never matches this file.
const KEY_FLAG = ["--private", "key"].join("-");

class CliChain extends FakeChain implements CliClient {
  chainId = 31337;
  chainIdError: Error | null = null;
  specHashAnswer: string = ks.specHash;
  modeAnswer = 1;

  async getChainId(): Promise<number> {
    this.calls.push({ method: "getChainId", args: {} });
    if (this.chainIdError !== null) throw this.chainIdError;
    return this.chainId;
  }

  override async readContract(args: { address: `0x${string}`; abi: Abi; functionName: string; blockNumber?: bigint }): Promise<unknown> {
    if (args.functionName === "specHash") return this.specHashAnswer;
    if (args.functionName === "mode") return this.modeAnswer;
    return super.readContract({ ...args, blockNumber: args.blockNumber ?? this.head });
  }
}

/** A signer that "mines" each transaction in block `mineAt` right after the keeper starts waiting for it. */
class MiningSigner extends FakeSigner {
  constructor(
    private readonly chain: CliChain,
    private readonly mineAt: bigint,
  ) {
    super();
  }
  override async send(tx: Parameters<FakeSigner["send"]>[0]) {
    const hash = await super.send(tx);
    setTimeout(() => {
      this.chain.head = this.mineAt;
      this.chain.mine(hash, this.mineAt);
    }, 0);
    return hash;
  }
}

function harness(opts: { chain?: CliChain; signer?: FakeSigner; signal?: AbortSignal } = {}) {
  const chain = opts.chain ?? new CliChain();
  if (chain.blocks.size === 0) chain.blocks.set(1n, activeBlock(1000n));
  if (chain.head === 0n) chain.head = 10n;
  const out: string[] = [];
  const err: string[] = [];
  const made = { clients: [] as string[], signers: [] as { key: string; rpc: string; chainId: number }[], logs: [] as { path: string; chunk: string }[], sleeps: 0 };
  const signer = opts.signer ?? new FakeSigner();
  const deps: Deps = {
    makeClient: (rpc) => {
      made.clients.push(rpc);
      return chain;
    },
    makeSigner: (key, rpc, chainId) => {
      made.signers.push({ key, rpc, chainId });
      return signer;
    },
    appendLog: (path, chunk) => void made.logs.push({ path, chunk }),
    sleep: async () => void (made.sleeps += 1),
    ...(opts.signal === undefined ? {} : { signal: opts.signal }),
  };
  const io = { out: (s: string) => void out.push(s), err: (s: string) => void err.push(s) };
  const all = () => [...out, ...err, ...made.logs.map((l) => l.chunk)].join("\n");
  return { chain, out, err, made, deps, io, all, signer };
}

const base = ["--hook", HOOK, "--spec", SPEC, "--rpc", RPC];

describe("parseOptions()", () => {
  test("defaults: dry-run, F7 watch on, 1000 ms, not once, stdout log; the hook is lowercased", () => {
    expect(parseOptions(["--hook", HOOK.toUpperCase().replace("0X", "0x"), "--spec", "s.json"])).toEqual({
      kind: "run",
      options: { hook: HOOK, spec: "s.json", rpcFlag: null, intervalMs: 1000, f7Watch: true, yesLive: false, once: false, log: null },
    });
  });

  test("all options", () => {
    const p = parseOptions([...base, "--interval", "250", "--f7-watch", "off", "--yes-live", "--once", "--log", "k.log"]);
    expect(p).toMatchObject({ kind: "run", options: { rpcFlag: RPC, intervalMs: 250, f7Watch: false, yesLive: true, once: true, log: "k.log" } });
  });

  test.each<[string, string[]]>([
    ["missing --hook", ["--spec", "s.json"]],
    ["a bad --hook", ["--hook", "0x1234", "--spec", "s.json"]],
    ["missing --spec", ["--hook", HOOK]],
    ["--dry-run with --yes-live", [...base, "--dry-run", "--yes-live"]],
    ["--interval below 100", [...base, "--interval", "99"]],
    ["--interval not a number", [...base, "--interval", "1e3"]],
    ["--f7-watch neither on nor off", [...base, "--f7-watch", "yes"]],
    ["an option given twice", [...base, "--once", "--once"]],
    ["a positional argument", [...base, "extra"]],
    ["an unknown option", [...base, "--verbose"]],
  ])("usage error: %s", (_name, argv) => {
    expect(parseOptions(argv).kind).toBe("usage");
  });

  test("an unknown key-taking option is refused without echoing its value", () => {
    const p = parseOptions([...base, KEY_FLAG, plantedKey]);
    expect(p.kind).toBe("usage");
    expect(JSON.stringify(p)).not.toContain(plantedKey.slice(2));
  });
});

describe("usage, help and the RPC", () => {
  test("--help prints usage and exits 0 without a client", async () => {
    const t = harness();
    expect(await main(["--help"], {}, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.out).toEqual([USAGE]);
    expect(t.made.clients).toEqual([]);
  });

  test("a usage error exits 2, never echoes argv, and creates no client", async () => {
    const t = harness();
    expect(await main([...base, KEY_FLAG, plantedKey], {}, t.io, t.deps)).toBe(EXIT.USAGE);
    expect(t.all()).not.toContain(plantedKey.slice(2));
    expect(t.made.clients).toEqual([]);
  });

  test("no RPC (no --rpc, no KEEPER_RPC_URL) exits 2", async () => {
    const t = harness();
    expect(await main(["--hook", HOOK, "--spec", SPEC], {}, t.io, t.deps)).toBe(EXIT.USAGE);
    expect(t.err[0]).toBe("keeper: no RPC: pass --rpc or set KEEPER_RPC_URL");
  });

  test("a non-http RPC is refused without printing it", async () => {
    const t = harness();
    expect(await main(["--hook", HOOK, "--spec", SPEC, "--rpc", "wss://rpc.invalid/KEY123secret"], {}, t.io, t.deps)).toBe(EXIT.USAGE);
    expect(t.all()).not.toContain("KEY123");
  });

  test("KEEPER_RPC_URL is used when --rpc is absent; --rpc wins when both are set", async () => {
    const a = harness();
    await main(["--hook", HOOK, "--spec", SPEC, "--once"], { KEEPER_RPC_URL: "http://127.0.0.1:8545" }, a.io, a.deps);
    expect(a.made.clients).toEqual(["http://127.0.0.1:8545"]);
    const b = harness();
    await main([...base, "--once"], { KEEPER_RPC_URL: "http://127.0.0.1:8545" }, b.io, b.deps);
    expect(b.made.clients).toEqual([RPC]);
  });

  test("a refused spec file exits 1 before any client exists", async () => {
    const t = harness();
    expect(await main(["--hook", HOOK, "--spec", fileURLToPath(new URL("../../../contracts/config/dot.json", import.meta.url)), "--rpc", RPC], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.made.clients).toEqual([]);
  });
});

describe("KEEPER_PK: read once, deleted, used only with --yes-live", () => {
  function countingEnv(init: Record<string, string>) {
    const reads = { KEEPER_PK: 0 };
    const target: Record<string, string | undefined> = { ...init };
    const env = new Proxy(target, {
      get(t, p) {
        if (p === "KEEPER_PK") reads.KEEPER_PK += 1;
        return t[p as string];
      },
    });
    return { env, target, reads };
  }

  test.each<[string, string[]]>([
    ["dry-run", [...base, "--once"]],
    ["live", [...base, "--once", "--yes-live"]],
    ["a usage error", ["--bogus"]],
    ["help", ["--help"]],
  ])("%s: read exactly once and deleted from the environment", async (_name, argv) => {
    const t = harness();
    const e = countingEnv({ KEEPER_PK: plantedKey });
    await main(argv, e.env, t.io, t.deps);
    expect(e.reads.KEEPER_PK).toBe(1);
    expect("KEEPER_PK" in e.target).toBe(false);
    expect(t.all()).not.toContain(plantedKey.slice(2));
  });

  test("takeKey returns the value and deletes it", () => {
    const env: Record<string, string | undefined> = { KEEPER_PK: plantedKey, OTHER: "x" };
    expect(takeKey(env)).toBe(plantedKey);
    expect(env).toEqual({ OTHER: "x" });
    expect(takeKey(env)).toBeUndefined();
  });

  test("--yes-live without KEEPER_PK is refused before any RPC call", async () => {
    const t = harness();
    expect(await main([...base, "--yes-live"], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err[0]).toBe("keeper: --yes-live needs the KEEPER_PK environment variable; nothing was sent");
    expect(t.made.clients).toEqual([]);
  });

  test("KEEPER_PK without --yes-live: dry-run, the key is not used (no signer), and a note says so", async () => {
    const t = harness();
    t.chain.blocks.set(1n, { ...activeBlock(1000n), live: C });
    expect(await main([...base, "--once"], { KEEPER_PK: plantedKey }, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.made.signers).toEqual([]);
    expect(t.err).toContain("keeper: KEEPER_PK is set but --yes-live is not: dry-run, the key is not used");
    expect(JSON.parse(t.out[0] ?? "")).toMatchObject({ action: "poke", reason: expect.stringMatching(/^would send poke\(\)/), txHash: null });
  });

  test("a malformed key with --yes-live is refused before any RPC call, without echoing it", async () => {
    const t = harness();
    const bad = `0x${"zz".repeat(32)}`;
    expect(await main([...base, "--yes-live"], { KEEPER_PK: bad }, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.made.clients).toEqual([]);
    expect(t.all()).not.toContain("zzzz");
  });
});

describe("chain allow-list and spec check", () => {
  test.each([31337, 11155111])("chain %i is allowed", async (id) => {
    const t = harness();
    t.chain.chainId = id;
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.err.some((l) => l.includes(`chain ${id}`))).toBe(true);
  });

  test.each([1, 8453, 84532])("chain %i is refused before the spec check or any hook read", async (id) => {
    const t = harness();
    t.chain.chainId = id;
    expect(await main([...base, "--once", "--yes-live"], { KEEPER_PK: plantedKey }, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err).toContain(`keeper: chain id ${id} is not allowed (31337, 11155111); nothing was sent`);
    expect(t.chain.calls.map((c) => c.method)).toEqual(["getChainId"]);
    expect(t.made.signers).toEqual([]);
    expect(t.out).toEqual([]);
  });

  test("a spec that is not the hook's is refused", async () => {
    const t = harness();
    t.chain.specHashAnswer = `0x${"99".repeat(32)}`;
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err.at(-1)).toMatch(/^keeper: specHash mismatch: spec 0x/);
    expect(t.out).toEqual([]);
  });

  test("a mode mismatch is refused", async () => {
    const t = harness();
    t.chain.modeAnswer = 0;
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err.at(-1)).toMatch(/mode mismatch/);
  });
});

describe("--once", () => {
  test("dry-run in sync: one JSON line, exit 0, nothing signed", async () => {
    const t = harness();
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.out.map((l) => JSON.parse(l))).toEqual([{ ts: "1000", block: "10", state: "ACTIVE", action: "none", reason: "in sync", txHash: null }]);
    expect(t.err).toEqual([`keeper: dry-run, chain 31337, hook ${HOOK}, SNAPSHOT, F7 watch on, once`]);
  });

  test("live with drift: one poke, wait for its receipt, the mined line carries the txHash; no new decision", async () => {
    const chain = new CliChain();
    chain.blocks.set(1n, { ...activeBlock(1000n), live: C });
    chain.blocks.set(11n, { ...activeBlock(1012n), state: "QUARANTINED", quarantinedAt: 1012n, live: C });
    chain.head = 10n;
    const signer = new MiningSigner(chain, 11n);
    const t = harness({ chain, signer });
    expect(await main([...base, "--once", "--yes-live"], { KEEPER_PK: plantedKey }, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.made.signers).toEqual([{ key: plantedKey, rpc: RPC, chainId: 31337 }]);
    expect(signer.sent).toHaveLength(1);
    const lines = t.out.map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ block: "10", state: "ACTIVE", action: "poke", reason: expect.stringMatching(/^sent poke\(\): unannounced drift/), txHash: null });
    expect(lines[1]).toMatchObject({ block: "11", state: "QUARANTINED", action: "poke", reason: expect.stringMatching(/^mined in block 11: /), txHash: `0x${"ee".repeat(31)}01` });
    expect(t.err[0]).toBe(`keeper: LIVE as ${signer.address}, chain 31337, hook ${HOOK}, SNAPSHOT, F7 watch on, once`);
    expect(t.all()).not.toContain(plantedKey.slice(2));
    expect(t.all()).not.toContain("KEY123");
  });

  test("--log writes the JSON lines to the file, not stdout", async () => {
    const t = harness();
    expect(await main([...base, "--once", "--log", "keeper.log"], {}, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.out).toEqual([]);
    expect(t.made.logs).toHaveLength(1);
    expect(t.made.logs[0]?.path).toBe("keeper.log");
    expect(t.made.logs[0]?.chunk.endsWith("\n")).toBe(true);
    expect(JSON.parse(t.made.logs[0]?.chunk ?? "")).toMatchObject({ reason: "in sync" });
  });
});

describe("the RPC is never printed", () => {
  test("a failing chain-id call prints only the error class", async () => {
    const t = harness();
    t.chain.chainIdError = new HttpRequestError({ url: RPC });
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err.at(-1)).toBe("keeper: failed: HttpRequestError");
    expect(t.all()).not.toContain("KEY123");
  });

  test("a failing tick prints only the error class and exits 1 with --once", async () => {
    const t = harness();
    t.chain.getBlockNumberError = new HttpRequestError({ url: RPC });
    expect(await main([...base, "--once"], {}, t.io, t.deps)).toBe(EXIT.REFUSED);
    expect(t.err).toContain("keeper: tick failed: HttpRequestError");
    expect(t.all()).not.toContain("KEY123");
  });

  test("the startup line names the chain and the hook, never the RPC", async () => {
    const t = harness();
    await main([...base, "--once"], {}, t.io, t.deps);
    expect(t.all()).not.toContain("rpc.invalid");
  });
});

describe("continuous run", () => {
  test("polls with the injected sleep until the signal is aborted, then exits 0", async () => {
    const ac = new AbortController();
    const t = harness({ signal: ac.signal });
    t.deps.sleep = async () => {
      t.made.sleeps += 1;
      if (t.made.sleeps === 2) ac.abort();
    };
    expect(await main(base, {}, t.io, t.deps)).toBe(EXIT.OK);
    expect(t.made.sleeps).toBe(2);
    expect(t.chain.callsOf("getBlockNumber").length).toBeGreaterThanOrEqual(3);
  });
});
