/**
 * keeper: the Breakwater keeper CLI (the approved D3 plan, step 9). Deterministic, no LLM.
 *
 *   keeper --hook <addr> --spec <filled-spec.json> [--rpc URL] [--interval ms] [--f7-watch on|off]
 *          [--dry-run | --yes-live] [--once] [--log <file>]
 *
 * Safety rules, in the order they are applied (no RPC call happens before 1–4):
 *   1. argv is parsed strictly; no error message ever echoes an argv value.
 *   2. The spec file is read and checked offline (`spec.ts`).
 *   3. `KEEPER_PK` is read from the environment exactly once and deleted from it, whatever the mode.
 *      Live sending needs BOTH `KEEPER_PK` and `--yes-live`; `--yes-live` without the key is refused, and the key
 *      without the flag is ignored (dry-run, the default). There is no flag that takes a key.
 *   4. The RPC URL comes from `--rpc` or `KEEPER_RPC_URL`, must be http(s), and is never printed: errors are reduced
 *      to `shortError` (decoded revert name or error class).
 *   5. The chain must be 31337 (local anvil) or 11155111 (Sepolia); then the spec is checked against the hook.
 *   6. The key is registered with the logger for redaction and only ever passed to the signer adapter.
 *
 * Exit codes: 0 ok, 1 refused or runtime error, 2 usage error.
 */
import { appendFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createPublicClient, createWalletClient, http, isAddress, type Chain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry, sepolia } from "viem/chains";
import { createLogger } from "./log.ts";
import { createKeeper, type KeeperClient } from "./loop.ts";
import { shortError } from "./revert.ts";
import { createSender, type Signer } from "./sender.ts";
import { loadSpecFile, verifySpecOnChain, type KeeperSpec, type SpecReadClient } from "./spec.ts";
import type { Hash32 } from "./types.ts";

export const EXIT = { OK: 0, REFUSED: 1, USAGE: 2 } as const;

export const USAGE = [
  "usage:",
  "  keeper --hook <addr> --spec <filled-spec.json> [--rpc URL] [--interval ms] [--f7-watch on|off]",
  "         [--dry-run | --yes-live] [--once] [--log <file>]",
  "  keeper --help",
  "",
  "Dry-run is the default: nothing is signed. Live sending needs BOTH the KEEPER_PK environment variable and",
  "--yes-live. The RPC URL comes from --rpc or KEEPER_RPC_URL and is never printed. Chains: 31337, 11155111.",
  "exit codes: 0 ok, 1 refused or runtime error, 2 usage error",
].join("\n");

export const ALLOWED_CHAINS: Readonly<Record<number, Chain>> = { 31337: foundry, 11155111: sepolia };

export interface Io {
  out(s: string): void;
  err(s: string): void;
}

/** Everything the CLI needs from a chain client (a viem PublicClient provides it; see test/client.types.test.ts). */
export interface CliClient extends KeeperClient, SpecReadClient {
  getChainId(): Promise<number>;
}

/** Injected so the tests run with no network and no real key. */
export interface Deps {
  makeClient(rpc: string): CliClient;
  makeSigner(key: `0x${string}`, rpc: string, chainId: number): Signer;
  /** Appends one chunk to the `--log` file. */
  appendLog(path: string, chunk: string): void;
  sleep(ms: number): Promise<void>;
  signal?: AbortSignal;
}

export interface Options {
  hook: `0x${string}`;
  spec: string;
  rpcFlag: string | null;
  intervalMs: number;
  f7Watch: boolean;
  yesLive: boolean;
  once: boolean;
  log: string | null;
}

export type ParseResult = { kind: "run"; options: Options } | { kind: "help" } | { kind: "usage"; message: string };

const usage = (message: string): ParseResult => ({ kind: "usage", message });

