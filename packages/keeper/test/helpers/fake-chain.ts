/**
 * A fake chain for the keeper's mocked-client tests. It implements the client interfaces of snapshot.ts,
 * sender.ts and loop.ts, records every call, and reverts with real viem `ContractFunctionRevertedError`s built from
 * the hook ABI (so `revertOf` decodes them exactly as it would decode a node's answer). All values are fake.
 */
import { breakwaterHookAbi, STATE_ID, type State } from "@breakwater/mock-chain";
import {
  CallExecutionError,
  ContractFunctionRevertedError,
  ExecutionRevertedError,
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  parseAbi,
  type Abi,
  type Hex,
} from "viem";
import type { KeeperClient } from "../../src/loop.ts";
import type { Receipt, Signer } from "../../src/sender.ts";
import type { Hash32 } from "../../src/types.ts";

export const h32 = (byte: string): Hash32 => `0x${byte.repeat(32)}` as Hash32;
export const A = h32("aa");
export const B = h32("bb");
export const C = h32("cc");
export const ZERO = h32("00");
export const HOOK = "0x2222222222222222222222222222222222222201" as const;
export const TOKEN = "0x1111111111111111111111111111111111111101" as const;
export const KEEPER = "0x3333333333333333333333333333333333333301" as const;
/** Fake ENSv2 path: root registry → "eth" subregistry → resolver of the leaf label. */
export const ROOT = "0x4444444444444444444444444444444444444401" as const;
export const ETH_REGISTRY = "0x4444444444444444444444444444444444444402" as const;
export const RESOLVER = "0x4444444444444444444444444444444444444403" as const;

const ENS_ABI = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function resolve(bytes dnsName, bytes data) view returns (bytes)",
]);

/** A node-side revert as viem's `call` reports it (CallExecutionError ← ExecutionRevertedError). */
export function callRevert(): CallExecutionError {
  return new CallExecutionError(new ExecutionRevertedError({}), { account: undefined, chain: undefined } as never);
}

export function hookRevert(errorName: string, args: readonly unknown[], functionName: string): ContractFunctionRevertedError {
  const data = encodeErrorResult({ abi: breakwaterHookAbi, errorName, args } as never);
  return new ContractFunctionRevertedError({ abi: breakwaterHookAbi, data, functionName });
}

export interface BlockState {
  timestamp: bigint;
  state: State;
  active: Hash32;
  pending: Hash32;
  pendingFirstSeen: bigint;
  pendingLastSeen: bigint;
  quarantinedAt: bigint;
  /** A hash, or the field of a `FieldUnreadable` revert, or an error to throw. */
  live: Hash32 | { unreadable: number } | { throws: Error };
  supply: bigint;
}

export const activeBlock = (timestamp: bigint): BlockState => ({
  timestamp,
  state: "ACTIVE",
  active: A,
  pending: ZERO,
  pendingFirstSeen: 0n,
  pendingLastSeen: 0n,
  quarantinedAt: 0n,
  live: A,
  supply: 1000n,
});

interface Deferred {
  resolve: (r: Receipt) => void;
  reject: (e: unknown) => void;
}

export type Call = { method: string; args: Record<string, unknown> };

