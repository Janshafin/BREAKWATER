/**
 * Test helpers: the real Sepolia MANAGED pool config, and a fake chain that answers the reads of position.ts,
 * setup.ts and tx.ts (values are fake unless named). No network.
 */
import { STATE_ID, type State } from "@breakwater/mock-chain";
import { fileURLToPath } from "node:url";
import { getAddress, type Abi, type Hex } from "viem";
import type { Address } from "../src/addresses.ts";
import { loadConfig, type PoolConfig } from "../src/config.ts";
import type { Receipt, Signer, TxClient } from "../src/tx.ts";

export const CONFIG_PATH = fileURLToPath(new URL("../config/sepolia-managed.json", import.meta.url));
export const CFG: PoolConfig = loadConfig(CONFIG_PATH);
export const KEY = CFG.poolKey;
export const OWNER: Address = getAddress("0x5555555555555555555555555555555555555501");
export const OTHER: Address = getAddress("0x6666666666666666666666666666666666666601");

/** PositionInfo for the configured pool with these ticks (v4-periphery PositionInfoLibrary.initialize). */
export function packInfo(tickLower: number, tickUpper: number, poolId = CFG.poolId): bigint {
  const mask = (BigInt(poolId) >> 56n) << 56n;
  const t = (x: number): bigint => BigInt(x < 0 ? x + 0x1000000 : x);
  return mask | (t(tickUpper) << 32n) | (t(tickLower) << 8n);
}

export class FakeLpChain implements TxClient {
  chainId = 11155111;
  head = 100n;
  timestamp = 1_800_000_000n;
  state: State = "ACTIVE";
  owner: Address | null = OWNER;
  liquidity = 10n ** 18n;
  tickLower = -887220;
  tickUpper = 887220;
  positionKey = { ...KEY };
  /** sqrtPriceX96 and tick of the real pool after F5 (docs/evidence/m6-managed). */
  sqrtPriceX96 = 35310165899753051554355964163283953n;
  tick = 260160;
  poolLiquidity = 10n ** 20n;
  balances = new Map<string, bigint>();
  allowances = new Map<string, bigint>();
  permit2 = new Map<string, [bigint, number]>();
  nextTokenId = 77n;
  callError: Error | null = null;
  readonly calls: { method: string; args: Record<string, unknown> }[] = [];
  readonly receipts: Receipt[] = [];

  async getChainId(): Promise<number> {
    return this.chainId;
  }
  async getBlockNumber(): Promise<bigint> {
    return this.head;
  }
  async getBlock(): Promise<{ timestamp: bigint }> {
    return { timestamp: this.timestamp };
  }
  async readContract(a: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; blockNumber?: bigint }): Promise<unknown> {
    this.calls.push({ method: "readContract", args: { address: a.address, functionName: a.functionName, args: a.args, blockNumber: a.blockNumber } });
    const arg = (i: number): string => String(a.args?.[i]).toLowerCase();
    switch (a.functionName) {
      case "status":
        return { state: STATE_ID[this.state] };
      case "ownerOf":
        if (this.owner === null) throw new Error("ERC721: invalid token id");
        return this.owner;
      case "getPoolAndPositionInfo":
        return [this.positionKey, packInfo(this.tickLower, this.tickUpper)];
      case "getPositionLiquidity":
        return this.liquidity;
      case "getSlot0":
        return [this.sqrtPriceX96, this.tick, 0, 3000];
      case "getLiquidity":
        return this.poolLiquidity;
      case "decimals":
        return getAddress(a.address) === KEY.currency0 ? 6 : 18;
      case "balanceOf":
        return this.balances.get(`${a.address.toLowerCase()}:${arg(0)}`) ?? 0n;
      case "allowance":
        if (a.args?.length === 3) return this.permit2.get(`${arg(1)}:${arg(2)}`) ?? [0n, 0, 0];
        return this.allowances.get(`${a.address.toLowerCase()}:${arg(1)}`) ?? 0n;
      case "nextTokenId":
        return this.nextTokenId;
      default:
        throw new Error(`fake: unexpected readContract ${a.functionName}`);
    }
  }
  async call(a: { account: Address; to: Address; data: Hex }): Promise<{ data?: Hex }> {
    this.calls.push({ method: "call", args: { account: a.account, to: a.to, data: a.data } });
    if (this.callError !== null) throw this.callError;
    return { data: "0x" };
  }
  async estimateGas(a: { account: Address; to: Address; data: Hex }): Promise<bigint> {
    this.calls.push({ method: "estimateGas", args: { account: a.account, to: a.to } });
    return 300_000n;
  }
  async waitForTransactionReceipt(a: { hash: Hex; timeout: number }): Promise<Receipt> {
    this.calls.push({ method: "waitForTransactionReceipt", args: { hash: a.hash } });
    const r: Receipt = { status: "success", blockNumber: this.head + 1n, gasUsed: 200_000n };
    this.receipts.push(r);
    return r;
  }
  callsOf(method: string): Record<string, unknown>[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }
}

export class FakeSigner implements Signer {
  readonly sent: { to: Address; data: Hex; gas: bigint }[] = [];
  constructor(readonly address: Address = OWNER) {}
  async send(tx: { to: Address; data: Hex; gas: bigint }): Promise<Hex> {
    this.sent.push(tx);
    return `0x${"ab".repeat(31)}${this.sent.length.toString(16).padStart(2, "0")}`;
  }
}
