/**
 * Position amounts with the official SDK math (@uniswap/v4-sdk `Pool` / `Position`, @uniswap/sdk-core `Percent`):
 *   - exit: `burnAmountsWithSlippage` gives the amount0Min / amount1Min of DECREASE_LIQUIDITY or BURN_POSITION;
 *   - setup: `Position.fromAmounts` gives the liquidity for the wanted amounts, `mintAmountsWithSlippage` the
 *     amount0Max / amount1Max of MINT_POSITION.
 * Inputs are the pool's current slot0 and liquidity (StateView) and the token decimals.
 */
import { Percent, Token } from "@uniswap/sdk-core";
import { Pool, Position } from "@uniswap/v4-sdk";
import type { PoolKey } from "./config.ts";

export interface PoolState {
  chainId: number;
  key: PoolKey;
  decimals0: number;
  decimals1: number;
  sqrtPriceX96: bigint;
  tick: number;
  /** The pool's active liquidity (StateView.getLiquidity). */
  liquidity: bigint;
}

/** Full-range ticks for a tick spacing (v4-core TickMath MIN_TICK / MAX_TICK rounded inwards). */
export function fullRange(tickSpacing: number): { tickLower: number; tickUpper: number } {
  const MAX_TICK = 887272;
  const upper = Math.floor(MAX_TICK / tickSpacing) * tickSpacing;
  return { tickLower: -upper, tickUpper: upper };
}

function sdkPool(s: PoolState): Pool {
  const t0 = new Token(s.chainId, s.key.currency0, s.decimals0);
  const t1 = new Token(s.chainId, s.key.currency1, s.decimals1);
  return new Pool(t0, t1, s.key.fee, s.key.tickSpacing, s.key.hooks, s.sqrtPriceX96.toString(), s.liquidity.toString(), s.tick);
}

const percent = (bps: number): Percent => {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError("slippage must be 0..10000 bps");
  return new Percent(bps, 10_000);
};

export interface BurnAmounts {
  amount0: bigint;
  amount1: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
}

/** Expected amounts of removing `liquidity` from [tickLower, tickUpper] now, and the minimums at `slippageBps`. */
export function burnAmounts(s: PoolState, tickLower: number, tickUpper: number, liquidity: bigint, slippageBps: number): BurnAmounts {
  const pos = new Position({ pool: sdkPool(s), tickLower, tickUpper, liquidity: liquidity.toString() });
  const mins = pos.burnAmountsWithSlippage(percent(slippageBps));
  return {
    amount0: BigInt(pos.amount0.quotient.toString()),
    amount1: BigInt(pos.amount1.quotient.toString()),
    amount0Min: BigInt(mins.amount0.toString()),
    amount1Min: BigInt(mins.amount1.toString()),
  };
}

export interface MintAmounts {
  liquidity: bigint;
  amount0: bigint;
  amount1: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
}

/** The largest position in [tickLower, tickUpper] that `amount0` / `amount1` pay for, and its maximums at `slippageBps`. */
export function mintAmounts(s: PoolState, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint, slippageBps: number): MintAmounts {
  const pos = Position.fromAmounts({
    pool: sdkPool(s),
    tickLower,
    tickUpper,
    amount0: amount0.toString(),
    amount1: amount1.toString(),
    useFullPrecision: true,
  });
  const max = pos.mintAmountsWithSlippage(percent(slippageBps));
  return {
    liquidity: BigInt(pos.liquidity.toString()),
    amount0: BigInt(pos.mintAmounts.amount0.toString()),
    amount1: BigInt(pos.mintAmounts.amount1.toString()),
    amount0Max: BigInt(max.amount0.toString()),
    amount1Max: BigInt(max.amount1.toString()),
  };
}
