/**
 * The poll loop (the approved D3 plan, "Sending" / "Polling"). HTTP polling only: `getBlockNumber` every interval.
 * A tick that sees no new block does nothing else. A tick that sees a new block B evaluates B only (blocks skipped
 * since the last tick are not evaluated one by one; their hook events are still read, from lastBlock + 1 to B):
 *
 *   1. hook events in (lastBlock, B] → `quarantineField` (the first tick looks back `lookbackBlocks`);
 *   2. the `ChainView` at B (snapshot.ts) and, in MANAGED mode, the ENS manifest at B (ens.ts, the hook's own path);
 *   3. the in-flight transaction's end, if its receipt is at or before B → one log line for it (txHash set when
 *      mined), and the F7 supply baseline moves on a mined poke (read at the receipt block);
 *   4. `decide(snapshot, ens, now, spec)` → `sender.execute` → one log line for B.
 *
 * Memory between ticks: lastBlock, quarantineField, the supply baseline and lastSent. A failing tick
 * (an RPC error) logs nothing, reports `shortError` through `onError` and does not advance lastBlock, so the next
 * tick retries. The clock is injected; no wall-clock value reaches `decide`.
 */
import type { KeeperLogLine } from "@breakwater/mock-chain";
import { decide } from "./decide.ts";
import { readEnsManifest, type EnsClient } from "./ens.ts";
import type { Logger } from "./log.ts";
import { shortError } from "./revert.ts";
import type { Sender, SendClient, Settled } from "./sender.ts";
import {
  latestQuarantineField,
  readChainView,
  DEFAULT_LOG_CHUNK_BLOCKS,
  readHookEvents,
  readSupply,
  type Address,
  type ChainView,
  type EventsClient,
  type SnapshotClient,
} from "./snapshot.ts";
import { MVP_TRIP_HASH, type KeeperSpec } from "./spec.ts";
import type { Decision, EnsManifest, LastSent, Margins, Snapshot } from "./types.ts";

/** Defaults: heartbeat sent 30 s before P lapses; reopen not sent within 24 s (two Sepolia blocks) of the deadline. */
export const DEFAULT_MARGINS: Readonly<Margins> = { heartbeatLead: 30n, deadlineMargin: 24n };
/**
 * First-tick event lookback: 300 blocks is an hour of Sepolia, four times the longest quarantine window Q in
 * contracts/config (900 s ≈ 75 blocks), so a keeper started mid-quarantine still finds the `Quarantined` event
 * (its `field` decides acceptActive, Q5). Read in DEFAULT_LOG_CHUNK_BLOCKS chunks: 30 requests at start-up.
 */
export const DEFAULT_LOOKBACK_BLOCKS = 300n;

export interface KeeperClient extends SnapshotClient, EventsClient, SendClient, EnsClient {
  getBlockNumber(): Promise<bigint>;
}

export interface KeeperOptions {
  client: KeeperClient;
  hook: Address;
  spec: KeeperSpec;
  f7Watch: boolean;
  sender: Sender;
  logger: Logger;
  margins?: Margins;
  lookbackBlocks?: bigint;
  /** Blocks per eth_getLogs request (default DEFAULT_LOG_CHUNK_BLOCKS = 10, the narrowest common RPC limit). */
  logChunkBlocks?: bigint;
  /** Receives `shortError(err)` of a failed tick (never an error message: it may contain the RPC URL). */
  onError?: (short: string) => void;
}

export interface KeeperMemory {
  lastBlock: bigint | null;
  quarantineField: number | null;
  supplyBaseline: bigint | null;
  lastSent: LastSent | null;
}

export type TickResult =
  | { kind: "idle"; block: bigint }
  | { kind: "evaluated"; block: bigint; decision: Decision; ens: EnsManifest; lines: KeeperLogLine[] }
  | { kind: "error"; error: string };

export interface RunOptions {
  intervalMs: number;
  sleep: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  /** Stop after this many ticks (tests, `--once`). */
  maxTicks?: number;
}

export interface Keeper {
  tick(): Promise<TickResult>;
  /**
   * For `--once`: waits for the in-flight transaction (if any) to end and logs its line, without a new decision.
   * Returns that line, or null if nothing was in flight (or its receipt is after the current block).
   */
  settle(): Promise<KeeperLogLine | null>;
  run(o: RunOptions): Promise<void>;
  memory(): Readonly<KeeperMemory>;
}

