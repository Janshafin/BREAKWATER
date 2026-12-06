/**
 * The LP exit agent loop. Each tick evaluates the newest block B once:
 *
 *   1. hook `status().state` and the agent's position (owner, pool key, ticks, liquidity) at B; the position must be
 *      in the configured pool (same hook), and in live mode the signer must own it;
 *   2. `decideExit(state, liquidity, policy)` (policy.ts);
 *   3. on "exit": the pool's slot0 at B, minimum amounts with the SDK (`burnAmountsWithSlippage`), the unlockData
 *      (encode.ts: DECREASE_LIQUIDITY + TAKE_PAIR, or BURN_POSITION + TAKE_PAIR, to the owner), and
 *      `modifyLiquidities(unlockData, now + deadline)`;
 *   4. simulate it from the owner; dry-run logs `would send …` with the exact `to` and `calldata`; live sends and
 *      waits for the receipt.
 *
 * One JSON line per evaluated block. A tick that fails (an RPC error) logs nothing, reports `describeError` and is
 * retried at the next interval. After a mined exit the position's liquidity is 0, so later ticks are `none`.
 */
import type { State } from "@breakwater/mock-chain";
import type { Hex } from "viem";
import type { Address } from "./addresses.ts";
import { burnAmounts } from "./amounts.ts";
import type { PoolConfig } from "./config.ts";
import { encodeExit, modifyLiquiditiesCalldata, type ExitMode } from "./encode.ts";
import type { LpLogLine, LpLogger } from "./log.ts";
import { decideExit, type ExitPolicy } from "./policy.ts";
import { PositionRefused, readHookState, readPoolState, readPosition } from "./position.ts";
import { describeError, sendAndWait, simulate, type SendMode, type TxClient } from "./tx.ts";

export interface LpAgentOptions {
  client: TxClient;
  cfg: PoolConfig;
  tokenId: bigint;
  policy: ExitPolicy;
  exitMode: ExitMode;
  slippageBps: number;
  send: SendMode;
  logger: LpLogger;
  /** Seconds added to the block timestamp for the `modifyLiquidities` deadline. Default 600. */
  deadlineSecs?: bigint;
  onError?: (short: string) => void;
}

export type LpTick =
  | { kind: "idle"; block: bigint }
  | { kind: "evaluated"; block: bigint; state: State; action: "exit" | "none"; line: LpLogLine; calldata: Hex | null; txHash: Hex | null }
  | { kind: "error"; error: string };

export interface LpAgent {
  tick(): Promise<LpTick>;
  run(o: { intervalMs: number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal; maxTicks?: number }): Promise<void>;
}

export function createLpAgent(o: LpAgentOptions): LpAgent {
  let lastBlock: bigint | null = null;
  const deadlineSecs = o.deadlineSecs ?? 600n;

  async function tick(): Promise<LpTick> {
    try {
      const block = await o.client.getBlockNumber();
      if (lastBlock !== null && block <= lastBlock) return { kind: "idle", block };
      const [{ timestamp: now }, state] = await Promise.all([o.client.getBlock({ blockNumber: block }), readHookState(o.client, o.cfg.hook, block)]);
      const done = (action: "exit" | "none", reason: string, calldata: Hex | null, txHash: Hex | null): LpTick => {
        lastBlock = block;
        const to = calldata === null ? null : o.cfg.positionManager;
        const line = o.logger.log({ now, block, state, action, reason, to, calldata, txHash });
        return { kind: "evaluated", block, state, action, line, calldata, txHash };
      };

      let pos;
      try {
        pos = await readPosition(o.client, o.cfg, o.tokenId, block);
      } catch (err) {
        if (err instanceof PositionRefused) return done("none", `refused: ${err.message}`, null, null);
        throw err;
      }
      if (o.send.kind === "live" && o.send.signer.address !== pos.owner) {
        return done("none", `refused: position ${o.tokenId} is owned by ${pos.owner}, not the signer ${o.send.signer.address}`, null, null);
      }

      const d = decideExit(state, pos.liquidity, o.policy);
      if (d.action === "none") return done("none", d.reason, null, null);

      const pool = await readPoolState(o.client, o.cfg, block);
      const amounts = burnAmounts(pool, pos.tickLower, pos.tickUpper, pos.liquidity, o.slippageBps);
      const unlock = encodeExit({
        mode: o.exitMode,
        tokenId: pos.tokenId,
        liquidity: pos.liquidity,
        amount0Min: amounts.amount0Min,
        amount1Min: amounts.amount1Min,
        currency0: pos.poolKey.currency0,
        currency1: pos.poolKey.currency1,
        recipient: pos.owner,
      });
      const data = modifyLiquiditiesCalldata(unlock, now + deadlineSecs);
      const pm: Address = o.cfg.positionManager;
      const what = `${o.exitMode === "decrease" ? "DECREASE_LIQUIDITY+TAKE_PAIR" : "BURN_POSITION+TAKE_PAIR"} of position ${pos.tokenId} (liquidity ${pos.liquidity}; expect ${amounts.amount0}/${amounts.amount1}, min ${amounts.amount0Min}/${amounts.amount1Min})`;

      const sim = await simulate(o.client, pos.owner, pm, data);
      if (!sim.ok) return done("none", `${d.reason}; skip: simulate reverted ${sim.error}`, data, null);
      if (o.send.kind === "dry-run") return done("exit", `would send modifyLiquidities to ${pm} (calldata in the line): ${what}; ${d.reason}`, data, null);

      const sent = await sendAndWait(o.client, o.send.signer, pm, data);
      const ok = sent.receipt.status === "success";
      return done(ok ? "exit" : "none", `${ok ? "mined" : "reverted on chain"} in block ${sent.receipt.blockNumber}: ${what}; ${d.reason}`, data, sent.hash);
    } catch (err) {
      const error = describeError(err);
      o.onError?.(error);
      return { kind: "error", error };
    }
  }

  return {
    tick,
    async run(r): Promise<void> {
      const stopped = (): boolean => r.signal?.aborted === true;
      for (let n = 1; !stopped(); n += 1) {
        await tick();
        if ((r.maxTicks !== undefined && n >= r.maxTicks) || stopped()) return;
        await r.sleep(r.intervalMs);
      }
    },
  };
}
