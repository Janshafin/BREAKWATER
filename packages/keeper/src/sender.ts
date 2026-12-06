/**
 * Sender (the approved D3 plan, "Sending"). Turns a `Decision` into at most one transaction:
 *
 *   1. `none` → nothing is called.
 *   2. Simulate `poke()` / `reopen()` first (`simulateContract`). A revert sends nothing: `none`,
 *      `skip: simulate reverted <Error>(args)`.
 *   3. Dry-run (the default): nothing is signed. `<action>`, `would send <fn>() to <hook> calldata <0x…>: <reason>`
 *      (the exact calldata a live run would sign).
 *   4. Live: estimate gas (+ headroom), read fees and the signer balance, run the spend guard (`guard.ts`); a block
 *      is `none`, `spend guard: …`. Then nonce from the `pending` tag, sign and broadcast through the `Signer`.
 *   5. One transaction in flight: until its receipt is taken by the loop (`takeSettled`), `inflight` is its hash and
 *      `decide` sees rule G1. The receipt wait has a timeout.
 *
 * The private key never enters this module: the `Signer` is built by the CLI and exposes only `address` and
 * `send`. Errors are reduced to `shortError` (decoded revert name or error class), never a message.
 */
import { breakwaterHookAbi } from "@breakwater/mock-chain";
import { encodeFunctionData, type Abi } from "viem";
import { DEFAULT_LIMITS, EMPTY_GUARD_STATE, checkSpend, recordReceipt, recordSend, type GuardLimits, type GuardState } from "./guard.ts";
import { revertOf, shortError } from "./revert.ts";
import type { Action, Decision, Hash32 } from "./types.ts";

export type Address = `0x${string}`;

export interface Receipt {
  status: "success" | "reverted";
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  blockNumber: bigint;
}

/** The client methods the sender uses (a viem PublicClient provides all of them). */
export interface SendClient {
  simulateContract(args: { address: Address; abi: Abi; functionName: string; account?: Address }): Promise<unknown>;
  estimateContractGas(args: { address: Address; abi: Abi; functionName: string; account: Address }): Promise<bigint>;
  estimateFeesPerGas(): Promise<{ maxFeePerGas?: bigint | undefined; gasPrice?: bigint | undefined }>;
  getBalance(args: { address: Address }): Promise<bigint>;
  getTransactionCount(args: { address: Address; blockTag: "pending" }): Promise<number>;
  waitForTransactionReceipt(args: { hash: Hash32; timeout: number }): Promise<Receipt>;
}

/** Signs and broadcasts one transaction. Built by the CLI from `KEEPER_PK`; holds the key, never exposes it. */
export interface Signer {
  address: Address;
  send(tx: { to: Address; data: `0x${string}`; gas: bigint; maxFeePerGas: bigint; nonce: number }): Promise<Hash32>;
}

export type SendMode = { kind: "dry-run"; from?: Address } | { kind: "live"; signer: Signer };

export interface SenderOptions {
  client: SendClient;
  hook: Address;
  mode: SendMode;
  limits?: GuardLimits;
  /** Receipt wait timeout (ms). Default 120 000. */
  receiptTimeoutMs?: number;
  /** Gas limit = estimate × (100 + headroom) / 100. Default 20. */
  gasHeadroomPct?: bigint;
}

/** What the loop logs for this block. `sent` is true for a broadcast or a dry-run "would send". */
export interface Outcome {
  action: Action;
  reason: string;
  sent: boolean;
}

/** The end of an in-flight transaction, taken by the loop. */
export type Settled =
  | { hash: Hash32; action: Exclude<Action, "none">; reason: string; kind: "mined"; receipt: Receipt }
  | { hash: Hash32; action: Exclude<Action, "none">; reason: string; kind: "timeout" | "error"; detail: string };

export interface Sender {
  readonly mode: SendMode["kind"];
  /** Hash of the transaction in flight (until the loop takes its end), else null. */
  inflight(): Hash32 | null;
  guardState(): GuardState;
  execute(d: Decision, now: bigint): Promise<Outcome>;
  /**
   * The in-flight transaction's end, if known and not after `maxBlock` (a receipt mined after the snapshot block is
   * kept for a later tick, so `decide` never sees "no tx in flight" with a state that does not include the tx yet).
   * Taking it clears `inflight`.
   */
  takeSettled(maxBlock: bigint): Settled | null;
  /** Resolves once the in-flight receipt wait has ended (for tests and `--once`). */
  drain(): Promise<void>;
}