export class FakeChain implements KeeperClient {
  head = 0n;
  /** Block states; a block without an entry has the state of the nearest lower block. */
  readonly blocks = new Map<bigint, BlockState>();
  /** Decoded hook events, as viem's `getContractEvents` returns them. */
  events: { eventName: string; blockNumber: bigint; logIndex: number; args: Record<string, unknown> }[] = [];
  readonly calls: Call[] = [];
  /** Throw from `simulateContract` (set per test). */
  simulateError: Error | null = null;
  gasEstimate = 100_000n;
  fees: { maxFeePerGas?: bigint; gasPrice?: bigint } = { maxFeePerGas: 2_000_000_000n };
  balance = 10n ** 18n;
  nonce = 7;
  supplyErrorAt: bigint | null = null;
  getBlockNumberError: Error | null = null;
  /** The `breakwater.manifest` text the fake resolver returns ("" = unset), or `revert` for a reverting resolver. */
  ensText: string | { revert: true } = "";
  /**
   * Optional ENS history: from block `k` on, the resolver returns `ensHistory.get(k)` (the nearest lower entry wins; before
   * the first entry, `ensText`). Lets a test change the record between blocks.
   */
  readonly ensHistory = new Map<bigint, string | { revert: true }>();
  /** Test-only fault: the node answers ENS calls with the state of `block + ensServedLead` (0 = honours the pin). */
  ensServedLead = 0n;
  readonly receipts = new Map<Hash32, Deferred>();
  readonly receiptWaits: { hash: Hash32; timeout: number }[] = [];

  private record(method: string, args: Record<string, unknown> = {}): void {
    this.calls.push({ method, args });
  }

