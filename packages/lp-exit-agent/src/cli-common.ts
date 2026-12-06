/**
 * Shared CLI safety rules for `lp-exit-agent` and `lp-setup` (the same as the keeper's, src/main.ts there):
 *   - `LP_PK` is read from the environment exactly once and deleted from it, whatever the mode;
 *   - live sending needs BOTH `LP_PK` and `--yes-live`; `--yes-live` without the key is refused, the key without the
 *     flag is ignored (dry-run, the default); no flag ever takes a key;
 *   - the key is registered with the logger for redaction and only passed to the signer adapter;
 *   - the RPC URL comes from `--rpc` or `LP_RPC_URL`, must be http(s) and is never printed;
 *   - the chain id must equal the config's (`11155111`; an anvil fork of Sepolia keeps that id).
 */
import { createPublicClient, createWalletClient, http, type Chain, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry, sepolia } from "viem/chains";
import type { Address } from "./addresses.ts";
import type { Signer, TxClient } from "./tx.ts";

export const EXIT = { OK: 0, REFUSED: 1, USAGE: 2 } as const;
export const KEY_RE = /^0x[0-9a-fA-F]{64}$/;
export const CHAINS: Readonly<Record<number, Chain>> = { 31337: foundry, 11155111: sepolia };

export interface Io {
  out(s: string): void;
  err(s: string): void;
}

/** Injected so the tests run without a network or a real key. */
export interface Deps {
  makeClient(rpc: string): TxClient;
  makeSigner(key: Hex, rpc: string, chainId: number): Signer;
  sleep(ms: number): Promise<void>;
  signal?: AbortSignal;
}

/** Reads `LP_PK` exactly once and deletes it from `env`. */
export function takeKey(env: Record<string, string | undefined>): string | undefined {
  const key = env.LP_PK;
  delete env.LP_PK;
  return key;
}

export type KeyGate = { ok: true; liveKey: Hex | null; warn: string | null } | { ok: false; message: string };

/** The two-key rule. */
export function gateKey(key: string | undefined, yesLive: boolean): KeyGate {
  const has = key !== undefined && key !== "";
  if (yesLive && !has) return { ok: false, message: "--yes-live needs the LP_PK environment variable; nothing was sent" };
  if (!yesLive) return { ok: true, liveKey: null, warn: has ? "LP_PK is set but --yes-live is not: dry-run, the key is not used" : null };
  if (!KEY_RE.test(key as string)) return { ok: false, message: "LP_PK is not a 0x-prefixed 32-byte hex key; nothing was sent" };
  return { ok: true, liveKey: key as Hex, warn: null };
}

export type RpcGate = { ok: true; rpc: string } | { ok: false; message: string };

export function gateRpc(flag: string | null, env: Record<string, string | undefined>): RpcGate {
  const rpc = flag ?? env.LP_RPC_URL;
  if (rpc === undefined || rpc === "") return { ok: false, message: "no RPC: pass --rpc or set LP_RPC_URL" };
  if (!/^https?:\/\//i.test(rpc)) return { ok: false, message: "the RPC must be an http(s) URL" };
  return { ok: true, rpc };
}

export function realDeps(signal?: AbortSignal): Deps {
  return {
    // cacheTime 0: viem otherwise caches eth_blockNumber for 4 s and a tick would re-read a stale head.
    makeClient: (rpc) => createPublicClient({ transport: http(rpc), cacheTime: 0 }) as unknown as TxClient,
    makeSigner(key, rpc, chainId): Signer {
      const account = privateKeyToAccount(key);
      const chain = CHAINS[chainId];
      const wallet = createWalletClient({ account, chain, transport: http(rpc) });
      return {
        address: account.address as Address,
        send: async (tx) => wallet.sendTransaction({ to: tx.to, data: tx.data, gas: tx.gas, account, chain }),
      };
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...(signal === undefined ? {} : { signal }),
  };
}