export function createKeeper(o: KeeperOptions): Keeper {
  const margins = o.margins ?? DEFAULT_MARGINS;
  const lookback = o.lookbackBlocks ?? DEFAULT_LOOKBACK_BLOCKS;
  const logChunk = o.logChunkBlocks ?? DEFAULT_LOG_CHUNK_BLOCKS;
  const target = { hook: o.hook, token: o.spec.token, f7Watch: o.f7Watch };
  const mem: KeeperMemory = { lastBlock: null, quarantineField: null, supplyBaseline: null, lastSent: null };
  const ensTarget =
    o.spec.ens === null
      ? null
      : { rootRegistry: o.spec.ens.rootRegistry, name: o.spec.ens.name, specHash: o.spec.specHash as `0x${string}`, tripHash: MVP_TRIP_HASH };
  const decideSpec = { mode: o.spec.mode, timings: o.spec.timings, margins };

  /** The ENS manifest at `block` as the hook would read it; `snapshot` in SNAPSHOT mode (no ENS call at all). */
  const readEns = (block: bigint): Promise<EnsManifest> =>
    ensTarget === null ? Promise.resolve({ kind: "snapshot" }) : readEnsManifest(o.client, ensTarget, block);

  /** The log line for an ended transaction, and the F7 baseline a mined poke moves. */
  async function settledLine(
    settled: Settled,
    view: ChainView,
    block: bigint,
    baseline: bigint | null,
  ): Promise<{ line: KeeperLogLine; supplyBaseline: bigint | null }> {
    let supplyBaseline = baseline;
    if (settled.kind !== "mined") {
      const what = settled.kind === "timeout" ? "receipt timeout" : `receipt error ${settled.detail}`;
      const line = o.logger.log({ now: view.now, block, state: view.state, action: "none", reason: `${what} for ${settled.hash}`, txHash: null });
      return { line, supplyBaseline };
    }
    const ok = settled.receipt.status === "success";
    const where = `in block ${settled.receipt.blockNumber}`;
    if (ok && settled.action === "poke" && o.f7Watch) {
      // On a failed read the old baseline stays: at worst one extra F7 poke (after the repeat guard's P), never a missed one.
      supplyBaseline = await readSupply(o.client, o.spec.token, settled.receipt.blockNumber).catch(() => supplyBaseline);
    }
    const line = o.logger.log({
      now: view.now,
      block,
      state: view.state,
      action: settled.action,
      reason: ok ? `mined ${where}: ${settled.reason}` : `reverted on chain ${where}: ${settled.reason}`,
      txHash: settled.hash,
    });
    return { line, supplyBaseline };
  }

  async function settle(): Promise<KeeperLogLine | null> {
    await o.sender.drain();
    try {
      const block = await o.client.getBlockNumber();
      const view = await readChainView(o.client, target, block);
      const settled = o.sender.takeSettled(block);
      if (settled === null) return null;
      const r = await settledLine(settled, view, block, mem.supplyBaseline);
      mem.supplyBaseline = r.supplyBaseline;
      return r.line;
    } catch (err) {
      o.onError?.(shortError(err));
      return null;
    }
  }

  async function tick(): Promise<TickResult> {
    try {
      const block = await o.client.getBlockNumber();
      if (mem.lastBlock !== null && block <= mem.lastBlock) return { kind: "idle", block };

      const from = mem.lastBlock !== null ? mem.lastBlock + 1n : block > lookback ? block - lookback : 0n;
      const events = await readHookEvents(o.client, o.hook, from, block, logChunk);
      const [view, ens] = await Promise.all([readChainView(o.client, target, block), readEns(block)]);
      const quarantined = view.state === "QUARANTINED" || view.state === "EXIT_ONLY";
      const quarantineField = quarantined ? latestQuarantineField(events, mem.quarantineField) : null;

      const lines: KeeperLogLine[] = [];
      const settled = o.sender.takeSettled(block);
      let supplyBaseline = mem.supplyBaseline;
      if (settled !== null) {
        const r = await settledLine(settled, view, block, supplyBaseline);
        lines.push(r.line);
        supplyBaseline = r.supplyBaseline;
      }
      if (supplyBaseline === null && view.supply !== null) supplyBaseline = view.supply;

      const snapshot: Snapshot = {
        block,
        state: view.state,
        active: view.active,
        pending: view.pending,
        pendingFirstSeen: view.pendingFirstSeen,
        pendingLastSeen: view.pendingLastSeen,
        quarantinedAt: view.quarantinedAt,
        quarantineField,
        live: view.live,
        supply: view.supply !== null && supplyBaseline !== null ? { now: view.supply, baseline: supplyBaseline } : null,
        inflight: o.sender.inflight(),
        lastSent: mem.lastSent,
      };
      const decision = decide(snapshot, ens, view.now, decideSpec);
      const outcome = await o.sender.execute(decision, view.now);
      lines.push(o.logger.log({ now: view.now, block, state: view.state, action: outcome.action, reason: outcome.reason, txHash: null }));

      mem.lastBlock = block;
      mem.quarantineField = quarantineField;
      mem.supplyBaseline = supplyBaseline;
      if (outcome.sent && decision.action !== "none") mem.lastSent = { action: decision.action, key: decision.key, at: view.now };
      return { kind: "evaluated", block, decision, ens, lines };
    } catch (err) {
      const error = shortError(err);
      o.onError?.(error);
      return { kind: "error", error };
    }
  }

  return {
    tick,
    settle,
    async run(r: RunOptions): Promise<void> {
      const stopped = (): boolean => r.signal?.aborted === true; // re-read after each await
      for (let n = 1; !stopped(); n += 1) {
        await tick();
        if ((r.maxTicks !== undefined && n >= r.maxTicks) || stopped()) return;
        await r.sleep(r.intervalMs);
      }
    },
    memory: () => ({ ...mem }),
  };
}
