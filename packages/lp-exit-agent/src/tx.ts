/**
 * Transactions for the LP agent and the setup script: simulate (eth_call from the sender), then, live only, estimate,
 * check a gas ceiling, send through a `Signer` and wait for the receipt. The private key never enters this module:
 * the CLI builds the `Signer`, which exposes only `address` and `send`. Errors are reduced to a decoded revert name,
 * a 4-byte selector or an error class, never a message (a viem message can contain the RPC URL).
 */
import { breakwaterHookAbi } from "@breakwater/mock-chain";
import { shortError } from "@breakwater/keeper";
import { BaseError, decodeErrorResult, type Abi, type Hex } from "viem";
import type { Address } from "./addresses.ts";
import type { ReadClient } from "./position.ts";

export interface Receipt {
  status: "success" | "reverted";
  blockNumber: bigint;
  gasUsed: bigint;
}

export interface TxClient extends ReadClient {
  getBlockNumber(): Promise<bigint>;
  getBlock(args: { blockNumber: bigint }): Promise<{ timestamp: bigint }>;
  getChainId(): Promise<number>;
  call(args: { account: Address; to: Address; data: Hex; blockNumber?: bigint }): Promise<{ data?: Hex | undefined }>;
  estimateGas(args: { account: Address; to: Address; data: Hex }): Promise<bigint>;
  waitForTransactionReceipt(args: { hash: Hex; timeout: number }): Promise<Receipt>;
}

export interface Signer {
  address: Address;
  send(tx: { to: Address; data: Hex; gas: bigint }): Promise<Hex>;
}

export type SendMode = { kind: "dry-run" } | { kind: "live"; signer: Signer };

/** Most gas any agent transaction may use (estimate + 20 %). */
export const MAX_GAS = 3_000_000n;

/** The revert of a failed call: `Name(args)` for a hook error, `0x<selector>` for another, else the error class. */
export function describeError(err: unknown): string {
  if (err instanceof BaseError) {
    const withData = err.walk((e) => typeof (e as { data?: unknown }).data === "string" && /^0x[0-9a-fA-F]{8}/.test((e as { data: string }).data));
    const data = (withData as { data?: string } | null)?.data;
    if (typeof data === "string") {
      try {
        const d = decodeErrorResult({ abi: breakwaterHookAbi as Abi, data: data as Hex });
        return `${d.errorName}(${(d.args ?? []).map(String).join(",")})`;
      } catch {
        return `revert ${data.slice(0, 10)}`;
      }
    }
  }
  return shortError(err);
}

export type Simulated = { ok: true } | { ok: false; error: string };

export async function simulate(client: TxClient, from: Address, to: Address, data: Hex): Promise<Simulated> {
  try {
    await client.call({ account: from, to, data });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeError(err) };
  }
}

export interface Sent {
  hash: Hex;
  receipt: Receipt;
}

/** Live only: estimate (+20 %), refuse above MAX_GAS, send, wait for the receipt. */
export async function sendAndWait(client: TxClient, signer: Signer, to: Address, data: Hex, timeoutMs = 180_000): Promise<Sent> {
  const estimate = await client.estimateGas({ account: signer.address, to, data });
  const gas = (estimate * 120n) / 100n;
  if (gas > MAX_GAS) throw new Error(`gas ${gas} above the ceiling ${MAX_GAS}`);
  const hash = await signer.send({ to, data, gas });
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: timeoutMs });
  return { hash, receipt };
}
