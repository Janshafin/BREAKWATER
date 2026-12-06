/**
 * Chain reads for the LP agent, each pinned to one block:
 *   - the position: `ownerOf`, `getPoolAndPositionInfo` (PoolKey + packed PositionInfo), `getPositionLiquidity`;
 *   - the pool: StateView `getSlot0` / `getLiquidity`, and the two tokens' `decimals()`;
 *   - the hook: `status().state`.
 */
import { STATES, breakwaterHookAbi, type State } from "@breakwater/mock-chain";
import { getAddress, parseAbi, type Abi, type Hex } from "viem";
import type { Address } from "./addresses.ts";
import type { PoolState } from "./amounts.ts";
import { poolIdOf, type PoolConfig, type PoolKey } from "./config.ts";
import { ERC20_ABI, POSITION_MANAGER_ABI } from "./encode.ts";

export const STATE_VIEW_ABI = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
]);

/** The read methods the agent uses (a viem PublicClient provides them). */
export interface ReadClient {
  readContract(args: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; blockNumber?: bigint }): Promise<unknown>;
}

export interface PositionView {
  tokenId: bigint;
  owner: Address;
  poolKey: PoolKey;
  poolId: Hex;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}

export class PositionRefused extends Error {
  override name = "PositionRefused";
}

/** int24 at `offset` of a uint256 (v4-periphery PositionInfoLibrary: `signextend(2, shr(offset, info))`). */
function int24At(info: bigint, offset: bigint): number {
  const raw = Number((info >> offset) & 0xffffffn);
  return raw >= 0x800000 ? raw - 0x1000000 : raw;
}

/** PositionInfo: 200 bits poolId | 24 bits tickUpper | 24 bits tickLower | 8 bits hasSubscriber. */
export function decodePositionInfo(info: bigint): { tickLower: number; tickUpper: number; hasSubscriber: boolean; poolIdPrefix: bigint } {
  return {
    tickLower: int24At(info, 8n),
    tickUpper: int24At(info, 32n),
    hasSubscriber: (info & 0xffn) !== 0n,
    poolIdPrefix: info >> 56n,
  };
}

export async function readHookState(client: ReadClient, hook: Address, block: bigint): Promise<State> {
  const st = (await client.readContract({ address: hook, abi: breakwaterHookAbi as Abi, functionName: "status", blockNumber: block })) as { state: number };
  const name = STATES[st.state];
  if (name === undefined) throw new Error(`status().state: unknown value ${String(st.state)}`);
  return name;
}

/**
 * The position `tokenId`, checked against the config: its pool key must be the protected pool's (same hook), and
 * the packed poolId must match. A burned or unknown token id (ownerOf reverts) is refused.
 */
export async function readPosition(client: ReadClient, cfg: PoolConfig, tokenId: bigint, block: bigint): Promise<PositionView> {
  const pm = cfg.positionManager;
  let owner: Address;
  try {
    owner = getAddress((await client.readContract({ address: pm, abi: POSITION_MANAGER_ABI, functionName: "ownerOf", args: [tokenId], blockNumber: block })) as string);
  } catch {
    throw new PositionRefused(`position ${tokenId}: ownerOf reverted (burned or never minted)`);
  }
  const [key, info] = (await client.readContract({ address: pm, abi: POSITION_MANAGER_ABI, functionName: "getPoolAndPositionInfo", args: [tokenId], blockNumber: block })) as [
    { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string },
    bigint,
  ];
  const poolKey: PoolKey = {
    currency0: getAddress(key.currency0),
    currency1: getAddress(key.currency1),
    fee: Number(key.fee),
    tickSpacing: Number(key.tickSpacing),
    hooks: getAddress(key.hooks),
  };
  const poolId = poolIdOf(poolKey);
  if (poolKey.hooks !== cfg.hook) throw new PositionRefused(`position ${tokenId}: its pool's hook ${poolKey.hooks} is not the configured hook`);
  if (poolId !== cfg.poolId) throw new PositionRefused(`position ${tokenId}: pool ${poolId} is not the configured pool`);
  const p = decodePositionInfo(info);
  if (p.poolIdPrefix !== BigInt(poolId) >> 56n) throw new PositionRefused(`position ${tokenId}: PositionInfo poolId does not match its pool key`);
  const liquidity = (await client.readContract({ address: pm, abi: POSITION_MANAGER_ABI, functionName: "getPositionLiquidity", args: [tokenId], blockNumber: block })) as bigint;
  return { tokenId, owner, poolKey, poolId, tickLower: p.tickLower, tickUpper: p.tickUpper, liquidity };
}

/** slot0, active liquidity and decimals of the configured pool at `block`. */
export async function readPoolState(client: ReadClient, cfg: PoolConfig, block: bigint): Promise<PoolState> {
  const [slot0, liquidity, d0, d1] = await Promise.all([
    client.readContract({ address: cfg.stateView, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [cfg.poolId], blockNumber: block }),
    client.readContract({ address: cfg.stateView, abi: STATE_VIEW_ABI, functionName: "getLiquidity", args: [cfg.poolId], blockNumber: block }),
    client.readContract({ address: cfg.poolKey.currency0, abi: ERC20_ABI, functionName: "decimals", blockNumber: block }),
    client.readContract({ address: cfg.poolKey.currency1, abi: ERC20_ABI, functionName: "decimals", blockNumber: block }),
  ]);
  const [sqrtPriceX96, tick] = slot0 as [bigint, number];
  if (sqrtPriceX96 === 0n) throw new Error("pool not initialized (sqrtPriceX96 == 0)");
  return { chainId: cfg.chainId, key: cfg.poolKey, decimals0: Number(d0), decimals1: Number(d1), sqrtPriceX96, tick: Number(tick), liquidity: liquidity as bigint };
}
