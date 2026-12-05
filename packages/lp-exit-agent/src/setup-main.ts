/**
 * lp-setup: mint an agent-owned v4 position in the protected pool while the hook is ACTIVE (setup.ts).
 * Dry-run by default: prints and simulates the plan. Live needs BOTH LP_PK and --yes-live (cli-common.ts).
 *
 *   lp-setup --config <pool.json> --amount0 <raw> --amount1 <raw> [--owner <addr>] [--tick-lower N --tick-upper N]
 *            [--slippage-bps N] [--rpc URL] [--dry-run | --yes-live]
 *
 * --owner is the LP wallet for a dry-run (no key needed); live, the owner is LP_PK's address (--owner must match).
 * The LP wallet must already hold the tokens: transfer them from the deployer, never mint (F7).
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { getAddress, isAddress } from "viem";
import type { Address } from "./addresses.ts";
import { EXIT, gateKey, gateRpc, realDeps, takeKey, type Deps, type Io } from "./cli-common.ts";
import { ConfigError, loadConfig, type PoolConfig } from "./config.ts";
import { createLpLogger } from "./log.ts";
import { planSetup, runSetup } from "./setup.ts";
import { describeError } from "./tx.ts";

export const SETUP_USAGE = [
  "usage:",
  "  lp-setup --config <pool.json> --amount0 <raw> --amount1 <raw> [--owner <addr>] [--tick-lower N --tick-upper N]",
  "           [--slippage-bps N] [--rpc URL] [--dry-run | --yes-live]",
  "",
  "Dry-run is the default. Live needs BOTH LP_PK and --yes-live. The LP wallet must already hold the tokens:",
  "transfer them from the deployer, never mint (a mint of the protected token counts toward the F7 cap).",
].join("\n");

export async function setupMain(argv: readonly string[], env: Record<string, string | undefined>, io: Io, deps: Deps): Promise<number> {
  const key = takeKey(env);
  let v: Record<string, string | boolean | undefined>;
  try {
    v = parseArgs({
      args: [...argv],
      options: {
        help: { type: "boolean", short: "h" },
        config: { type: "string" },
        amount0: { type: "string" },
        amount1: { type: "string" },
        owner: { type: "string" },
        "tick-lower": { type: "string" },
        "tick-upper": { type: "string" },
        "slippage-bps": { type: "string" },
        rpc: { type: "string" },
        "dry-run": { type: "boolean" },
        "yes-live": { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }).values as Record<string, string | boolean | undefined>;
  } catch {
    io.err("lp-setup: unknown option, unexpected argument, or an option missing its value");
    io.err(SETUP_USAGE);
    return EXIT.USAGE;
  }
  if (v.help === true) {
    io.out(SETUP_USAGE);
    return EXIT.OK;
  }
  const str = (k: string): string | undefined => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const usage = (m: string): number => {
    io.err(`lp-setup: ${m}`);
    io.err(SETUP_USAGE);
    return EXIT.USAGE;
  };
  const config = str("config");
  if (config === undefined) return usage("--config is required");
  const a0 = str("amount0");
  const a1 = str("amount1");
  if (a0 === undefined || a1 === undefined || !/^[0-9]{1,40}$/.test(a0) || !/^[0-9]{1,40}$/.test(a1)) return usage("--amount0 and --amount1 must be raw decimal amounts");
  if (v["dry-run"] === true && v["yes-live"] === true) return usage("--dry-run and --yes-live cannot be combined");
  const tl = str("tick-lower");
  const tu = str("tick-upper");
  if ((tl === undefined) !== (tu === undefined)) return usage("give both --tick-lower and --tick-upper, or neither");
  if (tl !== undefined && (!/^-?[0-9]{1,7}$/.test(tl) || !/^-?[0-9]{1,7}$/.test(tu as string))) return usage("ticks must be integers");
  const bps = str("slippage-bps") ?? "100";
  if (!/^[0-9]{1,5}$/.test(bps) || Number(bps) > 10_000) return usage("--slippage-bps must be 0..10000");
  const ownerFlag = str("owner");
  if (ownerFlag !== undefined && !isAddress(ownerFlag, { strict: false })) return usage("--owner is not an address");
  const yesLive = v["yes-live"] === true;

  let cfg: PoolConfig;
  try {
    cfg = loadConfig(config);
  } catch (err) {
    io.err(`lp-setup: ${err instanceof ConfigError ? err.message : "config refused"}`);
    return EXIT.REFUSED;
  }
  const kg = gateKey(key, yesLive);
  if (!kg.ok) {
    io.err(`lp-setup: ${kg.message}`);
    return EXIT.REFUSED;
  }
  if (kg.warn !== null) io.err(`lp-setup: ${kg.warn}`);
  const rg = gateRpc(str("rpc") ?? null, env);
  if (!rg.ok) return usage(rg.message);
  const logger = createLpLogger((s) => io.out(s.replace(/\n$/, "")));
  if (key !== undefined && key.length >= 16) logger.addSecret(key);

  try {
    const client = deps.makeClient(rg.rpc);
    const chainId = await client.getChainId();
    if (chainId !== cfg.chainId) {
      io.err(`lp-setup: chain id ${chainId} is not the config's ${cfg.chainId}; nothing was sent`);
      return EXIT.REFUSED;
    }
    const signer = kg.liveKey !== null ? deps.makeSigner(kg.liveKey, rg.rpc, chainId) : null;
    let owner: Address;
    if (signer !== null) {
      if (ownerFlag !== undefined && getAddress(ownerFlag) !== signer.address) {
        io.err("lp-setup: --owner is not LP_PK's address; nothing was sent");
        return EXIT.REFUSED;
      }
      owner = signer.address;
    } else {
      if (ownerFlag === undefined) return usage("a dry-run needs --owner <LP wallet address>");
      owner = getAddress(ownerFlag);
    }
    const plan = await planSetup(client, {
      cfg,
      owner,
      amount0: BigInt(a0),
      amount1: BigInt(a1),
      ...(tl === undefined ? {} : { tickLower: Number(tl), tickUpper: Number(tu) }),
      slippageBps: Number(bps),
    });
    const r = await runSetup(client, plan, owner, signer !== null ? { kind: "live", signer } : { kind: "dry-run" }, logger);
    if (!r.ok) {
      io.err(`lp-setup: ${r.reason}`);
      return EXIT.REFUSED;
    }
    io.err(signer !== null ? `lp-setup: minted position ${r.tokenId === null ? "(token id unconfirmed)" : r.tokenId} for ${owner}` : `lp-setup: dry-run; nothing was sent`);
    return EXIT.OK;
  } catch (err) {
    io.err(`lp-setup: failed: ${describeError(err)}`);
    return EXIT.REFUSED;
  }
}

export async function runSetupCli(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  process.exitCode = await setupMain(argv, process.env, { out: (s) => void process.stdout.write(`${s}\n`), err: (s) => void process.stderr.write(`${s}\n`) }, realDeps());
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

if (isEntry()) await runSetupCli();
