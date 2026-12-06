/**
 * Chain reads for one snapshot (the approved D3 plan, "Snapshot"). Every read is pinned to one block B:
 *   - `getBlock(B)` for `now` (the block timestamp, never the wall clock);
 *   - `hook.status()`;
 *   - `hook.liveSwapHash()`: a `FieldUnreadable(field)` revert becomes `{ok: false, field}` (a poke would quarantine
 *     on that field); any other failure (RPC error, another revert) is thrown, and the snapshot is not used;
 *   - `token.totalSupply()`, only when the F7 watch is on.
 * `mode()` is not read here: `verifySpecOnChain` checked it once at start-up.
 *
 * Hook events are read separately (`readHookEvents`) over the blocks since the last poll. They give the keeper
 * `quarantineField`, which `status()` does not have (interfaces.md §10 Q3), and never create an action on their own.
 */
import { breakwaterHookAbi, STATES, type State } from "@breakwater/mock-chain";
import { parseAbi, type Abi } from "viem";
import { revertOf } from "./revert.ts";
import type { Hash32, LiveRead } from "./types.ts";

export type Address = `0x${string}`;

const TOKEN_ABI = parseAbi(["function totalSupply() view returns (uint256)"]);

/** The client methods the snapshot uses (a viem PublicClient provides all of them). */
export interface SnapshotClient {
  getBlock(args: { blockNumber: bigint }): Promise<{ timestamp: bigint }>;
  /** `blockNumber` is optional in the type (shared with spec.ts); every snapshot read passes it. */
  readContract(args: { address: Address; abi: Abi; functionName: string; blockNumber?: bigint }): Promise<unknown>;
}

export interface EventsClient {
  getContractEvents(args: { address: Address; abi: Abi; fromBlock: bigint; toBlock: bigint }): Promise<readonly unknown[]>;
}

/** The hook-visible part of a `Snapshot`, read at one block. */
export interface ChainView {
  block: bigint;
  now: bigint;
  state: State;
  active: Hash32;
  pending: Hash32;
  pendingFirstSeen: bigint;
  pendingLastSeen: bigint;
  quarantinedAt: bigint;
  live: LiveRead;
  /** `totalSupply()` at the block, or null when the F7 watch is off. */
  supply: bigint | null;
}

export class SnapshotShapeError extends Error {
  override name = "SnapshotShapeError";
}

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;

function hash(v: unknown, what: string): Hash32 {
  if (typeof v !== "string" || !HASH_RE.test(v)) throw new SnapshotShapeError(`${what}: not a bytes32`);
  return v.toLowerCase() as Hash32;
}

function uint(v: unknown, what: string): bigint {
  if (typeof v !== "bigint" || v < 0n) throw new SnapshotShapeError(`${what}: not a uint`);
  return v;
}

function parseStatus(v: unknown): Omit<ChainView, "block" | "now" | "live" | "supply"> {
  if (typeof v !== "object" || v === null) throw new SnapshotShapeError("status(): not a struct");
  const s = v as Record<string, unknown>;
  const state = typeof s.state === "number" ? STATES[s.state] : undefined;
  if (state === undefined) throw new SnapshotShapeError(`status().state: unknown value ${String(s.state)}`);
  return {
    state,
    active: hash(s.activeSwapHash, "status().activeSwapHash"),
    pending: hash(s.pendingSwapHash, "status().pendingSwapHash"),
    pendingFirstSeen: uint(s.pendingFirstSeen, "status().pendingFirstSeen"),
    pendingLastSeen: uint(s.pendingLastSeen, "status().pendingLastSeen"),
    quarantinedAt: uint(s.quarantinedAt, "status().quarantinedAt"),
  };
}

/** `liveSwapHash()` at `block`; `FieldUnreadable(f)` becomes `{ok: false, field: f}`, anything else is thrown. */
export async function readLive(client: SnapshotClient, hook: Address, block: bigint): Promise<LiveRead> {
  try {
    const v = await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "liveSwapHash", blockNumber: block });
    return { ok: true, hash: hash(v, "liveSwapHash()") };
  } catch (err) {
    const r = revertOf(err);
    if (r !== null && r.name === "FieldUnreadable" && typeof r.args[0] === "number") return { ok: false, field: r.args[0] };
    throw err;
  }
}

export async function readSupply(client: SnapshotClient, token: Address, block: bigint): Promise<bigint> {
  const v = await client.readContract({ address: token, abi: TOKEN_ABI, functionName: "totalSupply", blockNumber: block });
  return uint(v, "totalSupply()");
}

export interface ViewTarget {
  hook: Address;
  token: Address;
  f7Watch: boolean;
}

/** Reads the whole `ChainView` at `block`. All reads carry `blockNumber: block`. */
export async function readChainView(client: SnapshotClient, t: ViewTarget, block: bigint): Promise<ChainView> {
  const [blk, status, live, supply] = await Promise.all([
    client.getBlock({ blockNumber: block }),
    client.readContract({ address: t.hook, abi: breakwaterHookAbi, functionName: "status", blockNumber: block }),
    readLive(client, t.hook, block),
    t.f7Watch ? readSupply(client, t.token, block) : Promise.resolve(null),
  ]);
  return { block, now: uint(blk.timestamp, "block.timestamp"), ...parseStatus(status), live, supply };
}

/** One decoded hook event, as the keeper uses it. */
export interface HookEventLite {
  eventName: string;
  blockNumber: bigint;
  logIndex: number;
  args: Record<string, unknown>;
}

/**
 * Blocks per `eth_getLogs` request. Common free RPC tiers refuse wider ranges (one Sepolia provider answers
 * "up to a 10 block range", seen on the fork e2e), so wider windows are read in consecutive chunks.
 */
export const DEFAULT_LOG_CHUNK_BLOCKS = 10n;

/** The hook's decoded events in `[fromBlock, toBlock]`, oldest first, read in chunks of `chunkBlocks` blocks. Malformed entries are dropped. */
export async function readHookEvents(client: EventsClient, hook: Address, fromBlock: bigint, toBlock: bigint, chunkBlocks: bigint = DEFAULT_LOG_CHUNK_BLOCKS): Promise<HookEventLite[]> {
  if (fromBlock > toBlock) return [];
  if (chunkBlocks < 1n) throw new RangeError("chunkBlocks must be at least 1");
  const logs: unknown[] = [];
  for (let from = fromBlock; from <= toBlock; from += chunkBlocks) {
    const to = from + chunkBlocks - 1n < toBlock ? from + chunkBlocks - 1n : toBlock;
    logs.push(...(await client.getContractEvents({ address: hook, abi: breakwaterHookAbi, fromBlock: from, toBlock: to })));
  }
  const out: HookEventLite[] = [];
  for (const l of logs) {
    if (typeof l !== "object" || l === null) continue;
    const e = l as Record<string, unknown>;
    if (typeof e.eventName !== "string" || typeof e.blockNumber !== "bigint" || typeof e.logIndex !== "number") continue;
    if (typeof e.args !== "object" || e.args === null) continue;
    out.push({ eventName: e.eventName, blockNumber: e.blockNumber, logIndex: e.logIndex, args: e.args as Record<string, unknown> });
  }
  return out.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
}

/** The `field` of the newest `Quarantined` event in `events`, or `previous` if there is none. */
export function latestQuarantineField(events: readonly HookEventLite[], previous: number | null): number | null {
  let field = previous;
  for (const e of events) if (e.eventName === "Quarantined" && typeof e.args.field === "number") field = e.args.field;
  return field;
}