export function createSender(o: SenderOptions): Sender {
  const limits = o.limits ?? DEFAULT_LIMITS;
  const timeout = o.receiptTimeoutMs ?? 120_000;
  const headroom = o.gasHeadroomPct ?? 20n;
  let guard: GuardState = EMPTY_GUARD_STATE;
  let current: { hash: Hash32; action: Exclude<Action, "none">; reason: string; wait: Promise<void> } | null = null;
  let settled: Settled | null = null;

  const none = (reason: string): Outcome => ({ action: "none", reason, sent: false });

  function track(hash: Hash32, action: Exclude<Action, "none">, reason: string): void {
    const wait = o.client.waitForTransactionReceipt({ hash, timeout }).then(
      (receipt) => {
        guard = recordReceipt(guard, receipt.gasUsed, receipt.effectiveGasPrice);
        settled = { hash, action, reason, kind: "mined", receipt };
      },
      (err: unknown) => {
        const detail = shortError(err);
        settled = { hash, action, reason, kind: detail === "WaitForTransactionReceiptTimeoutError" ? "timeout" : "error", detail };
      },
    );
    current = { hash, action, reason, wait };
  }

  return {
    mode: o.mode.kind,
    inflight: () => current?.hash ?? null,
    guardState: () => guard,

    async execute(d: Decision, now: bigint): Promise<Outcome> {
      if (d.action === "none") return none(d.reason);
      if (current !== null) return none(`tx in flight ${current.hash}`);
      const fn = d.action;
      const account = o.mode.kind === "live" ? o.mode.signer.address : o.mode.from;

      try {
        await o.client.simulateContract({ address: o.hook, abi: breakwaterHookAbi, functionName: fn, ...(account === undefined ? {} : { account }) });
      } catch (err) {
        const r = revertOf(err);
        return none(r !== null ? `skip: simulate reverted ${shortError(err)}` : `skip: simulate failed ${shortError(err)}`);
      }

      if (o.mode.kind === "dry-run") {
        const data = encodeFunctionData({ abi: breakwaterHookAbi, functionName: fn });
        return { action: fn, reason: `would send ${fn}() to ${o.hook} calldata ${data}: ${d.reason}`, sent: true };
      }

      const signer = o.mode.signer;
      try {
        const estimate = await o.client.estimateContractGas({ address: o.hook, abi: breakwaterHookAbi, functionName: fn, account: signer.address });
        const gas = (estimate * (100n + headroom)) / 100n;
        const fees = await o.client.estimateFeesPerGas();
        const maxFeePerGas = fees.maxFeePerGas ?? fees.gasPrice;
        if (maxFeePerGas === undefined) return none("send failed: no fee estimate");
        const balanceWei = await o.client.getBalance({ address: signer.address });
        const g = checkSpend(limits, guard, { now, gasEstimate: gas, maxFeePerGas, balanceWei });
        if (!g.ok) return none(g.reason);

        const nonce = await o.client.getTransactionCount({ address: signer.address, blockTag: "pending" });
        const data = encodeFunctionData({ abi: breakwaterHookAbi, functionName: fn });
        const hash = await signer.send({ to: o.hook, data, gas, maxFeePerGas, nonce });
        guard = recordSend(guard, now);
        track(hash, fn, d.reason);
        return { action: fn, reason: `sent ${fn}(): ${d.reason}`, sent: true };
      } catch (err) {
        return none(`send failed: ${shortError(err)}`);
      }
    },

    takeSettled(maxBlock: bigint): Settled | null {
      const s = settled;
      if (s === null) return null;
      if (s.kind === "mined" && s.receipt.blockNumber > maxBlock) return null;
      settled = null;
      current = null;
      return s;
    },

    async drain(): Promise<void> {
      if (current !== null) await current.wait;
    },
  };
}