/** Parses argv (without node and the script). Never throws; never puts an argv value into a message. */
export function parseOptions(argv: readonly string[]): ParseResult {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        help: { type: "boolean", short: "h" },
        hook: { type: "string" },
        spec: { type: "string" },
        rpc: { type: "string" },
        interval: { type: "string" },
        "f7-watch": { type: "string" },
        "dry-run": { type: "boolean" },
        "yes-live": { type: "boolean" },
        once: { type: "boolean" },
        log: { type: "string" },
      },
      strict: true,
      allowPositionals: false,
      tokens: true,
    });
  } catch {
    // Node's own messages quote the offending argument, which may be a secret: replace them.
    return usage("unknown option, unexpected argument, or an option missing its value");
  }
  const { values, tokens } = parsed;
  if (values.help === true) return { kind: "help" };
  const seen = new Set<string>();
  for (const t of tokens ?? []) {
    if (t.kind !== "option") continue;
    if (seen.has(t.name)) return usage("an option is given more than once");
    seen.add(t.name);
  }
  const str = (k: string): string | undefined => (typeof values[k] === "string" ? (values[k] as string) : undefined);

  const hook = str("hook");
  if (hook === undefined || hook === "") return usage("--hook <addr> is required");
  if (!isAddress(hook, { strict: false })) return usage("--hook is not a 20-byte address");
  const spec = str("spec");
  if (spec === undefined || spec === "") return usage("--spec <filled-spec.json> is required");
  if (values["dry-run"] === true && values["yes-live"] === true) return usage("--dry-run and --yes-live cannot be combined");

  let intervalMs = 1000;
  const interval = str("interval");
  if (interval !== undefined) {
    if (!/^[0-9]{1,7}$/.test(interval) || Number(interval) < 100) return usage("--interval must be a whole number of milliseconds, at least 100");
    intervalMs = Number(interval);
  }
  const f7 = str("f7-watch") ?? "on";
  if (f7 !== "on" && f7 !== "off") return usage("--f7-watch must be on or off");
  const log = str("log");
  if (log === "") return usage("--log needs a file path");

  return {
    kind: "run",
    options: {
      hook: hook.toLowerCase() as `0x${string}`,
      spec,
      rpcFlag: str("rpc") ?? null,
      intervalMs,
      f7Watch: f7 === "on",
      yesLive: values["yes-live"] === true,
      once: values.once === true,
      log: log ?? null,
    },
  };
}

const KEY_RE = /^0x[0-9a-fA-F]{64}$/;

/** Reads `KEEPER_PK` exactly once and deletes it from `env`, whatever its value or the mode. */
export function takeKey(env: Record<string, string | undefined>): string | undefined {
  const key = env.KEEPER_PK;
  delete env.KEEPER_PK;
  return key;
}

