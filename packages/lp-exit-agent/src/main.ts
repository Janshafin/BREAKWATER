/**
 * lp-exit-agent: watches the protected pool's hook and removes the agent-owned v4 position when the hook is
 * QUARANTINED or EXIT_ONLY (and, with --exit-on-pending, PENDING). Deterministic, no LLM. Dry-run by default.
 *
 *   lp-exit-agent --config <pool.json> --token-id <id> [--rpc URL] [--exit-mode decrease|burn] [--slippage-bps N]
 *                 [--exit-on-pending] [--interval ms] [--once] [--dry-run | --yes-live]
 *
 * Safety rules: see cli-common.ts. Exit codes: 0 ok, 1 refused or runtime error, 2 usage error.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createLpAgent } from "./agent.ts";
import { EXIT, gateKey, gateRpc, realDeps, takeKey, type Deps, type Io } from "./cli-common.ts";
import { ConfigError, loadConfig, type PoolConfig } from "./config.ts";
import type { ExitMode } from "./encode.ts";
import { createLpLogger } from "./log.ts";
import { describeError } from "./tx.ts";

export const USAGE = [
  "usage:",
  "  lp-exit-agent --config <pool.json> --token-id <id> [--rpc URL] [--exit-mode decrease|burn] [--slippage-bps N]",
  "                [--exit-on-pending] [--interval ms] [--once] [--dry-run | --yes-live]",
  "",
  "Dry-run is the default: nothing is signed. Live sending needs BOTH the LP_PK environment variable and --yes-live.",
  "The RPC URL comes from --rpc or LP_RPC_URL and is never printed.",
  "exit codes: 0 ok, 1 refused or runtime error, 2 usage error",
].join("\n");

export interface Options {
  config: string;
  tokenId: bigint;
  rpcFlag: string | null;
  exitMode: ExitMode;
  slippageBps: number;
  exitOnPending: boolean;
  intervalMs: number;
  once: boolean;
  yesLive: boolean;
}

export type ParseResult = { kind: "run"; options: Options } | { kind: "help" } | { kind: "usage"; message: string };

/** Never throws; never echoes an argv value. */
export function parseOptions(argv: readonly string[]): ParseResult {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        help: { type: "boolean", short: "h" },
        config: { type: "string" },
        "token-id": { type: "string" },
        rpc: { type: "string" },
        "exit-mode": { type: "string" },
        "slippage-bps": { type: "string" },
        "exit-on-pending": { type: "boolean" },
        interval: { type: "string" },
        once: { type: "boolean" },
        "dry-run": { type: "boolean" },
        "yes-live": { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch {
    return { kind: "usage", message: "unknown option, unexpected argument, or an option missing its value" };
  }
  const v = parsed.values as Record<string, string | boolean | undefined>;
  if (v.help === true) return { kind: "help" };
  const str = (k: string): string | undefined => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const config = str("config");
  if (config === undefined || config === "") return { kind: "usage", message: "--config <pool.json> is required" };
  const id = str("token-id");
  if (id === undefined || !/^[0-9]{1,30}$/.test(id)) return { kind: "usage", message: "--token-id must be a decimal token id" };
  if (v["dry-run"] === true && v["yes-live"] === true) return { kind: "usage", message: "--dry-run and --yes-live cannot be combined" };
  const mode = str("exit-mode") ?? "decrease";
  if (mode !== "decrease" && mode !== "burn") return { kind: "usage", message: "--exit-mode must be decrease or burn" };
  const bps = str("slippage-bps") ?? "50";
  if (!/^[0-9]{1,5}$/.test(bps) || Number(bps) > 10_000) return { kind: "usage", message: "--slippage-bps must be 0..10000" };
  const interval = str("interval") ?? "2000";
  if (!/^[0-9]{1,7}$/.test(interval) || Number(interval) < 100) return { kind: "usage", message: "--interval must be at least 100 ms" };
  return {
    kind: "run",
    options: {
      config,
      tokenId: BigInt(id),
      rpcFlag: str("rpc") ?? null,
      exitMode: mode,
      slippageBps: Number(bps),
      exitOnPending: v["exit-on-pending"] === true,
      intervalMs: Number(interval),
      once: v.once === true,
      yesLive: v["yes-live"] === true,
    },
  };
}

export async function main(argv: readonly string[], env: Record<string, string | undefined>, io: Io, deps: Deps): Promise<number> {
  const key = takeKey(env); // first of all: the key leaves the environment even on a usage error
  const p = parseOptions(argv);
  if (p.kind === "usage") {
    io.err(`lp-exit-agent: ${p.message}`);
    io.err(USAGE);
    return EXIT.USAGE;
  }
  if (p.kind === "help") {
    io.out(USAGE);
    return EXIT.OK;
  }
  const o = p.options;
  let cfg: PoolConfig;
  try {
    cfg = loadConfig(o.config);
  } catch (err) {
    io.err(`lp-exit-agent: ${err instanceof ConfigError ? err.message : "config refused"}`);
    return EXIT.REFUSED;
  }
  const kg = gateKey(key, o.yesLive);
  if (!kg.ok) {
    io.err(`lp-exit-agent: ${kg.message}`);
    return EXIT.REFUSED;
  }
  if (kg.warn !== null) io.err(`lp-exit-agent: ${kg.warn}`);
  const rg = gateRpc(o.rpcFlag, env);
  if (!rg.ok) {
    io.err(`lp-exit-agent: ${rg.message}`);
    return EXIT.USAGE;
  }
  const logger = createLpLogger((s) => io.out(s.replace(/\n$/, "")));
  if (key !== undefined && key.length >= 16) logger.addSecret(key);

  try {
    const client = deps.makeClient(rg.rpc);
    const chainId = await client.getChainId();
    if (chainId !== cfg.chainId) {
      io.err(`lp-exit-agent: chain id ${chainId} is not the config's ${cfg.chainId}; nothing was sent`);
      return EXIT.REFUSED;
    }
    const signer = kg.liveKey !== null ? deps.makeSigner(kg.liveKey, rg.rpc, chainId) : null;
    const agent = createLpAgent({
      client,
      cfg,
      tokenId: o.tokenId,
      policy: { exitOnPending: o.exitOnPending },
      exitMode: o.exitMode,
      slippageBps: o.slippageBps,
      send: signer !== null ? { kind: "live", signer } : { kind: "dry-run" },
      logger,
      onError: (e) => io.err(`lp-exit-agent: tick failed: ${e}`),
    });
    io.err(`lp-exit-agent: ${signer !== null ? `LIVE as ${signer.address}` : "dry-run"}, chain ${chainId}, hook ${cfg.hook}, position ${o.tokenId}, ${o.exitMode}${o.exitOnPending ? ", exit on PENDING" : ""}`);
    if (o.once) return (await agent.tick()).kind === "error" ? EXIT.REFUSED : EXIT.OK;
    await agent.run({ intervalMs: o.intervalMs, sleep: deps.sleep, ...(deps.signal === undefined ? {} : { signal: deps.signal }) });
    return EXIT.OK;
  } catch (err) {
    io.err(`lp-exit-agent: failed: ${describeError(err)}`);
    return EXIT.REFUSED;
  }
}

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
