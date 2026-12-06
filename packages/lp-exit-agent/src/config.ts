/**
 * The LP agent's pool config (config/sepolia-managed.json): the hook, the v4 PositionManager / Permit2 / StateView,
 * and the protected pool's key. Checked offline: addresses, currency order, the poolId recomputed from the key, and
 * that the key's hook is the configured hook.
 */
import { readFileSync } from "node:fs";
import { encodeAbiParameters, getAddress, isAddress, keccak256 } from "viem";
import type { Address } from "./addresses.ts";

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface PoolConfig {
  chainId: number;
  hook: Address;
  positionManager: Address;
  permit2: Address;
  stateView: Address;
  poolKey: PoolKey;
  poolId: `0x${string}`;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** keccak256(abi.encode(PoolKey)): v4-core PoolIdLibrary.toId. */
export function poolIdOf(k: PoolKey): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );
}

const addr = (v: unknown, what: string): Address => {
  if (typeof v !== "string" || !isAddress(v, { strict: false })) throw new ConfigError(`config.${what}: not an address`);
  return getAddress(v);
};
const int = (v: unknown, what: string, min: number, max: number): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new ConfigError(`config.${what}: integer ${min}..${max} expected`);
  return v;
};

export function parseConfig(v: unknown): PoolConfig {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ConfigError("config: expected an object");
  const o = v as Record<string, unknown>;
  const pk = o.poolKey;
  if (typeof pk !== "object" || pk === null) throw new ConfigError("config.poolKey: expected an object");
  const k = pk as Record<string, unknown>;
  const poolKey: PoolKey = {
    currency0: addr(k.currency0, "poolKey.currency0"),
    currency1: addr(k.currency1, "poolKey.currency1"),
    fee: int(k.fee, "poolKey.fee", 0, 0xffffff),
    tickSpacing: int(k.tickSpacing, "poolKey.tickSpacing", 1, 32767),
    hooks: addr(k.hooks, "poolKey.hooks"),
  };
  if (BigInt(poolKey.currency0) >= BigInt(poolKey.currency1)) throw new ConfigError("config.poolKey: currency0 must sort below currency1");
  const hook = addr(o.hook, "hook");
  if (poolKey.hooks !== hook) throw new ConfigError("config.poolKey.hooks is not config.hook");
  const poolId = poolIdOf(poolKey);
  if (typeof o.poolId !== "string" || o.poolId.toLowerCase() !== poolId) throw new ConfigError(`config.poolId does not match the pool key (computed ${poolId})`);
  return {
    chainId: int(o.chainId, "chainId", 1, 2 ** 32),
    hook,
    positionManager: addr(o.positionManager, "positionManager"),
    permit2: addr(o.permit2, "permit2"),
    stateView: addr(o.stateView, "stateView"),
    poolKey,
    poolId,
  };
}

export function loadConfig(path: string): PoolConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (cause) {
    throw new ConfigError(`config: cannot read ${path}`, { cause });
  }
  try {
    return parseConfig(JSON.parse(text));
  } catch (cause) {
    if (cause instanceof ConfigError) throw cause;
    throw new ConfigError(`config: ${path} is not valid JSON`, { cause });
  }
}