/** Runs one keeper invocation and returns its exit code. */
export async function main(argv: readonly string[], env: Record<string, string | undefined>, io: Io, deps: Deps): Promise<number> {
  const key = takeKey(env); // step 3 first of all: the key leaves the environment even on a usage error
  const p = parseOptions(argv);
  if (p.kind === "usage") {
    io.err(`keeper: ${p.message}`);
    io.err(USAGE);
    return EXIT.USAGE;
  }
  if (p.kind === "help") {
    io.out(USAGE);
    return EXIT.OK;
  }
  const o = p.options;

  let ks: KeeperSpec;
  try {
    ks = loadSpecFile(o.spec);
  } catch (err) {
    io.err(`keeper: ${err instanceof Error ? err.message : "spec file refused"}`);
    return EXIT.REFUSED;
  }

  if (o.yesLive && (key === undefined || key === "")) {
    io.err("keeper: --yes-live needs the KEEPER_PK environment variable; nothing was sent");
    return EXIT.REFUSED;
  }
  if (!o.yesLive && key !== undefined && key !== "") io.err("keeper: KEEPER_PK is set but --yes-live is not: dry-run, the key is not used");
  const liveKey = o.yesLive ? key : undefined;
  if (liveKey !== undefined && !KEY_RE.test(liveKey)) {
    io.err("keeper: KEEPER_PK is not a 0x-prefixed 32-byte hex key; nothing was sent");
    return EXIT.REFUSED;
  }

  const rpc = o.rpcFlag ?? env.KEEPER_RPC_URL;
  if (rpc === undefined || rpc === "") {
    io.err("keeper: no RPC: pass --rpc or set KEEPER_RPC_URL");
    return EXIT.USAGE;
  }
  if (!/^https?:\/\//i.test(rpc)) {
    io.err("keeper: the RPC must be an http(s) URL (HTTP polling only)");
    return EXIT.USAGE;
  }

  const write = o.log === null ? (s: string) => io.out(s.replace(/\n$/, "")) : (s: string) => deps.appendLog(o.log as string, s);
  const logger = createLogger(write);
  if (key !== undefined && key.length >= 16) logger.addSecret(key); // redacted even in dry-run, where it is not used

  try {
    const client = deps.makeClient(rpc);
    const chainId = await client.getChainId();
    if (ALLOWED_CHAINS[chainId] === undefined) {
      io.err(`keeper: chain id ${chainId} is not allowed (31337, 11155111); nothing was sent`);
      return EXIT.REFUSED;
    }
    await verifySpecOnChain(client, o.hook, ks);

    const signer = liveKey !== undefined ? deps.makeSigner(liveKey as `0x${string}`, rpc, chainId) : null;
    const sender = createSender({ client, hook: o.hook, mode: signer !== null ? { kind: "live", signer } : { kind: "dry-run" } });
    const keeper = createKeeper({
      client,
      hook: o.hook,
      spec: ks,
      f7Watch: o.f7Watch,
      sender,
      logger,
      onError: (e) => io.err(`keeper: tick failed: ${e}`),
    });
    io.err(
      `keeper: ${signer !== null ? `LIVE as ${signer.address}` : "dry-run"}, chain ${chainId}, hook ${o.hook}, ${ks.mode}, F7 watch ${o.f7Watch ? "on" : "off"}${o.once ? ", once" : ""}`,
    );

    if (o.once) {
      const r = await keeper.tick();
      await keeper.settle();
      return r.kind === "error" ? EXIT.REFUSED : EXIT.OK;
    }
    await keeper.run({ intervalMs: o.intervalMs, sleep: deps.sleep, ...(deps.signal === undefined ? {} : { signal: deps.signal }) });
    await keeper.settle();
    return EXIT.OK;
  } catch (err) {
    io.err(`keeper: ${err instanceof Error && err.name === "SpecMismatchError" ? err.message : `failed: ${shortError(err)}`}`);
    return EXIT.REFUSED;
  }
}

/** The real dependencies: viem over HTTP, a local-account wallet, an append-only log file. */
export function realDeps(signal?: AbortSignal): Deps {
  return {
    // cacheTime 0: viem otherwise caches eth_blockNumber for 4 s and a tick would re-read a stale head.
    makeClient: (rpc) => createPublicClient({ transport: http(rpc), cacheTime: 0 }),
    makeSigner(key, rpc, chainId): Signer {
      const account = privateKeyToAccount(key);
      const chain = ALLOWED_CHAINS[chainId];
      const wallet = createWalletClient({ account, chain, transport: http(rpc) });
      return {
        address: account.address.toLowerCase() as `0x${string}`,
        send: async (tx) => (await wallet.sendTransaction({ ...tx, account, chain })) as Hash32,
      };
    },
    appendLog: (path, chunk) => appendFileSync(path, chunk, "utf8"),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...(signal === undefined ? {} : { signal }),
  };
}

/** Process entry: real deps, Ctrl-C stops after the current tick. */
export async function run(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const ac = new AbortController();
  process.once("SIGINT", () => ac.abort());
  process.exitCode = await main(argv, process.env, { out: (s) => void process.stdout.write(`${s}\n`), err: (s) => void process.stderr.write(`${s}\n`) }, realDeps(ac.signal));
}

function isEntry(): boolean {
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return realpathSync(resolve(script)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) await run();
