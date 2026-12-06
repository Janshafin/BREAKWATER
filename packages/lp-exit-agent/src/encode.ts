/**
 * Calldata for the v4 PositionManager, built with the official SDK (@uniswap/v4-sdk): the action codes come from its
 * `Actions` enum and the parameters are encoded by its `V4Planner` (abi.encode(bytes actions, bytes[] params)), so
 * nothing here hand-types an action byte or a parameter layout. Only the outer `modifyLiquidities(bytes,uint256)`
 * and the ERC-20 / Permit2 approvals are encoded with viem, from their published signatures.
 *
 *   exit, mode "decrease": DECREASE_LIQUIDITY(tokenId, liquidity, amount0Min, amount1Min, "") + TAKE_PAIR(c0, c1, to)
 *   exit, mode "burn":     BURN_POSITION(tokenId, amount0Min, amount1Min, "")                  + TAKE_PAIR(c0, c1, to)
 *   mint:                  MINT_POSITION(key, tickLower, tickUpper, liquidity, max0, max1, owner, "") + SETTLE_PAIR(c0, c1)
 */
import { Actions, V4Planner } from "@uniswap/v4-sdk";
import { decodeAbiParameters, encodeFunctionData, parseAbi, type Hex } from "viem";
import type { Address } from "./addresses.ts";
import type { PoolKey } from "./config.ts";

export { Actions };

export const POSITION_MANAGER_ABI = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function nextTokenId() view returns (uint256)",
  "function poolManager() view returns (address)",
  "function permit2() view returns (address)",
]);
export const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
export const PERMIT2_ABI = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

export type ExitMode = "decrease" | "burn";

export interface ExitParams {
  mode: ExitMode;
  tokenId: bigint;
  /** All of the position's liquidity (mode "decrease"; ignored by "burn", which removes all of it). */
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  currency0: Address;
  currency1: Address;
  recipient: Address;
}

/** `unlockData` for an exit that removes the whole position and sends both currencies to `recipient`. */
export function encodeExit(p: ExitParams): Hex {
  const planner = new V4Planner();
  if (p.mode === "decrease") {
    planner.addAction(Actions.DECREASE_LIQUIDITY, [p.tokenId.toString(), p.liquidity.toString(), p.amount0Min.toString(), p.amount1Min.toString(), "0x"]);
  } else {
    planner.addAction(Actions.BURN_POSITION, [p.tokenId.toString(), p.amount0Min.toString(), p.amount1Min.toString(), "0x"]);
  }
  planner.addAction(Actions.TAKE_PAIR, [p.currency0, p.currency1, p.recipient]);
  return planner.finalize() as Hex;
}

export interface MintParams {
  poolKey: PoolKey;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
  owner: Address;
}

/** `unlockData` for a mint paid from the owner's Permit2 allowance (SETTLE_PAIR). */
export function encodeMint(p: MintParams): Hex {
  const planner = new V4Planner();
  planner.addAction(Actions.MINT_POSITION, [
    { currency0: p.poolKey.currency0, currency1: p.poolKey.currency1, fee: p.poolKey.fee, tickSpacing: p.poolKey.tickSpacing, hooks: p.poolKey.hooks },
    p.tickLower,
    p.tickUpper,
    p.liquidity.toString(),
    p.amount0Max.toString(),
    p.amount1Max.toString(),
    p.owner,
    "0x",
  ]);
  planner.addAction(Actions.SETTLE_PAIR, [p.poolKey.currency0, p.poolKey.currency1]);
  return planner.finalize() as Hex;
}

/** `PositionManager.modifyLiquidities(unlockData, deadline)`. */
export function modifyLiquiditiesCalldata(unlockData: Hex, deadline: bigint): Hex {
  return encodeFunctionData({ abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities", args: [unlockData, deadline] });
}

/** Splits `unlockData` into its action bytes and per-action parameter blobs (for checks and tests). */
export function decodeUnlockData(unlockData: Hex): { actions: number[]; params: readonly Hex[] } {
  const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], unlockData);
  const bytes: number[] = [];
  for (let i = 2; i < actions.length; i += 2) bytes.push(parseInt(actions.slice(i, i + 2), 16));
  return { actions: bytes, params };
}