  callsOf(method: string): Record<string, unknown>[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  at(n: bigint): BlockState {
    let best: bigint | null = null;
    for (const k of this.blocks.keys()) if (k <= n && (best === null || k > best)) best = k;
    if (best === null) throw new Error(`fake chain: no state at or before block ${n}`);
    return this.blocks.get(best) as BlockState;
  }

  ensTextAt(n: bigint): string | { revert: true } {
    let best: bigint | null = null;
    for (const k of this.ensHistory.keys()) if (k <= n && (best === null || k > best)) best = k;
    return best === null ? this.ensText : (this.ensHistory.get(best) as string | { revert: true });
  }

  async getBlockNumber(): Promise<bigint> {
    this.record("getBlockNumber");
    if (this.getBlockNumberError !== null) throw this.getBlockNumberError;
    return this.head;
  }

  async getBlock(args: { blockNumber: bigint }): Promise<{ timestamp: bigint }> {
    this.record("getBlock", args);
    return { timestamp: this.at(args.blockNumber).timestamp };
  }

  async readContract(args: { address: `0x${string}`; abi: Abi; functionName: string; blockNumber: bigint }): Promise<unknown> {
    this.record("readContract", { address: args.address, functionName: args.functionName, blockNumber: args.blockNumber });
    const s = this.at(args.blockNumber);
    switch (args.functionName) {
      case "status":
        return {
          state: STATE_ID[s.state],
          activeSwapHash: s.active,
          activeTripHash: h32("77"),
          pendingSwapHash: s.pending,
          pendingTripHash: ZERO,
          pendingFirstSeen: s.pendingFirstSeen,
          pendingLastSeen: s.pendingLastSeen,
          quarantinedAt: s.quarantinedAt,
          reopenedAt: 0n,
        };
      case "liveSwapHash":
        if (typeof s.live === "string") return s.live;
        if ("unreadable" in s.live) throw hookRevert("FieldUnreadable", [s.live.unreadable], "liveSwapHash");
        throw s.live.throws;
      case "totalSupply":
        if (this.supplyErrorAt === args.blockNumber) throw new Error("supply read failed");
        return s.supply;
      default:
        throw new Error(`fake chain: unexpected readContract ${args.functionName}`);
    }
  }

  /** eth_call: only the ENS path (getSubregistry / getResolver / resolve) is answered. */
  async call(args: { to: `0x${string}`; data: Hex; gas: bigint; blockNumber: bigint }): Promise<{ data?: Hex }> {
    this.record("call", { to: args.to, gas: args.gas, blockNumber: args.blockNumber });
    const word = (a: string): Hex => encodeAbiParameters([{ type: "address" }], [a as `0x${string}`]);
    const { functionName } = decodeFunctionData({ abi: ENS_ABI, data: args.data });
    if (functionName === "getSubregistry" && args.to === ROOT) return { data: word(ETH_REGISTRY) };
    if (functionName === "getResolver" && args.to === ETH_REGISTRY) return { data: word(RESOLVER) };
    if (functionName === "resolve" && args.to === RESOLVER) {
      const text = this.ensTextAt(args.blockNumber + this.ensServedLead);
      if (typeof text !== "string") throw callRevert();
      const inner = encodeAbiParameters([{ type: "string" }], [text]);
      return { data: encodeAbiParameters([{ type: "bytes" }], [inner]) };
    }
    throw new Error(`fake chain: unexpected call ${functionName} to ${args.to}`);
  }

  async getContractEvents(args: { address: `0x${string}`; abi: Abi; fromBlock: bigint; toBlock: bigint }): Promise<readonly unknown[]> {
    this.record("getContractEvents", { address: args.address, fromBlock: args.fromBlock, toBlock: args.toBlock, abiIsHook: args.abi === breakwaterHookAbi });
    return this.events.filter((e) => e.blockNumber >= args.fromBlock && e.blockNumber <= args.toBlock);
  }

  async simulateContract(args: { address: `0x${string}`; abi: Abi; functionName: string; account?: `0x${string}` }): Promise<unknown> {
    this.record("simulateContract", { address: args.address, functionName: args.functionName, account: args.account });
    if (this.simulateError !== null) throw this.simulateError;
    return { result: undefined };
  }

  async estimateContractGas(args: { address: `0x${string}`; abi: Abi; functionName: string; account: `0x${string}` }): Promise<bigint> {
    this.record("estimateContractGas", { functionName: args.functionName, account: args.account });
    return this.gasEstimate;
  }

  async estimateFeesPerGas(): Promise<{ maxFeePerGas?: bigint; gasPrice?: bigint }> {
    this.record("estimateFeesPerGas");
    return this.fees;
  }

  async getBalance(args: { address: `0x${string}` }): Promise<bigint> {
    this.record("getBalance", args);
    return this.balance;
  }

  async getTransactionCount(args: { address: `0x${string}`; blockTag: "pending" }): Promise<number> {
    this.record("getTransactionCount", args);
    return this.nonce;
  }

  waitForTransactionReceipt(args: { hash: Hash32; timeout: number }): Promise<Receipt> {
    this.record("waitForTransactionReceipt", args);
    this.receiptWaits.push(args);
    return new Promise<Receipt>((resolve, reject) => this.receipts.set(args.hash, { resolve, reject }));
  }

  /** Resolves the receipt of `hash` (default: success, 50k gas at 2 gwei). */
  mine(hash: Hash32, blockNumber: bigint, status: "success" | "reverted" = "success"): void {
    const d = this.receipts.get(hash);
    if (d === undefined) throw new Error(`fake chain: no receipt wait for ${hash}`);
    d.resolve({ status, gasUsed: 50_000n, effectiveGasPrice: 2_000_000_000n, blockNumber });
  }

  failReceipt(hash: Hash32, err: unknown): void {
    const d = this.receipts.get(hash);
    if (d === undefined) throw new Error(`fake chain: no receipt wait for ${hash}`);
    d.reject(err);
  }
}

/** A fake signer that records each transaction and returns sequential fake hashes `0xee…01`, `0xee…02`, … */
export class FakeSigner implements Signer {
  readonly address = KEEPER;
  readonly sent: { to: `0x${string}`; data: `0x${string}`; gas: bigint; maxFeePerGas: bigint; nonce: number }[] = [];
  error: Error | null = null;

  async send(tx: { to: `0x${string}`; data: `0x${string}`; gas: bigint; maxFeePerGas: bigint; nonce: number }): Promise<Hash32> {
    if (this.error !== null) throw this.error;
    this.sent.push(tx);
    return `0x${"ee".repeat(31)}${this.sent.length.toString(16).padStart(2, "0")}` as Hash32;
  }
}

/** Lets pending promise callbacks (a resolved receipt) run. */
export const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
